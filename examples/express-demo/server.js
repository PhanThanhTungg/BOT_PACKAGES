import express from 'express'
import { randomBytes } from 'node:crypto'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createBotServer, memoryStore } from '@tung/bot-server'
import { expressHandlers } from '@tung/bot-server/express'

const PORT = Number(process.env.PORT ?? 3000)
const SITE = 'demo'
const ORIGINS = (process.env.ORIGINS ?? `http://localhost:${PORT}`).split(',')

const bot = createBotServer({
  store: memoryStore(),
  resolveSite: async (siteId) => (siteId === SITE ? { origins: ORIGINS } : null),
  onSessionChange: (s, prev) => console.log('session', s.sessionId, prev, '→', s.type),
  onTrapHit: (hit) => console.log('trap', hit),
  onAuthAttack: (a) => console.log('auth attack', a),
  onError: (err) => console.error('bot', err),
  // mvp2/03: nhiều instance phải dùng chung khoá; mảng để xoay khoá (phần tử đầu ký)
  clearanceSecret: process.env.CLEARANCE_SECRET ?? randomBytes(32).toString('hex'),
  // Đo thời gian giải trên máy thật trước khi chốt độ khó: POW_HUMAN=500000 npm run demo
  ...(process.env.POW_HUMAN && { challengeDifficulty: { human: Number(process.env.POW_HUMAN) } }),
})
const h = expressHandlers(bot)

const app = express()
app.post('/bd/e', h.collect)
app.options('/bd/e', h.collect)
app.get('/bd/t/:siteId/:token', h.trap)
app.get('/bd/c', h.challenge)
app.post('/bd/c', h.challenge)

// mvp2/00 §4: middleware chỉ gắn nhãn req.bot. Chỉ mount lên route do trình duyệt gọi; webhook / app mobile → skip.
// Body parse trước middleware để authKey đọc được email (auth.key-targeted)
app.use('/api', express.urlencoded({ extended: false }), bot.middleware({
  siteId: SITE,
  authKey: (req) => (req.path === '/login' ? req.body?.email : undefined),
  skip: (req) => req.path.startsWith('/webhook/'),
  // Siết login (10 lượt / phút / session); autocomplete để mặc định 120 / 600
  apiRateLimit: (req) => (req.path === '/login' ? { session: 10, ip: 100 } : undefined),
}))
// Gợi ý bảng 00 §4: bot → 403; unknown / suspicious chưa cleared → 401 { challenge: true }; còn lại cho qua.
// Route / tài khoản đang bị dò (mvp2/05) → đòi cleared cả với human.
const guard = (req, res, next) => {
  const { type, cleared, reasons } = req.bot
  console.log('api', req.method, req.originalUrl, type, reasons.join(' '))
  if (type === 'bot') return res.status(403).json({ error: 'forbidden' })
  const targeted = reasons.includes('auth.key-targeted') || reasons.includes('auth.route-attack')
  if ((targeted || type === 'unknown' || type === 'suspicious') && !cleared) return res.status(401).json({ challenge: true })
  next()
}
// Mật khẩu đúng của demo: "demo". Báo kết quả để đếm dò mật khẩu (auth.multi-key-*, auth.route-attack)
app.post('/api/login', guard, (req, res) => {
  const email = String(req.body?.email ?? '')
  const ok = req.body?.password === 'demo'
  bot.reportOutcome(req, { ok, key: email })
  res.status(ok ? 200 : 401).send(`${ok ? 'Xin chào' : 'Sai mật khẩu'} ${email.replace(/[<>&"]/g, '')} — req.bot.type = ${req.bot.type}`)
})
app.get('/api/search', (req, res) => {
  const q = String(req.query.q ?? '').toLowerCase()
  res.json({ bot: req.bot.type, items: ['áo', 'áo khoác', 'quần', 'giày', 'mũ'].filter((x) => x.startsWith(q)) })
})
// Webhook giả lập (Stripe…): trong skip → req.bot.type = 'skipped'
app.post('/api/webhook/payment', (req, res) => res.json({ bot: req.bot.type }))
app.get('/api/verdict', async (req, res) => {
  res.json(await bot.getVerdict({ siteId: SITE, sessionId: req.query.sid, visitorId: req.query.vid }))
})
app.use('/assets', express.static(dirname(fileURLToPath(import.meta.resolve('@tung/bot-client/iife')))))
app.use(express.static(fileURLToPath(new URL('public', import.meta.url))))

app.listen(PORT, () => console.log(`express-demo: http://localhost:${PORT}`))
