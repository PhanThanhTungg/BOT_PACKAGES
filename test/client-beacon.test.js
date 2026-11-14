import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { init } from '../packages/bot-client/src/index.js'

// Trình duyệt giả tối thiểu: document / window là EventTarget, sendBeacon ghi lại payload, requestIdleCallback chạy tay
let doc, win, sent, idle
const g = globalThis
const fire = (t, type, props) => t.dispatchEvent(Object.assign(new Event(type), props))
const runIdle = () => Promise.all(idle.splice(0).map((f) => f()))
const types = () => sent.map((b) => b.type)

beforeEach(() => {
  sent = []; idle = []
  doc = Object.assign(new EventTarget(), { visibilityState: 'visible', prerendering: false, referrer: '', body: { insertAdjacentHTML() {} } })
  win = new EventTarget()
  Object.assign(g, {
    self: g, window: g, document: doc, __bd: undefined,
    location: { pathname: '/a' }, navigation: new EventTarget(),
    sessionStorage: {}, localStorage: {},
    addEventListener: win.addEventListener.bind(win),
    requestIdleCallback: (f) => idle.push(f),
  })
  Object.defineProperty(g, 'navigator', { configurable: true, value: { userAgent: 'UA', languages: ['vi'], sendBeacon: (_, body) => sent.push(JSON.parse(body)) } })
  console.debug = () => {} // C2 cdp() in ra console
})

const opts = { endpoint: '/bd/e', siteId: 'demo' }

test('version trong payload khớp package.json (server bỏ beacon lệch version)', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
  assert.equal(read('../packages/bot-client/src/index.js').match(/const V = '([^']+)'/)?.[1], JSON.parse(read('../packages/bot-client/package.json')).version)
})

test('tab hiện: 1 load sau lúc rảnh, 1 leave khi ẩn, không gửi thêm khi pagehide', async () => {
  init(opts)
  await runIdle()
  doc.visibilityState = 'hidden'; fire(doc, 'visibilitychange'); fire(win, 'pagehide')
  assert.deepEqual(types(), ['load', 'leave'])
  assert.equal(sent[0].pageviewId, sent[1].pageviewId)
  assert.equal(sent[0].path, '/a')
})

test('tab nền / prerender: không beacon tới khi hiện; đóng mà chưa hiện thì không gì cả', async () => {
  doc.visibilityState = 'hidden'
  init(opts)
  await runIdle()
  fire(win, 'pagehide')
  assert.deepEqual(types(), [])

  g.__bd = undefined
  g.document = doc = Object.assign(new EventTarget(), { visibilityState: 'visible', prerendering: true, referrer: '', body: { insertAdjacentHTML() {} } })
  init(opts)
  assert.equal(idle.length, 0)
  doc.prerendering = false; fire(doc, 'prerenderingchange')
  await runIdle()
  assert.deepEqual(types(), ['load'])
})

test('đóng trước lúc rảnh → load-leave; SPA đổi pathname → leave cũ + load mới, đổi query thì không', async () => {
  const bot = init(opts)
  fire(win, 'pagehide')
  assert.deepEqual(types(), ['load-leave'])
  await runIdle() // phần nặng xong muộn không gửi lại load
  assert.deepEqual(types(), ['load-leave'])

  sent = []
  fire(win, 'pageshow', { persisted: true }) // bfcache
  g.location.pathname = '/b'; fire(g.navigation, 'currententrychange')
  bot.pageview() // gọi tay cùng pathname → bỏ
  fire(g.navigation, 'currententrychange')
  assert.deepEqual(types(), ['load', 'leave', 'load'])
  assert.equal(sent[1].path, '/a')
  assert.equal(sent[2].path, '/b')
  assert.notEqual(sent[0].pageviewId, sent[2].pageviewId)
  assert.equal(new Set(sent.map((b) => b.sessionId)).size, 1)
})

test('consent / requireConsent; init lần hai trả cùng object', () => {
  assert.equal(init({ ...opts, consent: () => false, requireConsent: true }), undefined)
  assert.deepEqual(g.localStorage, {})
  const bot = init({ ...opts, consent: () => false })
  assert.ok(bot.visitorId)
  assert.deepEqual(g.localStorage, {})
  assert.equal(init(opts), bot)
})

test('SPA đổi route trước lúc rảnh → tín hiệu nặng vẫn đi theo beacon load sau đó', async () => {
  init(opts)
  g.location.pathname = '/b'; fire(g.navigation, 'currententrychange')
  await runIdle()
  g.location.pathname = '/c'; fire(g.navigation, 'currententrychange')
  assert.ok('cdp' in sent.at(-1).signals)
})

test('bot.headers() → X-Bot-Session; cookie _bds chỉ khi init({ cookie: true }) và có consent', () => {
  const cookies = []
  Object.defineProperty(doc, 'cookie', { configurable: true, set: (v) => cookies.push(v), get: () => '' })
  const bot = init({ ...opts, cookie: true })
  assert.deepEqual(bot.headers(), { 'X-Bot-Session': bot.sessionId })
  assert.deepEqual(cookies, [`_bds=${bot.sessionId}; Path=/; SameSite=Lax; Secure`])
})

test('cookie: mặc định tắt; consent từ chối → không ghi', () => {
  const cookies = []
  Object.defineProperty(doc, 'cookie', { configurable: true, set: (v) => cookies.push(v), get: () => '' })
  init(opts)
  g.__bd = undefined
  init({ ...opts, cookie: true, consent: () => false })
  assert.deepEqual(cookies, [])
})
