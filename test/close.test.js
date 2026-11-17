import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'

// mvp2/07 §4 — bot.close(): ngừng nhận beacon, xử lý hết hàng đợi trong RAM rồi mới resolve
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const beacon = (sid) => JSON.stringify({ v: '0.1.0', siteId: 'demo', type: 'load', visitorId: sid, sessionId: sid, pageviewId: randomUUID() })

test('close() chờ hàng đợi xử lý xong; beacon sau close bị bỏ', async () => {
  const mem = memoryStore()
  // Store chậm: mỗi lần ghi 20 ms → 40 beacon / 4 worker ≈ 200 ms hàng đợi
  const store = { ...mem, mergeSession: async (d) => { await new Promise((r) => setTimeout(r, 20)); return mem.mergeSession(d) } }
  const bot = createBotServer({ store, lists: false, concurrency: 4, resolveSite: async () => ({ origins: [] }) })
  const sids = Array.from({ length: 40 }, () => randomUUID())
  for (const sid of sids) await bot.collect({ body: beacon(sid), headers: { 'user-agent': UA }, ip: '203.0.113.' + (sids.indexOf(sid) + 1) })
  assert.equal((await Promise.all(sids.map((s) => mem.getSession('demo', s)))).filter(Boolean).length < 40, true)
  const t0 = Date.now()
  await bot.close()
  assert.ok(Date.now() - t0 >= 100, 'close resolve trước khi hàng đợi xong')
  assert.equal((await Promise.all(sids.map((s) => mem.getSession('demo', s)))).filter(Boolean).length, 40)
  const late = randomUUID()
  await bot.collect({ body: beacon(late), headers: { 'user-agent': UA }, ip: '203.0.113.99' })
  await bot.close()
  await new Promise((r) => setTimeout(r, 50))
  assert.equal(await mem.getSession('demo', late), null)
})

test('beacon đang chờ resolveSite lúc close() → không vào hàng đợi sau khi close resolve', async () => {
  const mem = memoryStore()
  let release
  const gate = new Promise((r) => { release = r })
  const bot = createBotServer({ store: mem, lists: false, resolveSite: async () => { await gate; return { origins: [] } } })
  const sid = randomUUID()
  const pending = bot.collect({ body: beacon(sid), headers: { 'user-agent': UA }, ip: '203.0.113.1' })
  await bot.close()
  release()
  await pending
  await new Promise((r) => setTimeout(r, 50))
  assert.equal(await mem.getSession('demo', sid), null)
})
