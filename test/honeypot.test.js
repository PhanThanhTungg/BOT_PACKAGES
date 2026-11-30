import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Resolver } from 'node:dns/promises'
import { setImmediate as tick } from 'node:timers/promises'
import express from 'express'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'
import { expressHandlers } from '@phanthanhtungg/bot-server/express'

const SID = '11111111-1111-4111-8111-111111111111'
const VID = '33333333-3333-4333-8333-333333333333'
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const IP = '1.2.3.4'
const beacon = (o = {}) => JSON.stringify({ v: '1.0.0', siteId: 'demo', type: 'load', visitorId: VID, sessionId: SID, pageviewId: randomUUID(), ...o })
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }
const make = (o = {}) => {
  const store = memoryStore()
  const bot = createBotServer({ store, lists: false, resolveSite: async (id) => (id === 'demo' || id === 'b' ? { origins: [] } : null), ...o })
  const send = async ({ ip = IP, ua = UA, ...b } = {}) => {
    await bot.collect({ body: beacon(b), headers: { 'user-agent': ua }, ip })
    await flush()
  }
  const signals = async (sessionId = SID, siteId = 'demo') => (await store.getSession(siteId, sessionId))?.signals ?? {}
  return { bot, store, send, signals }
}

test('link JS rồi beacon cùng UA → honeypot.link, không kèm ip-ua', async () => {
  const { bot, send, signals } = make()
  await bot.trapHit({ siteId: 'demo', ip: IP, ua: UA, token: SID })
  await send()
  const s = await signals()
  assert.equal(s['honeypot.link'], 1)
  assert.equal(s['honeypot.ip-ua'], undefined)
  await send({ pageviewId: randomUUID() })
  assert.equal((await signals())['honeypot.link'], 1) // cờ dùng một lần
})

test('session đã có → cộng honeypot.link ngay trong trapHit', async () => {
  const { bot, send, signals } = make()
  await send()
  await bot.trapHit({ siteId: 'demo', ip: IP, ua: UA, token: SID })
  assert.equal((await signals())['honeypot.link'], 1)
})

test('UA khác (curl với sessionId người khác) → không gắn cờ session', async () => {
  const { bot, send, signals } = make()
  await send()
  await bot.trapHit({ siteId: 'demo', ip: '9.9.9.9', ua: 'curl/8.5.0', token: SID })
  assert.equal((await signals())['honeypot.link'], undefined)
  await send()
  assert.equal((await signals())['honeypot.link'], undefined)
})

test('link tĩnh → session khác cùng IP + UA có honeypot.ip-ua; IP hoặc UA khác thì không', async () => {
  const hits = []
  const { bot, send, signals } = make({ onTrapHit: (h) => hits.push(h) })
  await bot.trapHit({ siteId: 'demo', ip: IP, ua: UA, token: 's' })
  assert.deepEqual(hits, [{ siteId: 'demo', ip: IP, ua: UA, source: 'static', verified: false }])
  const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()]
  await send({ sessionId: a })
  await send({ sessionId: b, ip: '5.6.7.8' })
  await send({ sessionId: c, ua: UA.replace('124', '125') })
  assert.equal((await signals(a))['honeypot.ip-ua'], 1)
  assert.equal((await signals(b))['honeypot.ip-ua'], undefined)
  assert.equal((await signals(c))['honeypot.ip-ua'], undefined)
})

test('bẫy robots.txt → source robots, cờ ip-ua', async () => {
  const hits = []
  const { bot, send, signals } = make({ onTrapHit: (h) => hits.push(h) })
  await bot.trapHit({ siteId: 'demo', ip: IP, ua: UA, token: 'r' })
  assert.equal(hits[0].source, 'robots')
  assert.equal(hits[0].verified, false)
  await send()
  assert.equal((await signals())['honeypot.ip-ua'], 1)
})

test('cờ chỉ trong cùng site; site lạ không gọi hook, không ghi cờ', async () => {
  const hits = []
  const { bot, send, signals } = make({ onTrapHit: (h) => hits.push(h) })
  await bot.trapHit({ siteId: 'demo', ip: IP, ua: UA, token: 's' })
  await bot.trapHit({ siteId: 'other', ip: '5.6.7.8', ua: UA, token: 's' })
  assert.equal(hits.length, 1)
  await send({ siteId: 'b' })
  assert.deepEqual(Object.keys(await signals(SID, 'b')).filter((k) => k.startsWith('honeypot')), [])
})

test('Googlebot đã xác thực → verified, không gắn cờ', async (t) => {
  t.mock.method(Resolver.prototype, 'reverse', async () => ['crawl-1-2-3-4.googlebot.com'])
  t.mock.method(Resolver.prototype, 'resolve4', async () => [IP])
  const hits = []
  const { bot, send, signals } = make({ onTrapHit: (h) => hits.push(h) })
  const gbot = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
  await bot.trapHit({ siteId: 'demo', ip: IP, ua: gbot, token: 's' })
  assert.deepEqual(hits, [{ siteId: 'demo', ip: IP, ua: gbot, source: 'static', verified: true, verifiedBot: 'googlebot' }])
  await send({ ua: gbot })
  assert.equal((await signals())['honeypot.ip-ua'], undefined)
})

test('trapHit không có UA → cờ theo IP cho beacon không UA', async () => {
  const { bot, send, signals } = make()
  await bot.trapHit({ siteId: 'demo', ip: IP, token: 's' })
  await send({ ua: '' })
  assert.equal((await signals())['honeypot.ip-ua'], 1)
})

test('trust proxy sai (IP private) → không cờ ip-ua, cờ session vẫn chạy', async () => {
  const { bot, send, signals } = make()
  for (let i = 0; i < 100; i++) await bot.collect({ body: beacon({ sessionId: randomUUID() }), headers: { 'user-agent': UA }, ip: `10.0.0.${i}` })
  await flush()
  await bot.trapHit({ siteId: 'demo', ip: '10.0.0.1', ua: UA, token: 's' })
  const a = randomUUID()
  await send({ sessionId: a, ip: '10.0.0.1' })
  assert.equal((await signals(a))['honeypot.ip-ua'], undefined)
  await bot.trapHit({ siteId: 'demo', ip: '10.0.0.1', ua: UA, token: a })
  assert.equal((await signals(a))['honeypot.link'], 1)
})

test('store / onTrapHit throw → trapHit không throw, lỗi vào onError', async () => {
  const errors = []
  const boom = () => { throw new Error('boom') }
  const { bot } = make({ store: { ...memoryStore(), getSession: boom }, onTrapHit: boom, onError: (e) => errors.push(e.message) })
  await bot.trapHit({ siteId: 'demo', ip: IP, ua: UA, token: SID })
  await bot.trapHit({ siteId: 'demo', ip: IP, ua: UA, token: 's' })
  assert.deepEqual(errors, ['boom', 'boom'])
})

test('express trap: 404 rỗng no-store; prefetch / preview / cross-site không gọi hook', async (t) => {
  const hits = []
  const { bot } = make({ onTrapHit: (h) => hits.push(h) })
  const app = express()
  app.get('/bd/t/:siteId/:token', expressHandlers(bot).trap)
  const server = app.listen(0)
  t.after(() => server.close())
  const url = `http://localhost:${server.address().port}/bd/t/demo/s`
  for (const headers of [
    {}, { 'sec-purpose': 'prefetch;prerender' }, { purpose: 'prefetch' }, { 'x-purpose': 'preview' },
    { 'x-moz': 'prefetch' }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'none' }, { 'sec-fetch-site': 'same-origin' },
    { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'image' }, { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'iframe' }, { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'document' }, { 'sec-fetch-dest': 'empty' },
  ]) {
    const r = await fetch(url, { headers })
    assert.equal(r.status, 404)
    assert.equal(await r.text(), '')
    assert.equal(r.headers.get('cache-control'), 'no-store')
    assert.equal(r.headers.get('set-cookie'), null)
  }
  assert.equal(hits.length, 4) // <img> / <iframe> cùng site (review của khách), fetch / XHR (prefetch của site) không tính
})

test('trapHit không UA → cờ chỉ theo IP áp cho mọi UA cùng IP', async () => {
  const { bot, send, signals } = make()
  await bot.trapHit({ siteId: 'demo', ip: IP, ua: '', token: 's' })
  await send()
  assert.equal((await signals())['honeypot.ip-ua'], 1)
})

test('token rác dài, UA đổi mỗi lượt → RAM cờ không phình theo độ dài token', async () => {
  const { setFlagsFromString } = await import('node:v8')
  const { runInNewContext } = await import('node:vm')
  setFlagsFromString('--expose-gc')
  const gc = runInNewContext('gc')
  const { bot } = make()
  gc()
  const before = process.memoryUsage().heapUsed
  for (let i = 0; i < 2000; i++) await bot.trapHit({ siteId: 'demo', ip: IP, ua: 'UA' + i, token: 'x'.repeat(16_000) + i })
  gc()
  const grown = process.memoryUsage().heapUsed - before
  assert.ok(grown < 8e6, `heap +${(grown / 1e6).toFixed(1)} MB`)
})

test('siteId ngẫu nhiên dồn dập vào bẫy → resolveSite bị gọi có giới hạn', async () => {
  let calls = 0
  const { bot } = make({ resolveSite: async () => (calls++, null) })
  for (let i = 0; i < 200; i++) await bot.trapHit({ siteId: 'x' + i, ip: '7.7.7.7', ua: UA, token: 's' })
  assert.ok(calls <= 60, `resolveSite ${calls} lần`)
})

test('một IP dồn dập vào bẫy site thật → onTrapHit bị giới hạn như collect', async () => {
  let n = 0
  const { bot } = make({ rateLimitPerIp: 5, onTrapHit: () => n++ })
  for (let i = 0; i < 20; i++) await bot.trapHit({ siteId: 'demo', ip: IP, ua: UA, token: 's' })
  assert.equal(n, 5)
})

test('vào bẫy dồn dập không ăn vào hạn mức beacon của cùng IP', async () => {
  const { bot, send, signals } = make({ rateLimitPerIp: 3 })
  for (let i = 0; i < 5; i++) await bot.trapHit({ siteId: 'demo', ip: IP, ua: 'curl/8', token: 's' })
  await send()
  assert.equal(bot.stats.dropped, 0)
  assert.equal((await signals())['rate.ip-flood'], undefined)
})
