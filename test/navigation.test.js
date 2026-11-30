import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setImmediate as tick } from 'node:timers/promises'
import { NAV_THRESHOLDS, createBotServer, memoryStore, navDirectEntry, toFeatures } from '@phanthanhtungg/bot-server'

// mvp4/02 — mẫu điều hướng: trang vào thẳng (A12)
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
const HEADERS = { 'user-agent': CHROME, host: 'shop.example', origin: 'https://shop.example', 'sec-fetch-mode': 'no-cors' }
const SAME = 'shop.example'
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }

function make(o = {}) {
  const store = memoryStore()
  const errors = []
  const bot = createBotServer({
    store, lists: false, onError: (e) => errors.push(e.message),
    resolveSite: async () => ({ origins: ['https://shop.example', 'https://www.shop.example'] }), ...o,
  })
  // loads: [[nav, referrerHost]] → session sau khi xử lý
  const visit = async (loads, sid = randomUUID(), headers = HEADERS) => {
    for (const [nav, referrerHost] of loads) {
      const b = { v: '1.0.0', siteId: 'demo', type: 'load', visitorId: sid, sessionId: sid, pageviewId: randomUUID(), nav, referrerHost }
      await bot.collect({ body: JSON.stringify(b), headers, ip: '14.0.0.1' })
      await flush()
    }
    return store.getSession('demo', sid)
  }
  return { bot, store, visit, errors }
}
const hit = (s) => 'nav.direct-entry' in s.signals
const direct = (n, ref = '') => Array.from({ length: n }, () => ['navigate', ref])

test('5 load navigate, referrerHost rỗng → nav.direct-entry; 4 load → chưa', async () => {
  const { visit } = make()
  const four = await visit(direct(4))
  assert.equal(hit(four), false)
  const five = await visit(direct(5))
  assert.deepEqual([five.navLoads, five.directLoads], [5, 5])
  assert.equal(hit(five), true)
  assert.equal(five.signals['nav.direct-entry'], 1) // không cộng lại ở load sau
})

test('trang đầu vào thẳng, 4 trang sau có referrer cùng site (kể cả www, host của endpoint) → không dính', async () => {
  const { visit } = make()
  const s = await visit([['navigate', ''], ['navigate', SAME], ['navigate', 'www.shop.example'], ['navigate', SAME], ['navigate', SAME]])
  assert.deepEqual([s.navLoads, s.directLoads], [5, 1])
  assert.equal(hit(s), false)
})

test('5 vào thẳng + 2 back_forward xen giữa (7 load) → 4 / 6 < 0,8, không dính', async () => {
  const { visit } = make()
  const s = await visit([...direct(3), ['back_forward', ''], ...direct(1), ['back_forward', ''], ...direct(1)])
  assert.deepEqual([s.navLoads, s.directLoads], [7, 5])
  assert.equal(hit(s), false)
})

test('referrerHost là site khác (Google) cho mọi load → dính', async () => {
  const { visit } = make()
  assert.equal(hit(await visit(direct(5, 'www.google.com'))), true)
})

test('beacon không có nav → không cộng navLoads / directLoads, không lỗi; nav lạ → beacon bị bỏ', async () => {
  const { visit, errors } = make()
  const s = await visit(Array.from({ length: 6 }, () => [undefined, '']))
  assert.deepEqual([s.pageviews, s.navLoads, s.directLoads], [6, 0, 0])
  assert.equal(hit(s), false)
  assert.deepEqual(errors, [])
  assert.equal(await visit([['typed', '']]), null)
})

test('chốt chặn theo site: Referrer-Policy no-referrer (helmet) → ≥ 500 load, < 2% cùng site → không chạy luật, onError một lần', async () => {
  const { visit, errors } = make()
  // sendBeacon trên trang no-referrer gửi `Origin: null` — vẫn phải đếm
  for (let i = 0; i < 100; i++) await visit(direct(5), undefined, { ...HEADERS, origin: 'null' }) // 500 load, 0% cùng site
  const s = await visit(direct(5))
  assert.equal(hit(s), false)
  assert.equal(errors.filter((m) => m.startsWith('nav.direct-entry')).length, 1)
})

test('chốt chặn theo site: một crawler goto 500 trang trong một session không tắt được luật cho crawler sau', async () => {
  const { visit, errors } = make()
  for (let i = 0; i < 2; i++) await visit([['navigate', ''], ['navigate', SAME], ['navigate', SAME], ['navigate', SAME], ['navigate', SAME]])
  assert.equal(hit(await visit(direct(500))), true) // 8 / 510 cùng site < 2% nếu đếm mọi load
  assert.equal(hit(await visit(direct(5))), true)
  assert.deepEqual(errors, [])
})

test('chốt chặn theo site: beacon lệch Origin (site khác bắn hộ) không góp vào bộ đếm', async () => {
  const { visit, errors } = make()
  for (let i = 0; i < 100; i++) await visit(direct(5), undefined, { ...HEADERS, origin: 'https://evil.example' })
  assert.equal(hit(await visit(direct(5))), true)
  // Cảnh báo Origin chưa khai vẫn có (500 beacon từ evil.example); luật nav không bị tắt
  assert.deepEqual(errors.filter((m) => m.startsWith('nav.direct-entry')), [])
})

test('chốt chặn theo site: đã tắt thì giữ tắt 24 giờ, kể cả khi bộ đếm của site vừa đặt lại', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() })
  const { visit, errors } = make()
  await visit(direct(1)) // cửa sổ 24 giờ của bộ đếm bắt đầu
  t.mock.timers.tick(12 * 3_600_000)
  for (let i = 0; i < 100; i++) await visit(direct(5)) // đủ 500 load → tắt luật từ giờ thứ 12
  t.mock.timers.tick(12 * 3_600_000 + 60_000) // bộ đếm đặt lại, chưa đủ 500 load mới
  assert.equal(hit(await visit(direct(5))), false)
  assert.equal(errors.filter((m) => m.startsWith('nav.direct-entry')).length, 1)
})

test('chốt chặn theo site: strict-origin-when-cross-origin (mặc định) — khách bấm link có referrer → luật vẫn chạy', async () => {
  const { visit } = make()
  for (let i = 0; i < 100; i++) await visit([['navigate', 'www.google.com'], ['navigate', SAME], ['navigate', SAME], ['navigate', SAME], ['navigate', SAME]])
  assert.equal(hit(await visit(direct(5))), true)
})

test('navDirectEntry: hàm thuần, ngưỡng đổi được; store thiếu trường → false', () => {
  const s = { navLoads: 5, directLoads: 4 }
  assert.equal(navDirectEntry(s), false) // 3 < 3,2
  assert.equal(navDirectEntry(s, { ...NAV_THRESHOLDS, ratio: 0.7 }), true)
  assert.equal(navDirectEntry({ navLoads: 4, directLoads: 4 }, { ...NAV_THRESHOLDS, minLoads: 4 }), true)
  assert.equal(navDirectEntry({}), false)
})

test('mergeSession cộng dồn navLoads / directLoads; toFeatures có hai trường', async () => {
  const { store, visit } = make()
  const s = await visit([['navigate', ''], ['reload', ''], ['navigate', SAME]])
  assert.deepEqual([s.navLoads, s.directLoads], [3, 1])
  const more = await store.mergeSession({ ...s, signals: {}, counters: {}, pageviews: 0, leaves: 0, navLoads: 2, directLoads: 1 })
  assert.deepEqual([more.navLoads, more.directLoads], [5, 2])
  const f = toFeatures(more)
  assert.deepEqual([f.featureVersion, f.behavior.navLoads, f.behavior.directLoads], [4, 5, 2])
})
