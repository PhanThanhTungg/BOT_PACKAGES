import test from 'node:test'
import assert from 'node:assert/strict'
import { score } from '../packages/bot-server/src/scoring.js'
import { setImmediate as tick } from 'node:timers/promises'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'

const v = (ids, opts) => score({ signals: Object.fromEntries(ids.map((i) => [i, 1])) }, opts)
const DC = { weights: { 'ip.datacenter': 40 } }
const NO_CDP = { weights: { 'client.cdp': 0 } }
const PLAYWRIGHT = ['rate.single-page-sessions', 'rate.sessions-per-ip', 'client.headless-renderer']

test('bảng ví dụ của spec', () => {
  const rows = [
    [[], undefined, 0, 'human'],
    [['client.cdp'], undefined, 60, 'suspicious'],
    [['client.webdriver', 'client.headless-renderer'], undefined, 100, 'bot'],
    [['client.webdriver', 'client.automation-globals'], undefined, 100, 'bot'],
    [['client.cdp', 'behavior.click-without-pointer'], undefined, 100, 'suspicious'],
    [['client.cdp', 'behavior.no-interaction', 'behavior.no-leave'], undefined, 100, 'bot'],
    [['client.tampered-api', 'behavior.click-without-pointer'], undefined, 100, 'bot'],
    [['client.cdp', 'client.tampered-api'], undefined, 100, 'suspicious'],
    [PLAYWRIGHT, undefined, 100, 'suspicious'],
    [[...PLAYWRIGHT, 'client.cdp'], undefined, 100, 'suspicious'],
    // spec ghi "header.* vẫn một họ", nhưng header.no-* là trực tiếp, không gộp họ → họ thứ hai
    [[...PLAYWRIGHT, 'header.no-accept-language'], undefined, 100, 'bot'],
    [['ua.fake-good-bot'], undefined, 100, 'bot'],
    [['ua.http-library'], undefined, 100, 'bot'],
    [['rate.pageviews-high'], undefined, 40, 'suspicious'],
    [['honeypot.link'], undefined, 100, 'bot'],
    [['honeypot.ip-ua'], undefined, 40, 'suspicious'],
    [['client.platform-mismatch', 'header.ch-mismatch'], undefined, 50, 'suspicious'],
    [['client.worker-ua-mismatch', 'header.ch-mismatch'], undefined, 50, 'suspicious'],
    [['client.tampered-render'], undefined, 0, 'human'],
    [['ip.datacenter', 'behavior.click-without-pointer'], DC, 90, 'suspicious'],
    [['client.cdp', 'ip.datacenter'], DC, 100, 'suspicious'],
    // C2 không đạt: ba dòng Puppeteer + stealth
    [['client.cdp', 'behavior.click-without-pointer'], NO_CDP, 50, 'suspicious'],
    [['client.cdp'], NO_CDP, 0, 'human'],
    [['client.cdp', 'behavior.no-interaction', 'behavior.no-leave'], NO_CDP, 80, 'bot'],
  ]
  for (const [ids, opts, sc, type] of rows) {
    const r = v(ids, opts)
    assert.deepEqual([r.score, r.type], [sc, type], ids.join(' + '))
  }
  const g = score({ signals: {}, verifiedBot: 'googlebot' })
  assert.deepEqual([g.type, g.rank], ['good-bot', 4])
  assert.equal(score({ signals: { 'ua.http-library': 1 }, verifiedBot: 'googlebot' }).type, 'good-bot')
})

test('họ: chỉ tính tín hiệu nặng nhất', () => {
  const ua = v(['client.ua-mismatch', 'header.ch-mismatch'])
  assert.equal(ua.score, 60)
  assert.deepEqual(ua.reasons.sort(), ['client.ua-mismatch', 'header.ch-mismatch'])
  const t = v(['client.tampered-api', 'client.worker-mismatch'])
  assert.deepEqual([t.score, t.type], [60, 'suspicious'])
  assert.equal(v(['client.tampered-api', 'client.worker-mismatch', 'behavior.no-interaction']).type, 'bot')
  const pv = v(['rate.pageviews-high', 'rate.pageviews-very-high'])
  assert.deepEqual([pv.score, pv.type], [80, 'bot'])
  assert.equal(score({ signals: { 'client.cdp': 5 } }).score, 60)

  // Trang tự dispatch sự kiện giả + gọi el.click(), khách rời tab trước khi chạm: một sự việc, không thành bot
  const synthetic = v(['behavior.untrusted-events', 'behavior.click-without-pointer'])
  assert.deepEqual([synthetic.score, synthetic.type], [60, 'suspicious'])
  // Proxy / antivirus chặn HTTPS bỏ cả Accept-Encoding lẫn Sec-Fetch / Client Hints: họ hdr
  const proxy = v(['header.no-accept-encoding', 'header.no-sec-fetch', 'header.no-client-hints'])
  assert.deepEqual([proxy.score, proxy.type], [40, 'suspicious'])
  // curl / requests UA Chrome (thiếu Accept-Language) vẫn bot
  const curl = v(['header.no-accept-language', 'header.no-accept-encoding', 'header.no-sec-fetch'])
  assert.deepEqual([curl.score, curl.type], [70, 'bot'])
})

test('nhóm: môi trường không mở khoá bot', () => {
  assert.equal(v(['client.headless-renderer', 'client.zero-window', 'header.no-accept-language']).type, 'suspicious')
  assert.equal(v(['client.headless-renderer', 'behavior.click-without-pointer']).type, 'suspicious')
  assert.equal(v(['client.headless-renderer', 'behavior.click-without-pointer', 'header.no-sec-fetch']).type, 'bot')
  // page view không tương tác + script của trang dispatch sự kiện giả: một mình không ra bot
  assert.equal(v(['behavior.untrusted-events']).type, 'suspicious')
  assert.equal(v(['behavior.untrusted-events', 'header.no-sec-fetch']).type, 'bot')
  const env = v(['client.cdp', 'client.headless-renderer'])
  assert.deepEqual([env.score, env.type, env.rank], [100, 'suspicious', 1])
})

test('ghi đè weights / thresholds', () => {
  const one = { thresholds: { directFamilies: 1 } }
  assert.equal(v(['client.headless-renderer', 'behavior.click-without-pointer'], one).type, 'bot')
  assert.equal(v(['client.cdp'], one).type, 'suspicious')
  const cdp0 = v(['client.cdp'], NO_CDP)
  assert.deepEqual([cdp0.score, cdp0.type, cdp0.rank, cdp0.reasons], [0, 'human', 0, ['client.cdp']])
  assert.equal(v(['client.tampered-api', 'behavior.no-interaction'], { weights: { 'behavior.no-interaction': 0 } }).type, 'suspicious')
  const u0 = v(['behavior.untrusted-events', 'client.headless-renderer'], { weights: { 'behavior.untrusted-events': 0 } })
  assert.deepEqual([u0.score, u0.type], [40, 'suspicious'])
  assert.deepEqual([v(['x.unknown']).score, v(['x.unknown']).type], [0, 'human']) // id lạ: trọng số 0, nhóm môi trường
})

test('declared-bot', () => {
  const k = v(['ua.known-bot'])
  assert.deepEqual([k.type, k.rank], ['declared-bot', 2])
  assert.equal(v(['ua.ai-crawler']).type, 'declared-bot')
  assert.equal(v(['verify.unknown']).type, 'declared-bot')
  assert.equal(v(['ua.known-bot', 'honeypot.link']).type, 'bot')
})

// Luồng beacon → classify → onSessionChange / getVerdict
const SID = '11111111-1111-4111-8111-111111111111'
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36'
const BROWSER = {
  'user-agent': CHROME, 'sec-ch-ua': '"Chromium";v="154", "Google Chrome";v="154", "Not)A;Brand";v="8"',
  'sec-ch-ua-platform': '"Windows"', 'sec-ch-ua-mobile': '?0', 'accept-language': 'vi', 'accept-encoding': 'gzip',
  'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'empty',
}
const body = JSON.stringify({ v: '1.0.0', siteId: 'demo', type: 'load', visitorId: SID, sessionId: SID, pageviewId: SID })
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }
const setup = (o) => {
  const changes = []
  const bot = createBotServer({
    store: memoryStore(), lists: false, resolveSite: async (id) => (id === 'demo' ? { origins: [] } : null),
    onSessionChange: (s, prev) => changes.push([s.type, prev]), ...o,
  })
  const send = async (headers) => { await bot.collect({ body, headers, ip: '1.2.3.4' }); await flush() }
  const verdict = () => bot.getVerdict({ siteId: 'demo', sessionId: SID })
  return { bot, changes, send, verdict }
}

test('session người thật: onSessionChange(session, null) đúng một lần', async () => {
  const { changes, send, verdict } = setup()
  await send(BROWSER)
  await send(BROWSER)
  assert.deepEqual(changes, [['human', null]])
  assert.equal((await verdict()).type, 'human')
})

test('cùng tín hiệu ở 5 beacon chỉ cộng một lần', async () => {
  const { send, verdict } = setup()
  for (let i = 0; i < 5; i++) await send({ 'user-agent': 'UA', origin: 'https://evil.example' })
  const r = await verdict()
  assert.equal(r.score, 40)
  assert.ok(r.reasons.includes('server.origin-mismatch'))
})

test('đổi nhãn gọi onSessionChange đúng một lần; không đổi thì không gọi', async () => {
  const { bot, changes, send } = setup()
  await send({ 'user-agent': 'UA' })
  await send({ 'user-agent': 'UA' })
  await bot.trapHit({ siteId: 'demo', ip: '1.2.3.4', ua: 'UA', token: SID })
  assert.deepEqual(changes, [['declared-bot', null], ['bot', 'declared-bot']])
})

test('nhãn không hạ: session đã bot, lần chấm sau ra human (trọng số đổi) vẫn là bot', async () => {
  const store = memoryStore()
  const a = setup({ store })
  await a.send({ 'user-agent': 'curl/8.0' })
  assert.equal((await a.verdict()).type, 'bot')
  // Cùng store, cùng UA (mergeSession nhận), nhưng server mới hạ trọng số về 0 → điểm tính lại là human
  const b = setup({ store, weights: { 'ua.http-library': 0 } })
  await b.send({ 'user-agent': 'curl/8.0' })
  assert.equal((await store.getSession('demo', SID)).pageviews, 2)
  assert.equal((await b.verdict()).type, 'bot')
  assert.deepEqual(b.changes, [])
})

test('checkRequest dùng cùng luật chấm', async () => {
  const r = await setup().bot.checkRequest({ siteId: 'demo', ip: '1.2.3.4', ua: 'curl/8.0' })
  assert.deepEqual([r.type, r.score], ['bot', 100])
})

// http:// trùng Host vẫn không được miễn luật header: server-signals.test.js
test('Origin https:// trùng Host được chấp nhận dù origins không liệt kê; http:// trùng Host không gắn origin-mismatch', async () => {
  const { bot, send } = setup()
  await send({ ...BROWSER, host: 'shop.example', origin: 'https://shop.example' })
  assert.ok(!(await bot.getVerdict({ siteId: 'demo', sessionId: SID })).reasons.includes('server.origin-mismatch'))
  const b = setup()
  await b.send({ ...BROWSER, host: 'shop.example', origin: 'http://shop.example' })
  assert.ok(!(await b.verdict()).reasons.includes('server.origin-mismatch'))
  await b.send({ ...BROWSER, host: 'shop.example', origin: 'http://evil.example' })
  assert.ok((await b.verdict()).reasons.includes('server.origin-mismatch'))
})

test('họ hdr: thiếu cả Sec-Fetch lẫn Client Hints chỉ là một sự việc (trang HTTP, proxy bỏ header, trình duyệt cũ) → suspicious, không bot', () => {
  const h = v(['header.no-sec-fetch', 'header.no-client-hints'])
  assert.deepEqual([h.score, h.type], [40, 'suspicious'])
  // Thiếu Accept-Language là họ khác → python-requests mang UA Chrome vẫn bot
  assert.equal(v(['header.no-accept-language', 'header.no-sec-fetch', 'header.no-client-hints']).type, 'bot')
})
