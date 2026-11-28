import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setImmediate as tick } from 'node:timers/promises'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'

// mvp2/07 §1. Test với Redis thật chạy khi có REDIS_URL (vd. docker run -p 6390:6379 redis:7-alpine; REDIS_URL=redis://127.0.0.1:6390)
const REDIS_URL = process.env.REDIS_URL
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const beacon = (sid) => JSON.stringify({ v: '1.0.0', siteId: 'demo', type: 'load', visitorId: sid, sessionId: sid, pageviewId: randomUUID() })
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }
// Beacon đi qua Redis thật (vài round-trip) → chờ tới khi session được ghi, tối đa 2 giây
const waitSession = async (store, sid) => {
  for (let i = 0; i < 100; i++) { const s = await store.getSession('demo', sid); if (s) return s; await new Promise((r) => setTimeout(r, 20)) }
}
const make = (o) => createBotServer({ lists: false, resolveSite: async () => ({ origins: [] }), ...o })

// Client kiểu ioredis đã mất kết nối mà còn offline queue: mọi lệnh treo mãi
class HangingRedis {
  status = 'reconnecting'
  defineCommand(name) { this[name] = () => new Promise(() => {}) }
  multi() { const m = new Proxy({}, { get: (_, k) => (k === 'exec' ? () => new Promise(() => {}) : () => m) }); return m }
  set() { return new Promise(() => {}) }
  get() { return new Promise(() => {}) }
  del() { return new Promise(() => {}) }
}

test('Redis treo: collect vẫn resolve nhanh, beacon vẫn xử lý, rate limit chuyển sang bản memory', async () => {
  const store = memoryStore()
  const bot = make({ store, redis: new HangingRedis(), rateLimitPerIp: 2 })
  const sid = randomUUID()
  const t0 = Date.now()
  for (let i = 0; i < 3; i++) await bot.collect({ body: beacon(sid), headers: { 'user-agent': UA }, ip: '1.2.3.4' })
  assert.ok(Date.now() - t0 < 1000, `collect chậm ${Date.now() - t0} ms`)
  assert.equal(bot.stats.dropped, 1)
  for (let i = 0; i < 10; i++) { await flush(); await new Promise((r) => setTimeout(r, 60)) }
  assert.equal((await store.getSession('demo', sid))?.pageviews, 2)
})

test('Redis treo: trapHit không treo, cờ đọc lỗi = không có cờ', async () => {
  const bot = make({ store: memoryStore(), redis: new HangingRedis() })
  const t0 = Date.now()
  await bot.trapHit({ siteId: 'demo', ip: '1.2.3.4', ua: UA, token: 's' })
  assert.ok(Date.now() - t0 < 1000)
})

test('lời giải đã claim lúc Redis lỗi → Redis lên lại vẫn không claim được lần hai', async () => {
  const { sharedState } = await import('../packages/bot-server/src/store/shared-state.js')
  let up = false
  const seen = new Set()
  const redis = { set: async (k) => { if (!up) throw new Error('down'); if (seen.has(k)) return null; seen.add(k); return 'OK' } }
  const used = sharedState({ redis, report: () => {} }).flags('ch', { max: 10, ttl: 60_000 })
  assert.equal(await used.claim('salt'), true)
  up = true
  assert.equal(await used.claim('salt'), false)
})

test('Redis thật: hạn mức và cờ dùng chung giữa 2 instance; tắt Redis giữa chừng vẫn chạy', { skip: !REDIS_URL && 'cần REDIS_URL' }, async (t) => {
  const { default: Redis } = await import('ioredis')
  const redis = new Redis(REDIS_URL, { commandTimeout: 50, enableOfflineQueue: false, maxRetriesPerRequest: 0, lazyConnect: true })
  t.after(() => redis.disconnect())
  await redis.connect()
  const old = await redis.keys('bd:*') // chỉ khoá của bot-server — không flushdb: REDIS_URL có thể là Redis dùng chung
  if (old.length) await redis.del(old)
  const store = memoryStore()
  const a = make({ store, redis, rateLimitPerIp: 3 })
  const b = make({ store, redis, rateLimitPerIp: 3 })
  const ip = '5.6.7.8'

  // Hạn mức tính trên tổng 2 instance: 4 beacon chia đều → bỏ 1
  for (const bot of [a, b, a, b]) await bot.collect({ body: beacon(randomUUID()), headers: { 'user-agent': UA }, ip })
  assert.equal(a.stats.dropped + b.stats.dropped, 1)

  // Cờ bẫy ghi ở A, beacon tới B → honeypot.ip-ua
  await a.trapHit({ siteId: 'demo', ip: '9.9.9.9', ua: UA, token: 's' })
  const sid = randomUUID()
  await b.collect({ body: beacon(sid), headers: { 'user-agent': UA }, ip: '9.9.9.9' })
  assert.equal((await waitSession(store, sid)).signals['honeypot.ip-ua'], 1)

  // Cờ rate.ip-flood ghi ở instance bị vượt, instance kia đọc được
  assert.equal(await redis.exists(`bd:flood:${ip}\n` + (await import('node:crypto')).hash('sha1', UA, 'base64')), 1)

  // PoW (mvp2/03): giải ở A, gửi lại lời giải ở B → từ chối nhờ SET NX trên Redis
  const pa = make({ store, redis, clearanceSecret: 'k', challengeDifficulty: { suspicious: 2000 } })
  const pb = make({ store, redis, clearanceSecret: 'k', challengeDifficulty: { suspicious: 2000 } })
  const c = await pa.issueChallenge({ siteId: 'demo', ua: UA, ip })
  let n = 0
  while ((await import('node:crypto')).hash('sha256', c.salt + n) !== c.challenge) n++
  const sol = { siteId: 'demo', salt: c.salt, number: n, signature: c.signature, exp: c.exp, ua: UA, ip }
  assert.ok(await pa.redeemChallenge(sol))
  assert.equal(await pb.redeemChallenge(sol), false)

  // mvp2/05: key sai đếm chung — 3 IP vào A, 2 IP vào B cùng một tài khoản → B thấy auth.key-targeted; Redis chỉ có hash
  const mw = (bot) => bot.middleware({ siteId: 'demo', authKey: (req) => req.body.email })
  const [ma, mb] = [mw(a), mw(b)]
  const req = (ip2) => ({ headers: { 'user-agent': UA }, ip: ip2, method: 'POST', path: '/login', body: { email: 'Victim@x.vn' } })
  for (const [m, bot, i] of [[ma, a, 1], [ma, a, 2], [ma, a, 3], [mb, b, 4], [mb, b, 5]]) {
    const r = req(`20.0.0.${i}`)
    await m(r, {}, () => {})
    bot.reportOutcome(r, { ok: false, key: r.body.email })
  }
  await new Promise((r) => setTimeout(r, 200))
  const last = req('20.0.0.9')
  await mb(last, {}, () => {})
  assert.ok(last.bot.reasons.includes('auth.key-targeted'))
  const keys = await redis.keys('bd:af-*')
  assert.ok(keys.length && !keys.some((k) => /victim/i.test(k)))
  for (const k of keys.filter((k) => !k.includes('af-r'))) assert.ok(!(await redis.smembers(k)).some((m) => /victim/i.test(m)), `email dạng rõ trong ${k}`)
  const ttl = await redis.ttl(keys.find((k) => k.startsWith('bd:af-k:')))
  assert.ok(ttl > 0 && ttl <= 900)

  redis.disconnect()
  const t0 = Date.now()
  const sid2 = randomUUID()
  await a.collect({ body: beacon(sid2), headers: { 'user-agent': UA }, ip: '10.0.0.1' })
  assert.ok(Date.now() - t0 < 1000)
  assert.equal((await waitSession(store, sid2))?.pageviews, 1)
})

// Lệnh trả lỗi sau 80 ms (quá 50 ms): wrapper đã đếm vào RAM, lỗi tới muộn không được đếm thêm lần nữa
const late = () => new Promise((_, rej) => setTimeout(() => rej(new Error('Command timed out')), 80))
class SlowRedis {
  status = 'ready'
  defineCommand(name) { this[name] = late }
  multi() { const m = new Proxy({}, { get: (_, k) => (k === 'exec' ? late : () => m) }); return m }
  set = late; get = late; del = late; eval = late
}
const fast = () => Promise.reject(new Error('ECONNREFUSED'))
class DeadRedis {
  status = 'ready'
  defineCommand(name) { this[name] = fast }
  multi() { const m = new Proxy({}, { get: (_, k) => (k === 'exec' ? fast : () => m) }); return m }
  set = fast; get = fast; del = fast; eval = fast
}

test('Redis chậm: mỗi penalty đếm 1 lần trong RAM, không đếm đôi', async () => {
  const { sharedState } = await import('../packages/bot-server/src/store/shared-state.js')
  const pv = sharedState({ redis: new SlowRedis(), report: () => {} }).limiter('pv', 1, 60)
  await pv.penalty('k')
  await pv.penalty('k')
  await new Promise((r) => setTimeout(r, 150))
  assert.equal((await pv.get('k')).consumedPoints, 2)
})

test('Redis lỗi ngay: bộ đếm báo onError và ngắt (không bị insurance nuốt lỗi)', async () => {
  const { sharedState } = await import('../packages/bot-server/src/store/shared-state.js')
  const errors = []
  const s = sharedState({ redis: new DeadRedis(), report: (e) => errors.push(e) })
  const c = s.limiter('c', 1, 60)
  for (let i = 0; i < 3; i++) await c.penalty('k')
  assert.equal(errors.length, 1)
  assert.equal((await c.get('k')).consumedPoints, 3)
})
