import express from 'express'
import { hash, randomBytes } from 'node:crypto'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'
import { expressHandlers } from '@phanthanhtungg/bot-server/express'
import { featuresJob, jsonl, memorySessions, rescoreWith } from './features.js'
import { autoLabel, labelStore, qaVisitors } from './labels.js'
import { describe } from './reasons.js'

const PORT = Number(process.env.PORT ?? 3000)
const SITE = 'demo'
const ORIGINS = (process.env.ORIGINS ?? `http://localhost:${PORT}`).split(',')
// mvp2.1/01 §3: tín hiệu đối chứng (bằng chứng người thật) — mẫu số của số liệu gắn nhầm theo nhóm
// (weekly-stats.js)
const CONTROL = 'demo.login-ok'

const store = memoryStore()
const sessions = memorySessions(store)
const DATA = new URL('data/', import.meta.url)
const bot = createBotServer({
  store,
  resolveSite: async (siteId) => (siteId === SITE ? { origins: ORIGINS } : null),
  onSessionChange: (s, prev) => {
    sessions.track(s)
    console.log('session', s.sessionId, prev, '→', s.type)
  },
  onTrapHit: (hit) => console.log('trap', hit),
  onAuthAttack: (a) => console.log('auth attack', a),
  onNoScriptTraffic: (h) => console.log('noscript', h),
  onError: (err) => console.error('bot', err),
  extraSignals: { [CONTROL]: { weight: 0, group: 'env' } },
  // mvp2.1/00 §3: package để 0 tới bản minor của T21.9; ma trận bot / người thật chạy với trọng số thật.
  // Đo log-only: WEIGHTS=0
  ...(process.env.WEIGHTS !== '0' && {
    weights: { 'client.touch-mismatch': 50, 'client.state-changed': 50, 'behavior.click-teleport': 50 },
  }),
  // mvp2/03: nhiều instance phải dùng chung khoá; mảng để xoay khoá (phần tử đầu ký)
  clearanceSecret: process.env.CLEARANCE_SECRET ?? randomBytes(32).toString('hex'),
  // Đo thời gian giải trên máy thật trước khi chốt độ khó: POW_HUMAN=500000 npm run demo
  ...(process.env.POW_HUMAN && { challengeDifficulty: { human: Number(process.env.POW_HUMAN) } }),
})
const h = expressHandlers(bot)

// mvp2/06 §1, §3: mỗi phút, session đã nghỉ 30 phút (IDLE_MIN để thử) → nhãn tự động (honeypot, internal-human)
// → data/labels.jsonl, features (lấy mẫu) → data/features.jsonl
const labels = labelStore(fileURLToPath(new URL('labels.jsonl', DATA)))
const qa = qaVisitors(fileURLToPath(new URL('qa-visitors.json', DATA)))
const logFeatures = featuresJob({
  sessions,
  write: jsonl(fileURLToPath(new URL('features.jsonl', DATA))),
  keep: autoLabel({ labels, qa }),
  rescore: rescoreWith(bot, store),
  control: CONTROL,
  ...(process.env.IDLE_MIN && { idleMs: Number(process.env.IDLE_MIN) * 60_000 }),
})
setInterval(() => logFeatures().catch((e) => console.error('features', e)), 60_000).unref()

const app = express()
app.post('/bd/e', h.collect)
app.options('/bd/e', h.collect)
app.get('/bd/t/:siteId/:token', h.trap)
app.get('/bd/c', h.challenge)
app.get('/_s/site.css', h.asset) // mvp4/01: CSS mồi, trước middleware HTML
app.post('/bd/c', h.challenge)

// mvp4/00 T4.7 (a): dữ liệu quý (giá) chỉ qua API, chỉ nhận clearance gắn với session (không nhận bài không session:
// ai cũng giải được, kể cả client HTTP không chạy JS). Mount trước app.use('/api') để một request chỉ được chấm một lần.
// Số trang trong query, không trong path: api.burst-session đếm theo route = path.
const priceMiddleware = bot.middleware({
  siteId: SITE,
  anonymousClearance: false,
  apiRateLimit: { session: 60, ip: 300 },
})
app.get('/api/price', priceMiddleware, (req, res) => {
  const { type, cleared, reasons } = req.bot
  console.log('price', req.query.n, type, cleared, reasons.join(' '))
  if (type === 'bot' || !cleared) return res.status(403).json({ challenge: true })
  if (reasons.includes('api.burst-session')) return res.status(429).json({ error: 'slow down' })

  const n = Number(req.query.n)
  if (!(Number.isInteger(n) && n >= 1 && n <= 30)) return res.sendStatus(404)

  res.json({ price: 100_000 + n * 5_000 })
})

// mvp2/00 §4: middleware chỉ gắn nhãn req.bot. Chỉ mount lên route do trình duyệt gọi; webhook / app mobile → skip.
// Body parse trước middleware để authKey đọc được email (auth.key-targeted)
app.use('/api', express.urlencoded({ extended: false }), bot.middleware({
  siteId: SITE,
  authKey: (req) => (req.path === '/login' ? req.body?.email : undefined),
  skip: (req) => req.path.startsWith('/webhook/'),
  // Siết login (10 lượt / phút / session); autocomplete để mặc định 120 / 600
  apiRateLimit: (req) => (req.path === '/login' ? { session: 10, ip: 100 } : undefined),
}))

// Login chặt hơn bảng gợi ý 00 §4: bot → 403; mọi loại khác chưa cleared → 401 { challenge: true }, kể cả human.
// Lý do: beacon giả (giá trị client do client tự khai) tạo được session human → không đòi PoW thì bot vào thẳng.
// Người thật: login.html giải sẵn lúc tải trang — session còn < 10 s nên là bài 500.000 (~1–2 s, ngầm trong lúc gõ);
// 30 phút một lần.
const guard = (req, res, next) => {
  const { type, cleared, reasons } = req.bot
  console.log('api', req.method, req.originalUrl, type, reasons.join(' '))
  if (type === 'bot') return res.status(403).json({ error: 'forbidden' })
  // api.burst-session (40) một mình chỉ là suspicious → không chặn ở đây thì một clearance mở cửa không giới hạn tốc độ
  if (reasons.includes('api.burst-session')) return res.status(429).json({ error: 'slow down' })
  if (!cleared) return res.status(401).json({ challenge: true })
  next()
}

// Mật khẩu đúng của demo: "demo". Báo kết quả để đếm dò mật khẩu (auth.multi-key-*, auth.route-attack)
app.post('/api/login', guard, (req, res) => {
  const email = String(req.body?.email ?? '')
  const ok = req.body?.password === 'demo'
  bot.reportOutcome(req, { ok, key: email })

  // Session middleware đã nhận (cùng UA / ASN) → ghi tín hiệu đối chứng. Mật khẩu demo công khai: bot cũng login được,
  // weekly-stats.js loại session có nhãn / tín hiệu bot khỏi nhóm đối chứng.
  const sid = req.get('x-bot-session') ?? /(?:^|;\s*)_bds=([^;]*)/.exec(req.get('cookie') ?? '')?.[1]
  const recordControl = ok && sid && !req.bot.reasons.includes('api.no-session')
  if (recordControl) {
    bot.addSignals({ siteId: SITE, sessionId: sid, signals: [CONTROL] }).catch((e) => console.error('addSignals', e))
  }

  const greeting = ok ? 'Xin chào' : 'Sai mật khẩu'
  const safeEmail = email.replace(/[<>&"]/g, '')
  res.status(ok ? 200 : 401).send(`${greeting} ${safeEmail} — req.bot.type = ${req.bot.type}`)
})

// mvp2/04: protectForms() thêm field bd_* vào form. Có giá trị → bot (cả khi gửi bằng form.submit(): không có sự kiện
// submit nên không có beacon `form`, nhưng ô bẫy vẫn đi theo form) → 204 như đã nhận, không xử lý. Nhãn session (form.*)
// ở log onSessionChange.
app.post('/signup', express.urlencoded({ extended: false }), (req, res) => {
  const trapFilled = Object.entries(req.body ?? {}).some(([k, v]) => k.startsWith('bd_') && v)
  if (trapFilled) return res.sendStatus(204)

  const fields = Object.fromEntries(Object.entries(req.body ?? {}).filter(([k]) => !k.startsWith('bd_')))
  console.log('signup', Object.keys(fields).join(' '))
  res.type('text').send(`Đã nhận đăng ký ${fields.email ?? ''}`)
})

app.get('/api/search', (req, res) => {
  const q = String(req.query.q ?? '').toLowerCase()
  const items = ['áo', 'áo khoác', 'quần', 'giày', 'mũ'].filter((x) => x.startsWith(q))
  res.json({ bot: req.bot.type, items })
})

// Webhook giả lập (Stripe…): trong skip → req.bot.type = 'skipped'
app.post('/api/webhook/payment', (req, res) => res.json({ bot: req.bot.type }))

app.get('/api/verdict', async (req, res) => {
  const v = await bot.getVerdict({ siteId: SITE, sessionId: req.query.sid, visitorId: req.query.vid })
  res.json(v && { ...v, reasons: describe(v.reasons) }) // mvp2/08 §4: câu mô tả cho chủ site
})

// mvp2/06 §1: nhãn synthetic (bot-matrix.js) và khai máy QA (/qa.html). Không có LABEL_TOKEN → tắt (404).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TOKEN = process.env.LABEL_TOKEN
const sha = (s) => hash('sha256', String(s))
const internal = (req, res, next) => {
  const authorized = TOKEN && sha(req.get('authorization')) === sha(`Bearer ${TOKEN}`)
  return authorized ? next() : res.sendStatus(404)
}
app.post('/internal/labels', internal, express.json({ limit: 1024 }), async (req, res) => {
  const { sessionId, tool } = req.body ?? {}
  const badTool = tool !== undefined && !(typeof tool == 'string' && /^[\w-]{1,32}$/.test(tool))
  if (!UUID.test(sessionId) || badTool) return res.sendStatus(400)

  // mvp2.1/02 §3: tool = ca của bot-matrix
  await labels.add({ siteId: SITE, sessionId, label: 'bot', source: 'synthetic', tool })
  res.sendStatus(204)
})
app.post('/internal/qa', internal, express.json({ limit: 1024 }), async (req, res) => {
  if (!UUID.test(req.body?.visitorId)) return res.sendStatus(400)
  await qa.add(req.body.visitorId)
  res.sendStatus(204)
})

const CLIENT_DIR = dirname(fileURLToPath(import.meta.resolve('@phanthanhtungg/bot-client/iife')))
app.use('/assets', express.static(CLIENT_DIR))

// mvp2/00 §4 route HTML: đếm trang không có beacon (scraper không chạy JS) → onNoScriptTraffic. Chỉ báo cáo, không chặn.
// cookie: true đặt _bdc — không bật trên route có cache công khai ở CDN.
app.use(bot.middleware({ siteId: SITE, html: { cookie: true } }))

// 30 trang sản phẩm trỏ lẫn nhau để thử wget -r. assetTag: CSS mồi (mvp4/01).
// Giá nạp qua /api/price (T4.7 a): 403 → bot.challenge() → thử lại đúng một lần → thông báo, không lặp
const page = (n, bot) => `<!doctype html><html lang="vi"><head><meta charset="utf-8">
<title>Sản phẩm ${n}</title>${bot.assetTag ?? ''}
<script src="/assets/bot-client.js" data-endpoint="/bd/e" data-site="demo" data-behavior-detail data-trap="/bd/t"
  data-cookie data-challenge="/bd/c" defer></script>
<script>
addEventListener('load', async () => {
  // Tab nền / prerender: bot-client chưa gửi beacon load (chưa có session) → chờ trang hiện rồi mới gọi API
  const shown = () => document.visibilityState == 'visible' && !document.prerendering
  await new Promise((r) => {
    if (shown()) return r()
    document.addEventListener('visibilitychange', () => shown() && r())
    document.addEventListener('prerenderingchange', () => shown() && r())
  })
  const el = document.getElementById('price')
  const get = () => fetch('/api/price?n=${n}', { headers: self.__bd?.headers?.() ?? {} })
  try {
    let r = await get()
    if (r.status === 403 && (await self.__bd?.challenge?.())) r = await get()
    el.textContent = r.ok
      ? (await r.json()).price.toLocaleString('vi-VN') + ' ₫'
      : 'Không tải được giá. Tắt chặn script của trang này rồi tải lại.'
  } catch {
    el.textContent = 'Không tải được giá. Kiểm tra mạng rồi tải lại.'
  }
})
</script></head>
<body><h1>Sản phẩm ${n}</h1><p>Giá: <b id="price">đang tải…</b><noscript> Bật JavaScript để xem giá.</noscript></p>
<p><a href="/">Trang chủ</a></p>
<p>${Array.from({ length: 30 }, (_, i) => `<a href="/p/${i + 1}">${i + 1}</a>`).join(' ')}</p></body></html>`

// T4.7 (b): IP + UA ≥ 20 trang mà chưa tải CSS mồi → trang xác minh chỉ có thẻ CSS mồi, tự tải lại sau 1 giây.
// Trình duyệt (kể cả tắt JS) tải CSS nên lần tải lại qua; client HTTP chỉ nhận trang này.
// Không PoW: người tắt JS cũng phải qua
const verify = (bot) => `<!doctype html><html lang="vi"><head><meta charset="utf-8">
<meta http-equiv="refresh" content="1">
<title>Đang kiểm tra trình duyệt</title>${bot.assetTag}</head><body><p>Đang kiểm tra trình duyệt…</p></body></html>`

app.get('/p/:n', (req, res) => {
  const n = Number(req.params.n)
  if (!(Number.isInteger(n) && n >= 1 && n <= 30)) return res.sendStatus(404)

  if (req.bot.reasons.includes('html.no-assets')) {
    return res.status(403).set('Cache-Control', 'no-store').type('html').send(verify(req.bot))
  }

  res.type('html').send(page(n, req.bot))
})
app.use(express.static(fileURLToPath(new URL('public', import.meta.url))))

const server = app.listen(PORT, () => console.log(`express-demo: http://localhost:${PORT}`))
// mvp2/07 §4: SIGTERM → ngừng nhận kết nối, xử lý hết beacon đang chờ rồi mới thoát. memoryStore không có lô để flush
// (store gom lô: await store.close()).
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.once(sig, async () => {
    server.close()
    await bot.close()
    console.log('express-demo: đã xử lý hết hàng đợi, thoát')
    process.exit(0)
  })
}
