import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setImmediate as tick } from 'node:timers/promises'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'

// mvp2/00 §4 "middleware() trên route HTML" — T2.19 + T2.23
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
// Điều hướng trang của Chrome thật
const NAV = {
  'user-agent': CHROME, accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'accept-language': 'vi-VN,vi;q=0.9', 'accept-encoding': 'gzip, deflate, br',
  'sec-ch-ua': '"Chromium";v="130", "Google Chrome";v="130", "Not?A_Brand";v="99"', 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"',
  'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-user': '?1',
}
// wget -r: Accept */*, không Sec-Fetch
const WGET = { 'user-agent': 'Wget/1.21.4', accept: '*/*', 'accept-encoding': 'identity' }
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }

function make(o = {}) {
  const store = memoryStore()
  const hits = []
  const bot = createBotServer({ store, lists: false, resolveSite: async () => ({ origins: [] }), onNoScriptTraffic: (h) => hits.push(h), ...o })
  // res tối thiểu kiểu Node: getHeader / setHeader
  const run = async (mw, { headers = NAV, ip = '14.0.0.1', method = 'GET', path = '/p/1' } = {}) => {
    const h = {}
    const res = { getHeader: (k) => h[k.toLowerCase()], setHeader: (k, v) => { h[k.toLowerCase()] = v } }
    const req = { headers, ip, method, baseUrl: '', path, originalUrl: path }
    let called = 0
    await mw(req, res, () => called++)
    assert.equal(called, 1) // không bao giờ chặn
    return { bot: req.bot, setCookie: [h['set-cookie'] ?? []].flat() }
  }
  const beacon = async (headers, ip = '14.0.0.1') => {
    const sid = randomUUID()
    await bot.collect({ body: JSON.stringify({ v: '1.0.0', siteId: 'demo', type: 'load', visitorId: sid, sessionId: sid, pageviewId: sid, signals: {} }), headers: { ...headers, 'sec-fetch-mode': 'cors' }, ip })
    await flush()
    return sid
  }
  return { bot, run, beacon, hits, store }
}

test('wget -r 30 trang → onNoScriptTraffic 1 lần lúc trang thứ 20, html.no-beacon, không chặn', async () => {
  const { bot, run, hits } = make()
  const mw = bot.middleware({ siteId: 'demo', html: true })
  const reasons = []
  for (let i = 1; i <= 30; i++) reasons.push((await run(mw, { headers: WGET, path: `/p/${i}` })).bot.reasons)
  assert.deepEqual(hits, [{ siteId: 'demo', ip: '14.0.0.1', ua: 'Wget/1.21.4', pages: 20, noAssets: true, noBeacon: true }])
  assert.ok(!reasons[18].includes('html.no-beacon'))
  assert.ok(reasons[19].includes('html.no-beacon') && reasons[29].includes('html.no-beacon'))
  assert.ok(reasons[19].includes('html.no-assets'))
})

test('trình duyệt thật (có beacon load cùng IP + UA) 30 trang → không gọi', async () => {
  const { bot, run, beacon, hits } = make()
  const mw = bot.middleware({ siteId: 'demo', html: true })
  const first = await run(mw)
  // URL riêng mỗi lần render: service worker / cache trình duyệt không trả lại được CSS mồi → request luôn tới server
  assert.match(first.bot.assetTag, /^<link rel="stylesheet" href="\/_s\/site\.css\?r=[\w-]{8}">$/)
  assert.notEqual((await run(mw)).bot.assetTag, first.bot.assetTag)
  await bot.assetHit({ ip: '14.0.0.1', ua: CHROME })
  await beacon(NAV)
  for (let i = 2; i <= 30; i++) await run(mw, { path: `/p/${i}` })
  assert.equal(hits.length, 0)
})

test('request có _bds hợp lệ không tính vào html.no-beacon, vẫn tính html.no-assets; không ghi gì vào session', async () => {
  const { bot, run, beacon, hits, store } = make()
  const sid = await beacon(NAV, '14.9.9.9') // beacon từ IP khác → bộ đếm beacon của 14.0.0.1 vẫn = 0
  const before = await store.getSession('demo', sid)
  const mw = bot.middleware({ siteId: 'demo', html: true })
  let r
  for (let i = 1; i <= 25; i++) r = await run(mw, { headers: { ...NAV, cookie: `_bds=${sid}` } })
  assert.ok(r.bot.reasons.includes('html.no-assets') && !r.bot.reasons.includes('html.no-beacon'))
  assert.deepEqual(hits.map((h) => [h.noAssets, h.noBeacon]), [[true, false]])
  assert.deepEqual(await store.getSession('demo', sid), before)
})

test('chỉ xét GET trả HTML: POST, ảnh, fetch() bỏ qua (type skipped, không đếm)', async () => {
  const { bot, run, hits } = make()
  const mw = bot.middleware({ siteId: 'demo', html: true })
  const fetchJson = { ...NAV, accept: '*/*', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' }
  for (let i = 0; i < 30; i++) {
    assert.equal((await run(mw, { method: 'POST', headers: WGET })).bot.type, 'skipped')
    assert.equal((await run(mw, { headers: { ...WGET, accept: 'image/avif,image/webp,*/*' } })).bot.type, 'skipped')
    assert.equal((await run(mw, { headers: fetchJson })).bot.type, 'skipped')
  }
  assert.equal(hits.length, 0)
})

test('tối đa 1 lần / IP + UA / 10 phút; UA khác đếm riêng', async () => {
  const { bot, run, hits } = make()
  const mw = bot.middleware({ siteId: 'demo', html: true })
  for (let i = 0; i < 50; i++) await run(mw, { headers: WGET })
  for (let i = 0; i < 20; i++) await run(mw, { headers: { ...WGET, 'user-agent': 'curl/8.5.0' } })
  assert.deepEqual(hits.map((h) => h.ua), ['Wget/1.21.4', 'curl/8.5.0'])
})

test('html: { cookie: true } — thư viện HTTP không giữ cookie → noCookie: true + html.no-cookie', async () => {
  const { bot, run, hits } = make()
  const mw = bot.middleware({ siteId: 'demo', html: { cookie: true } })
  let r
  for (let i = 0; i < 30; i++) r = await run(mw, { headers: WGET })
  assert.match(r.setCookie[0], /^_bdc=[\w-]{8,};/)
  assert.match(r.setCookie[0], /HttpOnly/)
  assert.match(r.setCookie[0], /SameSite=Lax/)
  assert.match(r.setCookie[0], /Path=\//)
  assert.equal(hits.length, 1)
  assert.equal(hits[0].noCookie, true)
  assert.ok(r.bot.reasons.includes('html.no-beacon') && r.bot.reasons.includes('html.no-cookie'))
  assert.equal(r.bot.score >= 0, true)
})

test('html: { cookie: true } — trình duyệt tắt JS (giữ cookie) → noCookie: false, không html.no-cookie', async () => {
  const { bot, run, hits } = make()
  const mw = bot.middleware({ siteId: 'demo', html: { cookie: true } })
  const first = await run(mw)
  await bot.assetHit({ ip: '14.0.0.1', ua: CHROME }) // tắt JS vẫn tải stylesheet
  const cookie = first.setCookie[0].split(';')[0]
  let r
  for (let i = 2; i <= 30; i++) r = await run(mw, { headers: { ...NAV, cookie }, path: `/p/${i}` })
  assert.equal(r.setCookie.length, 0) // đã có _bdc → không đặt lại
  assert.equal(hits.length, 1)
  assert.equal(hits[0].noCookie, false)
  assert.ok(r.bot.reasons.includes('html.no-beacon') && !r.bot.reasons.includes('html.no-cookie'))
})

test('giữ Set-Cookie đã có của response', async () => {
  const { bot } = make()
  const mw = bot.middleware({ siteId: 'demo', html: { cookie: true } })
  const h = { 'set-cookie': 'sid=1; Path=/' }
  const res = { getHeader: (k) => h[k.toLowerCase()], setHeader: (k, v) => { h[k.toLowerCase()] = v } }
  await mw({ headers: WGET, ip: '14.0.0.1', method: 'GET', path: '/', originalUrl: '/' }, res, () => {})
  assert.equal(h['set-cookie'].length, 2)
  assert.equal(h['set-cookie'][0], 'sid=1; Path=/')
})

test('Googlebot đã xác thực crawl 25 trang → không onNoScriptTraffic, không html.no-beacon', async (t) => {
  const { Resolver } = await import('node:dns/promises')
  t.mock.method(Resolver.prototype, 'reverse', async () => ['crawl-66-249-66-1.googlebot.com'])
  t.mock.method(Resolver.prototype, 'resolve4', async () => ['66.249.66.1'])
  const { bot, run, hits } = make()
  const mw = bot.middleware({ siteId: 'demo', html: true })
  const GBOT = { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', accept: 'text/html' }
  let last
  for (let i = 0; i < 25; i++) { last = await run(mw, { headers: GBOT, ip: '66.249.66.1' }); await flush() }
  assert.equal(hits.length, 0)
  assert.ok(!last.bot.reasons.includes('html.no-beacon'))
})

// mvp4/01 — CSS mồi (A9)
// coccocbot (máy tìm kiếm số 2 VN), bot xem trước link của Zalo / Facebook: tự khai tên, không tải CSS mồi.
// html.no-assets tìm scraper giấu mặt — bot tự khai đã có nhãn declared-bot, site tự chọn chính sách
test('bot tự khai tên (coccocbot, facebookexternalhit) 25 trang, không tải CSS mồi → không html.no-assets', async () => {
  const { bot, run } = make()
  const mw = bot.middleware({ siteId: 'demo', html: true })
  const bots = [
    'Mozilla/5.0 (compatible; coccocbot-web/1.0; +http://help.coccoc.com/searchengine)',
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  ]
  for (const ua of bots) {
    let r
    for (let i = 1; i <= 25; i++) r = (await run(mw, { headers: { ...NAV, 'user-agent': ua }, path: `/p/${i}` })).bot
    assert.ok(!r.reasons.includes('html.no-assets'), ua)
  }
})

test('25 trang, có 1 lượt tải CSS mồi, không beacon → chỉ html.no-beacon', async () => {
  const { bot, run, hits } = make()
  const mw = bot.middleware({ siteId: 'demo', html: true })
  await bot.assetHit({ ip: '14.0.0.1', ua: CHROME })
  let r
  for (let i = 0; i < 25; i++) r = await run(mw)
  assert.ok(r.bot.reasons.includes('html.no-beacon') && !r.bot.reasons.includes('html.no-assets'))
  assert.deepEqual(hits.map((h) => [h.noAssets, h.noBeacon]), [[false, true]])
})

test('25 trang, có 1 beacon load (giả), không tải CSS mồi → chỉ html.no-assets', async () => {
  const { bot, run, beacon, hits } = make()
  const mw = bot.middleware({ siteId: 'demo', html: true })
  await beacon(NAV)
  let r
  for (let i = 0; i < 25; i++) r = await run(mw)
  assert.ok(r.bot.reasons.includes('html.no-assets') && !r.bot.reasons.includes('html.no-beacon'))
  assert.deepEqual(hits.map((h) => [h.noAssets, h.noBeacon]), [[true, false]])
})

test('Sec-Purpose / Purpose: prefetch không tính', async () => {
  const { bot, run, hits } = make()
  const mw = bot.middleware({ siteId: 'demo', html: true })
  let r
  for (let i = 0; i < 25; i++) r = await run(mw, { headers: { ...WGET, 'sec-purpose': 'prefetch' } })
  for (let i = 0; i < 25; i++) r = await run(mw, { headers: { ...WGET, purpose: 'prefetch' } })
  assert.equal(hits.length, 0)
  assert.ok(!r.bot.reasons.some((id) => id.startsWith('html.')))
})

test('route không có html: true → không assetTag, không đếm', async () => {
  const { bot, run, hits } = make()
  const plain = bot.middleware({ siteId: 'demo' })
  for (let i = 0; i < 25; i++) assert.equal((await run(plain, { headers: WGET })).bot.assetTag, undefined)
  const r = await run(bot.middleware({ siteId: 'demo', html: true }), { headers: WGET })
  assert.ok(!r.bot.reasons.includes('html.no-assets'))
  assert.equal(hits.length, 0)
})

test('h.asset: 200, text/css, no-store, không gọi store; assetPath đổi được', async () => {
  const { default: express } = await import('express')
  const { expressHandlers } = await import('@phanthanhtungg/bot-server/express')
  const calls = []
  const spy = new Proxy(memoryStore(), { get: (t, k) => (...a) => (calls.push(k), t[k](...a)) })
  const { bot } = make({ store: spy, assetPath: '/x/a.css' })
  const app = express().get('/x/a.css', expressHandlers(bot).asset)
  const server = app.listen(0)
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/x/a.css?r=AbCd-_12`, { headers: { 'user-agent': CHROME } })
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type'), /^text\/css/)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.deepEqual(calls, [])
  } finally {
    server.close()
  }
  const r = await bot.middleware({ siteId: 'demo', html: true })
  const req = { headers: NAV, ip: '14.0.0.1', method: 'GET', path: '/', originalUrl: '/' }
  await r(req, { setHeader() {} }, () => {})
  assert.match(req.bot.assetTag, /href="\/x\/a\.css\?r=/)
})
