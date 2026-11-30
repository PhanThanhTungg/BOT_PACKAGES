import test from 'node:test'
import assert from 'node:assert/strict'
import { score } from '../packages/bot-server/src/scoring.js'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'

// mvp2/08 §5 — mọi ví dụ thành test; §2 test bắt buộc (môi trường + 1 trực tiếp 30 → tối đa suspicious)
const v = (ids, opts) => score({ signals: Object.fromEntries(ids.map((i) => [i, 1])) }, opts)
const HDR3 = ['header.no-accept-language', 'header.no-sec-fetch', 'header.no-client-hints']
// middleware(): không có session hợp lệ mà không thành bot → unknown (00 §4 bước 4)
const noSession = (ids) => { const r = v(ids); return { score: r.score, type: r.type === 'bot' ? 'bot' : 'unknown' } }

test('08 §5: ví dụ trên session (beacon)', () => {
  const rows = [
    ['Người thật dùng NordVPN server nước khác', ['ip.datacenter', 'client.tz-mismatch'], 60, 'suspicious'],
    ['Người thật dùng Tor Browser', ['ip.tor'], 40, 'suspicious'],
    ['Người đi du lịch, máy để giờ nhà', ['client.tz-mismatch'], 20, 'human'],
    ['Puppeteer headless trên AWS', ['client.webdriver', 'client.headless-renderer', 'ip.datacenter', 'client.tz-utc'], 100, 'bot'],
    ['patchright trên AWS, chỉ xem trang', ['ip.datacenter', 'client.tz-utc'], 60, 'suspicious'],
    ['Bot điền mọi ô của form liên hệ', ['form.honeypot'], 100, 'bot'],
    ['curl gửi beacon đúng schema, UA Chrome', HDR3, 70, 'bot'], // no-sec-fetch + no-client-hints cùng họ hdr
    ['Nhân viên dùng VDI trên Azure', ['ip.datacenter', 'client.headless-renderer'], 80, 'suspicious'],
  ]
  for (const [name, ids, sc, type] of rows) {
    const r = v(ids)
    assert.deepEqual([r.score, r.type], [sc, type], name)
  }
})

test('08 §5: ví dụ middleware() — tính điểm', () => {
  const rows = [
    ['python-requests gọi /api/login, UA Chrome, không session', [...HDR3, 'api.no-session'], false, 70, 'bot'],
    ['curl_cffi giả đủ header Chrome, không session', ['api.no-session'], false, 0, 'unknown'],
    ['một session gọi /api/login 50 lần / phút', ['api.burst-session'], true, 40, 'suspicious'],
    ['IP văn phòng gọi một route 700 lần / phút, session human', ['api.burst-ip'], true, 40, 'suspicious'],
    ['một session thử 10 tài khoản ở /api/login', ['auth.multi-key-session'], true, 70, 'bot'],
    ['bot xoay IP dân cư, mỗi IP 1 request, không session', ['api.no-session', 'auth.route-attack'], false, 0, 'unknown'],
  ]
  for (const [name, ids, hasSession, sc, type] of rows) {
    const r = hasSession ? v(ids) : noSession(ids)
    assert.deepEqual([r.score, r.type], [sc, type], name)
  }
})

test('08 §5: ví dụ middleware() không session — chạy middleware thật', async () => {
  const bot = createBotServer({ store: memoryStore(), lists: false, resolveSite: async () => ({ origins: [] }) })
  const mw = bot.middleware({ siteId: 'demo' })
  const run = async (headers) => {
    const req = { headers, ip: '14.0.0.9', method: 'POST', baseUrl: '/api', path: '/login', originalUrl: '/api/login' }
    await mw(req, {}, () => {})
    return req.bot
  }
  const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
  // python-requests với UA Chrome: header mặc định của requests
  const py = await run({ 'user-agent': CHROME, 'accept-encoding': 'gzip, deflate', accept: '*/*', connection: 'keep-alive' })
  assert.deepEqual([py.type, py.score], ['bot', 70])
  assert.deepEqual([...py.reasons].sort(), [...HDR3, 'api.no-session'].sort())
  // curl_cffi impersonate="chrome": đủ header của Chrome
  const cffi = await run({
    'user-agent': CHROME, accept: '*/*', 'accept-language': 'en-US,en;q=0.9', 'accept-encoding': 'gzip, deflate, br, zstd',
    'sec-ch-ua': '"Chromium";v="130", "Google Chrome";v="130", "Not?A_Brand";v="99"', 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"',
    'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty', priority: 'u=1, i',
  })
  assert.deepEqual([cffi.type, cffi.score, cffi.reasons], ['unknown', 0, ['api.no-session']])
})

test('08 §2 bắt buộc: chỉ tín hiệu môi trường (ip.*, tz-*, …) + một tín hiệu trực tiếp 30 → tối đa suspicious', () => {
  const ENV = ['ip.datacenter', 'ip.tor', 'ip.asn-hopping', 'client.tz-mismatch', 'client.tz-utc', 'client.headless-renderer', 'client.cdp', 'api.burst-ip', 'auth.multi-key-ip', 'form.fast-submit', 'honeypot.ip-ua', 'rate.ip-flood', 'rate.sessions-per-ip']
  const DIRECT30 = ['header.no-accept-language', 'header.no-accept-encoding', null]
  for (let mask = 1; mask < 1 << ENV.length; mask++) {
    const env = ENV.filter((_, i) => mask & (1 << i))
    for (const d of DIRECT30) {
      const ids = d ? [...env, d] : env
      assert.notEqual(v(ids).type, 'bot', ids.join(' '))
    }
  }
  // Bộ đếm theo IP do bên dùng tự nạp khai là môi trường → cũng không mở khoá bot
  const extraSignals = { 'shop.ip-orders': { weight: 80, group: 'env' } }
  assert.equal(v(['shop.ip-orders', 'ip.datacenter', 'header.no-accept-language'], { extraSignals }).type, 'suspicious')
})

test('08 §2: họ tz chỉ tính một; có ip.tor thì không xét tz', () => {
  assert.equal(v(['client.tz-utc', 'client.tz-mismatch']).score, 20)
  assert.equal(v(['ip.tor', 'client.tz-utc']).score, 40)
  assert.equal(v(['ip.tor', 'client.tz-mismatch', 'ip.datacenter']).score, 80)
})

test('08 §1: TABLE khớp trọng số và nhóm của mọi tín hiệu MVP2', () => {
  const D = 'direct', E = 'env'
  const rows = [
    ['ip.datacenter', 40, E], ['ip.tor', 40, E], ['ip.asn-hopping', 40, E], ['client.tz-mismatch', 20, E], ['client.tz-utc', 20, E],
    ['form.honeypot', 100, D], ['form.fast-submit', 40, E], ['form.untrusted-fill', 50, D],
    ['api.burst-session', 40, D], ['api.burst-ip', 40, E], ['api.no-session', 0], ['api.session-mismatch', 0],
    ['auth.multi-key-session', 70, D], ['auth.multi-key-ip', 40, E], ['auth.key-targeted', 0], ['auth.route-attack', 0],
    ['challenge.passed', 0], ['challenge.invalid', 0], ['html.no-beacon', 0], ['html.no-cookie', 0],
  ]
  for (const [id, w, group] of rows) {
    assert.equal(v([id]).score, w, id)
    // Nhóm: đẩy trọng số lên 100 — tín hiệu trực tiếp một mình thành bot, môi trường thì không
    if (group) assert.equal(v([id], { weights: { [id]: 100 } }).type, group === D ? 'bot' : 'suspicious', id)
  }
})

test('00 §8 người thật: extension đổi UA / dev mở DevTools trên VPN → tối đa suspicious', () => {
  // Extension đổi UA: mọi tín hiệu lệch UA cùng họ `ua` → chỉ tính một (60, trực tiếp nhưng < 70 và một họ)
  const ua = ['client.ua-mismatch', 'client.platform-mismatch', 'client.uach-mismatch', 'client.worker-ua-mismatch', 'header.ch-mismatch', 'header.ch-on-non-chromium']
  assert.deepEqual([v(ua).score, v(ua).type], [60, 'suspicious'])
  // DevTools (CDP) trên VPN nước khác: toàn tín hiệu môi trường
  const dev = ['client.cdp', 'ip.datacenter', 'client.tz-mismatch']
  assert.deepEqual([v(dev).score, v(dev).type], [100, 'suspicious'])
})
