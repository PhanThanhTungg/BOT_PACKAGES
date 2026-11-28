import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { detail } from '../packages/bot-client/src/detail.js'
import { init } from '../packages/bot-client/src/index.js'

// mvp3/02 §1 — Test case (unit). Trang giả: listener ghi theo type, sự kiện là object thường có isTrusted.
const g = globalThis
let L
function page({ outer = 900, inner = 800 } = {}) {
  L = {}
  Object.assign(g, { self: g, outerHeight: outer, innerHeight: inner, addEventListener: (t, f) => (L[t] ??= []).push(f) })
  const d = detail()
  let t = 1000.123 // đồng hồ chính xác: không phải bội số của 10 ms
  const fire = (type, props) => { for (const f of L[type] ?? []) f({ type, isTrusted: true, timeStamp: t, ...props }) }
  const p = {
    d,
    fire,
    wait: (ms) => { t += ms },
    move: (x, y, o = {}) => fire('pointermove', { pointerType: 'mouse', clientX: x, clientY: y, screenX: x + 10, screenY: y + 120, movementX: 1, movementY: 1, ...o }),
    down: () => fire('pointerdown', { pointerType: 'mouse' }),
    // Đoạn thẳng từ (x0, y0) tới (x1, y1), n bước đều, khoảng thời gian dt(i)
    line: (x0, y0, x1, y1, n, dt = () => 5) => { for (let i = 0; i <= n; i++) { p.move(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n); t += dt(i) } },
    key: (code, hold = 90, o = {}) => { fire('keydown', { code, ...o }); t += hold; fire('keyup', { code }) },
    wheel: (deltaY) => fire('wheel', { deltaY }),
    bx: () => d.snapshot(),
  }
  return p
}

test('chuỗi move thẳng tuyệt đối, bước cách đều, khoảng thời gian dao động 1–8 ms → segStraight ≈ 1, stepCv ≈ 0', () => {
  const p = page()
  p.line(0, 0, 600, 300, 40, () => 1 + Math.random() * 7)
  const bx = p.bx()
  assert.equal(bx.segN, 1)
  assert.equal(bx.segStraight, 1)
  assert.ok(bx.stepCv < 1e-9)
})

test('move kiểu người (cong, tăng / giảm tốc) → segStraight < 0,8, stepCv cao', () => {
  // shortcut: quỹ đạo tổng hợp (cung tròn, tốc độ hình sin), chưa có fixture ghi từ QA — thay khi T3.2a đo trên máy thật
  const p = page()
  for (let s = 0; s < 5; s++) {
    for (let i = 0; i <= 30; i++) {
      const a = Math.PI * (0.5 - 0.5 * Math.cos((Math.PI * i) / 30)) // chậm → nhanh → chậm
      p.move(400 + 200 * Math.cos(a), 300 + 200 * Math.sin(a) * (s % 2 ? 1 : -1))
      p.wait(16)
    }
    p.down()
  }
  const bx = p.bx()
  assert.equal(bx.segN, 5)
  assert.ok(bx.segStraight < 0.8)
  assert.ok(bx.stepCv > 0.1)
})

test('bot đi 5 đoạn 100 / 300 / 800 px, mỗi đoạn 20 bước đều, click cuối mỗi đoạn → segN 5, stepCv ≈ 0', () => {
  const p = page()
  const pts = [[0, 0], [100, 0], [100, 300], [900, 300], [900, 400], [600, 400]]
  for (let i = 1; i < pts.length; i++) { p.line(...pts[i - 1], ...pts[i], 20, () => 3); p.down() }
  const bx = p.bx()
  assert.equal(bx.segN, 5)
  assert.equal(bx.segStraight, 1)
  assert.ok(bx.stepCv < 1e-9)
})

test('hai đoạn thẳng nối liền không nghỉ, có pointerdown ở giữa → 2 đoạn thẳng; không click → gộp thành một đoạn gấp khúc', () => {
  let p = page()
  p.line(0, 0, 300, 0, 10); p.down(); p.line(300, 0, 300, 300, 10)
  let bx = p.bx()
  assert.equal(bx.segN, 2)
  assert.equal(bx.segStraight, 1)
  p = page()
  p.line(0, 0, 300, 0, 10); p.line(300, 0, 300, 300, 10) // giới hạn đã biết
  bx = p.bx()
  assert.equal(bx.segN, 1)
  assert.equal(bx.segStraight, 0)
})

test('dừng > 100 ms cắt đoạn; vẩy chuột nhanh (< 5 điểm) hoặc đoạn < 100 px không tính', () => {
  const p = page()
  p.line(0, 0, 400, 0, 10); p.wait(150); p.line(400, 0, 400, 400, 10)
  assert.equal(p.bx().segN, 2)
  p.d.reset()
  p.line(0, 0, 800, 0, 3) // 4 điểm
  p.down()
  p.line(0, 0, 90, 0, 10) // 90 px
  assert.equal(p.bx().segN, 0)
})

test('getCoalescedEvents: điểm lấy từ danh sách gộp, coalMax = độ dài lớn nhất', () => {
  const p = page()
  const co = (x) => Array.from({ length: 4 }, (_, i) => ({ clientX: x + i * 5, clientY: 0, timeStamp: 1000 + x }))
  for (let x = 0; x < 200; x += 20) p.move(x + 15, 0, { getCoalescedEvents: () => co(x) })
  const bx = p.bx()
  assert.equal(bx.mN, 10)
  assert.equal(bx.coalMax, 4)
  assert.equal(bx.segN, 1)
  assert.ok(bx.stepCv < 1e-9)
})

test('C5c: scrEq chỉ khi outerHeight > innerHeight; movZero khi toạ độ đổi mà movement = 0; jumpN > 300 px', () => {
  let p = page()
  for (let i = 0; i < 5; i++) p.move(i * 10, 0, { screenX: i * 10, screenY: 0, movementX: 0, movementY: 0 })
  p.move(500, 0)
  let bx = p.bx()
  assert.deepEqual([bx.scrEq, bx.movZero, bx.jumpN], [5, 4, 1])
  p = page({ outer: 800, inner: 800 }) // headless / F11 / kiosk
  for (let i = 0; i < 5; i++) p.move(i * 10, 0, { screenX: i * 10, screenY: 0 })
  assert.equal(p.bx().scrEq, 0)
})

test('chỉ chuột trusted: touch / pen / sự kiện untrusted không đếm', () => {
  const p = page()
  p.move(0, 0, { pointerType: 'touch' })
  p.move(0, 0, { pointerType: 'pen' })
  p.move(0, 0, { isTrusted: false })
  p.fire('keydown', { code: 'KeyA', isTrusted: false })
  p.fire('wheel', { deltaY: 100, isTrusted: false })
  const bx = p.bx()
  assert.deepEqual([bx.mN, bx.kN, bx.sN], [0, 0, 0])
})

test('phím: bỏ repeat / IME; kN = 12 chỉ 2 khoảng < 2 giây → kIntN 2; giữ phím đo theo code', () => {
  const p = page()
  p.fire('keydown', { code: 'KeyA', repeat: true })
  p.fire('keydown', { code: 'KeyA', isComposing: true })
  p.fire('keydown', { code: 'KeyA', keyCode: 229 })
  for (let i = 0; i < 12; i++) { p.key('KeyB', 80); p.wait(i === 4 || i === 5 ? 100 : 3000) } // 2 khoảng < 2 s
  const bx = p.bx()
  assert.equal(bx.kN, 12)
  assert.equal(bx.kIntN, 2)
  assert.equal(bx.kHoldN, 12)
  assert.ok(bx.kHoldStd < 1e-9)
})

test('page.type() không delay: nhịp gõ đều → kIntStd ≈ 0', () => {
  const p = page()
  for (let i = 0; i < 15; i++) { p.key('KeyX', 1); p.wait(4) }
  const bx = p.bx()
  assert.equal(bx.kIntN, 14)
  assert.ok(bx.kIntStd < 1e-9)
  assert.ok(Math.abs(bx.kIntMean - 5) < 1e-9)
})

test('đồng hồ thô (Tor / resistFingerprinting): mọi timeStamp phím là bội số của 10 ms → kIntN = kHoldN = 0', () => {
  const p = page()
  p.wait(-0.123) // t = 1000
  for (let i = 0; i < 12; i++) { p.key('KeyA', 100); p.wait(100) }
  const bx = p.bx()
  assert.equal(bx.kN, 12)
  assert.deepEqual([bx.kIntN, bx.kHoldN, bx.kIntMean, bx.kIntStd, bx.kHoldStd], [0, 0, 0, 0, 0])
})

test('cuộn: bánh tự do (30 wheel cùng deltaY, khoảng tăng 8 → 60 ms) không đều; bot nghỉ cố định 50 ms → sUniform 1', () => {
  let p = page()
  for (let i = 0; i < 30; i++) { p.wheel(100); p.wait(8 + (52 * i) / 29) }
  let bx = p.bx()
  assert.equal(bx.sN, 30)
  assert.equal(bx.sUniform, 0)
  p = page()
  for (let i = 0; i < 25; i++) { p.wheel(100); p.wait(50) }
  bx = p.bx()
  assert.equal(bx.sUniform, 1)
})

test('cuộn: đổi deltaY hoặc nghỉ ≥ 500 ms tách đợt; đợt < 5 sự kiện không đều', () => {
  const p = page()
  for (let i = 0; i < 4; i++) { p.wheel(100); p.wait(50) }
  p.wait(600)
  for (let i = 0; i < 6; i++) { p.wheel(120); p.wait(50) }
  const bx = p.bx()
  assert.equal(bx.sN, 10)
  assert.equal(bx.sUniform, 0.6)
})

test('page view chỉ cuộn: trường thống kê = 0, không NaN / null; payload không toạ độ, không ký tự', () => {
  const p = page()
  for (let i = 0; i < 3; i++) p.wheel(100)
  const bx = p.bx()
  for (const k of ['segStraight', 'stepCv', 'kIntMean', 'kIntStd', 'kHoldStd']) assert.equal(bx[k], 0, k)
  assert.ok(Object.values(bx).every((v) => typeof v == 'number' && Number.isFinite(v)))
  assert.deepEqual(Object.keys(bx).sort(), ['coalMax', 'jumpN', 'kHoldN', 'kHoldStd', 'kIntMean', 'kIntN', 'kIntStd', 'kN', 'mN', 'movZero', 'sN', 'sUniform', 'scrEq', 'segN', 'segStraight', 'stepCv'])
})

// init(): option + consent (harness tối thiểu như client-beacon.test.js)
let doc, sent, idle, types
const fireOn = (t, type, props) => t.dispatchEvent(Object.assign(new Event(type), props))
beforeEach(() => {
  sent = []; idle = []; types = []
  doc = Object.assign(new EventTarget(), { visibilityState: 'visible', prerendering: false, referrer: '', body: { insertAdjacentHTML() {} } })
  const win = new EventTarget()
  Object.assign(g, {
    self: g, window: g, document: doc, __bd: undefined,
    location: { pathname: '/a' }, navigation: new EventTarget(),
    sessionStorage: {}, localStorage: {}, outerHeight: 900, innerHeight: 800,
    addEventListener: (t, ...a) => { types.push(t); win.addEventListener(t, ...a) },
    requestIdleCallback: (f) => idle.push(f),
  })
  g.win = win
  Object.defineProperty(g, 'navigator', { configurable: true, value: { userAgent: 'UA', languages: ['vi'], sendBeacon: (_, body) => sent.push(JSON.parse(body)) } })
  console.debug = () => {}
})
const opts = { endpoint: '/bd/e', siteId: 'demo' }
const hide = () => { doc.visibilityState = 'hidden'; fireOn(doc, 'visibilitychange') }

test('init không có behaviorDetail / consent() false / consent() ném lỗi → không listener của bx, beacon không có bx; C5a vẫn gửi', async () => {
  for (const o of [{}, { behaviorDetail: true, consent: () => false }, { behaviorDetail: true, consent: () => { throw new Error('x') } }]) {
    g.__bd = undefined; sent = []; types = []; doc.visibilityState = 'visible'
    init({ ...opts, ...o })
    await Promise.all(idle.splice(0).map((f) => f()))
    hide()
    assert.ok(!types.includes('pointermove') && !types.includes('keyup'), JSON.stringify(o))
    const leave = sent.find((b) => b.type === 'leave')
    assert.ok(leave && !('bx' in leave) && leave.signals.trusted, JSON.stringify(o))
  }
})

test('init({ behaviorDetail: true }): leave / load-leave có bx ở cấp ngoài cùng, load thì không', async () => {
  init({ ...opts, behaviorDetail: true })
  assert.ok(types.includes('pointermove'))
  fireOn(g.win, 'wheel', { deltaY: 100 })
  g.location.pathname = '/b'; fireOn(g.navigation, 'currententrychange') // trước lúc rảnh → load-leave
  await Promise.all(idle.splice(0).map((f) => f()))
  hide()
  const [ll, , leave] = sent
  assert.equal(ll.type, 'load-leave')
  assert.equal(ll.bx.sN, 0) // Event của Node có isTrusted = false → không đếm; đếm thật đã thử ở unit test trên
  assert.ok(!('bx' in ll.signals))
  assert.equal(leave.type, 'leave')
  assert.equal(typeof leave.bx.mN, 'number')
  assert.equal(sent[1].bx, undefined) // load không mang bx
})
