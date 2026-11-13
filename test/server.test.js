import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { createBotServer, memoryStore } from '@tung/bot-server'

const SID = '11111111-1111-4111-8111-111111111111'
const beacon = (o = {}) => JSON.stringify({ v: '0.1.0', siteId: 'demo', type: 'load', visitorId: 'v1', sessionId: SID, ...o })
const make = (o = {}) => createBotServer({ store: memoryStore(), resolveSite: async (id) => (id === 'demo' ? { origins: [] } : null), ...o })
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }

test('beacon hợp lệ → session, onSessionChange lần đầu với prevType null, getVerdict có nhãn', async () => {
  const changes = []
  const bot = make({ onSessionChange: (s, prev) => changes.push([s.type, prev]) })
  await bot.collect({ body: beacon(), headers: { 'user-agent': 'UA' }, ip: '1.2.3.4' })
  await flush()
  assert.deepEqual(changes, [['human', null]])
  assert.equal((await bot.getVerdict({ siteId: 'demo', sessionId: SID })).type, 'human')
  assert.equal((await bot.getVerdict({ siteId: 'demo', visitorId: 'v1' })).type, 'human')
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
