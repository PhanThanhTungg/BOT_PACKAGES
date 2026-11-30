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

// mvp4/02 §1
test('nav: bốn loại điều hướng gửi ở beacon load đầu; load của SPA / leave không có nav', async (t) => {
  const real = performance
  t.after(() => { g.performance = real })
  for (const type of ['navigate', 'reload', 'back_forward', 'prerender']) {
    sent = []
    g.__bd = undefined
    g.location.pathname = '/a'
    g.performance = { now: () => real.now(), getEntriesByType: (k) => (k === 'navigation' ? [{ type }] : []) }
    init(opts)
    await runIdle()
    g.location.pathname = '/b'; fire(g.navigation, 'currententrychange')
    assert.deepEqual(types(), ['load', 'leave', 'load'])
    assert.deepEqual(sent.map((b) => b.nav), [type, undefined, undefined])
  }
})

test('nav: không có Navigation Timing (hoặc ném lỗi) → không gửi nav, beacon vẫn đi', async (t) => {
  const real = performance
  t.after(() => { g.performance = real })
  for (const getEntriesByType of [undefined, () => [], () => { throw new Error('x') }]) {
    sent = []
    g.__bd = undefined
    g.performance = { now: () => real.now(), getEntriesByType }
    init(opts)
    await runIdle()
    assert.deepEqual(types(), ['load'])
    assert.ok(!('nav' in sent[0]))
  }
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

test('SPA đổi route một lần trước lúc rảnh rồi đứng yên → load của trang mới vẫn mang tín hiệu nặng', async () => {
  init(opts)
  g.location.pathname = '/b'; fire(g.navigation, 'currententrychange')
  await runIdle()
  assert.deepEqual(types(), ['load-leave', 'load'])
  assert.equal(sent[1].path, '/b')
  assert.ok('cdp' in sent[1].signals)
})

test('bot.headers() → X-Bot-Session; cookie _bds chỉ khi init({ cookie: true }) và có consent', () => {
  const cookies = []
  Object.defineProperty(doc, 'cookie', { configurable: true, set: (v) => cookies.push(v), get: () => '' })
  const bot = init({ ...opts, cookie: true })
  assert.deepEqual(bot.headers(), { 'X-Bot-Session': bot.sessionId })
  assert.deepEqual(cookies, [`_bds=${bot.sessionId}; Path=/; SameSite=Lax; Secure`])
  // Tab khác ghi đè cookie → tab này ghi lại khi được focus và trước khi submit form
  fire(win, 'focus')
  fire(doc, 'submit')
  assert.equal(cookies.length, 3)
  assert.ok(cookies.every((c) => c.startsWith(`_bds=${bot.sessionId};`)))
})

test('cookie: mặc định tắt; consent từ chối → không ghi', () => {
  const cookies = []
  Object.defineProperty(doc, 'cookie', { configurable: true, set: (v) => cookies.push(v), get: () => '' })
  init(opts)
  g.__bd = undefined
  init({ ...opts, cookie: true, consent: () => false })
  assert.deepEqual(cookies, [])
})

// Worker giả: chạy đúng mã worker (blob URL) trong process, dùng crypto.subtle của Node
import { resolveObjectURL } from 'node:buffer'
import { createHash } from 'node:crypto'
class FakeWorker {
  constructor(url) {
    this.ready = resolveObjectURL(url).text().then((code) => new Function('postMessage', `let onmessage;${code};return onmessage`)((data) => this.onmessage({ data })))
  }
  postMessage(data) { this.ready.then((fn) => fn({ data })) }
  terminate() {}
}

test('bot.challenge(): retryAfter 2 lần → xin bài không session, giải trong Worker, headers() có X-Bot-Clearance', async (t) => {
  const salt = 'abc123', number = 777
  const challenge = createHash('sha256').update(salt + number).digest('hex')
  const calls = []
  const realFetch = g.fetch
  g.Worker = FakeWorker
  g.fetch = async (url, o = {}) => {
    calls.push([o.method ?? 'GET', String(url), o.body && JSON.parse(o.body)])
    if (o.method === 'POST') return new Response(JSON.stringify({ token: 'tok.sig' }))
    return new Response(JSON.stringify(String(url).includes('&s=') ? { retryAfter: 0 } : { algorithm: 'SHA-256', challenge, salt, maxNumber: 2000, signature: 'sig', exp: 1 }))
  }
  t.after(() => { g.fetch = realFetch; delete g.Worker })
  const bot = init({ ...opts, challengePath: '/bd/c' })
  assert.equal(await bot.challenge(), true)
  assert.deepEqual(calls.map((c) => c[0] + ' ' + c[1]), [
    `GET /bd/c?site=demo&s=${bot.sessionId}`, `GET /bd/c?site=demo&s=${bot.sessionId}`, `GET /bd/c?site=demo&s=${bot.sessionId}`,
    'GET /bd/c?site=demo', 'POST /bd/c',
  ])
  assert.deepEqual(calls[4][2], { siteId: 'demo', salt, number, signature: 'sig', exp: 1 })
  assert.deepEqual(bot.headers(), { 'X-Bot-Session': bot.sessionId, 'X-Bot-Clearance': 'tok.sig' })
})

test('bot.challenge(): session đổi mạng / UA → POST theo session bị 403 → giải lại bài không session (02 §1)', async (t) => {
  const salt = 'abc123', number = 777
  const challenge = createHash('sha256').update(salt + number).digest('hex')
  const calls = []
  const realFetch = g.fetch
  g.Worker = FakeWorker
  g.fetch = async (url, o = {}) => {
    const body = o.body && JSON.parse(o.body)
    calls.push((o.method ?? 'GET') + ' ' + String(url) + (body?.sessionId ? ' sid' : ''))
    if (o.method === 'POST') return body.sessionId ? new Response('', { status: 403 }) : new Response(JSON.stringify({ token: 'anon.sig' }))
    return new Response(JSON.stringify({ algorithm: 'SHA-256', challenge, salt, maxNumber: 2000, signature: 'sig', exp: 1 }))
  }
  t.after(() => { g.fetch = realFetch; delete g.Worker })
  const bot = init({ ...opts, challengePath: '/bd/c' })
  assert.equal(await bot.challenge(), true)
  assert.deepEqual(calls, [`GET /bd/c?site=demo&s=${bot.sessionId}`, 'POST /bd/c sid', 'GET /bd/c?site=demo', 'POST /bd/c'])
  assert.equal(bot.headers()['X-Bot-Clearance'], 'anon.sig')
})

test('bot.challenge(): Worker lỗi → false, Worker vẫn bị terminate và blob URL bị revoke', async (t) => {
  const realFetch = g.fetch, realRevoke = URL.revokeObjectURL
  let terminated = 0, revoked = 0
  g.Worker = class { postMessage() { setTimeout(() => this.onerror(new Event('error'))) } terminate() { terminated++ } }
  URL.revokeObjectURL = (u) => { revoked++; realRevoke(u) }
  g.fetch = async () => new Response(JSON.stringify({ algorithm: 'SHA-256', challenge: 'x', salt: 's', maxNumber: 10, signature: 'sig', exp: 1 }))
  t.after(() => { g.fetch = realFetch; URL.revokeObjectURL = realRevoke; delete g.Worker })
  const bot = init({ ...opts, challengePath: '/bd/c' })
  assert.equal(await bot.challenge(), false)
  assert.deepEqual([terminated, revoked], [1, 1])
})

test('bot.challenge(): không có Worker / crypto.subtle (trang HTTP, CSP) → false, không lỗi', async () => {
  const bot = init({ ...opts, challengePath: '/bd/c' })
  assert.equal(await bot.challenge(), false)
  assert.equal(await init(opts).challenge(), false) // chưa cấu hình challengePath
})

test('trang HTTP / trình duyệt cũ (không có crypto.randomUUID) vẫn gửi beacon với UUID v4', async (t) => {
  const real = Object.getOwnPropertyDescriptor(g, 'crypto')
  const c = g.crypto
  Object.defineProperty(g, 'crypto', { configurable: true, value: { getRandomValues: c.getRandomValues.bind(c) } })
  t.after(() => Object.defineProperty(g, 'crypto', real))
  init(opts)
  await runIdle()
  assert.deepEqual(types(), ['load'])
  for (const k of ['visitorId', 'sessionId', 'pageviewId']) assert.match(sent[0][k], /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
})

test('UA đổi trong cùng tab (Chrome cập nhật rồi khôi phục tab, "trang cho máy tính") → sessionId mới; cùng UA / tab cũ chưa ghi UA → giữ', () => {
  g.sessionStorage = { _bd_s: 'old', _bd_u: 'UA' }
  assert.equal(init(opts).sessionId, 'old')

  g.__bd = undefined
  g.sessionStorage = { _bd_s: 'old' } // tab mở từ bản client cũ
  assert.equal(init(opts).sessionId, 'old')
  assert.equal(g.sessionStorage._bd_u, 'UA')

  g.__bd = undefined
  g.sessionStorage = { _bd_s: 'old', _bd_u: 'UA cũ' }
  const bot = init(opts)
  assert.notEqual(bot.sessionId, 'old')
  assert.equal(g.sessionStorage._bd_s, bot.sessionId)
  assert.equal(g.sessionStorage._bd_u, 'UA')
})
