import test from 'node:test'
import assert from 'node:assert/strict'
import { memoryStore } from '@phanthanhtungg/bot-server'

const delta = (o = {}) => ({
  siteId: 's', sessionId: 'a', visitorId: 'v', ip: '1.1.1.1', ua: 'UA',
  signals: {}, counters: {}, pageviews: 1, leaves: 0, firstSeen: 100, lastSeen: 100, ...o,
})

test('mergeSession: tạo mới typeRank -1, cộng dồn, min/max thời gian, định danh chỉ ghi lần đầu', async () => {
  const st = memoryStore()
  const a = await st.mergeSession(delta({ signals: { x: 1 }, counters: { c: 2 } }))
  assert.equal(a.typeRank, -1)
  assert.equal(a.type, null)
  const b = await st.mergeSession(delta({ ip: '2.2.2.2', signals: { x: 1, y: 1 }, counters: { c: 3 }, leaves: 1, firstSeen: 50, lastSeen: 200 }))
  assert.deepEqual(b.signals, { x: 2, y: 1 })
  assert.deepEqual(b.counters, { c: 5 })
  assert.equal(b.pageviews, 2)
  assert.equal(b.leaves, 1)
  assert.equal(b.firstSeen, 50)
  assert.equal(b.lastSeen, 200)
  assert.equal(b.ip, '1.1.1.1')
})

test('raiseType: chỉ nâng khi hạng lớn hơn, luôn giữ score lớn nhất', async () => {
  const st = memoryStore()
  const s = await st.mergeSession(delta())
  assert.deepEqual(await st.raiseType(s, 'human', 0, 10), { prevType: null })
  assert.equal(await st.raiseType(s, 'human', 0, 5), null)
  assert.deepEqual(await st.raiseType(s, 'bot', 4, 90), { prevType: 'human' })
  assert.equal(await st.raiseType(s, 'suspicious', 1, 95), null)
  const got = await st.getSession('s', 'a')
  assert.equal(got.type, 'bot')
  assert.equal(got.score, 95)
})

test('trả bản sao, sửa ngoài không đổi store', async () => {
  const st = memoryStore()
  const s = await st.mergeSession(delta())
  s.signals.x = 99
  assert.deepEqual((await st.getSession('s', 'a')).signals, {})
})

test('findLatestByVisitor: session mới nhất, lọc theo sinceMs', async () => {
  const st = memoryStore()
  await st.mergeSession(delta({ sessionId: 'a', lastSeen: 100 }))
  await st.mergeSession(delta({ sessionId: 'b', lastSeen: 300 }))
  assert.equal((await st.findLatestByVisitor('s', 'v', 0)).sessionId, 'b')
  assert.equal(await st.findLatestByVisitor('s', 'v', 400), null)
  assert.equal(await st.getSession('s', 'zzz'), null)
})

test('mergeSession: sessionId đã có với ua khác → null, không ghi (mvp2/02 §1)', async () => {
  const st = memoryStore()
  await st.mergeSession(delta({ signals: { x: 1 } }))
  assert.equal(await st.mergeSession(delta({ ua: 'Other', signals: { x: 1 } })), null)
  const s = await st.getSession('s', 'a')
  assert.deepEqual(s.signals, { x: 1 })
  assert.equal(s.pageviews, 1)
})

test('findLatestByVisitor không giữ session đã bị đẩy khỏi LRU (RAM tối đa `max` session)', async () => {
  const st = memoryStore({ max: 2 })
  const d = (sid, vid) => ({ siteId: 's', sessionId: sid, visitorId: vid, ua: 'UA', signals: {}, counters: {}, pageviews: 1, leaves: 0, firstSeen: 1, lastSeen: 1 })
  await st.mergeSession(d('a1', 'A'))
  await st.mergeSession(d('b1', 'B'))
  await st.mergeSession(d('b2', 'B')) // đẩy a1 khỏi sessions; latest vẫn còn khoá A
  assert.equal(await st.getSession('s', 'a1'), null)
  assert.equal(await st.findLatestByVisitor('s', 'A', 0), null)
  assert.equal((await st.findLatestByVisitor('s', 'B', 0)).sessionId, 'b2')
})
