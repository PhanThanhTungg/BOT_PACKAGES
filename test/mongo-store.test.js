import { describe, test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createBotServer, toFeatures } from '@phanthanhtungg/bot-server'

// mvp2/07 §Test case — examples/mongo-store với Mongo thật, 2 "instance" bot-server (mỗi instance một store, chung DB).
// Chạy khi có MONGO_URL (vd. docker run -p 27017:27017 mongo:7; MONGO_URL=mongodb://127.0.0.1:27017)
const MONGO_URL = process.env.MONGO_URL
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const HDR = { 'user-agent': UA, 'accept-language': 'vi', 'accept-encoding': 'gzip', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'empty', 'sec-ch-ua': '"Chromium";v="124"', 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"' }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

describe('mongo-store', { skip: !MONGO_URL && 'không có MONGO_URL' }, () => {
  let client, db, mongoStore, dailyStats
  before(async () => {
    ;({ mongoStore, dailyStats } = await import('../examples/mongo-store/index.js'))
    const { MongoClient } = await import('mongodb')
    client = await new MongoClient(MONGO_URL).connect()
    db = client.db('bd_test_' + randomUUID().slice(0, 8))
  })
  after(async () => { try { await db?.dropDatabase() } finally { await client?.close() } })

  // Hai instance dùng chung DB; changes ghi mọi lần onSessionChange
  let n = 0
  function cluster(o = {}) {
    const changes = []
    const statsName = 'dailyStats' + ++n
    const stats = dailyStats(db, { collection: statsName })
    const make = () => {
      const store = mongoStore({ db, batchMs: 50, ...o })
      const bot = createBotServer({ store, lists: false, concurrency: 200, resolveSite: async () => ({ origins: [] }), onSessionChange: async (s, prev) => { changes.push([s.sessionId, prev, s.type]); await stats(s, prev) } })
      return { bot, store }
    }
    return { a: make(), b: make(), changes, statsName }
  }
  const send = (bot, sid, signals = {}, { ua = UA, type = 'load' } = {}) =>
    bot.collect({ body: JSON.stringify({ v: '1.0.0', siteId: 'demo', type, visitorId: sid, sessionId: sid, pageviewId: randomUUID(), signals }), headers: { ...HDR, 'user-agent': ua }, ip: '203.0.113.' + Math.floor(Math.random() * 200 + 1) })
  const settle = async (...nodes) => { for (const n of nodes) { await n.bot.close(); await n.store.close() } }
  const day = (s) => new Date(s.firstSeen).toISOString().slice(0, 10)

  test('hai beacon cùng session (mới) gửi song song tới 2 instance → cả hai tín hiệu đều có', async () => {
    const { a, b } = cluster()
    const sid = randomUUID()
    await Promise.all([send(a.bot, sid, { webdriver: true }), send(b.bot, sid, { cdp: true })])
    await settle(a, b)
    const s = await a.store.getSession('demo', sid)
    assert.equal(s.signals['client.webdriver'], 1)
    assert.equal(s.signals['client.cdp'], 1)
    assert.equal(s.pageviews, 2)
    assert.equal(a.bot.stats.sessionMismatch + b.bot.stats.sessionMismatch, 0)
  })

  test('session mới ra human → onSessionChange(s, null) một lần; human → bot ở 2 instance cùng lúc → đổi đúng một lần; dailyStats khớp', async () => {
    const { a, b, changes, statsName } = cluster()
    const sid = randomUUID()
    await send(a.bot, sid)
    await sleep(150)
    assert.deepEqual(changes, [[sid, null, 'human']])
    await Promise.all([send(a.bot, sid, { webdriver: true }), send(b.bot, sid, { webdriver: true })])
    await settle(a, b)
    assert.deepEqual(changes, [[sid, null, 'human'], [sid, 'human', 'bot']])
    const s = await a.store.getSession('demo', sid)
    assert.equal(s.type, 'bot')
    const st = await db.collection(statsName).findOne({ _id: `demo:${day(s)}` })
    assert.equal(st.human, 0)
    assert.equal(st.bot, 1)
  })

  test('session bot nhận beacon sạch → vẫn bot; Googlebot xác thực sau suspicious → good-bot', async () => {
    const { a, b } = cluster()
    const sid = randomUUID()
    await send(a.bot, sid, { webdriver: true })
    await sleep(150)
    await send(b.bot, sid)
    await settle(a, b)
    assert.equal((await a.store.getSession('demo', sid)).type, 'bot')

    const g = randomUUID()
    const base = { siteId: 'demo', sessionId: g, visitorId: g, ip: '66.249.66.1', ua: 'Googlebot', signals: {}, counters: {}, pageviews: 1, leaves: 0, firstSeen: Date.now(), lastSeen: Date.now() }
    const s1 = await a.store.mergeSession(base)
    assert.deepEqual(await a.store.raiseType(s1, 'suspicious', 1, 40), { prevType: null })
    const s2 = await b.store.mergeSession({ ...base, pageviews: 0, verifiedBot: 'googlebot' })
    assert.equal(s2.verifiedBot, 'googlebot')
    assert.deepEqual(await b.store.raiseType(s2, 'good-bot', 4, 40), { prevType: 'suspicious' })
    assert.equal((await a.store.getSession('demo', g)).type, 'good-bot')
    await settle(a, b)
  })

  test('lô có một beacon lệch UA → chỉ beacon đó bị bỏ, các beacon khác trong lô vẫn ghi', async () => {
    const { a } = cluster({ batchMs: 200 })
    const [s, t, u] = [randomUUID(), randomUUID(), randomUUID()]
    await send(a.bot, s)
    await sleep(400)
    await Promise.all([send(a.bot, s, {}, { ua: UA.replace('124', '125') }), send(a.bot, t), send(a.bot, u)])
    await settle(a)
    assert.equal(a.bot.stats.sessionMismatch, 1)
    const gs = await a.store.getSession('demo', s)
    assert.equal(gs.ua, UA)
    assert.equal(gs.pageviews, 1)
    assert.ok(await a.store.getSession('demo', t))
    assert.ok(await a.store.getSession('demo', u))
  })

  test('session tạo 23:59, thành bot 00:01 → dailyStats trừ / cộng cùng ngày firstSeen, không ngày nào âm', async () => {
    const stats = dailyStats(db, { collection: 'dailyStatsMidnight' })
    const firstSeen = Date.UTC(2026, 10, 13, 23, 59)
    await stats({ siteId: 'demo', firstSeen, type: 'human' }, null)
    await stats({ siteId: 'demo', firstSeen, type: 'bot', lastSeen: Date.UTC(2026, 10, 14, 0, 1) }, 'human')
    const rows = await db.collection('dailyStatsMidnight').find().toArray()
    assert.deepEqual(rows.map(({ _id, human, bot }) => [_id, human, bot]), [['demo:2026-11-13', 0, 1]])
  })

  test('đóng khi còn lô chờ (SIGTERM): bot.close() + store.close() ghi hết trước khi thoát', async () => {
    const { a } = cluster({ batchMs: 1000 })
    const sids = Array.from({ length: 50 }, () => randomUUID())
    for (const sid of sids) await send(a.bot, sid)
    await sleep(50)
    assert.equal(await db.collection('sessions').countDocuments({ sessionId: { $in: sids } }), 0) // vẫn nằm trong lô
    await settle(a)
    assert.equal(await db.collection('sessions').countDocuments({ sessionId: { $in: sids }, typeRank: { $gte: 0 } }), 50)
  })

  test('khoá có dấu chấm / $ và UA bắt đầu bằng $ lưu đúng; asns tối đa 5; idle / markLogged cho job features', async () => {
    const store = mongoStore({ db, batchMs: 10 })
    const sid = randomUUID()
    const d = { siteId: 'demo', sessionId: sid, visitorId: sid, ip: '1.1.1.1', ua: '$ua', signals: { 'client.webdriver': 1, $x: 1 }, counters: { 'form:login': 1 }, pageviews: 1, leaves: 0, firstSeen: 1000, lastSeen: 1000, headerSig: 'host,$y' }
    for (let asn = 1; asn <= 7; asn++) await store.mergeSession({ ...d, asn, firstSeen: 1000 - asn, lastSeen: 1000 + asn })
    const s = await store.getSession('demo', sid)
    assert.equal(s.ua, '$ua')
    assert.equal(s.headerSig, 'host,$y')
    assert.deepEqual(s.signals, { 'client.webdriver': 7, $x: 7 })
    assert.deepEqual(s.counters, { 'form:login': 7 })
    assert.deepEqual(s.asns, [1, 2, 3, 4, 5])
    assert.equal(s.firstSeen, 993)
    assert.equal(s.lastSeen, 1007)
    assert.equal(s.typeRank, -1)
    assert.ok(toFeatures(s))
    await store.ensureIndexes()
    assert.ok((await store.idle(2000)).some((x) => x.sessionId === sid))
    await store.markLogged(s, Date.now())
    assert.ok(!(await store.idle(2000)).some((x) => x.sessionId === sid))
  })

  test('mvp3/02 §1: bx nối theo thứ tự, giữ 10 phần tử đầu; delta không có bx không đổi mảng', async () => {
    const store = mongoStore({ db, batchMs: 20 })
    const sid = randomUUID()
    const d = (o) => ({ siteId: 'demo', sessionId: sid, ua: UA, signals: {}, counters: {}, pageviews: 0, leaves: 1, firstSeen: 1000, lastSeen: 1000, ...o })
    for (let i = 1; i <= 12; i++) await store.mergeSession(d({ bx: { mN: i, kN: 0, sN: 0 } }))
    await store.mergeSession(d({}))
    await store.close()
    const s = await store.getSession('demo', sid)
    assert.deepEqual(s.bx.map((x) => x.mN), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    assert.deepEqual(toFeatures(s).bx.length, 10)
  })

  test('mvp4/02 §2: navLoads / directLoads cộng dồn; delta thiếu trường không đổi', async () => {
    const store = mongoStore({ db, batchMs: 20 })
    const sid = randomUUID()
    const d = (o) => ({ siteId: 'demo', sessionId: sid, ua: UA, signals: {}, counters: {}, pageviews: 1, leaves: 0, firstSeen: 1000, lastSeen: 1000, ...o })
    await store.mergeSession(d({ navLoads: 1, directLoads: 1 }))
    await store.mergeSession(d({ navLoads: 1, directLoads: 0 }))
    await store.mergeSession(d({}))
    await store.close()
    const s = await store.getSession('demo', sid)
    assert.deepEqual([s.navLoads, s.directLoads], [2, 1])
  })
})
