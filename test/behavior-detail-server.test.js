import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setImmediate as tick } from 'node:timers/promises'
import { BX_THRESHOLDS, bxSignals, createBotServer, memoryStore, score, toFeatures } from '@phanthanhtungg/bot-server'
import { cleanBx } from '../packages/bot-server/src/signals/behavior-detail.js'

// mvp3/02 §1–2, 06 §1 — Test case phía server
const BOT_MOUSE = { mN: 120, segN: 5, segStraight: 1, stepCv: 0.01, scrEq: 0, movZero: 0, kN: 0, sN: 0 }
const TYPING = { mN: 3, kN: 15, kIntN: 14, kIntStd: 0.5, kHoldN: 15, kHoldStd: 0.2 }
const SCROLL = { sN: 25, sUniform: 1 }

test('cleanBx: khoá lạ bị bỏ; thiếu khoá vẫn hợp lệ; bx rỗng → null', () => {
  assert.deepEqual(cleanBx({ mN: 3, kN: 0, sN: 0, x: 'lạ', coords: [1, 2] }), { mN: 3, kN: 0, sN: 0 })
  assert.deepEqual(cleanBx({ mN: 1, kN: 2, sN: 3 }), { mN: 1, kN: 2, sN: 3 })
  assert.equal(cleanBx({ mN: 0, kN: 0, sN: 0, jumpN: 4 }), null)
  assert.equal(cleanBx({}), null)
  assert.equal(cleanBx(undefined), null)
})

test('cleanBx: sai kiểu / ngoài khoảng / null / không phải object → bỏ cả bx', () => {
  for (const bad of [{ mN: 5, kIntStd: 'abc' }, { mN: 5, segStraight: 2 }, { mN: -1 }, { mN: 1.5 }, { mN: 5, stepCv: null }, 'abc', [1, 2], null, { mN: 5, sUniform: -0.1 }]) {
    assert.equal(cleanBx(structuredClone(bad)), null, JSON.stringify(bad))
  }
})

test('bxSignals: ngưỡng xuất phát của 02 §2', () => {
  assert.deepEqual(bxSignals(BOT_MOUSE, 'chrome'), ['behavior.robotic-mouse'])
  assert.deepEqual(bxSignals({ ...BOT_MOUSE, segN: 4 }, 'chrome'), [])
  assert.deepEqual(bxSignals({ ...BOT_MOUSE, stepCv: 0.1 }, 'chrome'), [])
  assert.deepEqual(bxSignals({ mN: 60, scrEq: 55, movZero: 0 }, 'firefox'), ['behavior.synthetic-input']) // shadow: mọi họ trình duyệt
  assert.deepEqual(bxSignals({ mN: 60, scrEq: 0, movZero: 54 }, 'chrome'), ['behavior.synthetic-input'])
  assert.deepEqual(bxSignals({ mN: 49, scrEq: 49 }, 'chrome'), [])
  assert.deepEqual(bxSignals(TYPING, 'chrome'), ['behavior.robotic-typing'])
  assert.deepEqual(bxSignals(SCROLL, 'chrome'), ['behavior.uniform-scroll'])
  assert.deepEqual(bxSignals({ sN: 19, sUniform: 1 }, 'chrome'), [])
})

test('robotic-typing: kIntN = 2 (180 / 185 ms) → không; nhánh giữ phím chỉ khi có chuột (bàn phím ảo iPhone)', () => {
  assert.deepEqual(bxSignals({ mN: 40, kN: 12, kIntN: 2, kIntStd: 2.5, kHoldN: 12, kHoldStd: 30 }, 'chrome'), [])
  const phone = { mN: 0, kN: 20, kIntN: 19, kIntStd: 80, kHoldN: 20, kHoldStd: 0.1 }
  assert.deepEqual(bxSignals(phone, 'safari'), [])
  assert.deepEqual(bxSignals({ ...phone, mN: 5 }, 'chrome'), ['behavior.robotic-typing'])
})

test('bxSignals: khoá thiếu → luật cần khoá đó không xét; bảng ngưỡng khác cho kết quả khác', () => {
  assert.deepEqual(bxSignals({ mN: 120, segN: 5, segStraight: 1 }, 'chrome'), []) // thiếu stepCv
  assert.deepEqual(bxSignals({ mN: 1, kN: 1, sN: 1 }, 'chrome'), [])
  const near = { ...BOT_MOUSE, stepCv: 0.12 }
  assert.deepEqual(bxSignals(near, 'chrome'), [])
  assert.deepEqual(bxSignals(near, 'chrome', { mouseStepCv: 0.15 }), ['behavior.robotic-mouse'])
  // T3.4: giới hạn synthetic-input theo họ trình duyệt / trường đã qua spike
  const syn = { mN: 60, scrEq: 0, movZero: 60 }
  assert.deepEqual(bxSignals(syn, 'firefox', { syntheticBrowsers: ['chrome', 'edge'] }), [])
  assert.deepEqual(bxSignals(syn, 'chrome', { syntheticFields: ['scrEq'] }), [])
  assert.equal(BX_THRESHOLDS.mouseStepCv, 0.1) // ghi đè không đổi bảng mặc định
})

test('scoring: trọng số 0 trong shadow; họ mouse chỉ tính một lần; typing 60 + scroll 40 → bot', () => {
  const W = { 'behavior.robotic-mouse': 50, 'behavior.synthetic-input': 50, 'behavior.robotic-typing': 60, 'behavior.uniform-scroll': 40 }
  const all = { signals: Object.fromEntries(Object.keys(W).map((id) => [id, 1])) }
  assert.equal(score(all).type, 'human')
  assert.deepEqual(score({ signals: { 'behavior.robotic-mouse': 1, 'behavior.synthetic-input': 1 } }, { weights: W }), { type: 'suspicious', rank: 1, score: 50, reasons: ['behavior.robotic-mouse', 'behavior.synthetic-input'] })
  assert.equal(score({ signals: { 'behavior.robotic-typing': 1 } }, { weights: W }).type, 'suspicious')
  assert.equal(score({ signals: { 'behavior.robotic-typing': 1, 'behavior.uniform-scroll': 1 } }, { weights: W }).type, 'bot')
  assert.equal(score({ signals: { 'behavior.robotic-mouse': 1, 'behavior.robotic-typing': 1 } }, { weights: W }).type, 'bot')
})

// Đầu-cuối qua collect() + memoryStore
const SID = '11111111-1111-4111-8111-111111111111'
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }
const make = () => {
  const store = memoryStore()
  const bot = createBotServer({ store, lists: false, resolveSite: async () => ({ origins: [] }) })
  const send = (type, bx, signals = { trusted: { mousemove: 3 } }) =>
    bot.collect({ body: JSON.stringify({ v: '1.0.0', siteId: 'demo', type, visitorId: SID, sessionId: SID, pageviewId: randomUUID(), signals, ...(bx !== undefined && { bx }) }), headers: { 'user-agent': UA }, ip: '1.2.3.4' })
  return { bot, store, send, get: () => store.getSession('demo', SID) }
}

test('beacon leave có bx hợp lệ → tín hiệu ghi với trọng số 0, sessions.bx và features.bx có giá trị', async () => {
  const { send, get } = make()
  await send('load', undefined, {})
  await send('leave', { ...TYPING, extra: 1 })
  await flush()
  const s = await get()
  assert.equal(s.signals['behavior.robotic-typing'], 1)
  assert.deepEqual(s.bx, [TYPING])
  assert.notEqual(s.type, 'suspicious') // shadow: trọng số 0 không đổi nhãn
  const f = toFeatures(s)
  assert.equal(f.featureVersion, 3)
  assert.deepEqual(f.bx, [TYPING])
  assert.deepEqual(toFeatures({}).bx, [])
})

test('bx sai → bỏ cả bx; beacon vẫn xử lý (bộ đếm C5a vẫn ghi); bx trên beacon load bị bỏ qua', async () => {
  const { send, get } = make()
  for (const bad of [{ mN: 5, kIntStd: 'abc' }, { mN: 5, segStraight: 2 }, 'abc', [1, 2], { mN: 5, stepCv: null }]) await send('leave', bad)
  await send('load', TYPING, {})
  await flush()
  const s = await get()
  assert.equal(s.leaves, 5)
  assert.equal(s.counters.interactions, 15)
  assert.equal(s.bx, undefined)
  assert.ok(!Object.keys(s.signals).some((id) => id.startsWith('behavior.robotic')))
})

test('12 page view có bx khác rỗng xen 1 bx rỗng → sessions.bx 10 phần tử đầu, không phần tử rỗng; luật xét mọi page view', async () => {
  const { send, get } = make()
  for (let i = 0; i < 13; i++) await send('load-leave', i === 3 ? { mN: 0, kN: 0, sN: 0 } : i === 12 ? SCROLL : { mN: i + 1, kN: 0, sN: 0 }, {})
  await flush()
  const s = await get()
  assert.equal(s.bx.length, 10)
  assert.deepEqual(s.bx.map((x) => x.mN), [1, 2, 3, 5, 6, 7, 8, 9, 10, 11])
  assert.equal(s.signals['behavior.uniform-scroll'], 1) // page view thứ 13: không lưu nhưng vẫn xét luật
})

test('beacon không có bx (client cũ / không bật option) → không lỗi, không bx', async () => {
  const { send, get } = make()
  await send('load-leave', undefined)
  await flush()
  const s = await get()
  assert.equal(s.leaves, 1)
  assert.equal(s.bx, undefined)
})
