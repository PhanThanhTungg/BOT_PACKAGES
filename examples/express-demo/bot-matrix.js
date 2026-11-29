// mvp2/06 §1 — ma trận bot → nhãn `synthetic`, ghi theo sessionId (đọc ngay trong trang), không theo IP.
// Chạy hằng ngày từ NHIỀU mạng (vài region cloud, proxy dân cư, 4G) để nhãn không gắn với một ASN, ví dụ cron:
//   0 3 * * * cd examples/express-demo && BASE=https://demo.example LABEL_TOKEN=… PROXY=http://user:pass@proxy:port node bot-matrix.js
// Không có Chrome → chỉ chạy ca beacon giả. CHROME=/path/to/chrome để chỉ đường dẫn khác.
// HEADED=1: Playwright / patchright chạy có giao diện — ca có script của mvp2.1/00 §6 chạy trên máy có GPU,
// không headless.
// mvp2.1/02 §3: mỗi nhãn kèm `tool` (tên ca) → weekly-stats.js in tỷ lệ tín hiệu client theo tool,
// cảnh báo khi client.cdp chết.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const BASE = process.env.BASE ?? 'http://localhost:3000'
const TOKEN = process.env.LABEL_TOKEN
const SITE = process.env.SITE ?? 'demo'
const CHROME = process.env.CHROME
  ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => existsSync(p))
const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
// Nhiều kích thước cửa sổ: tránh rò nhãn qua kích thước (06 §1)
const SIZES = [[1366, 768], [1920, 1080], [1280, 800], [412, 915]]

if (!TOKEN) {
  console.error('cần LABEL_TOKEN (cùng giá trị với express-demo)')
  process.exit(1)
}

async function label(sessionId, tool, note = '') {
  const r = await fetch(`${BASE}/internal/labels`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ sessionId, tool }),
  })
  console.log(r.ok ? 'synthetic' : `lỗi ${r.status}`, tool, note, sessionId)
}

// Ca 1: beacon giả kiểu curl — đúng schema, UA Chrome, không chạy trình duyệt
async function fakeBeacon() {
  const sid = randomUUID()
  for (const type of ['load', 'leave']) {
    const signals = type === 'load' ? { ua: CHROME_UA } : { trusted: {}, untrusted: {}, visibleMs: 3000 }
    await fetch(`${BASE}/bd/e`, {
      method: 'POST',
      headers: { 'user-agent': CHROME_UA, 'content-type': 'text/plain' },
      body: JSON.stringify({
        v: '1.0.0',
        siteId: SITE,
        type,
        visitorId: sid,
        sessionId: sid,
        pageviewId: randomUUID(),
        path: '/',
        signals,
      }),
    })
  }
  await label(sid, 'fake-beacon')
}

// Ca 2 (raw-cdp): Chrome headless điều khiển qua CDP tự viết, mỗi lượt một profile mới = một session mới
async function headless([w, h]) {
  const dir = mkdtempSync(join(tmpdir(), 'bd-matrix-'))
  const args = [
    '--headless=new',
    '--no-sandbox',
    '--remote-debugging-port=0',
    `--user-data-dir=${dir}`,
    `--window-size=${w},${h}`,
    '--no-first-run',
    ...(process.env.PROXY ? [`--proxy-server=${process.env.PROXY}`] : []),
    'about:blank',
  ]
  const proc = spawn(CHROME, args, { stdio: ['ignore', 'ignore', 'pipe'] })
  try {
    const port = await new Promise((res, rej) => {
      let buf = ''
      proc.stderr.on('data', (d) => {
        buf += d
        const m = /DevTools listening on ws:\/\/[^:]+:(\d+)\//.exec(buf)
        if (m) res(m[1])
      })
      proc.on('exit', () => rej(new Error('chrome thoát: ' + buf)))
    })

    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
    const target = list.find((t) => t.type === 'page')
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((r) => {
      ws.onopen = r
    })

    let id = 0
    const pending = new Map()
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data)
      pending.get(d.id)?.(d.result)
      pending.delete(d.id)
    }
    const send = (method, params = {}) => new Promise((r) => {
      pending.set(++id, r)
      ws.send(JSON.stringify({ id, method, params }))
    })
    const evaluate = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true })
      return r?.result?.value
    }

    let sid
    for (const path of ['/p/1', '/p/2', '/p/3']) {
      await send('Page.navigate', { url: BASE + path })
      for (let i = 0; i < 50 && !(sid = await evaluate('self.__bd?.sessionId')); i++) await sleep(100)
      await sleep(1500) // beacon load chạy lúc rảnh
    }

    ws.close()
    if (sid) await label(sid, 'raw-cdp', `${w}x${h}`)
  } finally {
    proc.kill()
    await sleep(200)
    rmSync(dir, { recursive: true, force: true })
  }
}

// Ca 3: thư viện thật, cấu hình mặc định (mvp2.1/02 §3). Gói -core: không tự tải trình duyệt, dùng CHROME của máy.
const PX = process.env.PROXY ? new URL(process.env.PROXY) : null
const auth = PX?.username
  ? { username: decodeURIComponent(PX.username), password: decodeURIComponent(PX.password) }
  : null
// ctx: tuỳ chọn newContext (userAgent…); init: script chạy trước mọi script của trang
const playwright = (mod, ctx = {}, init) => async () => {
  const { chromium } = await import(mod)
  const b = await chromium.launch({
    executablePath: CHROME,
    headless: !process.env.HEADED,
    ...(PX && { proxy: { server: `${PX.protocol}//${PX.host}`, ...auth } }),
  })
  const c = await b.newContext(ctx)
  if (init) await c.addInitScript(init)
  return { page: await c.newPage(), close: () => b.close() }
}
const LIBS = {
  'puppeteer-default': async () => {
    const puppeteer = (await import('puppeteer-core')).default
    const b = await puppeteer.launch({
      executablePath: CHROME,
      args: PX ? [`--proxy-server=${PX.protocol}//${PX.host}`] : [],
    })
    const page = await b.newPage()
    if (auth) await page.authenticate(auth)
    return { page, close: () => b.close() }
  },
  'playwright-default': playwright('playwright-core'),
  patchright: playwright('patchright-core'),
}

async function library(tool, launch) {
  const { page, close } = await launch()
  try {
    let sid
    for (const path of ['/p/1', '/p/2', '/p/3']) {
      await page.goto(BASE + path)
      sid = await page.waitForFunction('self.__bd?.sessionId', { timeout: 5000 }).then((h) => h.jsonValue())
      await sleep(1500) // beacon load chạy lúc rảnh
    }
    await label(sid, tool)
  } finally {
    await close()
  }
}

// Ca 4 (mvp2.1/03 §1): page.click() ô email → ô mật khẩu → nút gửi trên login.html (protectForms('#login')) →
// beacon form mang ck / tp / tr; kỳ vọng behavior.click-teleport trong reasons
async function loginClick(tool, launch) {
  const { page, close } = await launch()
  try {
    await page.goto(BASE + '/login.html')
    const sid = await page.waitForFunction('self.__bd?.sessionId', { timeout: 5000 }).then((h) => h.jsonValue())
    await sleep(1500) // protectForms() cài bẫy lúc rảnh
    await page.click('[name=email]')
    await page.keyboard.type('bot@example.com')
    await page.click('[name=password]')
    await page.keyboard.type('demo')
    await page.click('button')
    await sleep(1500)
    await label(sid, tool + '-login-click')
    return sid
  } finally {
    await close()
  }
}

// mvp2.1/00 §6 — ca có script kiểm tín hiệu mới. patchright (Puppeteer / Playwright mặc định đã dính client.webdriver
// từ MVP1, ra bot dù tín hiệu mới hỏng). Kỳ vọng: ít nhất suspicious VÀ có id trong reasons. Chạy trên máy có GPU, mạng dân cư,
// không chạy trên cloud (ip.datacenter + client.headless-renderer đã đủ suspicious). express-demo phải chạy với trọng số
// thật (không WEIGHTS=0).
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
// Ca anti-detect tự dựng (00 §5 T21.0: không có công cụ thật đổi fingerprint trong cùng tab): hc 2 → 4 → 8 qua mỗi lần
// tải trang
const SHIFT_HC = () => {
  try {
    const n = Number(sessionStorage._bdm_hc || 1) * 2
    sessionStorage._bdm_hc = n
    Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => n, configurable: true })
  } catch {} // about:blank: không có sessionStorage
}
const patch = (ctx, init) => playwright('patchright-core', ctx, init)
const sidOf = (page) => page.waitForFunction('self.__bd?.sessionId', { timeout: 5000 }).then((h) => h.jsonValue())
const open = async (page, path) => {
  await page.goto(BASE + path)
  const sid = await sidOf(page)
  await sleep(1500) // beacon load chạy lúc rảnh
  return sid
}
const SCRIPTED = {
  // 5 nút cách nhau > 300 px; rời trang → pagehide → beacon leave mang ck / tp / tr
  'patchright-5-clicks': [patch(), 'behavior.click-teleport', async (page) => {
    const sid = await open(page, '/buttons.html')
    for (const i of [1, 2, 3, 4, 5]) await page.click('#b' + i)
    await open(page, '/p/1')
    return sid
  }],
  // 3 nút qua 3 trang (tải lại cả trang), mỗi nút cách chỗ click ở trang trước > 300 px → run nối qua sessionStorage → tr
  'patchright-3-pages': [patch(), 'behavior.click-teleport', async (page) => {
    let sid
    for (const i of [1, 4, 2]) {
      sid = await open(page, '/buttons.html')
      await page.click('#b' + i)
    }
    await open(page, '/p/1')
    return sid
  }],
  // Chỉ đổi UA (như setUserAgent của stealth), không hasTouch → maxTouchPoints = 0
  'patchright-iphone-ua': [patch({ userAgent: IPHONE_UA }), 'client.touch-mismatch', async (page) => {
    const sid = await open(page, '/p/1')
    await open(page, '/p/2')
    return sid
  }],
  'patchright-state-changed': [patch({}, SHIFT_HC), 'client.state-changed', async (page) => {
    const sid = await open(page, '/p/1')
    for (const p of ['/p/2', '/p/3']) await open(page, p)
    return sid
  }],
}

// mvp2.1/00 §6 — ca hồi quy (chỉ ghi lại, không kỳ vọng id mới): patchright điền form login bằng fill().
// Kỳ vọng ≥ suspicious khi cron chạy trên cloud (ip.datacenter + client.headless-renderer); trên mạng dân cư chỉ ghi kết quả.
async function patchrightFill() {
  const { page, close } = await patch()()
  try {
    const sid = await open(page, '/login.html')
    await page.fill('[name=email]', 'bot@example.com')
    await page.fill('[name=password]', 'demo')
    await page.click('button')
    await sleep(1500)
    await label(sid, 'patchright-fill')
    await sleep(1500)
    const v = await fetch(`${BASE}/api/verdict?sid=${sid}`).then((r) => r.json()).catch(() => null)
    console.log('GHI   patchright-fill →', v?.type ?? 'không có session', v?.reasons?.map((r) => r.id).join(' ') ?? '')
  } finally {
    await close()
  }
}

/** In ĐẠT / TRƯỢT: type ≥ suspicious và có `id` trong reasons (00 §6). */
async function expectId(tool, sid, id) {
  await sleep(1500) // beacon leave / form qua hàng đợi của server
  const v = await fetch(`${BASE}/api/verdict?sid=${sid}`).then((r) => r.json()).catch(() => null)
  const ids = v?.reasons?.map((r) => r.id) ?? []
  const ok = ['suspicious', 'bot'].includes(v?.type) && ids.includes(id)
  console.log(ok ? 'ĐẠT ' : 'TRƯỢT', tool, `kỳ vọng ${id}`, '→', v?.type ?? 'không có session', ids.join(' '))
}

async function scripted(tool, [launch, id, run]) {
  const { page, close } = await launch()
  try {
    const sid = await run(page)
    await label(sid, tool)
    await expectId(tool, sid, id)
  } finally {
    await close()
  }
}

await fakeBeacon()
if (CHROME) {
  for (const size of SIZES) await headless(size).catch((e) => console.error('raw-cdp', e.message))
  for (const [tool, launch] of Object.entries(LIBS)) {
    await library(tool, launch).catch((e) => console.error(tool, e.message))
  }
  for (const [tool, launch] of Object.entries(LIBS)) {
    const sid = await loginClick(tool, launch).catch((e) => console.error(tool + '-login-click', e.message))
    // Form login gọn (các ô cách nhau 50–150 px): chỉ patchright là ca kiểm tín hiệu mới (00 §6)
    if (sid && tool === 'patchright') await expectId('patchright-login-click', sid, 'behavior.click-teleport')
  }
  for (const [tool, c] of Object.entries(SCRIPTED)) {
    await scripted(tool, c).catch((e) => console.error(tool, e.message))
  }
  await patchrightFill().catch((e) => console.error('patchright-fill', e.message))
} else {
  console.log('không tìm thấy Chrome — bỏ các ca trình duyệt')
}
