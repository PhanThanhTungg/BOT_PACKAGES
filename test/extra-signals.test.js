import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setImmediate as tick } from 'node:timers/promises'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'
import { score } from '../packages/bot-server/src/scoring.js'

// mvp2/08 §2 "Tín hiệu của bên dùng" — extraSignals + addSignals() + checkRequest({ signals })
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
// Bảng shopify/mvp2-commerce-signals §5
const COMMERCE = {
  'commerce.atc-fast': { weight: 40, group: 'direct', family: 'buy-speed' },
  'commerce.checkout-fast': { weight: 30, group: 'direct', family: 'buy-speed' },
  'commerce.atc-burst': { weight: 60, group: 'direct' },
  'commerce.payment-attempts': { weight: 60, group: 'direct', family: 'payment' },
  'commerce.payment-attempts-high': { weight: 80, group: 'direct', family: 'payment' },
  'commerce.checkouts-per-ip': { weight: 40, group: 'env' },
}
const BROWSER = {
  'user-agent': UA, 'accept-language': 'vi-VN,vi;q=0.9', 'accept-encoding': 'gzip, deflate, br',
  'sec-ch-ua': '"Chromium";v="130", "Google Chrome";v="130", "Not?A_Brand";v="99"', 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"',
  'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty',
}
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }
const sig = (...ids) => ({ signals: Object.fromEntries(ids.map((id) => [id, 1])) })

test('score: extraSignals theo cùng luật họ / nhóm / ngưỡng (bảng commerce §5)', () => {
  const o = { extraSignals: COMMERCE }
  // patchright trên AWS thêm giỏ hàng loạt: một họ trực tiếp → suspicious; thêm atc-fast (họ thứ hai) → bot
  assert.equal(score(sig('ip.datacenter', 'client.tz-utc', 'commerce.atc-burst'), o).type, 'suspicious')
  assert.equal(score(sig('ip.datacenter', 'client.tz-utc', 'commerce.atc-burst', 'commerce.atc-fast'), o).type, 'bot')
  // CGNAT flash sale: checkouts-per-ip (môi trường) + checkout-fast = 70 nhưng một họ trực tiếp → suspicious
  const cg = score(sig('commerce.checkouts-per-ip', 'commerce.checkout-fast'), o)
  assert.equal(cg.score, 70)
  assert.equal(cg.type, 'suspicious')
  // Họ: buy-speed và payment chỉ tính cái nặng nhất
  assert.equal(score(sig('commerce.atc-fast', 'commerce.checkout-fast'), o).score, 40)
  assert.equal(score(sig('commerce.payment-attempts', 'commerce.payment-attempts-high'), o).score, 80)
  assert.equal(score(sig('commerce.payment-attempts-high'), o).type, 'bot') // 80 trực tiếp một mình
  // weights ghi đè như mọi id
  assert.equal(score(sig('commerce.payment-attempts-high'), { ...o, weights: { 'commerce.payment-attempts-high': 0 } }).type, 'human')
})

test('score: extraSignals không ghi đè được id của package', () => {
  const o = { extraSignals: { 'client.webdriver': { weight: 0, group: 'env' } } }
  assert.equal(score(sig('client.webdriver'), o).type, 'bot')
})

test('createBotServer: id trùng của package → bỏ, báo onError', () => {
  const errors = []
  createBotServer({ store: memoryStore(), lists: false, resolveSite: async () => null, onError: (e) => errors.push(e), extraSignals: { 'ua.headless': { weight: 0, group: 'env' }, 'x.ok': { weight: 10, group: 'env' } } })
  assert.equal(errors.length, 1)
  assert.match(errors[0].message, /ua\.headless/)
})

function make(o = {}) {
  const store = memoryStore()
  const errors = [], changes = []
  const bot = createBotServer({
    store, lists: false, resolveSite: async () => ({ origins: [] }), extraSignals: COMMERCE,
    onError: (e) => errors.push(e), onSessionChange: (s, prev) => changes.push([s.type, prev]), ...o,
  })
  const session = async () => {
    const sid = randomUUID()
    const b = (type, signals) => JSON.stringify({ v: '1.0.0', siteId: 'demo', type, visitorId: sid, sessionId: sid, pageviewId: sid, signals })
    await bot.collect({ body: b('load', {}), headers: BROWSER, ip: '14.0.0.1' })
    await bot.collect({ body: b('leave', { moves: 30, keys: 5, clicks: 2, scrolls: 3, trustedEvents: 40, untrustedEvents: 0 }), headers: BROWSER, ip: '14.0.0.1' })
    await flush()
    return sid
  }
  return { bot, store, session, errors, changes }
}

test('addSignals sau beacon → chấm lại, nâng nhãn, onSessionChange đúng 1 lần', async () => {
  const { bot, store, session, changes } = make()
  const sid = await session()
  assert.equal((await store.getSession('demo', sid)).type, 'human')
  changes.length = 0
  const v = await bot.addSignals({ siteId: 'demo', sessionId: sid, signals: ['commerce.atc-burst', 'commerce.atc-fast'] })
  assert.equal(v.type, 'bot')
  assert.ok(v.reasons.includes('commerce.atc-burst'))
  const s = await store.getSession('demo', sid)
  assert.equal(s.type, 'bot')
  assert.equal(s.signals['commerce.atc-fast'], 1)
  assert.deepEqual(changes, [['bot', 'human']])
  // Nạp lại cùng tín hiệu: nhãn không đổi → không gọi thêm
  await bot.addSignals({ siteId: 'demo', sessionId: sid, signals: { 'commerce.atc-burst': 1 } })
  assert.equal(changes.length, 1)
})

test('addSignals: id chưa khai / trùng id của package → bỏ qua, onError; session không đổi', async () => {
  const { bot, store, session, errors } = make()
  const sid = await session()
  const before = structuredClone((await store.getSession('demo', sid)).signals)
  const v = await bot.addSignals({ siteId: 'demo', sessionId: sid, signals: ['commerce.unknown', 'client.webdriver'] })
  assert.equal(v.type, 'human')
  assert.deepEqual((await store.getSession('demo', sid)).signals, before)
  assert.equal(errors.length, 1)
  assert.match(errors[0].message, /commerce\.unknown.*client\.webdriver|client\.webdriver.*commerce\.unknown/)
})

test('addSignals: session không tồn tại → null', async () => {
  const { bot } = make()
  assert.equal(await bot.addSignals({ siteId: 'demo', sessionId: randomUUID(), signals: ['commerce.atc-burst'] }), null)
})

test('checkRequest({ signals }): id đã khai được tính; chưa khai bị bỏ, onError', async () => {
  const { bot, errors } = make()
  const r = await bot.checkRequest({ siteId: 'demo', ip: '14.0.0.1', ua: UA, signals: { 'commerce.payment-attempts-high': 1, 'x.nope': 1 } })
  assert.equal(r.type, 'bot')
  assert.ok(!r.reasons.includes('x.nope'))
  assert.equal(errors.length, 1)
})
