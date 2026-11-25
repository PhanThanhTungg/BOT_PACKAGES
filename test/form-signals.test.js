import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setImmediate as tick } from 'node:timers/promises'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'
import { formSignals } from '../packages/bot-server/src/client-signals.js'

// mvp2/04 §3–5 — beacon `form` ở server
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
const BROWSER = {
  'user-agent': UA, 'accept-language': 'vi-VN,vi;q=0.9', 'accept-encoding': 'gzip, deflate, br',
  'sec-ch-ua': '"Chromium";v="130", "Google Chrome";v="130", "Not?A_Brand";v="99"', 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"',
  'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty',
}
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }
const human = { formType: 'contact', hp: false, fillMs: 9000, trusted: 40, filled: 3 }

test('formSignals: §4', () => {
  assert.deepEqual(formSignals(human), [])
  assert.deepEqual(formSignals({ ...human, hp: true }), ['form.honeypot'])
  // fast-submit chỉ đi kèm bằng chứng trực tiếp khác (§4): autofill / form điền sẵn rồi bấm gửi ngay → không tín hiệu
  assert.deepEqual(formSignals({ ...human, fillMs: 300 }), [])
  assert.deepEqual(formSignals({ ...human, fillMs: 300, trusted: 0 }), ['form.fast-submit', 'form.untrusted-fill'])
  assert.deepEqual(formSignals({ ...human, fillMs: 300, hp: true }), ['form.honeypot', 'form.fast-submit'])
  assert.deepEqual(formSignals({ ...human, trusted: 0 }), ['form.untrusted-fill'])
  assert.deepEqual(formSignals({ ...human, fillMs: 300, trusted: 0, filled: 1 }), [], 'filled < 2 → không xét tốc độ / trusted')
  // Form đăng nhập chỉ xét honeypot
  assert.deepEqual(formSignals({ ...human, formType: 'login', fillMs: 100, trusted: 0 }), [])
  assert.deepEqual(formSignals({ ...human, formType: 'login', hp: true }), ['form.honeypot'])
  // Sai kiểu → không có (fail open)
  assert.deepEqual(formSignals({ hp: 'true', fillMs: '1', trusted: null, filled: 9 }), [])
  assert.deepEqual(formSignals(null), [])
})

function make() {
  const store = memoryStore()
  const bot = createBotServer({ store, lists: false, resolveSite: async () => ({ origins: [] }) })
  const sid = randomUUID()
  const send = async (type, signals) => {
    await bot.collect({ body: JSON.stringify({ v: '1.0.0', siteId: 'demo', type, visitorId: sid, sessionId: sid, pageviewId: sid, signals }), headers: BROWSER, ip: '14.0.0.1' })
    await flush()
    return store.getSession('demo', sid)
  }
  return { send }
}

test('beacon form người thật: không tín hiệu, không đổi pageviews / leaves', async () => {
  const { send } = make()
  await send('load', {})
  const s = await send('form', human)
  assert.equal(s.pageviews, 1)
  assert.equal(s.leaves, 0)
  assert.ok(!Object.keys(s.signals).some((x) => x.startsWith('form.')))
  assert.equal(s.type, 'human')
})

test('beacon form có ô bẫy → form.honeypot → bot; báo cáo theo formType + số lượt chặn', async () => {
  const { send } = make()
  await send('load', {})
  const s = await send('form', { ...human, formType: 'signup', hp: true, blocked: true })
  assert.equal(s.signals['form.honeypot'], 1)
  assert.equal(s.type, 'bot')
  assert.equal(s.counters['form:signup'], 1)
  assert.equal(s.counters.formBlocked, 1)
})

test('fast-submit một mình (autofill rồi gửi ngay) không ghi tín hiệu, session vẫn human; formType lạ gom về other', async () => {
  const { send } = make()
  await send('load', {})
  const s = await send('form', { ...human, fillMs: 300 })
  assert.equal(s.signals['form.fast-submit'], undefined)
  assert.equal(s.type, 'human')
  const spam = await make().send('form', { ...human, formType: 'x'.repeat(100), hp: true })
  assert.equal(spam.counters['form:other'], 1)
})
