import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'
import { featuresJob, memorySessions, IDLE_MS } from '../examples/express-demo/features.js'
import { autoLabel, labelStore, qaVisitors } from '../examples/express-demo/labels.js'

// mvp2/06 §1 — nhãn tự động của express-demo: honeypot (link / form), internal-human theo visitorId đã khai
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const HDR = { 'user-agent': UA, 'accept-language': 'vi', 'accept-encoding': 'gzip', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'empty', 'sec-ch-ua': '"Chromium";v="124"', 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"' }
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }

test('session dính bẫy → honeypot; visitorId QA → internal-human; còn lại không nhãn; ghi lại khi khởi động lại', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bd-labels-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const store = memoryStore()
  const sessions = memorySessions(store)
  const bot = createBotServer({ store, lists: false, resolveSite: async () => ({ origins: [] }), onSessionChange: (s) => sessions.track(s) })
  const labels = labelStore(join(dir, 'labels.jsonl'))
  const qa = qaVisitors(join(dir, 'qa.json'))
  const rows = []
  const job = featuresJob({ sessions, write: async (r) => { rows.push(r) }, keep: autoLabel({ labels, qa }), random: () => 0.99 })

  const beacon = (sid, vid, type, signals = {}) => bot.collect({ body: JSON.stringify({ v: '1.0.0', siteId: 'demo', type, visitorId: vid, sessionId: sid, pageviewId: randomUUID(), signals }), headers: HDR, ip: '203.0.113.8' })
  const [trap, form, human, other] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()]
  const qaVid = randomUUID()
  await qa.add(qaVid)
  for (const sid of [trap, form, other]) await beacon(sid, randomUUID(), 'load')
  await beacon(human, qaVid, 'load')
  await flush()
  await bot.trapHit({ siteId: 'demo', ip: '203.0.113.8', ua: UA, token: trap })
  await beacon(form, randomUUID(), 'form', { formType: 'contact', hp: true, filled: 3, fillMs: 9000, trusted: 5 })
  await flush()

  await job(Date.now() + IDLE_MS + 1000)
  await job(Date.now() + IDLE_MS + 61_000)
  const got = readFileSync(join(dir, 'labels.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  assert.deepEqual(got.map((l) => [l.sessionId, l.label, l.source, l.weight]).sort(), [
    [trap, 'bot', 'honeypot', 1], [form, 'bot', 'honeypot', 1], [human, 'human', 'internal-human', 1],
  ].sort())
  assert.ok(got.every((l) => l.siteId === 'demo' && l.createdAt))
  // mvp3/06 §1 điều 2: nhãn internal-human mang visitorId của máy QA; nhãn khác không
  assert.deepEqual(got.filter((l) => l.visitorId).map((l) => [l.source, l.visitorId]), [['internal-human', qaVid]])
  // human có nhãn → features 100%; human không nhãn với random 0.99 → không ghi
  assert.equal(rows.find((r) => r.sessionId === human)?.sampleRate, 1)
  assert.ok(!rows.some((r) => r.sessionId === other))
  // Khởi động lại: đọc lại file → biết session đã có nhãn; QA vẫn được nhớ
  assert.ok(labelStore(join(dir, 'labels.jsonl')).has('demo', human))
  assert.ok(qaVisitors(join(dir, 'qa.json')).has(qaVid))
})
