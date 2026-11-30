import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setImmediate as tick } from 'node:timers/promises'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'

// mvp2/05 — reportOutcome() + tín hiệu theo tài khoản
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
const BROWSER = {
  'user-agent': CHROME, 'accept-language': 'vi-VN,vi;q=0.9', 'accept-encoding': 'gzip, deflate, br',
  'sec-ch-ua': '"Chromium";v="130", "Google Chrome";v="130", "Not?A_Brand";v="99"', 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"',
  'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty',
}
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }

function make(o = {}) {
  const store = memoryStore()
  const errors = [], attacks = [], changes = []
  const bot = createBotServer({
    store, lists: false, resolveSite: async () => ({ origins: [] }),
    onError: (e) => errors.push(e), onAuthAttack: (a) => attacks.push(a), onSessionChange: (s, prev) => changes.push([s.type, prev]), ...o,
  })
  const session = async (ip = '14.0.0.1') => {
    const sid = randomUUID()
    const b = (type, signals) => JSON.stringify({ v: '1.0.0', siteId: 'demo', type, visitorId: sid, sessionId: sid, pageviewId: sid, signals })
    await bot.collect({ body: b('load', {}), headers: BROWSER, ip })
    await bot.collect({ body: b('leave', { moves: 30, keys: 5, clicks: 2, scrolls: 3, trustedEvents: 40, untrustedEvents: 0 }), headers: BROWSER, ip })
    // Redis treo: mỗi lệnh chờ hết 50 ms → chờ tới khi beacon leave được ghi
    for (let i = 0; i < 100 && !((await store.getSession('demo', sid))?.leaves); i++) { await flush(); await new Promise((r) => setTimeout(r, 10)) }
    return sid
  }
  const mw = bot.middleware({ siteId: 'demo', ...o.mw })
  // Một lượt login: middleware → (tuỳ chọn) reportOutcome. Trả req.bot.
  const login = async ({ sid, ip = '14.0.0.1', email, ok } = {}) => {
    const headers = sid ? { ...BROWSER, 'x-bot-session': sid } : BROWSER
    const req = { headers, ip, method: 'POST', baseUrl: '/api', path: '/login', originalUrl: '/api/login', body: { email } }
    await mw(req, {}, () => {})
    if (ok !== undefined) bot.reportOutcome(req, { ok, key: email })
    await flush()
    return req.bot
  }
  return { bot, store, session, login, errors, attacks, changes }
}

test('người thật gõ sai mật khẩu 3 lần trên tài khoản của mình → không auth.multi-key-*', async () => {
  const { session, login } = make()
  const sid = await session()
  for (let i = 0; i < 3; i++) await login({ sid, email: 'An@x.vn', ok: false })
  const r = await login({ sid, email: 'an@x.vn' })
  assert.equal(r.type, 'human')
  assert.ok(!r.reasons.some((x) => x.startsWith('auth.multi-key')))
})

test('người thật thử 3 email khác nhau → không auth.multi-key-session', async () => {
  const { session, login } = make()
  const sid = await session()
  for (const email of ['a@x.vn', 'a@y.vn', 'a@z.vn']) await login({ sid, email, ok: false })
  assert.ok(!(await login({ sid })).reasons.includes('auth.multi-key-session'))
})

// Bàn phím iOS thêm dấu cách sau email gợi ý; bộ gõ tiếng Việt có thể ra dạng dựng sẵn hoặc tổ hợp (NFC / NFD)
test('một email gõ 5 kiểu (dấu cách đầu / cuối, NFC / NFD) → một tài khoản, không auth.multi-key-session', async () => {
  const { session, login } = make()
  const sid = await session()
  const nfc = 'tiến@x.vn'
  const nfd = nfc.normalize('NFD')
  for (const email of [nfc, nfc + ' ', ' ' + nfc, nfd, nfd + ' ']) await login({ sid, email, ok: false })
  const r = await login({ sid })
  assert.equal(r.type, 'human')
  assert.ok(!r.reasons.includes('auth.multi-key-session'))
})

test('một session thử 10 tài khoản → auth.multi-key-session → bot ở request kế tiếp, ghi vào session', async () => {
  const { store, session, login, changes } = make()
  const sid = await session()
  for (let i = 0; i < 10; i++) await login({ sid, email: `u${i}@x.vn`, ok: false })
  const r = await login({ sid, email: 'u10@x.vn' })
  assert.equal(r.type, 'bot')
  assert.ok(r.reasons.includes('auth.multi-key-session'))
  const s = await store.getSession('demo', sid)
  assert.equal(s.type, 'bot')
  assert.ok(s.signals['auth.multi-key-session'])
  assert.deepEqual(changes.at(-1), ['bot', 'human'])
})

test('200 tài khoản từ 200 IP, sai 95% → auth.route-attack; onAuthAttack 1 lần; request sau có reason', async () => {
  const { login, attacks } = make()
  for (let i = 0; i < 200; i++) await login({ ip: `14.1.${i >> 8}.${i & 255}`, email: `v${i}@x.vn`, ok: i % 20 === 0 })
  assert.equal(attacks.length, 1)
  assert.equal(attacks[0].siteId, 'demo')
  assert.equal(attacks[0].route, '/api/login')
  assert.ok(attacks[0].attempts >= 100 && attacks[0].failRatio >= 0.6)
  const r = await login({ ip: '14.2.0.1', email: 'owner@x.vn' })
  assert.ok(r.reasons.includes('auth.route-attack'))
  assert.equal(r.score, 0) // trọng số 0: nói về mục tiêu, không về người gửi
})

test('10 IP cùng dò một tài khoản, có authKey → request vào tài khoản đó có auth.key-targeted', async () => {
  const { login } = make({ mw: { authKey: (req) => req.body?.email } })
  for (let i = 0; i < 10; i++) await login({ ip: `14.3.0.${i}`, email: 'victim@x.vn', ok: false })
  assert.ok((await login({ ip: '14.4.0.1', email: 'VICTIM@x.vn' })).reasons.includes('auth.key-targeted'))
  assert.ok(!(await login({ ip: '14.4.0.1', email: 'other@x.vn' })).reasons.includes('auth.key-targeted'))

  // Không có authKey → không có tín hiệu này
  const b = make()
  for (let i = 0; i < 10; i++) await b.login({ ip: `14.3.0.${i}`, email: 'victim@x.vn', ok: false })
  assert.ok(!(await b.login({ ip: '14.4.0.1', email: 'victim@x.vn' })).reasons.includes('auth.key-targeted'))
})

test('văn phòng 15 người cùng IP sai 1 lần → không auth.multi-key-ip; ≥ 20 → có, tối đa suspicious', async () => {
  const { session, login } = make()
  const sid = await session('14.5.0.1')
  for (let i = 0; i < 15; i++) await login({ ip: '14.5.0.1', email: `staff${i}@x.vn`, ok: false })
  assert.ok(!(await login({ ip: '14.5.0.1', sid })).reasons.includes('auth.multi-key-ip'))
  for (let i = 15; i < 20; i++) await login({ ip: '14.5.0.1', email: `staff${i}@x.vn`, ok: false })
  const r = await login({ ip: '14.5.0.1', sid })
  assert.ok(r.reasons.includes('auth.multi-key-ip'))
  assert.equal(r.type, 'suspicious')
})

test('authThresholds ghi đè ngưỡng', async () => {
  const { session, login } = make({ authThresholds: { multiKeySession: 2 } })
  const sid = await session()
  for (const email of ['a@x.vn', 'b@x.vn']) await login({ sid, email, ok: false })
  assert.ok((await login({ sid })).reasons.includes('auth.multi-key-session'))
})

test('reportOutcome khi không có req.bot → không lỗi, onError một lần', async () => {
  const { bot, errors } = make()
  assert.equal(bot.reportOutcome({ headers: {} }, { ok: false, key: 'a@x.vn' }), undefined)
  bot.reportOutcome({ headers: {} }, { ok: false, key: 'b@x.vn' })
  bot.reportOutcome(undefined, undefined)
  await flush()
  assert.equal(errors.length, 1)
  assert.match(errors[0].message, /middleware/)
})

// Client kiểu ioredis đã mất kết nối: mọi lệnh treo; pipeline ghi lại tham số để kiểm nội dung bộ đếm
class HangingRedis {
  status = 'reconnecting'
  args = []
  defineCommand(name) { this[name] = () => new Promise(() => {}) }
  multi() { const m = new Proxy({}, { get: (_, k) => (k === 'exec' ? () => new Promise(() => {}) : () => m) }); return m }
  pipeline() {
    const p = new Proxy({}, { get: (_, k) => (k === 'exec' ? () => new Promise(() => {}) : (...a) => { this.args.push(k, ...a); return p }) })
    return p
  }
  scard(...a) { this.args.push('scard', ...a); return new Promise(() => {}) }
  set() { return new Promise(() => {}) }
  get() { return new Promise(() => {}) }
  del() { return new Promise(() => {}) }
}

test('Redis treo: đếm theo instance, không lỗi, không gửi tiếp lệnh vào Redis đang treo', async () => {
  const redis = new HangingRedis()
  const { session, login } = make({ redis })
  const sid = await session()
  for (let i = 0; i < 5; i++) await login({ sid, email: `Secret${i}@x.vn`, ok: false })
  for (let i = 0; i < 30; i++) { await flush(); await new Promise((r) => setTimeout(r, 20)) }
  assert.ok((await login({ sid })).reasons.includes('auth.multi-key-session'))
  // Lệnh đầu treo quá 50 ms → bỏ qua Redis 5 giây: không dồn lệnh vào Redis đang treo (email dạng rõ: kiểm ở redis.test.js với Redis thật)
  assert.ok(!redis.args.some((a) => /secret/i.test(String(a))), 'email lọt vào Redis')
  assert.ok(redis.args.length <= 4, `vẫn gửi ${redis.args.length} tham số vào Redis đang treo`)
})
