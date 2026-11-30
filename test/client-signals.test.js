import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'
import { loadSignals, leaveSignals, sessionSignals } from '../packages/bot-server/src/signals/client.js'

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36'
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/154.0 Mobile/15E148 Safari/604.1'
const CH = { 'sec-ch-ua': '"Chromium";v="154", "Google Chrome";v="154", "Not)A;Brand";v="8"', 'sec-ch-ua-platform': '"Windows"', 'sec-ch-ua-mobile': '?0' }

// Chrome desktop thật trên Windows: không tín hiệu nào
const human = (o = {}) => ({
  webdriver: false, globals: [], cdp: false, ua: CHROME, platform: 'Win32',
  ow: 1280, oh: 800, iw: 1280, ih: 700, chrome: true, langs: ['vi', 'en'], plugins: 5, hc: 8, dm: 8,
  uach: { brands: ['Chromium;154', 'Google Chrome;154', 'Not)A;Brand;8'], platform: 'Windows', mobile: false },
  renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)', notif: ['default', 'prompt'], tampered: [], tamperedRender: [],
  worker: { hc: 8, dm: 8, langs: ['vi', 'en'], renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)', ua: CHROME, platform: 'Win32' },
  ...o,
})
const ids = (o, h = {}) => loadSignals(human(o), { 'user-agent': CHROME, ...CH, ...h })

test('trình duyệt thật: không tín hiệu client', () => {
  assert.deepEqual(ids({}), [])
})

test('mỗi luật C1–C3d kích hoạt đúng khi giá trị thô lệch', () => {
  const cases = [
    [{ webdriver: true }, 'client.webdriver'],
    [{ globals: ['cdc_adoQpoasnfa76pfcZLmcfl_Array'] }, 'client.automation-globals'],
    [{ cdp: true }, 'client.cdp'],
    [{ ua: CHROME.replace('154', '120'), worker: undefined }, 'client.ua-mismatch'],
    [{ renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))', worker: undefined }, 'client.headless-renderer'],
    [{ ow: 0, oh: 0 }, 'client.zero-window'],
    [{ chrome: false }, 'client.no-window-chrome'],
    [{ langs: [], worker: undefined }, 'client.no-languages'],
    [{ plugins: 0 }, 'client.no-plugins'],
    [{ platform: 'Linux x86_64', worker: undefined }, 'client.platform-mismatch'],
    [{ oh: 700 }, 'client.no-browser-ui'],
    [{ uach: { ...human().uach, platform: 'Linux' } }, 'client.uach-mismatch'],
    [{ notif: ['denied', 'prompt'] }, 'client.notification-mismatch'],
    [{ tampered: ['languages'] }, 'client.tampered-api'],
    [{ worker: { ...human().worker, hc: 4 } }, 'client.worker-mismatch'],
    [{ worker: { ...human().worker, ua: 'x' } }, 'client.worker-ua-mismatch'],
    [{ tamperedRender: ['HTMLCanvasElement.toDataURL'] }, 'client.tampered-render'],
    [{ renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)', worker: undefined }, 'client.gpu-mismatch'],
  ]
  for (const [o, id] of cases) assert.deepEqual(ids(o), [id], id)
})

test('ngoại lệ mobile / iOS / WebView: không no-window-chrome, no-plugins, no-browser-ui', () => {
  const o = { ua: IPHONE, platform: 'iPhone', chrome: false, plugins: 0, oh: 700, uach: undefined, worker: undefined, renderer: 'Apple GPU' }
  assert.deepEqual(loadSignals(human(o), { 'user-agent': IPHONE }), [])
  const wv = 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/154.0.0.0 Mobile Safari/537.36'
  const android = { ua: wv, platform: 'Linux armv8l', chrome: false, plugins: 0, oh: 700, uach: undefined, worker: undefined, renderer: 'Adreno (TM) 740' }
  assert.deepEqual(loadSignals(human(android), { 'user-agent': wv }), [])
})

test('thiếu header / thiếu giá trị / sai kiểu → không tín hiệu (fail open)', () => {
  assert.deepEqual(loadSignals({}, {}), [])
  assert.deepEqual(loadSignals({ webdriver: 'true', globals: 'cdc_', langs: 0, ow: '0', oh: '0', worker: 5, notif: 'denied' }, {}), [])
  // không có sec-ch-ua (http, Firefox): không so uach
  assert.deepEqual(ids({ uach: { brands: ['x;1'], platform: 'Linux', mobile: true } }, { 'sec-ch-ua': undefined, 'sec-ch-ua-platform': undefined, 'sec-ch-ua-mobile': undefined }), [])
  // Worker không có WebGL (null) không phải lệch
  assert.deepEqual(ids({ worker: { ...human().worker, renderer: null, dm: undefined } }), [])
})

test('C5 page view: untrusted-events, click-without-pointer chỉ khi không có tương tác trusted', () => {
  const none = { mousemove: 0 }
  assert.deepEqual(leaveSignals({ trusted: none, untrusted: { mousemove: 3 }, visibleMs: 500 }).signals, ['behavior.untrusted-events'])
  assert.deepEqual(leaveSignals({ trusted: {}, untrusted: { click: 1 } }).signals, ['behavior.click-without-pointer'])
  assert.deepEqual(leaveSignals({ trusted: { mousemove: 1 }, untrusted: { mousemove: 9, click: 2 } }).signals, [])
  // click trusted (screen reader) là tương tác
  assert.deepEqual(leaveSignals({ trusted: { click: 1 }, untrusted: { click: 1 } }).signals, [])
  // untrusted click / scroll / input không tính vào untrusted-events
  assert.deepEqual(leaveSignals({ trusted: {}, untrusted: { scroll: 5, input: 2 } }).signals, [])
  assert.deepEqual(leaveSignals({ trusted: { wheel: 2, keydown: 1 }, visibleMs: 2000 }).counters, { interactions: 3, longViews: 1, visibleMs: 2000 })
  assert.deepEqual(leaveSignals({ trusted: { wheel: -5, keydown: 'x' }, visibleMs: Infinity }).counters, { interactions: 0, longViews: 0, visibleMs: 0 })
})

test('C5 session: no-interaction, no-leave (60 giây), không lặp tín hiệu đã có', () => {
  const s = (o) => ({ signals: {}, counters: {}, pageviews: 3, leaves: 1, lastSeen: 0, ...o })
  assert.deepEqual(sessionSignals(s({ counters: { longViews: 3, interactions: 0 } }), 0), ['behavior.no-interaction'])
  assert.deepEqual(sessionSignals(s({ counters: { longViews: 3, interactions: 1 } }), 0), [])
  assert.deepEqual(sessionSignals(s({ counters: { longViews: 2 } }), 0), [])
  assert.deepEqual(sessionSignals(s({ leaves: 0 }), 59_999), [])
  assert.deepEqual(sessionSignals(s({ leaves: 0 }), 60_000), ['behavior.no-leave'])
  assert.deepEqual(sessionSignals(s({ leaves: 0, pageviews: 2 }), 1e9), [])
  assert.deepEqual(sessionSignals(s({ leaves: 0, signals: { 'behavior.no-leave': 1 } }), 1e9), [])
})

const SID = '22222222-2222-4222-8222-222222222222'
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }

test('collect: tín hiệu client vào session, bộ đếm leave cộng dồn, no-interaction sau 3 trang', async () => {
  const store = memoryStore()
  const bot = createBotServer({ store, lists: false, resolveSite: async () => ({ origins: [] }) })
  const send = (type, signals) => bot.collect({ body: JSON.stringify({ v: '1.0.0', siteId: 'demo', sessionId: SID, visitorId: SID, pageviewId: SID, type, signals }), headers: { 'user-agent': CHROME, ...CH, 'accept-language': 'vi', 'accept-encoding': 'gzip', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'empty' } })
  await send('load', { webdriver: true })
  for (let i = 0; i < 3; i++) await send('leave', { trusted: {}, untrusted: {}, visibleMs: 3000 })
  await flush()
  const s = await store.getSession('demo', SID)
  assert.equal(s.signals['client.webdriver'], 1)
  assert.equal(s.signals['behavior.no-interaction'], 1)
  assert.deepEqual(s.counters, { interactions: 0, longViews: 3, visibleMs: 9000 })
  const v = await bot.getVerdict({ siteId: 'demo', sessionId: SID })
  assert.deepEqual(v.reasons.sort(), ['behavior.no-interaction', 'client.webdriver'])
})

test('getVerdict xét lại no-leave khi load cuối đã cũ ≥ 60 giây', async () => {
  const store = memoryStore()
  const bot = createBotServer({ store, lists: false, resolveSite: async () => ({ origins: [] }) })
  const old = Date.now() - 61_000
  const s = await store.mergeSession({ siteId: 'demo', sessionId: SID, visitorId: 'v', ip: '', ua: '', signals: {}, counters: {}, pageviews: 3, leaves: 0, firstSeen: old, lastSeen: old })
  await store.raiseType(s, 'human', 0, 0)
  assert.deepEqual((await bot.getVerdict({ siteId: 'demo', sessionId: SID })).reasons, ['behavior.no-leave'])
  assert.equal((await store.getSession('demo', SID)).lastSeen, old)
})
