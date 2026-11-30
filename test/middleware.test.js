import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setImmediate as tick } from 'node:timers/promises'
import express from 'express'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'

// mvp2/00 §4 bot.middleware() bước 0–4
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
// Header của fetch() cùng origin từ Chrome thật
const BROWSER = {
  'user-agent': CHROME, 'accept-language': 'vi-VN,vi;q=0.9', 'accept-encoding': 'gzip, deflate, br',
  'sec-ch-ua': '"Chromium";v="130", "Google Chrome";v="130", "Not?A_Brand";v="99"', 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"',
  'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty',
}
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }

function make(o = {}) {
  const store = o.store ?? memoryStore()
  const errors = []
  const bot = createBotServer({ store, lists: false, resolveSite: async () => ({ origins: [] }), onError: (e) => errors.push(e), ...o })
  // Session human: beacon load + leave có tương tác từ đúng trình duyệt đó
  const session = async (headers = BROWSER) => {
    const sid = randomUUID()
    const b = (type, signals) => JSON.stringify({ v: '1.0.0', siteId: 'demo', type, visitorId: sid, sessionId: sid, pageviewId: sid, signals })
    await bot.collect({ body: b('load', {}), headers: { ...headers, 'sec-fetch-mode': 'cors' }, ip: '14.0.0.1' })
    await bot.collect({ body: b('leave', { moves: 30, keys: 5, clicks: 2, scrolls: 3, trustedEvents: 40, untrustedEvents: 0 }), headers, ip: '14.0.0.1' })
    await flush()
    return sid
  }
  // Gọi middleware với req tối thiểu kiểu Express
  const run = async (mw, { headers = BROWSER, ip = '14.0.0.1', method = 'POST', path = '/login' } = {}) => {
    const req = { headers, ip, method, baseUrl: '/api', path, originalUrl: '/api' + path }
    let called = 0
    await mw(req, {}, () => called++)
    assert.equal(called, 1)
    return req.bot
  }
  return { bot, store, session, run, errors }
}

test('skip → type skipped, không xét gì thêm', async () => {
  const { bot, run } = make()
  const mw = bot.middleware({ siteId: 'demo', skip: (req) => req.path.startsWith('/webhook') })
  assert.deepEqual(await run(mw, { path: '/webhook/stripe', headers: { 'user-agent': 'Stripe/1.0 (+https://stripe.com/docs/webhooks)' } }), { type: 'skipped', score: 0, reasons: [], cleared: false })
})

test('python-requests / Puppeteer headless không session → bot', async () => {
  const { bot, run } = make()
  const mw = bot.middleware({ siteId: 'demo' })
  assert.equal((await run(mw, { headers: { 'user-agent': 'python-requests/2.32.3', accept: '*/*' } })).type, 'bot')
  const headless = { ...BROWSER, 'user-agent': CHROME.replace('Chrome/', 'HeadlessChrome/'), 'sec-ch-ua': '"Chromium";v="130", "HeadlessChrome";v="130"' }
  assert.equal((await run(mw, { headers: headless })).type, 'bot')
})

test('trình duyệt không session → unknown + api.no-session; req.bot.cleared = false', async () => {
  const { bot, run } = make()
  const r = await run(bot.middleware({ siteId: 'demo' }))
  assert.equal(r.type, 'unknown')
  assert.ok(r.reasons.includes('api.no-session'))
  assert.equal(r.cleared, false)
})

test('session hợp lệ qua X-Bot-Session hoặc cookie _bds → nhãn session (human)', async () => {
  const { bot, session, run } = make()
  const mw = bot.middleware({ siteId: 'demo' })
  const sid = await session()
  const a = await run(mw, { headers: { ...BROWSER, 'x-bot-session': sid } })
  assert.equal(a.type, 'human')
  assert.ok(!a.reasons.includes('api.no-session'))
  // Form POST (điều hướng): Sec-Fetch navigate / document, session trong cookie
  const form = { ...BROWSER, 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', cookie: `theme=dark; _bds=${sid}; x=1` }
  assert.equal((await run(mw, { headers: form })).type, 'human')
})

test('session từ UA khác → coi như không có, api.session-mismatch', async () => {
  const { bot, session, run } = make()
  const sid = await session()
  const firefox = { ...BROWSER, 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0', 'x-bot-session': sid }
  delete firefox['sec-ch-ua']; delete firefox['sec-ch-ua-mobile']; delete firefox['sec-ch-ua-platform']
  const r = await run(bot.middleware({ siteId: 'demo' }), { headers: firefox })
  assert.equal(r.type, 'unknown')
  assert.ok(r.reasons.includes('api.session-mismatch'))
})

test('tín hiệu của request chỉ nằm trong req.bot, không ghi vào session; gộp với tín hiệu session', async () => {
  const { bot, store, session, run } = make()
  const sid = await session()
  const before = structuredClone((await store.getSession('demo', sid)).signals)
  const noLang = { ...BROWSER, 'x-bot-session': sid }
  delete noLang['accept-language']
  const r = await run(bot.middleware({ siteId: 'demo' }), { headers: noLang })
  assert.ok(r.reasons.includes('header.no-accept-language'))
  assert.deepEqual((await store.getSession('demo', sid)).signals, before)
})

test('autocomplete 40 req/phút không dính api.burst-*; > 120 → api.burst-session (trực tiếp)', async () => {
  const { bot, session, run } = make()
  const mw = bot.middleware({ siteId: 'demo' })
  const sid = await session()
  const h = { ...BROWSER, 'x-bot-session': sid }
  let r
  for (let i = 0; i < 40; i++) r = await run(mw, { headers: h, method: 'GET', path: '/search' })
  assert.ok(!r.reasons.some((x) => x.startsWith('api.burst')))
  for (let i = 0; i < 81; i++) r = await run(mw, { headers: h, method: 'GET', path: '/search' })
  assert.ok(r.reasons.includes('api.burst-session'))
  // route khác đếm riêng
  assert.ok(!(await run(mw, { headers: h, path: '/cart' })).reasons.includes('api.burst-session'))
})

test('apiRateLimit theo route: login 3 / phút / session, IP 5; null = không đếm', async () => {
  const { bot, session, run } = make()
  const mw = bot.middleware({ siteId: 'demo', apiRateLimit: (req) => (req.path === '/login' ? { session: 3, ip: 5 } : req.path === '/poll' ? null : undefined) })
  const sid = await session()
  const h = { ...BROWSER, 'x-bot-session': sid }
  let r
  for (let i = 0; i < 4; i++) r = await run(mw, { headers: h })
  assert.ok(r.reasons.includes('api.burst-session'))
  for (let i = 0; i < 2; i++) r = await run(mw)
  assert.ok(r.reasons.includes('api.burst-ip')) // 6 lượt từ cùng IP
  for (let i = 0; i < 200; i++) r = await run(mw, { headers: h, path: '/poll' })
  assert.ok(!r.reasons.some((x) => x.startsWith('api.burst')))
})

// Khoá bộ đếm chứa route: path 8 KB ngẫu nhiên mỗi request không được giữ hàng trăm MB RAM
test('route dài chỉ lấy 256 ký tự đầu làm khoá bộ đếm: hai path chỉ khác phần sau vẫn chung hạn mức', async () => {
  const { bot, session, run } = make()
  const mw = bot.middleware({ siteId: 'demo', apiRateLimit: { session: 1, ip: 100 } })
  const h = { ...BROWSER, 'x-bot-session': await session() }
  const long = '/x' + 'a'.repeat(300)
  await run(mw, { headers: h, path: long + '1' })
  assert.ok((await run(mw, { headers: h, path: long + '2' })).reasons.includes('api.burst-session'))
})

test('store lỗi → req.bot vẫn có giá trị (unknown), onError', async () => {
  const store = { ...memoryStore(), getSession: async () => { throw new Error('db down') } }
  const { bot, run, errors } = make({ store })
  const r = await run(bot.middleware({ siteId: 'demo' }), { headers: { ...BROWSER, 'x-bot-session': randomUUID() } })
  assert.equal(r.type, 'unknown')
  assert.ok(errors.some((e) => /db down/.test(e.message)))
})

test('mount Express: req.ip, cookie, đường dẫn thật', async (t) => {
  const { bot, session } = make()
  const sid = await session()
  const app = express()
  app.use('/api', bot.middleware({ siteId: 'demo' }))
  app.post('/api/login', (req, res) => res.json(req.bot))
  const server = app.listen(0)
  t.after(() => server.close())
  await new Promise((r) => server.once('listening', r))
  const url = `http://127.0.0.1:${server.address().port}/api/login`
  const res = await fetch(url, { method: 'POST', headers: { ...BROWSER, cookie: `_bds=${sid}` } })
  assert.equal((await res.json()).type, 'human') // IP khác nhưng không có GeoIP → chỉ xét UA
})
