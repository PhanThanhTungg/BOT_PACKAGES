// mvp2/06 §1 — ma trận bot → nhãn `synthetic`, ghi theo sessionId (đọc ngay trong trang), không theo IP.
// Chạy hằng ngày từ NHIỀU mạng (vài region cloud, proxy dân cư, 4G) để nhãn không gắn với một ASN, ví dụ cron:
//   0 3 * * * cd examples/express-demo && BASE=https://demo.example LABEL_TOKEN=… PROXY=http://user:pass@proxy:port node bot-matrix.js
// Không có Chrome → chỉ chạy ca beacon giả. CHROME=/path/to/chrome để chỉ đường dẫn khác.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const BASE = process.env.BASE ?? 'http://localhost:3000'
const TOKEN = process.env.LABEL_TOKEN
const SITE = process.env.SITE ?? 'demo'
const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => existsSync(p))
const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
// Nhiều kích thước cửa sổ: tránh rò nhãn qua kích thước (06 §1)
const SIZES = [[1366, 768], [1920, 1080], [1280, 800], [412, 915]]

if (!TOKEN) { console.error('cần LABEL_TOKEN (cùng giá trị với express-demo)'); process.exit(1) }

async function label(sessionId, bot) {
  const r = await fetch(`${BASE}/internal/labels`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ sessionId }) })
  console.log(r.ok ? 'synthetic' : `lỗi ${r.status}`, bot, sessionId)
}

// Ca 1: beacon giả kiểu curl — đúng schema, UA Chrome, không chạy trình duyệt
async function fakeBeacon() {
  const sid = randomUUID()
  for (const type of ['load', 'leave']) {
    await fetch(`${BASE}/bd/e`, {
      method: 'POST', headers: { 'user-agent': CHROME_UA, 'content-type': 'text/plain' },
      body: JSON.stringify({ v: '1.0.0', siteId: SITE, type, visitorId: sid, sessionId: sid, pageviewId: randomUUID(), path: '/', signals: type === 'load' ? { ua: CHROME_UA } : { trusted: {}, untrusted: {}, visibleMs: 3000 } }),
    })
  }
  await label(sid, 'fake-beacon')
}

// Ca 2: Chrome headless điều khiển qua CDP (như Puppeteer), mỗi lượt một profile mới = một session mới
async function headless([w, h]) {
  const dir = mkdtempSync(join(tmpdir(), 'bd-matrix-'))
  const args = ['--headless=new', '--no-sandbox', '--remote-debugging-port=0', `--user-data-dir=${dir}`, `--window-size=${w},${h}`, '--no-first-run', ...(process.env.PROXY ? [`--proxy-server=${process.env.PROXY}`] : []), 'about:blank']
  const proc = spawn(CHROME, args, { stdio: ['ignore', 'ignore', 'pipe'] })
  try {
    const port = await new Promise((res, rej) => {
      let buf = ''
      proc.stderr.on('data', (d) => { buf += d; const m = /DevTools listening on ws:\/\/[^:]+:(\d+)\//.exec(buf); if (m) res(m[1]) })
      proc.on('exit', () => rej(new Error('chrome thoát: ' + buf)))
    })
    const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page')
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((r) => { ws.onopen = r })
    let id = 0
    const pending = new Map()
    ws.onmessage = (m) => { const d = JSON.parse(m.data); pending.get(d.id)?.(d.result); pending.delete(d.id) }
    const send = (method, params = {}) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })) })
    const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true }))?.result?.value
    let sid
    for (const path of ['/p/1', '/p/2', '/p/3']) {
      await send('Page.navigate', { url: BASE + path })
      for (let i = 0; i < 50 && !(sid = await evaluate('self.__bd?.sessionId')); i++) await sleep(100)
      await sleep(1500) // beacon load chạy lúc rảnh
    }
    ws.close()
    if (sid) await label(sid, `headless ${w}x${h}`)
  } finally {
    proc.kill()
    await sleep(200)
    rmSync(dir, { recursive: true, force: true })
  }
}

await fakeBeacon()
if (CHROME) for (const size of SIZES) await headless(size).catch((e) => console.error('headless', e.message))
else console.log('không tìm thấy Chrome — bỏ ca headless')
