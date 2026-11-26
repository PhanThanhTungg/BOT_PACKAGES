import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setImmediate as tick } from 'node:timers/promises'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'
import { featuresJob, memorySessions, rescoreWith, IDLE_MS } from '../examples/express-demo/features.js'

// mvp2/06 §Test case — job mẫu của express-demo
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const HDR = { 'user-agent': UA, 'accept-language': 'vi', 'accept-encoding': 'gzip', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'empty', 'sec-ch-ua': '"Chromium";v="124"', 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"' }
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }

async function setup(o = {}) {
  const store = memoryStore()
  const sessions = memorySessions(store)
  const bot = createBotServer({ store, lists: false, resolveSite: async () => ({ origins: [] }), onSessionChange: (s) => sessions.track(s) })
  const rows = []
  const job = featuresJob({ sessions, write: async (r) => { rows.push(r) }, ...o })
  const visit = async (signals = {}) => {
    const sid = randomUUID()
    await bot.collect({ body: JSON.stringify({ v: '1.0.0', siteId: 'demo', type: 'load', visitorId: randomUUID(), sessionId: sid, pageviewId: randomUUID(), signals }), headers: HDR, ip: '203.0.113.7' })
    await flush()
    return (await store.getSession('demo', sid))
  }
  return { visit, job, rows }
}

test('session nghỉ 30 phút → đúng 1 bản ghi features, chạy lại không ghi trùng', async () => {
  const { visit, job, rows } = await setup()
  const s = await visit({ webdriver: true })
  assert.equal(s.type, 'bot')
  await job(s.lastSeen + IDLE_MS - 1000) // chưa đủ 30 phút
  assert.equal(rows.length, 0)
  await job(s.lastSeen + IDLE_MS + 1000)
  await job(s.lastSeen + IDLE_MS + 61_000)
  await job(s.lastSeen + IDLE_MS + 121_000)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].sessionId, s.sessionId)
  assert.equal(rows[0].sampleRate, 1)
  assert.ok(!JSON.stringify(rows[0]).includes('203.0.113.7') && !('visitorId' in rows[0]))
})

test('rescore: bot đóng context sau 3 trang (không leave) → features ghi nhãn sau khi xét no-leave, onSessionChange được gọi', async (t) => {
  const store = memoryStore()
  const sessions = memorySessions(store)
  const changes = []
  const bot = createBotServer({ store, lists: false, resolveSite: async () => ({ origins: [] }), onSessionChange: (s, p) => { sessions.track(s); changes.push(`${p}→${s.type}`) } })
  const rows = []
  const job = featuresJob({ sessions, write: async (r) => { rows.push(r) }, rescore: rescoreWith(bot, store) })
  const sid = randomUUID(), vid = randomUUID()
  for (let i = 0; i < 3; i++) await bot.collect({ body: JSON.stringify({ v: '1.0.0', siteId: 'demo', type: 'load', visitorId: vid, sessionId: sid, pageviewId: randomUUID(), signals: { tampered: ['plugins'] } }), headers: HDR, ip: '203.0.113.7' })
  await flush()
  assert.equal((await store.getSession('demo', sid)).type, 'suspicious') // tampered-api 60: một họ trực tiếp
  const now = Date.now() + IDLE_MS + 1000
  const real = Date.now
  Date.now = () => now
  t.after(() => { Date.now = real })
  await job(now)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].type, 'bot')
  assert.ok(rows[0].signals['behavior.no-leave'])
  assert.deepEqual(changes, ['null→suspicious', 'suspicious→bot'])
})

test('human không đơn / nhãn: ~10% được ghi, sampleRate = 0.1; có nhãn → 100%', async () => {
  let r = 0
  const labeled = new Set()
  const { visit, job, rows } = await setup({ random: () => (r++ % 10) / 10, keep: async (s) => labeled.has(s.sessionId) })
  const all = []
  for (let i = 0; i < 20; i++) all.push(await visit())
  assert.ok(all.every((s) => s.type === 'human'))
  labeled.add(all[5].sessionId)
  await job(Date.now() + IDLE_MS + 1000)
  await job(Date.now() + IDLE_MS + 61_000)
  const human = rows.filter((x) => x.sampleRate === 0.1)
  assert.equal(human.length, 2) // random() = 0 hai lần trong 20 lượt
  assert.deepEqual(rows.filter((x) => x.sampleRate === 1).map((x) => x.sessionId), [all[5].sessionId])
})

test('mvp2.1/01 §3: 100 session human có tín hiệu đối chứng → ghi đủ 100 bản ghi, sampleRate = 1; id đối chứng là tham số', async () => {
  for (const control of [undefined, 'shop.order']) {
    const id = control ?? 'demo.login-ok'
    const store = memoryStore()
    const sessions = memorySessions(store)
    const bot = createBotServer({ store, lists: false, resolveSite: async () => ({ origins: [] }), onSessionChange: (s) => sessions.track(s), extraSignals: { [id]: { weight: 0, group: 'env' } } })
    const rows = []
    const job = featuresJob({ sessions, write: async (r) => { rows.push(r) }, random: () => 0.99, ...(control && { control }) })
    for (let i = 0; i < 100; i++) {
      const sid = randomUUID()
      await bot.collect({ body: JSON.stringify({ v: '1.0.0', siteId: 'demo', type: 'load', visitorId: sid, sessionId: sid, pageviewId: sid, signals: {} }), headers: HDR, ip: `198.51.100.${i + 1}` }) // IP riêng: không rate.single-page-sessions
      await flush()
      assert.equal((await bot.addSignals({ siteId: 'demo', sessionId: sid, signals: [id] })).type, 'human')
    }
    const other = randomUUID() // human không đối chứng: random 0.99 ≥ 0.1 → không ghi
    await bot.collect({ body: JSON.stringify({ v: '1.0.0', siteId: 'demo', type: 'load', visitorId: other, sessionId: other, pageviewId: other, signals: {} }), headers: HDR, ip: '203.0.113.8' })
    await flush()
    await job(Date.now() + IDLE_MS + 1000)
    assert.equal(rows.length, 100, id)
    assert.ok(rows.every((r) => r.sampleRate === 1 && r.signals[id]))
  }
})
