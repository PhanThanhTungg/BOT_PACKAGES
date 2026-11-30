import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setImmediate as tick } from 'node:timers/promises'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'
import { behavior } from '../packages/bot-client/src/behavior.js'
import { clickCounters, sessionSignals } from '../packages/bot-server/src/signals/client.js'
import { score } from '../packages/bot-server/src/scoring.js'

// mvp2.1/03 §1 — Test case. Trang giả: listener ghi lại theo type, sự kiện là object thường có isTrusted (Event thật không giả được).
// `storage` dùng chung giữa các "trang" = sessionStorage của cùng một tab.
function page(storage = {}) {
  const L = {}
  const on = (k) => (t, f) => (L[k + t] ??= []).push(f)
  const doc = { visibilityState: 'visible', addEventListener: on('doc:') }
  Object.assign(globalThis, { document: doc, sessionStorage: storage, self: globalThis, addEventListener: on('') })
  const b = behavior()
  const fire = (type, props = {}, k = '') => { for (const f of L[k + type] ?? []) f({ type, isTrusted: true, target: globalThis, ...props }) }
  const at = { x: 0, y: 0 }
  const move = (x, y) => { Object.assign(at, { x, y }); fire('mousemove', { clientX: x, clientY: y }) }
  const p = {
    b, fire, move,
    down: (x = at.x, y = at.y, o = {}) => fire('pointerdown', { clientX: x, clientY: y, pointerType: 'mouse', button: 0, ...o }),
    // Người di chuột: nhiều move theo khung hình
    path: (x, y, n = 12) => { const { x: x0, y: y0 } = at; for (let i = 1; i <= n; i++) move(x0 + ((x - x0) * i) / n, y0 + ((y - y0) * i) / n) },
    human: (x, y) => { p.path(x, y); p.down(x, y) },
    // page.click() của Playwright / Puppeteer: một mouse.move() thẳng tới đích rồi bấm
    agent: (x, y) => { move(x, y); p.down(x, y) },
    blur: () => fire('blur'),
    visible: () => fire('visibilitychange', {}, 'doc:'),
    hide: () => fire('pagehide'),
    c: () => ({ ck: 0, tp: 0, tr: 0, ...b.snapshot() }),
  }
  return p
}
const pick = ({ ck, tp, tr }) => ({ ck, tp, tr })
const BTN = [[100, 100], [500, 100], [100, 500], [500, 500], [900, 300]]

test('người thật: 5 nút khác nhau / nút "+" 5 lần / chờ lâu rồi bấm / lệch 10 px khi chuột còn chạy → tp = 0', () => {
  let p = page()
  for (const [x, y] of BTN) p.human(x, y)
  assert.deepEqual(pick(p.c()), { ck: 5, tp: 0, tr: 0 })
  p = page()
  p.path(300, 300)
  for (let i = 0; i < 5; i++) p.down(300, 300)
  assert.equal(p.c().tp, 0)
  p = page()
  p.path(300, 300)
  p.down(306, 308) // lệch 10 px
  assert.equal(p.c().tp, 0)
})

test('có move trước đó, bấm cách last 25 px không có move mới → tp += 1', () => {
  const p = page()
  p.human(300, 300)
  p.down(325, 300)
  assert.deepEqual(pick(p.c()), { ck: 2, tp: 1, tr: 0 })
})

test('"Trang sau" qua 5 trang không động chuột → ck 5, tp ≤ 1; nhích < 300 px trước mỗi lần bấm → tp 0', () => {
  const tab = {}
  let ck = 0, tp = 0
  for (let i = 0; i < 5; i++) { const p = page(tab); p.down(700, 650); const c = p.c(); ck += c.ck; tp += c.tp }
  assert.deepEqual([ck, tp], [5, 1]) // chỉ lần bấm đầu tiên của tab (chưa có last)
  const tab2 = {}
  tp = 0
  for (let i = 0; i < 5; i++) {
    const p = page(tab2)
    p.move(700 + 40 + i, 650 + 30); p.move(702 + i, 652); p.move(700, 650) // move đầu của trang cách last < 300 px
    p.down(700, 650)
    tp += p.c().tp
  }
  assert.equal(tp, 0)
})

test('bàn phím / cảm ứng / chuột phải / sự kiện untrusted → ck = 0', () => {
  const p = page()
  for (const [x, y] of BTN) {
    p.down(x, y, { pointerType: 'touch' })
    p.down(x, y, { pointerType: 'pen' })
    p.down(x, y, { button: 2 })
    p.down(x, y, { isTrusted: false })
  }
  assert.equal(p.c().ck, 0)
})

test('Playwright page.click() 5 nút cách nhau > 300 px → tp / ck ≥ 0,8 → behavior.click-teleport', () => {
  const p = page()
  for (const [x, y] of BTN) p.agent(x, y)
  const c = p.c()
  assert.deepEqual(pick(c), { ck: 5, tp: 5, tr: 1 })
  assert.deepEqual(sessionSignals({ counters: clickCounters(c) }), ['behavior.click-teleport'])
})

test('form login gọn: page.click() email → mật khẩu → nút gửi cách nhau 60 px → tp 3, tr 1; người thật di 60 px → tp 0', () => {
  let p = page()
  p.agent(200, 200); p.agent(200, 260); p.agent(200, 320)
  assert.deepEqual(pick(p.c()), { ck: 3, tp: 3, tr: 1 })
  p = page()
  p.human(200, 200); p.human(200, 260); p.human(200, 320)
  assert.deepEqual(pick(p.c()), { ck: 3, tp: 0, tr: 0 })
})

test('agent page.click() hai chỗ cách nhau 40 px → lần thứ hai không tính (giới hạn đã biết)', () => {
  const p = page()
  p.agent(200, 200); p.agent(200, 240)
  assert.deepEqual(pick(p.c()), { ck: 2, tp: 1, tr: 0 })
})

test('<select> / autofill (blur của window) rồi bấm ngay ô kế tiếp không động chuột → không tính', () => {
  const p = page()
  p.human(200, 200)
  p.blur()
  p.down(200, 380)
  assert.equal(p.c().tp, 0)
  // blur của ô nhập (target khác window) không bật back
  const q = page()
  q.human(200, 200)
  q.fire('blur', { target: {} })
  q.down(200, 380)
  assert.equal(q.c().tp, 1)
})

test('di chuột rồi bấm nút Back của chuột: last ghi lúc pagehide → trang trước bấm ngay chỗ con trỏ không tính', () => {
  const tab = {}
  const a = page(tab)
  a.human(100, 100)
  a.path(800, 600) // tới chỗ khác, không bấm
  a.hide()
  const b = page(tab)
  b.down(800, 600)
  assert.equal(b.c().tp, 0)
})

test('Alt+Tab quay lại rồi bấm 3 lần không có move, cách last > 24 px → lần đầu miễn, lần 2–3 tính (chỉ miễn một lần)', () => {
  const p = page()
  p.human(100, 100)
  p.blur(); p.visible()
  p.down(400, 100); p.down(400, 300); p.down(400, 500)
  assert.deepEqual(pick(p.c()), { ck: 4, tp: 2, tr: 0 })
})

test('blur / pageshow / dragend do script dispatch (untrusted) → không bật back, bấm dịch chuyển vẫn tính', () => {
  for (const [type, props] of [['blur', {}], ['pageshow', { persisted: true }], ['dragend', {}]]) {
    const p = page()
    p.human(100, 100)
    p.fire(type, { isTrusted: false, ...props })
    p.down(600, 400)
    assert.equal(p.c().tp, 1, type)
  }
})

test('CDP mousePressed không có move (cửa sổ không focus, không blur), 5 nút → tp tăng mỗi lần', () => {
  const p = page()
  for (const [x, y] of BTN) p.down(x, y)
  assert.deepEqual(pick(p.c()), { ck: 5, tp: 5, tr: 1 })
})

test('ra khỏi PDF nhúng / iframe Stripe (1 move xa) rồi bấm nút ngay dưới → không tính; ra ngoài cửa sổ cũng vậy', () => {
  for (const relatedTarget of [{ tagName: 'EMBED' }, { tagName: 'IFRAME' }, { tagName: 'OBJECT' }, null]) {
    const p = page()
    p.human(300, 100)
    p.fire('mouseout', { relatedTarget })
    p.move(300, 520) // move đầu sau khi ra: cách last 420 px
    p.down(300, 520)
    assert.equal(p.c().tp, 0, relatedTarget?.tagName ?? 'window')
  }
  const q = page()
  q.human(300, 100)
  q.fire('mouseout', { relatedTarget: { tagName: 'DIV' } })
  q.move(300, 520)
  q.down(300, 520)
  assert.equal(q.c().tp, 1)
})

test('SPA đổi route (reset): last giữ nguyên → bấm tiếp cùng chỗ không tính; ck / tp / tr reset', () => {
  const p = page()
  p.human(300, 300)
  p.b.reset()
  p.down(300, 300)
  assert.deepEqual(pick(p.c()), { ck: 1, tp: 0, tr: 0 })
})

test('beacon form lấy ck / tp / tr rồi đặt về 0 → leave sau đó chỉ còn phần còn lại', () => {
  const p = page()
  p.agent(200, 200); p.agent(200, 260); p.agent(200, 320)
  assert.deepEqual(p.b.clicks(), { ck: 3, tp: 3, tr: 1 })
  p.human(600, 600)
  const s = p.b.snapshot()
  assert.deepEqual(pick(s), { ck: 1, tp: 0, tr: 0 })
  assert.deepEqual(p.b.clicks(), {}) // không click → không gửi trường nào
})

test('agent 3 nút qua 3 trang, mỗi nút cách chỗ click trang trước > 300 px → run nối qua sessionStorage → tr 1; < 300 px → tr 0', () => {
  const run = (pts) => {
    const tab = {}
    return pts.map(([x, y]) => { const p = page(tab); p.agent(x, y); return p.c() }).reduce((a, c) => ({ ck: a.ck + c.ck, tp: a.tp + c.tp, tr: a.tr + c.tr }))
  }
  assert.deepEqual(run([[100, 100], [600, 100], [600, 600]]), { ck: 3, tp: 3, tr: 1 })
  const near = run([[100, 100], [300, 100], [800, 600]])
  assert.equal(near.tr, 0)
  assert.equal(near.tp, 2)
})

test('bấm xen kẽ dịch chuyển / không (6 lần) → tr 0, tp / ck 0,5 → không gắn', () => {
  const p = page()
  for (const [x, y] of [[100, 100], [600, 100], [100, 600]]) { p.agent(x, y); p.down(x, y) }
  const c = p.c()
  assert.deepEqual(pick(c), { ck: 6, tp: 3, tr: 0 })
  assert.deepEqual(sessionSignals({ counters: clickCounters(c) }), [])
})

test('người thật click 10 nút rồi agent tiếp quản tab click 4 nút dịch chuyển → tp / ck 0,29 nhưng tr 1', () => {
  const p = page()
  for (let i = 0; i < 10; i++) p.human(100 + i * 50, 100 + (i % 2) * 300)
  for (const [x, y] of BTN.slice(0, 4)) p.agent(x + 700, y + 300)
  const c = p.c()
  assert.deepEqual(pick(c), { ck: 14, tp: 4, tr: 1 })
  assert.deepEqual(sessionSignals({ counters: clickCounters(c) }), ['behavior.click-teleport'])
})

test('sessionSignals: 2 click đều dịch chuyển → chưa đủ; ck 3 tp 3 → gắn; đã gắn thì không trả lại', () => {
  assert.deepEqual(sessionSignals({ counters: { ck: 2, tp: 2 } }), [])
  assert.deepEqual(sessionSignals({ counters: { ck: 3, tp: 3 } }), ['behavior.click-teleport'])
  assert.deepEqual(sessionSignals({ counters: { ck: 5, tp: 4 } }), ['behavior.click-teleport'])
  assert.deepEqual(sessionSignals({ counters: { ck: 3, tp: 3 }, signals: { 'behavior.click-teleport': 1 } }), [])
  assert.deepEqual(clickCounters({ ck: '3', tp: -1, tr: Infinity }), {})
})

test('trọng số: 0 khi phát hành (trước T21.9); weights 50 → một mình suspicious, + họ ua → bot', () => {
  assert.equal(score({ signals: { 'behavior.click-teleport': 1 } }).type, 'human')
  const real = { weights: { 'behavior.click-teleport': 50 } }
  assert.equal(score({ signals: { 'behavior.click-teleport': 1 } }, real).type, 'suspicious')
  assert.equal(score({ signals: { 'behavior.click-teleport': 1, 'client.platform-mismatch': 1 } }, { weights: { ...real.weights, 'client.platform-mismatch': 50 } }).type, 'bot')
})

test('00 §3 ví dụ (trọng số thật): Browser Use trên AWS → suspicious; patchright + form.untrusted-fill → bot; UA extension + Remote Desktop → bot', () => {
  const real = { weights: { 'behavior.click-teleport': 50, 'client.touch-mismatch': 50 } }
  const t = (...ids) => score({ signals: Object.fromEntries(ids.map((id) => [id, 1])) }, real)
  // 50 + 40 + 40 = 130 nhưng chỉ một họ trực tiếp
  assert.equal(t('behavior.click-teleport', 'ip.datacenter', 'client.headless-renderer').type, 'suspicious')
  assert.equal(t('behavior.click-teleport', 'form.untrusted-fill').type, 'bot')
  assert.equal(t('client.platform-mismatch', 'client.touch-mismatch', 'behavior.click-teleport').type, 'bot')
})

const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36'
const HDR = { 'user-agent': WIN, 'accept-language': 'vi', 'accept-encoding': 'gzip', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'empty', 'sec-ch-ua': '"Chromium";v="154"', 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"' }
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }

test('beacon form sạch mang ck 3 tp 3 tr 1 → session.counters + behavior.click-teleport; form rồi leave không cộng đôi; middleware thấy', async () => {
  const store = memoryStore()
  const bot = createBotServer({ store, lists: false, resolveSite: async () => ({ origins: [] }), weights: { 'behavior.click-teleport': 50 } })
  const sid = randomUUID(), vid = randomUUID(), pv = randomUUID()
  const send = async (type, signals) => { await bot.collect({ body: JSON.stringify({ v: '1.0.0', siteId: 'demo', type, visitorId: vid, sessionId: sid, pageviewId: pv, signals }), headers: HDR, ip: '203.0.113.7' }); await flush() }
  await send('load', {})
  await send('form', { formType: 'login', hp: false, fillMs: 3000, trusted: 3, filled: 2, ck: 3, tp: 3, tr: 1 })
  let s = await store.getSession('demo', sid)
  assert.deepEqual(pick(s.counters), { ck: 3, tp: 3, tr: 1 })
  assert.ok('behavior.click-teleport' in s.signals)
  assert.ok(!Object.keys(s.signals).some((id) => id.startsWith('form.')))
  await send('leave', { trusted: { mousemove: 30, click: 1 }, visibleMs: 5000, ck: 1, tp: 0, tr: 0 })
  s = await store.getSession('demo', sid)
  assert.deepEqual([s.counters.ck, s.counters.tp, s.counters.tr], [4, 3, 1])
  const req = { headers: { ...HDR, 'x-bot-session': sid }, ip: '203.0.113.7', method: 'POST', url: '/api/login' }
  await bot.middleware({ siteId: 'demo' })(req, {}, () => {})
  assert.ok(req.bot.reasons.includes('behavior.click-teleport'))
  assert.equal(req.bot.type, 'suspicious')
})

test('bấm trước move đầu tiên của trang → move sau dùng ngưỡng 50 px, không phải 300 px', () => {
  const p = page()
  p.down(100, 100) // bấm không kèm move: last = chỗ bấm của trang này
  p.agent(300, 100); p.agent(500, 100); p.agent(700, 100) // page.click() cách nhau 200 px
  assert.deepEqual(pick(p.c()), { ck: 4, tp: 4, tr: 1 })
})

test('kéo-thả HTML5 (không mousemove lúc kéo) rồi bấm ngay chỗ thả / quay lại từ bfcache rồi bấm → tp 0, chỉ miễn một lần', () => {
  let p = page()
  p.human(100, 100)
  p.fire('dragend')
  p.down(600, 400) // chỗ thả: trang không thấy move nào
  assert.equal(p.c().tp, 0)
  p.down(900, 400) // lần miễn đã dùng
  assert.equal(p.c().tp, 1)
  p = page()
  p.human(100, 100)
  p.fire('pageshow', { persisted: true })
  p.down(600, 400)
  assert.equal(p.c().tp, 0)
})
