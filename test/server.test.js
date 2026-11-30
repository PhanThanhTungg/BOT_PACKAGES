import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express from 'express'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'
import { expressHandlers } from '@phanthanhtungg/bot-server/express'

const SID = '11111111-1111-4111-8111-111111111111'
const VID = '33333333-3333-4333-8333-333333333333'
const ORIGIN = 'https://shop.example'
const beacon = (o = {}) => JSON.stringify({ v: '1.0.0', siteId: 'demo', type: 'load', visitorId: VID, sessionId: SID, pageviewId: SID, ...o })
const make = (o = {}) => createBotServer({ store: memoryStore(), lists: false, resolveSite: async (id) => (id === 'demo' ? { origins: [ORIGIN] } : null), ...o })
// store đếm số lần mergeSession, giữ delta cuối
const spyStore = () => {
  const store = memoryStore()
  const spy = { calls: 0, last: null }
  spy.store = { ...store, mergeSession: (d) => (spy.calls++, (spy.last = d), store.mergeSession(d)) }
  return spy
}
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }

test('beacon hợp lệ → session, onSessionChange lần đầu với prevType null, getVerdict có nhãn', async () => {
  const changes = []
  const bot = make({ onSessionChange: (s, prev) => changes.push([s.type, prev]) })
  await bot.collect({ body: beacon(), headers: { 'user-agent': 'UA' }, ip: '1.2.3.4' })
  await flush()
  assert.deepEqual(changes, [['declared-bot', null]])
  assert.equal((await bot.getVerdict({ siteId: 'demo', sessionId: SID })).type, 'declared-bot')
  assert.equal((await bot.getVerdict({ siteId: 'demo', visitorId: VID })).type, 'declared-bot')
  assert.equal(await bot.getVerdict({ siteId: 'demo', sessionId: 'nope' }), null)
})

test('collect không bao giờ throw: JSON lỗi, site lạ, store / hook / resolveSite throw', async () => {
  const errors = []
  const boom = () => { throw new Error('boom') }
  const bot = make({
    store: { ...memoryStore(), mergeSession: boom },
    onError: (e) => errors.push(e.message),
  })
  await bot.collect({ body: '{oops' })
  await bot.collect({ body: beacon({ siteId: 'other' }) })
  await bot.collect({})
  await bot.collect({ body: beacon() })
  await flush()
  assert.deepEqual(errors, ['boom'])

  const bot2 = make({ resolveSite: boom, onSessionChange: boom, onError: boom })
  await bot2.collect({ body: beacon() })
  await flush()
})

test('một beacon kẹt ở store không chặn beacon khác trong hàng đợi', async () => {
  const store = memoryStore()
  const SID2 = '22222222-2222-4222-8222-222222222222'
  let release
  const stuck = new Promise((r) => { release = r })
  const merged = []
  const bot = make({ store: { ...store, mergeSession: async (d) => { if (d.sessionId === SID) await stuck; merged.push(d.sessionId); return store.mergeSession(d) } } })
  await bot.collect({ body: beacon(), headers: { 'user-agent': 'UA' }, ip: '1.2.3.4' })
  await bot.collect({ body: beacon({ sessionId: SID2 }), headers: { 'user-agent': 'UA' }, ip: '1.2.3.4' })
  await flush()
  assert.deepEqual(merged, [SID2])
  release()
  await flush()
  assert.ok(merged.includes(SID))
})

test('hàng đợi đầy → bỏ beacon mới, tăng bộ đếm bị bỏ', async () => {
  let merged = 0
  const store = memoryStore()
  const bot = make({ maxQueue: 2, store: { ...store, mergeSession: (d) => (merged++, store.mergeSession(d)) } })
  await Promise.all([1, 2, 3, 4].map(() => bot.collect({ body: beacon() })))
  await flush()
  assert.equal(merged, 2)
  assert.equal(bot.stats.dropped, 2)
})

test('trapHit: source theo token, site lạ không gọi hook', async () => {
  const hits = []
  const bot = make({ onTrapHit: (h) => hits.push(h.source) })
  await bot.trapHit({ siteId: 'demo', token: SID })
  await bot.trapHit({ siteId: 'demo', token: 's' })
  await bot.trapHit({ siteId: 'demo', token: 'r' })
  await bot.trapHit({ siteId: 'other', token: 's' })
  assert.deepEqual(hits, ['js', 'static', 'robots'])
})

test('thiếu store / resolveSite → lỗi cấu hình khi khởi tạo', () => {
  assert.throws(() => createBotServer({ store: memoryStore() }), TypeError)
})

test('beacon dùng sessionId với UA khác bị bỏ (mvp2/02 §1)', async () => {
  const changes = []
  const bot = make({ onSessionChange: (s, prev) => changes.push([s.type, prev]) })
  const send = (ua) => bot.collect({ body: beacon(), headers: { 'user-agent': ua }, ip: '1.2.3.4' })
  await send('UA')
  await flush()
  const before = await bot.getVerdict({ siteId: 'demo', sessionId: SID })
  for (let i = 0; i < 31; i++) await send('curl/8.0')
  await flush()
  assert.equal(bot.stats.sessionMismatch, 31)
  assert.equal(changes.length, 1)
  assert.deepEqual(await bot.getVerdict({ siteId: 'demo', sessionId: SID }), before)
  // beacon lệch UA không được đẩy bộ đếm pageview của session gốc
  await send('UA')
  await flush()
  assert.ok(!(await bot.getVerdict({ siteId: 'demo', sessionId: SID })).reasons.includes('rate.pageviews-high'))
})

test('beacon sai schema / sai version / site lạ → không gọi store; trường lạ bị bỏ', async () => {
  const spy = spyStore()
  const bot = make({ store: spy.store })
  for (const body of [
    '{oops', beacon({ sessionId: 'abc' }), beacon({ visitorId: undefined }), beacon({ type: 'x' }),
    beacon({ v: '0.2.0' }), beacon({ v: '1.1.0' }), beacon({ v: 'x' }), beacon({ siteId: 'other' }), beacon({ signals: [] }),
  ]) await bot.collect({ body, ip: '1.2.3.4' })
  await flush()
  assert.equal(spy.calls, 0)

  await bot.collect({ body: beacon({ evil: 1, signals: { webdriver: true } }), headers: { origin: ORIGIN }, ip: '::ffff:1.2.3.4' })
  await flush()
  assert.equal(spy.calls, 1)
  assert.equal(spy.last.ip, '1.2.3.4')
  assert.deepEqual(spy.last.signals, { 'client.webdriver': 1, 'ua.empty': 1 }) // không UA → ua.empty (04)
})

test('resolveSite cache cả null; IP gửi siteId rác > 60 / phút bị bỏ trước validate', async () => {
  let calls = 0
  const bot = make({ resolveSite: async () => (calls++, null) })
  for (let i = 0; i < 5; i++) await bot.collect({ body: beacon({ siteId: 'bad' }), ip: '5.5.5.5' })
  assert.equal(calls, 1)

  calls = 0
  for (let i = 0; i < 100; i++) await bot.collect({ body: beacon({ siteId: 'r' + i }), ip: '6.6.6.6' })
  assert.equal(calls, 60)
})

test('vượt rateLimitPerIp → bỏ, đếm, onRateLimit 1 lần / phút, beacon sau có rate.ip-flood', async () => {
  const spy = spyStore()
  const limited = []
  const bot = make({ store: spy.store, rateLimitPerIp: 3, onRateLimit: (x) => limited.push(x) })
  const send = (o) => bot.collect({ body: beacon(o), headers: { 'user-agent': 'UA', origin: ORIGIN }, ip: '7.7.7.7' })
  for (let i = 0; i < 5; i++) await send()
  await flush()
  assert.equal(spy.calls, 3)
  assert.equal(bot.stats.dropped, 2)
  assert.deepEqual(limited, [{ ip: '7.7.7.7', ua: 'UA' }])

  // khoá có siteId → site khác chưa chạm ngưỡng, nhưng cờ ip + ua vẫn đi theo
  const bot2 = make({ store: spy.store, rateLimitPerIp: 1, resolveSite: async () => ({ origins: [ORIGIN] }) })
  await bot2.collect({ body: beacon({ siteId: 'a' }), headers: { 'user-agent': 'UA' }, ip: '8.8.8.8' })
  await bot2.collect({ body: beacon({ siteId: 'a' }), headers: { 'user-agent': 'UA' }, ip: '8.8.8.8' })
  await bot2.collect({ body: beacon({ siteId: 'b' }), headers: { 'user-agent': 'UA' }, ip: '8.8.8.8' })
  await bot2.collect({ body: beacon({ siteId: 'b' }), headers: { 'user-agent': 'other' }, ip: '8.8.8.9' })
  await flush()
  assert.equal((await spy.store.getSession('b', SID)).signals['rate.ip-flood'], 1)
  assert.equal(spy.last.signals['rate.ip-flood'], undefined) // ip + ua khác
})

test('Origin lệch → server.origin-mismatch, bị giới hạn nhưng không ghi cờ ip-flood', async () => {
  const spy = spyStore()
  const bot = make({ store: spy.store, rateLimitPerIp: 1 })
  const send = (origin) => bot.collect({ body: beacon(), headers: { 'user-agent': 'UA', origin }, ip: '9.9.9.9' })
  await send('https://evil.example')
  await send('https://evil.example')
  await flush()
  assert.equal(spy.calls, 1)
  assert.equal(spy.last.signals['server.origin-mismatch'], 1)
  assert.equal(bot.stats.dropped, 1)

  const bot2 = make({ store: spy.store, rateLimitPerIp: 1 })
  await bot2.collect({ body: beacon(), headers: { 'user-agent': 'UA', origin: 'https://evil.example' }, ip: '9.9.9.9' })
  await bot2.collect({ body: beacon(), headers: { 'user-agent': 'UA', origin: 'https://evil.example' }, ip: '9.9.9.9' })
  await bot2.collect({ body: beacon({ siteId: 'demo' }), headers: { 'user-agent': 'UA', origin: ORIGIN }, ip: '9.9.9.10' })
  await flush()
  assert.equal(spy.last.signals['rate.ip-flood'], undefined)
})

test('trust proxy sai: mọi beacon 10.0.0.1 → onError 1 lần, không bỏ vì giới hạn IP, không ip-flood', async () => {
  const spy = spyStore()
  const errors = []
  const bot = make({ store: spy.store, maxQueue: 1e6, onError: (e) => errors.push(e.message) })
  for (let i = 0; i < 700; i++) await bot.collect({ body: beacon(), headers: { 'user-agent': 'UA', origin: ORIGIN }, ip: '10.0.0.1' })
  for (let i = 0; i < 100; i++) await bot.collect({ body: '{oops', ip: '10.0.0.1' })
  await bot.collect({ body: beacon(), headers: { 'user-agent': 'UA', origin: ORIGIN }, ip: '10.0.0.1' })
  await flush()
  assert.equal(errors.length, 1)
  assert.match(errors[0], /trust proxy/)
  assert.equal(bot.stats.dropped, 0)
  assert.equal(spy.calls, 701)
  assert.equal(spy.last.signals['rate.ip-flood'], undefined)
})

test('tự kiểm trust proxy: POST rác từ IP private (chưa qua validate) không tắt giới hạn theo IP', async () => {
  const errors = []
  const bot = make({ maxQueue: 1e6, onError: (e) => errors.push(e.message) })
  for (let i = 0; i < 600; i++) await bot.collect({ body: '{oops', ip: `10.0.${i >> 8}.${i & 255}` })
  for (let i = 0; i < 700; i++) await bot.collect({ body: beacon(), headers: { 'user-agent': 'UA', origin: ORIGIN }, ip: '1.2.3.4' })
  assert.deepEqual(errors.filter((e) => /trust proxy/.test(e)), [])
  assert.equal(bot.stats.dropped, 100)
})

test('tự kiểm trust proxy: 100.64/10 (CGNAT, EKS custom networking) và 169.254/16 cũng là IP nội bộ', async () => {
  for (const ip of ['100.64.0.1', '100.127.255.1', '169.254.1.1']) {
    const errors = []
    const bot = make({ maxQueue: 1e6, onError: (e) => errors.push(e.message) })
    for (let i = 0; i < 100; i++) await bot.collect({ body: beacon(), headers: { 'user-agent': 'UA', origin: ORIGIN }, ip })
    assert.match(errors.join('\n'), /trust proxy/, ip)
  }
})

test('tự kiểm trust proxy: đủ 1000 beacon mà IP public chiếm đa số → chốt; XFF private giả sau đó không tắt được', async () => {
  const errors = []
  const bot = make({ maxQueue: 1e6, onError: (e) => errors.push(e.message) })
  const send = (ip) => bot.collect({ body: beacon(), headers: { 'user-agent': 'UA', origin: ORIGIN }, ip })
  for (let i = 0; i < 1000; i++) await send(`1.2.${i >> 8}.${i & 255}`)
  for (let i = 0; i < 1100; i++) await send(`10.0.${i >> 8}.${i & 255}`)
  assert.deepEqual(errors.filter((e) => /trust proxy/.test(e)), [])
})

// Cloudflare / Fastly / Akamai không nằm trong ip.datacenter: nhận ra qua X-Forwarded-For mà IP đang dùng không phải khách
test('> 50% beacon có X-Forwarded-For mà IP không phải mục đầu (CDN trước, thiếu trust proxy) → onError 1 lần', async () => {
  const send = (bot, ip, xff) => bot.collect({ body: beacon(), headers: { 'user-agent': 'UA', origin: ORIGIN, 'x-forwarded-for': xff }, ip })
  const errors = []
  const bot = make({ maxQueue: 1e6, onError: (e) => errors.push(e.message) })
  for (let i = 0; i < 120; i++) await send(bot, '104.16.0.1', `14.0.0.${i}`)
  assert.equal(errors.filter((e) => /trust proxy/.test(e)).length, 1)

  // trust proxy đúng: IP = khách = mục đầu của XFF
  const ok = []
  const good = make({ maxQueue: 1e6, onError: (e) => ok.push(e.message) })
  for (let i = 0; i < 120; i++) await send(good, `14.0.0.${i}`, `14.0.0.${i}, 104.16.0.1`)
  assert.deepEqual(ok.filter((e) => /trust proxy/.test(e)), [])
})

// Endpoint khác domain: www / domain phụ chưa khai trong origins → mọi khách ở đó dính server.origin-mismatch mà không ai biết
test('≥ 20 beacon / 10 phút từ một Origin chưa khai → onError 1 lần nêu origin đó', async () => {
  const errors = []
  const bot = make({ maxQueue: 1e6, onError: (e) => errors.push(e.message) })
  const headers = { 'user-agent': 'UA', origin: 'https://www.shop.example', host: 'collector.example' }
  for (let i = 0; i < 19; i++) await bot.collect({ body: beacon(), headers, ip: `14.0.1.${i}` })
  assert.deepEqual(errors, [])
  for (let i = 19; i < 30; i++) await bot.collect({ body: beacon(), headers, ip: `14.0.1.${i}` })
  assert.equal(errors.length, 1)
  assert.match(errors[0], /https:\/\/www\.shop\.example/)
})

test('> 50% beacon từ IP datacenter (CDN / LB trước mà thiếu trust proxy) → onError 1 lần, chỉ cảnh báo', async () => {
  const p = join(await mkdtemp(join(tmpdir(), 'srv-geo-')), 'x.mmdb')
  await writeFile(p, 'x')
  const reader = { asn: () => ({ autonomousSystemNumber: 16509 }), country: () => ({ country: { isoCode: 'US' } }) }
  const spy = spyStore()
  const errors = []
  const bot = make({ store: spy.store, maxQueue: 1e6, geoip: { asnPath: p, countryPath: p, open: async () => reader }, onError: (e) => errors.push(e.message) })
  await bot.ready
  for (let i = 0; i < 150; i++) await bot.collect({ body: beacon(), headers: { 'user-agent': 'UA', origin: ORIGIN }, ip: `3.0.0.${i}` })
  await flush()
  assert.equal(errors.filter((e) => /datacenter/.test(e)).length, 1)
  assert.ok(spy.last.signals['ip.datacenter']) // không tắt tín hiệu theo IP
})

test('express: 204, 413, CORS chỉ khi khác domain và origin thuộc site', async (t) => {
  const bot = make()
  const h = expressHandlers(bot)
  const app = express()
  app.post('/bd/e', h.collect)
  app.options('/bd/e', h.collect)
  const server = app.listen(0)
  t.after(() => server.close())
  const url = `http://localhost:${server.address().port}/bd/e`
  const post = (body, origin) => fetch(url, { method: 'POST', body, headers: origin ? { origin } : {} })

  assert.equal((await post('x'.repeat(9000))).status, 413)
  let r = await post(beacon(), ORIGIN)
  assert.equal(r.status, 204)
  assert.equal(r.headers.get('access-control-allow-origin'), ORIGIN)
  r = await fetch(url, { method: 'OPTIONS', headers: { origin: ORIGIN, 'access-control-request-method': 'POST' } })
  assert.equal(r.status, 204)
  assert.equal(r.headers.get('access-control-allow-origin'), ORIGIN)
  r = await fetch(url, { method: 'OPTIONS', headers: { origin: 'https://evil.example' } })
  assert.equal(r.headers.get('access-control-allow-origin'), null)
  r = await post(beacon(), new URL(url).origin)
  assert.equal(r.status, 204)
  assert.equal(r.headers.get('access-control-allow-origin'), null)
})

test('load: 1000 beacon, p95 collect < 20 ms', async () => {
  const bot = make({ maxQueue: 100_000 })
  const times = []
  for (let i = 0; i < 1000; i++) {
    const t0 = performance.now()
    await bot.collect({ body: beacon({ sessionId: crypto.randomUUID() }), headers: { origin: ORIGIN }, ip: `1.1.${i >> 8}.${i & 255}` })
    times.push(performance.now() - t0)
  }
  await flush()
  times.sort((a, b) => a - b)
  assert.ok(times[949] < 20, `p95 = ${times[949]} ms`)
})

test('path dài hơn 2048 → vẫn nhận beacon (cắt path), không tính là beacon hỏng', async () => {
  const spy = spyStore()
  const bot = make({ store: spy.store })
  await bot.collect({ body: beacon({ path: '/' + 'a'.repeat(3000) }), headers: { 'user-agent': 'UA', origin: ORIGIN }, ip: '9.9.9.9' })
  await flush()
  assert.equal(spy.calls, 1)
})

test('100 beacon lệch phiên bản từ một IP (client cache cũ) → bỏ, nhưng beacon hợp lệ cùng IP vẫn nhận', async () => {
  const spy = spyStore()
  const bot = make({ store: spy.store })
  const h = { 'user-agent': 'UA', origin: ORIGIN }
  for (let i = 0; i < 100; i++) await bot.collect({ body: beacon({ v: '0.1.0' }), headers: h, ip: '9.9.9.9' })
  await bot.collect({ body: beacon(), headers: h, ip: '9.9.9.9' })
  await flush()
  assert.equal(spy.calls, 1)
})

test('IPv6: hạn mức theo /64 — bot đổi địa chỉ trong cùng /64 vẫn bị giới hạn', async () => {
  const bot = make({ rateLimitPerIp: 1 })
  const h = { 'user-agent': 'UA', origin: ORIGIN }
  await bot.collect({ body: beacon(), headers: h, ip: '2001:db8:1:2::1' })
  await bot.collect({ body: beacon(), headers: h, ip: '2001:0db8:0001:0002:ffff::9' })
  await bot.collect({ body: beacon(), headers: h, ip: '2001:db8:1:3::1' }) // /64 khác
  await flush()
  assert.equal(bot.stats.dropped, 1)
})

test('Origin: null (sendBeacon no-cors trên trang Referrer-Policy: no-referrer) → không server.origin-mismatch, không ghi cờ ip-flood', async () => {
  const spy = spyStore()
  const bot = make({ store: spy.store, rateLimitPerIp: 1 })
  const send = () => bot.collect({ body: beacon(), headers: { 'user-agent': 'UA', origin: 'null', host: 'shop.example' }, ip: '9.9.9.9' })
  await send()
  await send()
  await flush()
  assert.equal(spy.last.signals['server.origin-mismatch'], undefined)
  await bot.collect({ body: beacon(), headers: { 'user-agent': 'UA', origin: ORIGIN }, ip: '9.9.9.10' })
  await flush()
  assert.equal(spy.last.signals['rate.ip-flood'], undefined) // site khác cũng tạo được Origin: null → không tin để ghi cờ
})

test('UA dài bị cắt 1024 ký tự ở mọi chỗ: session lưu UA cắt, getVerdict với UA gốc vẫn khớp', async () => {
  const store = memoryStore()
  const bot = make({ store })
  const ua = 'Mozilla/5.0 ' + 'x'.repeat(10_000)
  await bot.collect({ body: beacon(), headers: { 'user-agent': ua }, ip: '1.2.3.4' })
  await flush()
  assert.equal((await store.getSession('demo', SID)).ua.length, 1024)
  assert.ok(await bot.getVerdict({ siteId: 'demo', sessionId: SID, ua }))
})

test('IP chuẩn hoá: bỏ port, chữ thường', async () => {
  const store = memoryStore()
  const bot = make({ store })
  await bot.collect({ body: beacon(), headers: { 'user-agent': 'UA' }, ip: '1.2.3.4:5678' })
  await bot.collect({ body: beacon({ sessionId: VID }), headers: { 'user-agent': 'UA' }, ip: '2001:DB8::1' })
  await flush()
  assert.equal((await store.getSession('demo', SID)).ip, '1.2.3.4')
  assert.equal((await store.getSession('demo', VID)).ip, '2001:db8::1')
})

test('trapHit: siteId dài > 128 → không gọi resolveSite', async () => {
  let calls = 0
  const bot = make({ resolveSite: async () => (calls++, null) })
  await bot.trapHit({ siteId: 'x'.repeat(129), ip: '1.2.3.4', ua: 'UA', token: 's' })
  assert.equal(calls, 0)
})
