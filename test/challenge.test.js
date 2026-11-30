import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import express from 'express'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'
import { expressHandlers } from '@phanthanhtungg/bot-server/express'

// mvp2/03
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
const BROWSER = {
  'user-agent': CHROME, 'accept-language': 'vi', 'accept-encoding': 'gzip',
  'sec-ch-ua': '"Chromium";v="130", "Google Chrome";v="130"', 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"',
  'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty',
}
const FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0'
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }
const sha = (s) => createHash('sha256').update(s).digest('hex')
const solve = (c) => { for (let n = 0; n <= c.maxNumber; n++) if (sha(c.salt + n) === c.challenge) return n }

function make(o = {}) {
  const store = o.store ?? memoryStore()
  const bot = createBotServer({ store, lists: false, resolveSite: async (id) => (id === 'demo' ? { origins: [] } : null), clearanceSecret: 'k1', challengeDifficulty: { human: 2000, suspicious: 5000 }, ...o })
  const mw = bot.middleware({ siteId: 'demo' })
  // age: lùi firstSeen (giờ server) của session — như session đã mở từ `age` ms trước
  const session = async ({ ua = CHROME, signals = {}, ip = '14.0.0.1', age = 0 } = {}) => {
    const sid = randomUUID()
    const body = JSON.stringify({ v: '1.0.0', siteId: 'demo', type: 'load', visitorId: sid, sessionId: sid, pageviewId: sid, signals })
    await bot.collect({ body, headers: { ...BROWSER, 'user-agent': ua }, ip })
    await flush()
    if (age) {
      const s = await store.getSession('demo', sid)
      await store.mergeSession({ ...s, signals: {}, counters: {}, pageviews: 0, leaves: 0, firstSeen: s.firstSeen - age })
    }
    return sid
  }
  // Bước 1–4 như bot-client: xin bài, giải, nộp lời giải
  const clear = async ({ sid, ua = CHROME, ip = '14.0.0.1' } = {}) => {
    const c = await bot.issueChallenge({ siteId: 'demo', sessionId: sid, ua, ip })
    return { c, r: await bot.redeemChallenge({ siteId: 'demo', sessionId: sid, salt: c.salt, number: solve(c), signature: c.signature, exp: c.exp, ua, ip }) }
  }
  const run = async ({ headers = BROWSER, ip = '14.0.0.1' } = {}) => {
    const req = { headers, ip, method: 'POST', baseUrl: '/api', path: '/login', originalUrl: '/api/login' }
    await mw(req, {}, () => {})
    return req.bot
  }
  return { bot, store, session, clear, run }
}

test('session human: bài dễ, giải xong có clearance; middleware cleared = true, challenge.passed, type không đổi', async () => {
  const { bot, session, clear, run } = make()
  const sid = await session({ age: 10_000 })
  const { c, r } = await clear({ sid })
  assert.equal(c.algorithm, 'SHA-256')
  assert.equal(c.maxNumber, 2000)
  assert.ok(r.token)
  const before = await run({ headers: { ...BROWSER, 'x-bot-session': sid } })
  const after = await run({ headers: { ...BROWSER, 'x-bot-session': sid, 'x-bot-clearance': r.token } })
  assert.deepEqual([before.cleared, after.cleared], [false, true])
  assert.ok(after.reasons.includes('challenge.passed'))
  assert.deepEqual([after.type, after.score], [before.type, before.score])
  // cookie _bdk cũng được
  assert.equal((await run({ headers: { ...BROWSER, cookie: `_bds=${sid}; _bdk=${r.token}` } })).cleared, true)
})

test('độ khó mặc định: human 50.000, không session / suspicious 500.000; ghi đè được', async () => {
  const { bot, session } = make({ challengeDifficulty: undefined })
  const sid = await session({ age: 10_000 })
  assert.equal((await bot.issueChallenge({ siteId: 'demo', sessionId: sid, ua: CHROME, ip: '1.1.1.1' })).maxNumber, 50_000)
  assert.equal((await bot.issueChallenge({ siteId: 'demo', ua: CHROME, ip: '1.1.1.1' })).maxNumber, 500_000)
  const sus = await session({ signals: { renderer: 'Google SwiftShader' }, age: 10_000 }) // client.headless-renderer 40 → suspicious
  assert.equal((await bot.issueChallenge({ siteId: 'demo', sessionId: sus, ua: CHROME, ip: '1.1.1.1' })).maxNumber, 500_000)
})

test('session human < 10 giây tuổi (giờ server) nhận bài suspicious: một beacon giả không mua được bài dễ', async () => {
  const { bot, session } = make({ challengeDifficulty: undefined })
  const fresh = await session()
  assert.equal((await bot.issueChallenge({ siteId: 'demo', sessionId: fresh, ua: CHROME, ip: '1.1.1.1' })).maxNumber, 500_000)
})

test('mỗi 10 lời giải đúng từ cùng IP trong 10 phút → độ khó ×2; IP khác không ảnh hưởng', async () => {
  const { bot, clear } = make()
  for (let i = 0; i < 10; i++) assert.ok((await clear({ ip: '14.0.0.7' })).r, `lời giải ${i + 1}`)
  const at = async (ip) => (await bot.issueChallenge({ siteId: 'demo', ua: CHROME, ip })).maxNumber
  assert.equal(await at('14.0.0.7'), 10_000)
  assert.equal(await at('14.0.0.8'), 5000)
})

test('session chưa có (beacon chưa xử lý xong) → retryAfter', async () => {
  const { bot } = make()
  assert.deepEqual(await bot.issueChallenge({ siteId: 'demo', sessionId: randomUUID(), ua: CHROME, ip: '1.1.1.1' }), { retryAfter: 1 })
})

test('không session: bài không session → unknown nhưng cleared = true; clearance null kèm session hợp lệ khác → false', async () => {
  const { session, clear, run } = make()
  const { r } = await clear({})
  const a = await run({ headers: { ...BROWSER, 'x-bot-clearance': r.token } })
  assert.deepEqual([a.type, a.cleared], ['unknown', true])
  const sid = await session()
  assert.equal((await run({ headers: { ...BROWSER, 'x-bot-session': sid, 'x-bot-clearance': r.token } })).cleared, false)
})

test('mvp4 T4.7: anonymousClearance false → token không session bị từ chối, không reason; token theo session vẫn nhận', async () => {
  const { bot, session, clear } = make()
  const strict = bot.middleware({ siteId: 'demo', anonymousClearance: false })
  const run = async (headers) => {
    const req = { headers: { ...BROWSER, ...headers }, ip: '14.0.0.1', method: 'GET', baseUrl: '/api', path: '/price', originalUrl: '/api/price' }
    await strict(req, {}, () => {})
    return req.bot
  }
  const anon = await run({ 'x-bot-clearance': (await clear({})).r.token })
  assert.equal(anon.cleared, false)
  assert.ok(!anon.reasons.some((id) => id.startsWith('challenge.')))
  const sid = await session()
  const own = await run({ 'x-bot-session': sid, 'x-bot-clearance': (await clear({ sid })).r.token })
  assert.equal(own.cleared, true)
  assert.equal((await run({ 'x-bot-clearance': 'x.y' })).reasons.includes('challenge.invalid'), true)
})

test('gửi lại cùng lời giải → bị từ chối; hết hạn / chữ ký sai → bị từ chối', async () => {
  const { bot, session } = make()
  const sid = await session()
  const c = await bot.issueChallenge({ siteId: 'demo', sessionId: sid, ua: CHROME, ip: '1.1.1.1' })
  const sol = { siteId: 'demo', sessionId: sid, salt: c.salt, number: solve(c), signature: c.signature, exp: c.exp, ua: CHROME, ip: '1.1.1.1' }
  assert.ok(await bot.redeemChallenge(sol))
  assert.equal(await bot.redeemChallenge(sol), false)
  const c2 = await bot.issueChallenge({ siteId: 'demo', sessionId: sid, ua: CHROME, ip: '1.1.1.1' })
  const sol2 = { ...sol, salt: c2.salt, number: solve(c2), signature: c2.signature, exp: c2.exp }
  assert.equal(await bot.redeemChallenge({ ...sol2, number: sol2.number + 1 }), false)
  assert.equal(await bot.redeemChallenge({ ...sol2, exp: c2.exp + 1 }), false)
  assert.equal(await bot.redeemChallenge({ ...sol2, sessionId: randomUUID() }), false)
})

test('clearance dùng từ UA khác → cleared = false, challenge.invalid', async () => {
  const { session, clear, run } = make()
  const sid = await session()
  const { r } = await clear({ sid })
  const ff = { 'user-agent': FIREFOX, 'accept-language': 'vi', 'accept-encoding': 'gzip', 'x-bot-clearance': r.token }
  const x = await run({ headers: ff })
  assert.equal(x.cleared, false)
  assert.ok(x.reasons.includes('challenge.invalid'))
})

// GeoIP giả: ip → ASN
const geo = async (ASN) => {
  const p = join(await mkdtemp(join(tmpdir(), 'ch-geo-')), 'x.mmdb')
  await writeFile(p, 'x')
  const reader = { asn: (ip) => ({ autonomousSystemNumber: ASN[ip] }), country: () => ({ country: { isoCode: 'VN' } }) }
  return { asnPath: p, countryPath: p, open: async () => reader }
}

test('clearance dùng từ ASN khác (có GeoIP) → cleared = false', async () => {
  const { bot, session, clear, run } = make({ geoip: await geo({ '14.0.0.1': 45899, '14.0.0.2': 45899, '27.0.0.1': 7552 }) })
  await bot.ready
  const sid = await session() // beacon từ 14.0.0.1 → asns [45899]
  const { r } = await clear({ sid })
  const at = (ip) => run({ headers: { ...BROWSER, 'x-bot-session': sid, 'x-bot-clearance': r.token }, ip })
  assert.equal((await at('14.0.0.2')).cleared, true) // cùng ASN, IP khác: vẫn được (đổi IP trong cùng nhà mạng)
  const other = await at('27.0.0.1')
  assert.equal(other.cleared, false)
  assert.ok(other.reasons.includes('challenge.invalid'))
})

test('IP datacenter: clearance theo session gắn cả IP — ASN cloud quá rộng (AWS một ASN)', async () => {
  const { bot, session, clear, run } = make({ geoip: await geo({ '3.0.0.1': 16509, '3.0.0.2': 16509 }) })
  await bot.ready
  const sid = await session({ ip: '3.0.0.1' })
  const { r } = await clear({ sid, ip: '3.0.0.1' })
  assert.ok(r)
  const at = (ip) => run({ headers: { ...BROWSER, 'x-bot-session': sid, 'x-bot-clearance': r.token }, ip })
  assert.equal((await at('3.0.0.1')).cleared, true)
  assert.equal((await at('3.0.0.2')).cleared, false)
})

test('clearance không session: gắn IP (cùng ASN khác IP → false) và tối đa 20 request', async () => {
  const { clear, run } = make()
  const { r } = await clear({}) // ip 14.0.0.1
  const use = (ip = '14.0.0.1') => run({ headers: { ...BROWSER, 'x-bot-clearance': r.token }, ip })
  assert.equal((await use('14.0.0.2')).cleared, false)
  for (let i = 0; i < 20; i++) assert.equal((await use()).cleared, true, `lượt ${i + 1}`)
  const over = await use()
  assert.equal(over.cleared, false)
  assert.ok(over.reasons.includes('challenge.invalid'))
})

test('session bot xin challenge → nhận bài, giải đúng vẫn bị từ chối; session thành bot sau khi có clearance → type bot', async () => {
  const { session, clear, run, store } = make()
  const botSid = await session({ signals: { webdriver: true } })
  assert.equal((await store.getSession('demo', botSid)).type, 'bot')
  const { c, r } = await clear({ sid: botSid })
  assert.ok(c.challenge)
  assert.equal(r, false)

  const sid = await session()
  const ok = await clear({ sid })
  await store.raiseType(await store.getSession('demo', sid), 'bot', 3, 100)
  const x = await run({ headers: { ...BROWSER, 'x-bot-session': sid, 'x-bot-clearance': ok.r.token } })
  assert.equal(x.type, 'bot')
})

test('xoay khoá: thêm khoá mới vào đầu mảng → clearance cũ vẫn hợp lệ', async () => {
  const store = memoryStore()
  const a = make({ store, clearanceSecret: 'old' })
  const { r } = await a.clear({})
  const b = make({ store, clearanceSecret: ['new', 'old'] })
  assert.equal((await b.run({ headers: { ...BROWSER, 'x-bot-clearance': r.token } })).cleared, true)
  const c = make({ store, clearanceSecret: ['new'] })
  assert.equal((await c.run({ headers: { ...BROWSER, 'x-bot-clearance': r.token } })).cleared, false)
})

test('không clearanceSecret → route challenge 404, cleared luôn false', async (t) => {
  const { bot, run } = make({ clearanceSecret: undefined })
  assert.equal(await bot.issueChallenge({ siteId: 'demo', ua: CHROME }), null)
  assert.equal((await run({ headers: { ...BROWSER, 'x-bot-clearance': 'x.y' } })).cleared, false)
  const app = express()
  const h = expressHandlers(bot)
  app.get('/bd/c', h.challenge)
  const server = app.listen(0)
  t.after(() => server.close())
  await new Promise((r) => server.once('listening', r))
  assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/bd/c?site=demo`)).status, 404)
})

test('adapter Express: GET bài, POST lời giải → cookie _bdk HttpOnly + token; gửi lại → 403 rỗng', async (t) => {
  const { bot, session } = make()
  const sid = await session()
  const app = express()
  const h = expressHandlers(bot)
  app.get('/bd/c', h.challenge)
  app.post('/bd/c', h.challenge)
  const server = app.listen(0)
  t.after(() => server.close())
  await new Promise((r) => server.once('listening', r))
  const base = `http://127.0.0.1:${server.address().port}/bd/c`
  const c = await (await fetch(`${base}?s=${sid}&site=demo`, { headers: { 'user-agent': CHROME } })).json()
  const body = JSON.stringify({ siteId: 'demo', sessionId: sid, salt: c.salt, number: solve(c), signature: c.signature, exp: c.exp })
  const post = () => fetch(base, { method: 'POST', headers: { 'user-agent': CHROME, 'content-type': 'application/json' }, body })
  const res = await post()
  assert.equal(res.status, 200)
  const { token } = await res.json()
  const cookie = res.headers.get('set-cookie')
  assert.match(cookie, new RegExp(`^_bdk=${token.replace(/[.]/g, '\\.')};`))
  for (const attr of [/HttpOnly/i, /Secure/i, /SameSite=Lax/i, /Path=\//]) assert.match(cookie, attr)
  const again = await post()
  assert.equal(again.status, 403)
  assert.equal(await again.text(), '')
})

test('một lời giải không đổi được nhiều token bằng cách dời chữ số từ number sang salt', async () => {
  const { bot } = make({ challengeDifficulty: { human: 2000, suspicious: 1_000_000 } })
  let c, n
  // cần number ≥ 2 chữ số, chữ số thứ hai khác 0 để dời được
  do { c = await bot.issueChallenge({ siteId: 'demo', ua: CHROME, ip: '1.1.1.1' }); n = String(solve(c)) } while (n.length < 2 || n[1] === '0')
  const base = { siteId: 'demo', signature: c.signature, exp: c.exp, ua: CHROME, ip: '1.1.1.1' }
  assert.ok(await bot.redeemChallenge({ ...base, salt: c.salt, number: Number(n) }))
  assert.equal(await bot.redeemChallenge({ ...base, salt: c.salt + n[0], number: Number(n.slice(1)) }), false)
})

test('/bd/c mặc định 120 lượt / IP / 10 phút, tách khỏi rateLimitPerIp của beacon', async () => {
  const { bot } = make({ rateLimitPerIp: 1 })
  for (let i = 0; i < 120; i++) assert.ok(await bot.issueChallenge({ siteId: 'demo', ua: CHROME, ip: '14.0.0.11' }), `lượt ${i + 1}`)
  assert.equal(await bot.issueChallenge({ siteId: 'demo', ua: CHROME, ip: '14.0.0.11' }), false)
})

// mvp2.1/01 §2: hạn mức gốc xét sau khi đọc session; hạn mức chung (×5) xét trước, không đọc store
test('/bd/c có hạn mức theo IP: vượt challengeRateLimitPerIp → false (403); vượt hạn mức chung ×5 → không đọc store', async () => {
  let reads = 0
  const store = memoryStore()
  const { bot } = make({ challengeRateLimitPerIp: 3, store: { ...store, getSession: (...a) => (reads++, store.getSession(...a)) } })
  const sid = randomUUID() // chưa có session → retryAfter, không phát bài → chỉ tính hạn mức chung
  for (let i = 0; i < 12; i++) assert.deepEqual(await bot.issueChallenge({ siteId: 'demo', sessionId: sid, ua: CHROME, ip: '14.0.0.9' }), { retryAfter: 1 })
  for (let i = 0; i < 3; i++) assert.ok((await bot.issueChallenge({ siteId: 'demo', ua: CHROME, ip: '14.0.0.9' })).challenge, `không session ${i + 1}`)
  assert.equal(reads, 12)
  assert.equal(await bot.issueChallenge({ siteId: 'demo', sessionId: sid, ua: CHROME, ip: '14.0.0.9' }), false)
  assert.equal(await bot.redeemChallenge({ siteId: 'demo', salt: 'a'.repeat(24), number: 1, signature: 'x', exp: Date.now() + 1000, ua: CHROME, ip: '14.0.0.9' }), false)
  assert.equal(reads, 12)
  assert.ok(await bot.issueChallenge({ siteId: 'demo', ua: CHROME, ip: '14.0.0.10' }))
})

// Bot proxy dân cư làm cạn hạn mức gốc của IP CGNAT → chỉ UA của nó bị 403, người cùng IP khác UA vẫn nhận bài
test('/bd/c: hạn mức gốc theo IP + UA — bot vượt mức không làm người cùng IP khác UA bị 403', async () => {
  const { bot } = make({ challengeRateLimitPerIp: 3 })
  const ask = (ua) => bot.issueChallenge({ siteId: 'demo', ua, ip: '14.0.0.12' })
  for (let i = 0; i < 3; i++) assert.ok((await ask(CHROME)).challenge)
  assert.equal(await ask(CHROME), false)
  assert.ok((await ask(FIREFOX)).challenge)
})

test('resolveSite / store lỗi → issueChallenge / redeemChallenge trả false (403), checkRequest vẫn chấm; lỗi qua onError, không ném', async () => {
  const errors = []
  const boom = async () => { throw new Error('db down') }
  const ok = make()
  const sid = await ok.session({ age: 10_000 })
  const c = await ok.bot.issueChallenge({ siteId: 'demo', sessionId: sid, ua: CHROME, ip: '14.0.0.13' })

  const { bot } = make({ resolveSite: boom, store: { ...memoryStore(), getSession: boom }, onError: (e) => errors.push(e.message) })
  assert.equal(await bot.issueChallenge({ siteId: 'demo', ua: CHROME, ip: '14.0.0.13' }), false)
  const redeem = { siteId: 'demo', sessionId: sid, salt: c.salt, number: solve(c), signature: c.signature, exp: c.exp }
  assert.equal(await bot.redeemChallenge({ ...redeem, ua: CHROME, ip: '14.0.0.13' }), false)
  assert.equal((await bot.checkRequest({ siteId: 'demo', ip: '14.0.0.13', headers: BROWSER })).type, 'human')
  assert.deepEqual(errors, ['db down', 'db down', 'db down'])
})
