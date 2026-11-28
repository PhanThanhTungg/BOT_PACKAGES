import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { createBotServer, memoryStore, toFeatures } from '@phanthanhtungg/bot-server'
import { ipReputation, rangeSet } from '../packages/bot-server/src/signals/ip-reputation.js'

// mvp2.1/01 — Private Relay, PoW theo IP, toFeatures
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
const HDR = (ua) => ({ 'user-agent': ua, 'accept-language': 'vi', 'accept-encoding': 'gzip', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty', ...(ua === CHROME && { 'sec-ch-ua': '"Chromium";v="130", "Google Chrome";v="130"', 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"' }) })
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }
const sha = (s) => createHash('sha256').update(s).digest('hex')
const solve = (c) => { for (let n = 0; n <= c.maxNumber; n++) if (sha(c.salt + n) === c.challenge) return n }
const quiet = () => {}

const RELAY_A = '172.224.226.5', RELAY_B = '172.224.226.33', IP_A = '14.0.0.1', IP_B = '14.0.0.2'
const CSV = '172.224.226.0/27,GB,GB-EN,London,\n172.224.226.32/31,GB,GB-SC,Aberdeen,\n2a02:26f7:b3c0:4000::/64,GB,GB-EN,London,\n'
const NOT_FOUND = Object.assign(new Error('not found'), { name: 'AddressNotFoundError' })
const ASN = { [RELAY_A]: 36183, [RELAY_B]: 13335, [IP_A]: 45899, [IP_B]: 7552 }
const asnOf = (ip) => ASN[ip] ?? (ip.startsWith('14.0.1.') ? 45899 : undefined) // 14.0.1.* cùng ASN với IP_A
const fakeReader = {
  asn: (ip) => { if (!asnOf(ip)) throw NOT_FOUND; return { autonomousSystemNumber: asnOf(ip), autonomousSystemOrganization: 'x' } },
  country: (ip) => { if (!asnOf(ip)) throw NOT_FOUND; return { country: { isoCode: 'VN' } } },
}

async function make(o = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'relay-'))
  if (o.csv !== false) await writeFile(join(dir, 'private-relay.csv'), o.csv ?? CSV)
  const asnPath = join(dir, 'a.mmdb'), countryPath = join(dir, 'c.mmdb')
  await writeFile(asnPath, 'x'); await writeFile(countryPath, 'x')
  const store = memoryStore()
  const bot = createBotServer({
    store, lists: false, cacheDir: dir, geoip: { asnPath, countryPath, open: async () => fakeReader },
    resolveSite: async (id) => (id === 'demo' ? { origins: [] } : null), clearanceSecret: 'k1', challengeDifficulty: { human: 200, suspicious: 500 }, onError: quiet, ...o,
  })
  await bot.ready
  const mw = bot.middleware({ siteId: 'demo', apiRateLimit: o.apiRateLimit })
  const beacon = async ({ sid = randomUUID(), ua = SAFARI, ip = RELAY_A, signals = {}, type = 'load' } = {}) => {
    await bot.collect({ body: JSON.stringify({ v: '1.0.0', siteId: 'demo', type, visitorId: sid, sessionId: sid, pageviewId: randomUUID(), signals }), headers: HDR(ua), ip })
    return sid
  }
  const session = async (o2 = {}) => {
    const sid = await beacon(o2)
    await flush()
    if (o2.age) {
      const s = await store.getSession('demo', sid)
      await store.mergeSession({ ...s, signals: {}, counters: {}, pageviews: 0, leaves: 0, firstSeen: s.firstSeen - o2.age })
    }
    return sid
  }
  const clear = async ({ sid, ua = SAFARI, ip = RELAY_A } = {}) => {
    const c = await bot.issueChallenge({ siteId: 'demo', sessionId: sid, ua, ip })
    return { c, r: await bot.redeemChallenge({ siteId: 'demo', sessionId: sid, salt: c.salt, number: solve(c), signature: c.signature, exp: c.exp, ua, ip }) }
  }
  const run = async ({ ua = SAFARI, ip = RELAY_A, sid, token } = {}) => {
    const headers = { ...HDR(ua), ...(sid && { 'x-bot-session': sid }), ...(token && { 'x-bot-clearance': token }) }
    const req = { headers, ip, method: 'POST', baseUrl: '/api', path: '/login', originalUrl: '/api/login' }
    await mw(req, {}, () => {})
    return req.bot
  }
  return { bot, store, beacon, session, clear, run }
}
const reasonsOf = async (store, sid) => Object.keys((await store.getSession('demo', sid))?.signals ?? {})

// §1 Danh sách
test('rangeSet: đầu / cuối / giữa dải IPv4 có; ngay ngoài biên không; IPv6 trong dải /64 có; dải hẹp hơn /64 làm tròn ra /64', async () => {
  const r = await rangeSet([CSV + '2001:db8:0:1:8000::/72,x\nrác,x\n'])
  for (const ip of ['172.224.226.0', '172.224.226.31', '172.224.226.17', '172.224.226.32', '172.224.226.33']) assert.ok(r.has(ip), ip)
  for (const ip of ['172.224.225.255', '172.224.226.34', '8.8.8.8', 'not-an-ip']) assert.ok(!r.has(ip), ip)
  assert.ok(r.has('2a02:26f7:b3c0:4000::1') && r.has('2a02:26f7:b3c0:4000:ffff:ffff:ffff:ffff'))
  assert.ok(!r.has('2a02:26f7:b3c0:4001::') && !r.has('2a02:26f7:b3c0:3fff:ffff::'))
  assert.ok(r.has('2001:db8:0:1::1')) // /72 → cả /64
  assert.equal(await rangeSet(['']), null)
})

const bigCsv = (n) => {
  const out = []
  for (let i = 0; i < n; i++) out.push(i % 6 ? `2a02:${(i >> 16).toString(16)}:${(i & 0xffff).toString(16)}:4000::/64,GB,,,` : `${10 + (i >> 16)}.${(i >> 8) & 255}.${i & 255}.0/27,GB,,,`)
  return out.join('\n') + '\n'
}

test('300 nghìn dải: tra 1 IP < 0,05 ms', async () => {
  const r = await rangeSet([bigCsv(300_000)])
  const ips = ['10.0.6.5', '2a02:0:6:4000::9', '9.9.9.9', '2a02:ffff::1']
  const N = 20_000, t = performance.now()
  for (let i = 0; i < N; i++) r.has(ips[i & 3])
  assert.ok((performance.now() - t) / N < 0.05)
  assert.ok(r.has('10.0.6.5') && r.has('2a02:0:7:4000::9') && !r.has('9.9.9.9'))
})

test('nạp lại 300 nghìn dải lúc đang chạy: không đoạn chặn event loop > 20 ms, IP relay vẫn có ip.private-relay suốt lúc nạp', async (t) => {
  const big = new TextEncoder().encode(bigCsv(300_000) + CSV)
  // Như mạng thật: body tới theo khối 64 KB
  const body = () => { let i = 0; return new ReadableStream({ async pull(c) { await tick(); if (i >= big.length) return c.close(); c.enqueue(big.subarray(i, (i += 65536))) } }) }
  const f = mock.method(globalThis, 'fetch', async (url) => (url === 'https://relay.local/egress.csv' ? new Response(body()) : new Response('', { status: 404 })))
  t.after(() => f.mock.restore())
  // Nạp lười undici / TextDecoderStream lần đầu trong process (~20–30 ms, một lần lúc khởi động) — không phải chi phí nạp lại
  for await (const _ of (await fetch('https://warm.local/')).body.pipeThrough(new TextDecoderStream()));
  // Đo CPU time của process giữa hai lượt event loop (không phồng lên khi npm test chạy song song nhiều file), lấy lần tốt
  // nhất trong 5 (GC chạy luồng phụ cũng tính vào; sort native ~12 ms là mức sàn). Tín hiệu relay: phải đúng ở mọi lần.
  const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000 }
  let best = Infinity
  for (let attempt = 0; attempt < 5 && best >= 20; attempt++) {
    const dir = await mkdtemp(join(tmpdir(), 'relay-'))
    await writeFile(join(dir, 'private-relay.csv'), CSV) // bản cache cũ
    const rep = ipReputation({ cacheDir: dir, geoip: { open: async () => fakeReader }, lists: { privateRelay: 'https://relay.local/egress.csv' }, report: quiet })
    let worst = 0, last = cpu(), misses = 0, seen = 0, done = false
    rep.ready.then(() => { done = true })
    while (!done) {
      await new Promise(setImmediate)
      const now = cpu()
      worst = Math.max(worst, now - last)
      last = now
      if (seen || rep.check(RELAY_A).ids.includes('ip.private-relay')) { seen++; if (!rep.check(RELAY_A).ids.includes('ip.private-relay')) misses++ }
    }
    assert.ok(seen > 10, 'bản cache có hiệu lực trước khi nạp xong bản mới')
    assert.equal(misses, 0)
    assert.ok(rep.check('10.0.6.5').ids.includes('ip.private-relay'))
    best = Math.min(best, worst)
  }
  assert.ok(best < 20, `chặn ${best.toFixed(1)} ms`)
})

test('IP relay → ip.private-relay, không bao giờ kèm ip.datacenter; danh sách lỗi / thiếu → không lỗi, không tín hiệu', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'relay-'))
  await writeFile(join(dir, 'private-relay.csv'), CSV)
  const rep = ipReputation({ cacheDir: dir, geoip: { open: async () => fakeReader }, lists: { privateRelay: false }, report: quiet })
  await rep.ready.catch(() => {})
  assert.ok(!rep.check(RELAY_A).ids.includes('ip.private-relay')) // privateRelay: false → tắt
  const errors = []
  const none = ipReputation({ cacheDir: await mkdtemp(join(tmpdir(), 'relay-')), lists: false, report: (e) => errors.push(e) })
  await none.ready
  assert.deepEqual(none.check(RELAY_A).ids, [])
  const { bot, store, session } = await make({ csv: false })
  assert.ok(!(await reasonsOf(store, await session())).includes('ip.private-relay'))
  bot.close()
  // Akamai 36183 không nằm trong hosting-asn; dải cloud (Akamai không có) → kiểm thẳng: relay thắng
  const { store: s2, session: ses2 } = await make()
  const r = await reasonsOf(s2, await ses2())
  assert.ok(r.includes('ip.private-relay') && !r.includes('ip.datacenter'))
})

// §1 Hành vi
test('60 session mới / 10 phút: IP relay không rate.sessions-per-ip; IP thường có', async () => {
  const { store, beacon } = await make()
  const relay = [], plain = []
  for (let i = 0; i < 60; i++) { relay.push(await beacon({ ip: RELAY_A })); plain.push(await beacon({ ip: IP_A })) }
  await flush()
  assert.ok(!(await reasonsOf(store, relay[59])).includes('rate.sessions-per-ip'))
  assert.ok((await reasonsOf(store, plain[59])).includes('rate.sessions-per-ip'))
})

test('ingest: IP relay nới ×10 (không bỏ beacon, không rate.ip-flood); vượt ×10 thì bỏ, vẫn không rate.ip-flood', async () => {
  const { bot, store, beacon } = await make({ rateLimitPerIp: 5 })
  const sid = randomUUID()
  for (let i = 0; i < 20; i++) await beacon({ sid, ip: RELAY_A })
  await flush()
  assert.equal(bot.stats.dropped, 0)
  for (let i = 0; i < 40; i++) await beacon({ sid, ip: RELAY_A })
  await flush()
  assert.equal(bot.stats.dropped, 10)
  const later = await beacon({ ip: RELAY_A }) // cờ flood không ghi → session mới cùng IP + UA không bị gắn
  await flush()
  assert.ok(!(await reasonsOf(store, sid)).includes('rate.ip-flood'))
  assert.equal(await store.getSession('demo', later), null) // vẫn đang vượt trần → bị bỏ
  // IP thường: như MVP2
  for (let i = 0; i < 6; i++) await beacon({ sid: randomUUID(), ip: IP_A })
  await flush()
  const s = await beacon({ ip: IP_A })
  await flush()
  assert.equal(bot.stats.dropped, 13)
  assert.equal(await store.getSession('demo', s), null)
})

test('ingest: 60 beacon hỏng / phút từ IP relay không làm mất beacon của người khác cùng IP; IP thường thì mất (như MVP2)', async () => {
  const { bot, store } = await make()
  const junk = (ip) => bot.collect({ body: '{"v":"0.0.1"}', headers: HDR(SAFARI), ip })
  const ok = async (ip) => { const sid = randomUUID(); await bot.collect({ body: JSON.stringify({ v: '1.0.0', siteId: 'demo', type: 'load', visitorId: sid, sessionId: sid, pageviewId: randomUUID(), signals: {} }), headers: HDR(SAFARI), ip }); await flush(); return store.getSession('demo', sid) }
  for (let i = 0; i < 60; i++) { await junk(RELAY_A); await junk(IP_A) }
  assert.ok(await ok(RELAY_A))
  assert.equal(await ok(IP_A), null)
})

test('/bd/c: IP relay gọi 200 lần / 10 phút → không 403; lời giải từ relay không tăng độ khó', async () => {
  const { bot, clear } = await make()
  for (let i = 0; i < 200; i++) assert.ok(await bot.issueChallenge({ siteId: 'demo', ua: SAFARI, ip: RELAY_A }), `lượt ${i + 1}`)
  for (let i = 0; i < 20; i++) assert.ok((await clear({ ip: RELAY_B })).r)
  assert.equal((await bot.issueChallenge({ siteId: 'demo', ua: SAFARI, ip: RELAY_B })).maxNumber, 500)
})

test('crawler qua IP relay dính bẫy → session khác cùng IP + UA không honeypot.ip-ua; session crawler vẫn honeypot.link', async () => {
  const { bot, store, session } = await make()
  const crawler = await session({ ip: RELAY_A })
  await bot.trapHit({ siteId: 'demo', ip: RELAY_A, ua: SAFARI, token: crawler })
  await bot.trapHit({ siteId: 'demo', ip: RELAY_A, ua: SAFARI, token: 'static' })
  const other = await session({ ip: RELAY_A })
  assert.ok((await reasonsOf(store, crawler)).includes('honeypot.link'))
  assert.ok(!(await reasonsOf(store, other)).includes('honeypot.ip-ua'))
  // IP thường: như MVP2
  await bot.trapHit({ siteId: 'demo', ip: IP_A, ua: SAFARI, token: 'static' })
  assert.ok((await reasonsOf(store, await session({ ip: IP_A }))).includes('honeypot.ip-ua'))
})

test('middleware: IP relay gọi dồn dập → không api.burst-ip; thử 20 tài khoản → không auth.multi-key-ip', async () => {
  const { bot, run } = await make({ apiRateLimit: { session: 1000, ip: 10 } })
  let last
  for (let i = 0; i < 15; i++) last = await run({ ip: RELAY_A })
  assert.ok(!last.reasons.includes('api.burst-ip'))
  for (let i = 0; i < 15; i++) last = await run({ ip: IP_A })
  assert.ok(last.reasons.includes('api.burst-ip'))
  const fail = async (ip, i) => {
    const req = { headers: HDR(SAFARI), ip, method: 'POST', baseUrl: '/api', path: '/login', originalUrl: '/api/login' }
    await bot.middleware({ siteId: 'demo', apiRateLimit: null })(req, {}, () => {})
    bot.reportOutcome(req, { ok: false, key: `u${i}@x.vn` })
  }
  for (let i = 0; i < 20; i++) { await fail(RELAY_A, i); await fail(IP_A, i) }
  await flush()
  assert.ok(!(await run({ ip: RELAY_A })).reasons.includes('auth.multi-key-ip'))
  assert.ok((await run({ ip: IP_A })).reasons.includes('auth.multi-key-ip'))
})

test('ràng buộc ASN: relay ↔ relay không so ASN; thường ↔ relay vẫn api.session-mismatch; session từng qua relay thì được', async () => {
  const { session, beacon, run } = await make()
  const ok = (b) => !b.reasons.includes('api.session-mismatch') && !b.reasons.includes('api.no-session')
  const viaRelay = await session({ ip: RELAY_A })
  assert.ok(ok(await run({ ip: RELAY_B, sid: viaRelay })))
  const plain = await session({ ip: IP_A })
  assert.ok((await run({ ip: RELAY_B, sid: plain })).reasons.includes('api.session-mismatch'))
  assert.ok((await run({ ip: IP_B, sid: viaRelay })).reasons.includes('api.session-mismatch'))
  await beacon({ sid: plain, ip: RELAY_A }) // sau đó có beacon qua relay → session có ip.private-relay
  await flush()
  assert.ok(ok(await run({ ip: RELAY_B, sid: plain })))
})

test('clearance cấp cho IP relay ASN A dùng ở IP relay ASN B cùng UA → cleared; khác UA → không', async () => {
  const { session, clear, run } = await make()
  const sid = await session({ ip: RELAY_A, age: 10_000 })
  const { r } = await clear({ sid, ip: RELAY_A })
  assert.equal((await run({ ip: RELAY_B, sid, token: r.token })).cleared, true)
  assert.equal((await run({ ip: RELAY_B, ua: CHROME, token: r.token })).cleared, false)
})

// §2 PoW theo IP
// > 20 session cùng IP + UA không có beacon leave nào → rate.single-page-sessions (suspicious). Người thật có leave.
const LEAVE = { trusted: { click: 2 }, untrusted: {}, visibleMs: 4000 }
const solveMany = async (k, n, fn) => {
  for (const ip of [IP_A, IP_B]) await k.beacon({ ip, ua: CHROME, type: 'leave', signals: LEAVE })
  for (let i = 0; i < n; i++) assert.ok((await k.clear(await fn())).r, `lời giải ${i + 1}`)
}
// Session mở từ IP khác cùng ASN (mỗi IP < 50 session mới, không rate.sessions-per-ip), giải PoW từ `ip`
let host = 0
const human = (k, ip = IP_A, age = 10_000) => async () => ({ sid: await k.session({ ip: `14.0.1.${(host++ % 200) + 1}`, ua: CHROME, age }), ua: CHROME, ip })
const anon = (ip = IP_A) => async () => ({ ua: CHROME, ip })
const next = async (k, o) => (await k.bot.issueChallenge({ siteId: 'demo', ua: CHROME, ip: IP_A, ...o })).maxNumber

test('20 session human cùng IP giải PoW → bài kế tiếp như ban đầu; 60 → ×2', async () => {
  const k = await make()
  await solveMany(k, 20, human(k))
  const sid = await k.session({ ip: IP_A, ua: CHROME, age: 10_000 })
  assert.equal(await next(k, { sessionId: sid }), 200)
  assert.equal(await next(k), 500)
  await solveMany(k, 40, human(k))
  assert.equal(await next(k, { sessionId: sid }), 400)
})

test('login.html: 30 người cùng IP giải lúc tải trang (session human 2 giây tuổi) → không tăng độ khó, không 403, bài gốc suspicious', async () => {
  const k = await make()
  await solveMany(k, 30, human(k, IP_A, 2000))
  const sid = await k.session({ ip: IP_A, ua: CHROME, age: 2000 })
  assert.equal(await next(k, { sessionId: sid }), 500)
})

test('không session: 20 lời giải → ×4; thêm 50 lời giải session human → ×8; 20 lời giải session suspicious → ×4', async () => {
  const k = await make()
  await solveMany(k, 20, anon())
  assert.equal(await next(k), 2000)
  await solveMany(k, 50, human(k))
  assert.equal(await next(k), 4000)
  const k2 = await make()
  await solveMany(k2, 20, async () => ({ sid: await k2.session({ ip: IP_A, ua: CHROME, signals: { tampered: ['plugins'] } }), ua: CHROME, ip: IP_A }))
  assert.equal(await next(k2), 2000)
})

test('hạn mức /bd/c: 70 session human (140 lượt) không 403, bài ×2; 70 lời giải không session → 403 từ lượt 121; 601 lượt human → 403', async () => {
  const k = await make({ challengeDifficulty: { human: 20, suspicious: 50 } })
  await solveMany(k, 70, human(k))
  const sid = await k.session({ ip: IP_A, ua: CHROME, age: 10_000 })
  assert.equal(await next(k, { sessionId: sid }), 40)

  const k2 = await make({ challengeDifficulty: { human: 20, suspicious: 50 } })
  await solveMany(k2, 60, anon(IP_B))
  assert.equal(await k2.bot.issueChallenge({ siteId: 'demo', ua: CHROME, ip: IP_B }), false) // lượt 121

  const k3 = await make()
  const s3 = await k3.session({ ip: IP_A, ua: CHROME, age: 10_000 })
  for (let i = 0; i < 600; i++) assert.ok(await k3.bot.issueChallenge({ siteId: 'demo', sessionId: s3, ua: CHROME, ip: IP_A }), `lượt ${i + 1}`)
  assert.equal(await k3.bot.issueChallenge({ siteId: 'demo', sessionId: s3, ua: CHROME, ip: IP_A }), false)
})

// login.html gọi challenge() lúc DOMContentLoaded, trước khi beacon load (requestIdleCallback) tới → lượt đầu luôn retryAfter
test('hạn mức /bd/c: 150 người CGNAT mỗi người 2 lượt retryAfter trước khi có session rồi giải → không ai 403 (retryAfter không tính hạn mức gốc)', async () => {
  const k = await make({ challengeDifficulty: { human: 20, suspicious: 50 } })
  for (let i = 0; i < 150; i++) {
    const sid = randomUUID()
    for (let j = 0; j < 2; j++) assert.deepEqual(await k.bot.issueChallenge({ siteId: 'demo', sessionId: sid, ua: CHROME, ip: IP_A }), { retryAfter: 1 }, `người ${i + 1} lượt ${j + 1}`)
    await k.session({ sid, ip: `14.0.1.${(host++ % 200) + 1}`, ua: CHROME }) // như human(): tránh rate.sessions-per-ip
    assert.ok((await k.clear({ sid, ua: CHROME, ip: IP_A })).r, `người ${i + 1}`)
  }
})

// §3 toFeatures
test('toFeatures: Brave qua HTTPS → ua.browser brave; Chrome không client.brave; privateRelay', async () => {
  const { bot, store } = await make()
  const send = async (chua, ip) => {
    const sid = randomUUID()
    await bot.collect({ body: JSON.stringify({ v: '1.0.0', siteId: 'demo', type: 'load', visitorId: sid, sessionId: sid, pageviewId: sid, signals: {} }), headers: { ...HDR(CHROME), 'sec-ch-ua': chua }, ip })
    await flush()
    return toFeatures(await store.getSession('demo', sid))
  }
  const brave = await send('"Brave";v="130", "Chromium";v="130", "Not?A_Brand";v="99"', IP_A)
  assert.equal(brave.ua.browser, 'brave')
  assert.equal(brave.client.brave, true)
  assert.equal(brave.privateRelay, false)
  assert.equal(brave.featureVersion, 4) // mvp4: navLoads / directLoads
  const chrome = await send('"Chromium";v="130", "Google Chrome";v="130"', RELAY_A)
  assert.equal(chrome.ua.browser, 'chrome')
  assert.ok(!('brave' in chrome.client))
  assert.equal(chrome.privateRelay, true)
})

test('T21.4a: mtp / sw / sh / dpr có trong session.client và toFeatures()', async () => {
  const { bot, store } = await make()
  const sid = randomUUID()
  const scr = { mtp: 5, sw: 390, sh: 844, dpr: 3 }
  await bot.collect({ body: JSON.stringify({ v: '1.0.0', siteId: 'demo', type: 'load', visitorId: sid, sessionId: sid, pageviewId: sid, signals: scr }), headers: HDR(SAFARI), ip: IP_A })
  await flush()
  const s = await store.getSession('demo', sid)
  for (const [k, v] of Object.entries(scr)) {
    assert.equal(s.client[k], v, `session.client.${k}`)
    assert.equal(toFeatures(s).client[k], v, `toFeatures.client.${k}`)
  }
})
