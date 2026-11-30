import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Resolver } from 'node:dns/promises'
import { setImmediate as tick } from 'node:timers/promises'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'
import { uaInfo, headerSignals } from '../packages/bot-server/src/signals/server.js'

// ponytail: fixture viết tay theo header beacon thật; 04 §2 vẫn đòi thu fixture thật trên express-demo (cùng domain + cross-origin, sau CDN)
const UA = {
  chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0',
  opera: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 OPR/110.0.0.0',
  coccoc: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) coc_coc_browser/122.0.0 Chrome/122.0.0.0 Safari/537.36',
  brave: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36',
  androidDesktop: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  firefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:125.0) Gecko/20100101 Firefox/125.0',
  safari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
  chromeIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0.6367.88 Mobile/15E148 Safari/604.1',
  webview: 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.0.0 Mobile Safari/537.36',
  vscode: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Code/1.90.0 Chrome/122.0.6261.156 Electron/29.4.0 Safari/537.36',
  googlebot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/124.0.0.0 Safari/537.36',
}
const base = { accept: '*/*', 'accept-encoding': 'gzip, deflate, br, zstd', 'accept-language': 'vi-VN,vi;q=0.9', 'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'no-cors', 'sec-fetch-site': 'same-origin' }
const ch = (brands, platform, mobile = '?0') => ({ 'sec-ch-ua': brands, 'sec-ch-ua-platform': `"${platform}"`, 'sec-ch-ua-mobile': mobile })
const REAL = {
  chrome: ch('"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"', 'Windows'),
  edge: ch('"Chromium";v="124", "Microsoft Edge";v="124", "Not-A.Brand";v="99"', 'Windows'),
  opera: ch('"Opera";v="110", "Chromium";v="124", "Not-A.Brand";v="99"', 'Windows'),
  coccoc: ch('"Chromium";v="122", "Not(A:Brand";v="24", "CocCoc";v="122"', 'Windows'),
  brave: ch('"Chromium";v="124", "Brave";v="124", "Not-A.Brand";v="99"', 'macOS'),
  samsung: ch('"Chromium";v="121", "Not A(Brand";v="99", "Samsung Internet";v="25.0"', 'Android', '?1'),
  androidDesktop: ch('"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"', 'Android'),
  firefox: {}, safari: {}, chromeIos: {}, webview: {},
  vscode: ch('"Chromium";v="122", "Not(A:Brand";v="24"', 'Linux'),
}

test('trình duyệt thật (cùng domain lẫn cross-origin) → không tín hiệu UA / header', () => {
  for (const [name, extra] of Object.entries(REAL)) {
    for (const site of ['same-origin', 'cross-site']) {
      const h = { ...base, 'sec-fetch-site': site, 'user-agent': UA[name], ...extra }
      assert.deepEqual(uaInfo(UA[name]), {}, name)
      assert.deepEqual(headerSignals(UA[name], h), [], `${name} ${site}`)
    }
  }
})

test('UA: thứ tự luật, mỗi UA tối đa một tín hiệu', () => {
  assert.deepEqual(uaInfo(''), { signal: 'ua.empty' })
  assert.deepEqual(uaInfo(undefined), { signal: 'ua.empty' })
  assert.deepEqual(uaInfo(UA.chrome.replace('Chrome/', 'HeadlessChrome/')), { signal: 'ua.headless' })
  for (const ua of ['curl/8.5.0', 'python-requests/2.31.0', 'Go-http-client/1.1', 'axios/1.6.8', 'okhttp/4.12.0', 'Java/17.0.2', 'Scrapy/2.11 (+https://scrapy.org)', 'node'])
    assert.deepEqual(uaInfo(ua), { signal: 'ua.http-library' }, ua)
  assert.deepEqual(uaInfo(UA.googlebot), { bot: 'googlebot' })
  assert.deepEqual(uaInfo('Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)'), { bot: 'bingbot' })
  // AI crawler có dải IP công bố (mvp2/01 §5) → bot tốt chờ xác thực; còn lại → ua.ai-crawler
  assert.deepEqual(uaInfo('Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot'), { bot: 'gptbot' })
  assert.deepEqual(uaInfo('Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot'), { bot: 'chatgpt-user' })
  assert.deepEqual(uaInfo('Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)'), { bot: 'perplexitybot' })
  assert.deepEqual(uaInfo('Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)'), { signal: 'ua.ai-crawler' })
  assert.deepEqual(uaInfo('Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)'), { signal: 'ua.known-bot' })
})

test('python-requests mang UA Chrome → thiếu Accept-Language, Sec-Fetch, Client Hints', () => {
  const h = { 'user-agent': UA.chrome, 'accept-encoding': 'gzip, deflate', accept: '*/*', connection: 'keep-alive' }
  assert.deepEqual(headerSignals(UA.chrome, h).sort(), ['header.no-accept-language', 'header.no-client-hints', 'header.no-sec-fetch'])
})

test('trang HTTP (không phải localhost): Chrome không gửi Sec-Fetch / Client Hints → không tính là thiếu', () => {
  const h = { accept: '*/*', 'accept-encoding': 'gzip', 'accept-language': 'vi' }
  assert.deepEqual(headerSignals(UA.chrome, { ...h, origin: 'http://192.168.1.5:3000' }), [])
  assert.deepEqual(headerSignals(UA.chrome, { ...h, origin: 'http://localhost:3000' }).sort(), ['header.no-client-hints', 'header.no-sec-fetch'])
  assert.deepEqual(headerSignals(UA.chrome, { ...h, origin: 'http://localhost.evil.com' }).length, 0)
  assert.deepEqual(headerSignals(UA.chrome, { ...h, origin: 'https://shop.example' }).sort(), ['header.no-client-hints', 'header.no-sec-fetch'])
  // GET cùng origin không có Origin → xét Referer (fetch tới API từ trang HTTP) — chỉ khi origin HTTP đó được site khai báo
  assert.deepEqual(headerSignals(UA.chrome, { ...h, referer: 'http://192.168.1.5:3000/login.html' }, false, ['http://192.168.1.5:3000']), [])
  assert.deepEqual(headerSignals(UA.chrome, { ...h, referer: 'http://192.168.1.5:3000/login.html' }, false).sort(), ['header.no-client-hints', 'header.no-sec-fetch'])
  assert.deepEqual(headerSignals(UA.chrome, { ...h, referer: 'https://shop.example/login' }, false).sort(), ['header.no-client-hints', 'header.no-sec-fetch'])
})

test('beacon: Referer http:// không miễn luật thiếu Sec-Fetch / Client Hints (trình duyệt luôn gửi Origin khi POST)', () => {
  const h = { accept: '*/*', 'accept-encoding': 'gzip', 'accept-language': 'vi', referer: 'http://192.168.1.5:3000/' }
  assert.deepEqual(headerSignals(UA.chrome, h).sort(), ['header.no-client-hints', 'header.no-sec-fetch'])
})

test('middleware: Chrome thật gọi API từ trang HTTP đã khai báo (không Origin, có Referer) → không bị gắn bot', async () => {
  const bot = createBotServer({ store: memoryStore(), resolveSite: async () => ({ origins: ['http://192.168.1.10'] }), lists: false })
  const req = { method: 'GET', url: '/api/search', path: '/search', baseUrl: '/api', ip: '14.161.0.1',
    headers: { 'user-agent': UA.chrome, accept: '*/*', 'accept-language': 'vi', 'accept-encoding': 'gzip', referer: 'http://192.168.1.10/login.html' } }
  await new Promise((r) => bot.middleware({ siteId: 'demo' })(req, {}, r))
  assert.equal(req.bot.type, 'unknown')
  assert.deepEqual(req.bot.reasons, ['api.no-session'])
})

// Đánh đổi của họ hdr: chỉ còn thiếu Sec-Fetch + Client Hints thì giống hệt người thật sau proxy bỏ header → suspicious (challenge)
test('middleware: python-requests UA Chrome thêm Referer http:// lạ + Accept-Language → suspicious, không bot', async () => {
  const bot = createBotServer({ store: memoryStore(), resolveSite: async () => ({ origins: ['https://shop.example'] }), lists: false })
  const req = { method: 'POST', url: '/api/login', path: '/login', baseUrl: '/api', ip: '14.161.0.1',
    headers: { 'user-agent': UA.chrome, accept: '*/*', 'accept-language': 'en', 'accept-encoding': 'gzip', referer: 'http://x/' } }
  await new Promise((r) => bot.middleware({ siteId: 'demo' })(req, {}, r))
  assert.equal(req.bot.type, 'unknown') // không session: suspicious hiện thành unknown
  assert.ok(req.bot.reasons.includes('header.no-sec-fetch'))
})

test('header mâu thuẫn: ch-mismatch, ch-on-non-chromium, sec-fetch-invalid, thiếu accept-encoding', () => {
  const real = { ...base, ...REAL.chrome }
  assert.deepEqual(headerSignals(UA.chrome, { ...real, 'sec-ch-ua': '"Chromium";v="120", "Google Chrome";v="120", "Not-A.Brand";v="99"' }), ['header.ch-mismatch'])
  assert.deepEqual(headerSignals(UA.chrome, { ...real, 'sec-ch-ua-platform': '"macOS"' }), ['header.ch-mismatch'])
  assert.deepEqual(headerSignals(UA.chrome, { ...real, 'sec-ch-ua-mobile': '?1' }), ['header.ch-mismatch'])
  assert.deepEqual(headerSignals(UA.firefox, { ...base, ...REAL.chrome }), ['header.ch-on-non-chromium'])
  assert.deepEqual(headerSignals(UA.chrome, { ...real, 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' }), ['header.sec-fetch-invalid'])
  assert.deepEqual(headerSignals(UA.chrome, { ...real, 'sec-fetch-mode': 'navigate' }, false), [], 'không phải beacon (checkRequest) → bỏ luật sec-fetch-invalid')
  const { 'accept-encoding': _, ...noEnc } = real
  assert.deepEqual(headerSignals(UA.chrome, noEnc), ['header.no-accept-encoding'])
})

// ---- tích hợp qua collect()

const SITE = 'demo', ORIGIN = 'https://shop.example'
const make = (o = {}) => createBotServer({ store: memoryStore(), lists: false, resolveSite: async (id) => (id === SITE ? { origins: [ORIGIN] } : null), ...o })
const beacon = (o = {}) => JSON.stringify({ v: '1.0.0', siteId: SITE, type: 'load', visitorId: randomUUID(), sessionId: randomUUID(), pageviewId: randomUUID(), ...o })
const chromeHeaders = { ...base, ...REAL.chrome, 'user-agent': UA.chrome, origin: ORIGIN }
const flush = async () => { for (let i = 0; i < 50; i++) await tick() }
const reasons = async (bot, sessionId) => (await bot.getVerdict({ siteId: SITE, sessionId }))?.reasons ?? []
const dnsErr = (code) => Object.assign(new Error(code), { code })

function fakeDns(t, { ptr, forward }) {
  const calls = { reverse: 0 }
  t.mock.method(Resolver.prototype, 'reverse', async () => { calls.reverse++; return ptr() })
  t.mock.method(Resolver.prototype, 'resolve4', async () => forward())
  return calls
}

test('Googlebot: PTR + forward khớp → verifiedBot, 10 beacon song song chỉ tra DNS 1 lần', async (t) => {
  const calls = fakeDns(t, { ptr: () => ['crawl-66-249-66-1.googlebot.com'], forward: () => ['66.249.66.1'] })
  const store = memoryStore()
  const bot = make({ store })
  const sid = randomUUID()
  const h = { ...chromeHeaders, 'user-agent': UA.googlebot }
  await Promise.all(Array.from({ length: 10 }, () => bot.collect({ body: beacon({ sessionId: sid }), headers: h, ip: '66.249.66.1' })))
  await flush()
  assert.equal(calls.reverse, 1)
  const s = await store.getSession(SITE, sid)
  assert.equal(s.verifiedBot, 'googlebot')
  assert.deepEqual(Object.keys(s.signals), [])
})

test('Googlebot giả: PTR tự đặt nhưng forward không khớp → ua.fake-good-bot; googleusercontent không được chấp nhận', async (t) => {
  let ptr = ['crawl-66-249-66-1.googlebot.com']
  fakeDns(t, { ptr: () => ptr, forward: () => ['9.9.9.9'] })
  const bot = make()
  const sid = randomUUID()
  await bot.collect({ body: beacon({ sessionId: sid }), headers: { ...chromeHeaders, 'user-agent': UA.googlebot }, ip: '5.6.7.8' })
  await flush()
  assert.deepEqual(await reasons(bot, sid), ['ua.fake-good-bot'])

  ptr = ['1.2.3.4.bc.googleusercontent.com']
  const r = await bot.checkRequest({ siteId: SITE, ip: '1.2.3.4', ua: UA.googlebot })
  assert.deepEqual(r.reasons, ['ua.fake-good-bot'])
})

test('Origin http:// lạ không né được luật thiếu Sec-Fetch / Client Hints', async () => {
  const bot = make()
  const sid = randomUUID()
  const h = { accept: '*/*', 'accept-encoding': 'gzip', 'accept-language': 'vi', 'user-agent': UA.chrome, origin: 'http://evil.example' }
  await bot.collect({ body: beacon({ sessionId: sid }), headers: h, ip: '8.8.4.4' })
  await flush()
  assert.deepEqual((await reasons(bot, sid)).sort(), ['header.no-client-hints', 'header.no-sec-fetch', 'server.origin-mismatch'])
})

test('Origin http://<Host> chưa khai (site còn chạy HTTP) → không server.origin-mismatch, luật header vẫn chạy, onError một lần', async () => {
  const errors = []
  const bot = make({ onError: (e) => errors.push(e.message) })
  const sid = randomUUID()
  // Trang HTTP: trình duyệt không gửi Sec-Fetch / Client Hints
  const h = { accept: '*/*', 'accept-encoding': 'gzip', 'accept-language': 'vi', 'user-agent': UA.chrome, origin: 'http://shop.example', host: 'shop.example' }
  await bot.collect({ body: beacon({ sessionId: sid }), headers: h, ip: '8.8.4.4' })
  await bot.collect({ body: beacon({ sessionId: sid }), headers: h, ip: '8.8.4.4' })
  await flush()
  const v = await bot.getVerdict({ siteId: SITE, sessionId: sid })
  assert.deepEqual([v.type, v.reasons.sort()], ['suspicious', ['header.no-client-hints', 'header.no-sec-fetch']])
  assert.equal(errors.length, 1)
  assert.match(errors[0], /http:\/\/shop\.example/)
})

test('DNS timeout → verify.unknown (cache 1 phút, không 24 giờ)', async (t) => {
  fakeDns(t, { ptr: () => { throw dnsErr('ETIMEOUT') }, forward: () => [] })
  const bot = make()
  const r = await bot.checkRequest({ siteId: SITE, ip: '66.249.66.2', ua: UA.googlebot })
  assert.deepEqual(r.reasons, ['verify.unknown'])
})

test('checkRequest: luật UA + header, signals bên dùng cộng thêm', async () => {
  const bot = make({ extraSignals: { 'x.custom': { weight: 0, group: 'env' } } })
  assert.deepEqual((await bot.checkRequest({ siteId: SITE, ip: '1.1.1.1', ua: 'curl/8' })).reasons, ['ua.http-library'])
  assert.deepEqual((await bot.checkRequest({ siteId: SITE, ip: '1.1.1.1', ua: UA.chrome })).reasons, [], 'không có headers → không xét luật header')
  const r = await bot.checkRequest({ siteId: SITE, ip: '1.1.1.1', ua: UA.chrome, headers: { 'user-agent': UA.chrome }, signals: { 'x.custom': 1 } })
  assert.deepEqual(r.reasons.sort(), ['header.no-accept-encoding', 'header.no-accept-language', 'header.no-client-hints', 'header.no-sec-fetch', 'x.custom'])
})

test('beacon giả: curl → ua.http-library; GPTBot chưa có dải IP → ua.ai-crawler + verify.unknown; Sec-Fetch navigate → sec-fetch-invalid', async () => {
  const bot = make()
  const cases = [
    [{ 'user-agent': 'curl/8.5.0' }, ['ua.http-library']],
    // 04 §Test case + mvp2/01 §5: dashboard tách nhóm AI theo ua.ai-crawler kể cả khi chưa xác thực được
    [{ ...chromeHeaders, 'user-agent': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot' }, ['ua.ai-crawler', 'verify.unknown']],
    [{ ...chromeHeaders, 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' }, ['header.sec-fetch-invalid']],
  ]
  const sids = cases.map(() => randomUUID())
  for (const [i, [headers]] of cases.entries()) await bot.collect({ body: beacon({ sessionId: sids[i] }), headers, ip: `1.0.0.${i}` })
  await flush()
  for (const [i, [, want]] of cases.entries()) assert.deepEqual(await reasons(bot, sids[i]), want)
})

test('100 page view / phút trong một session → rate.pageviews-very-high', async () => {
  const bot = make()
  const sid = randomUUID()
  for (let i = 0; i < 100; i++) await bot.collect({ body: beacon({ sessionId: sid, nav: 'navigate' }), headers: chromeHeaders, ip: '2.2.2.2' })
  await flush()
  const r = await reasons(bot, sid)
  assert.ok(r.includes('rate.pageviews-very-high'), r.join())

  // Đổi route SPA (load không có nav): gallery lật ảnh bằng phím → tối đa pageviews-high (suspicious), không bot
  const spa = randomUUID()
  for (let i = 0; i < 100; i++) await bot.collect({ body: beacon({ sessionId: spa }), headers: chromeHeaders, ip: '2.2.2.4' })
  await flush()
  const s = await bot.getVerdict({ siteId: SITE, sessionId: spa })
  assert.deepEqual([s.type, s.reasons], ['suspicious', ['rate.pageviews-high']])

  const sid2 = randomUUID()
  for (let i = 0; i < 30; i++) await bot.collect({ body: beacon({ sessionId: sid2 }), headers: chromeHeaders, ip: '2.2.2.3' })
  await flush()
  assert.deepEqual(await reasons(bot, sid2), [], '30 page view chưa vượt ngưỡng')
})

test('Playwright mỗi trang một context: 30 session / IP + UA, 0 leave → session mới có rate.single-page-sessions', async () => {
  const bot = make()
  const sids = Array.from({ length: 30 }, () => randomUUID())
  for (const sid of sids) await bot.collect({ body: beacon({ sessionId: sid }), headers: chromeHeaders, ip: '3.3.3.3' })
  await flush()
  assert.deepEqual(await reasons(bot, sids[19]), [])
  assert.deepEqual(await reasons(bot, sids[20]), ['rate.single-page-sessions'])
  assert.deepEqual(await reasons(bot, sids[29]), ['rate.single-page-sessions'])
})

test('văn phòng 60 người cùng IP + UA, có leave → rate.sessions-per-ip, không single-page-sessions', async () => {
  const bot = make()
  const sids = Array.from({ length: 60 }, () => randomUUID())
  for (const sid of sids) {
    await bot.collect({ body: beacon({ sessionId: sid }), headers: chromeHeaders, ip: '4.4.4.4' })
    await bot.collect({ body: beacon({ sessionId: sid, type: 'leave', signals: { trusted: { mousemove: 3 } } }), headers: chromeHeaders, ip: '4.4.4.4' })
  }
  await flush()
  assert.deepEqual(await reasons(bot, sids[49]), [])
  assert.deepEqual(await reasons(bot, sids[50]), ['rate.sessions-per-ip'])
})

test('site khác bắn 30 beacon lệch Origin từ trình duyệt người thật → không đẩy bộ đếm theo IP / IP + UA', async () => {
  const bot = make()
  for (let i = 0; i < 60; i++) await bot.collect({ body: beacon(), headers: { ...chromeHeaders, origin: 'https://evil.example' }, ip: '5.5.5.5' })
  const sid = randomUUID()
  await bot.collect({ body: beacon({ sessionId: sid }), headers: chromeHeaders, ip: '5.5.5.5' })
  await flush()
  assert.deepEqual(await reasons(bot, sid), [])
})

test('middleware không chờ DNS (00 §6): Googlebot lạ lần đầu verify.unknown, tra nền; lần sau dùng cache → ua.fake-good-bot', async (t) => {
  let release
  const calls = fakeDns(t, { ptr: () => new Promise((r) => { release = () => r(['x.example.com']) }), forward: () => [] })
  const bot = make()
  const mw = bot.middleware({ siteId: SITE })
  const run = async () => {
    const req = { headers: { 'user-agent': UA.googlebot }, ip: '5.6.7.9', method: 'POST', path: '/login', originalUrl: '/login' }
    await mw(req, {}, () => {})
    return req.bot.reasons
  }
  assert.ok((await run()).includes('verify.unknown')) // DNS còn treo mà middleware đã trả
  assert.equal(calls.reverse, 1)
  release()
  await flush()
  assert.ok((await run()).includes('ua.fake-good-bot'))
  assert.equal(calls.reverse, 1)
})

test('DNS chậm: bot UA Googlebot gửi dồn không chặn worker — beacon người thật vẫn có nhãn < 500 ms', async (t) => {
  t.mock.method(Resolver.prototype, 'reverse', () => new Promise((_, rej) => setTimeout(() => rej(dnsErr('ETIMEOUT')), 1000)))
  let humanAt
  const bot = make({ onSessionChange: (s) => { if (s.ua === UA.chrome) humanAt = performance.now() } })
  for (let i = 0; i < 64; i++) await bot.collect({ body: beacon(), headers: { ...chromeHeaders, 'user-agent': UA.googlebot }, ip: `2001:db8::${i.toString(16)}` })
  const t0 = performance.now()
  await bot.collect({ body: beacon(), headers: chromeHeaders, ip: '8.8.4.4' })
  await bot.close()
  assert.ok(humanAt - t0 < 500, `${(humanAt - t0).toFixed(0)} ms`)
})

test('trang HTTP đã khai origin: request không Origin / Referer (gõ URL, từ Google HTTPS → HTTP) và beacon Origin null → không tính là thiếu', () => {
  const h = { accept: 'text/html', 'accept-encoding': 'gzip', 'accept-language': 'vi', host: 'shop.vn' }
  assert.deepEqual(headerSignals(UA.chrome, h, false, ['http://shop.vn']), [])
  assert.deepEqual(headerSignals(UA.chrome, { ...h, host: '192.168.1.5:3000' }, false, ['http://192.168.1.5:3000']), [])
  assert.deepEqual(headerSignals(UA.chrome, h, true, ['http://shop.vn']), []) // beacon Origin null / lệch đã bị bỏ Origin
  // Link từ site HTTP khác: Referer mang origin site đó (không phải downgrade nên trình duyệt vẫn gửi)
  assert.deepEqual(headerSignals(UA.chrome, { ...h, referer: 'http://forum.vn/t/1' }, false, ['http://shop.vn']), [])
  assert.deepEqual(headerSignals(UA.chrome, { ...h, referer: 'http://forum.vn/t/1' }, false, ['http://shop.vn', 'https://shop.vn']).sort(), ['header.no-client-hints', 'header.no-sec-fetch'])
  // Host có cả https:// → không miễn: script bỏ Origin / Referer trên site HTTPS không né được luật
  assert.deepEqual(headerSignals(UA.chrome, h, false, ['http://shop.vn', 'https://shop.vn']).sort(), ['header.no-client-hints', 'header.no-sec-fetch'])
  assert.deepEqual(headerSignals(UA.chrome, h, false, ['https://shop.vn']).sort(), ['header.no-client-hints', 'header.no-sec-fetch'])
  assert.deepEqual(headerSignals(UA.chrome, h, false).sort(), ['header.no-client-hints', 'header.no-sec-fetch'])
})

test('middleware: Chrome thật mở trang HTTP đã khai báo bằng cách gõ URL (không Referer) → không bot', async () => {
  const bot = createBotServer({ store: memoryStore(), resolveSite: async () => ({ origins: ['http://192.168.1.10'] }), lists: false })
  const req = { method: 'GET', url: '/', path: '/', baseUrl: '', ip: '14.161.0.1',
    headers: { host: '192.168.1.10', 'user-agent': UA.chrome, accept: 'text/html', 'accept-language': 'vi', 'accept-encoding': 'gzip' } }
  await new Promise((r) => bot.middleware({ siteId: 'demo' })(req, {}, r))
  assert.equal(req.bot.type, 'unknown')
  assert.deepEqual(req.bot.reasons, ['api.no-session'])
})

test('isbot trên UA in-app browser: tên app trùng mẫu chung chung (grab, news…) → không declared-bot; tự nhận bot / spider vẫn declared-bot', () => {
  const wv = 'Mozilla/5.0 (Linux; Android 13; SM-A135F; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/127.0.0.0 Mobile Safari/537.36 '
  const ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 '
  // iPad: WKWebView mang UA máy tính (không `Mobile/`); Android WebView app bỏ `; wv` (còn `Version/4.0 Chrome/`); máy Cubot
  const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) '
  const noWv = 'Mozilla/5.0 (Linux; Android 13; SM-A135F Build/TP1A) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/127.0.0.0 Mobile Safari/537.36 '
  const cubot = wv.replace('SM-A135F', 'CUBOT X30')
  for (const ua of [wv + 'Grab/5.320.0', ios + 'Grab/5.320.0', wv + 'SmartNews/24.6', ios + 'GoogleNews/5.1', wv + 'NewsBreak/24.1', wv + 'Downloader/1.0',
    wv + '[FB_IAB/FB4A;FBAV/470.0.0.43.108;] AliApp(LA/7.40.0) TTID/600000@lazada_android_7.40.0', ipad + 'Grab/5.320.0', noWv + 'SmartNews/24.6', cubot + 'Grab/5.320.0'])
    assert.deepEqual(uaInfo(ua), {}, ua)
  assert.deepEqual(uaInfo(wv + 'SemrushBot'), { signal: 'ua.known-bot' })
  assert.deepEqual(uaInfo(noWv + 'MJ12bot/v1.4'), { signal: 'ua.known-bot' })
  assert.deepEqual(uaInfo(wv + '(compatible; AhrefsBot/7.0)'), { signal: 'ua.known-bot' })
  assert.deepEqual(uaInfo(ios + 'YisouSpider/5.0'), { signal: 'ua.known-bot' })
  // Ngoài in-app: giữ nguyên isbot
  assert.deepEqual(uaInfo('Mozilla/5.0 (compatible; SmartNews/1.0)'), { signal: 'ua.known-bot' })
})

test('Android WebView app bỏ `; wv` (còn `Version/4.0 Chrome/`) không gửi Client Hints → không header.no-client-hints / no-sec-fetch', () => {
  const noWv = 'Mozilla/5.0 (Linux; Android 13; SM-A536E Build/TP1A) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 Zalo android/12'
  const h = { 'accept-language': 'vi', 'accept-encoding': 'gzip', origin: 'https://shop.vn', host: 'shop.vn' }
  assert.deepEqual(headerSignals(noWv, h, true, ['https://shop.vn']), [])
  // Chrome Android thường (không `Version/4.0`) vẫn bị xét
  const chrome = noWv.replace('Version/4.0 ', '').replace(' Zalo android/12', '')
  assert.deepEqual(headerSignals(chrome, h, true, ['https://shop.vn']), ['header.no-sec-fetch', 'header.no-client-hints'])
})
