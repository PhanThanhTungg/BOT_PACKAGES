import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'
import { ipReputation } from '../packages/bot-server/src/signals/ip-reputation.js'
import { score } from '../packages/bot-server/src/scoring.js'

const SID = '11111111-1111-4111-8111-111111111111'
const VID = '33333333-3333-4333-8333-333333333333'
const beacon = () => JSON.stringify({ v: '1.0.0', siteId: 'demo', type: 'load', visitorId: VID, sessionId: SID, pageviewId: SID })
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }
const v = (ids) => score({ signals: Object.fromEntries(ids.map((i) => [i, 1])) })

// Reader giả theo bảng ip → [asn, org, country]; IP lạ ném lỗi như AddressNotFoundError
const NOT_FOUND = Object.assign(new Error('not found'), { name: 'AddressNotFoundError' })
const fakeReader = (table) => ({
  asn: (ip) => { if (!table[ip]) throw NOT_FOUND; return { autonomousSystemNumber: table[ip][0], autonomousSystemOrganization: table[ip][1] } },
  country: (ip) => { if (!table[ip]) throw NOT_FOUND; return { country: { isoCode: table[ip][2] } } },
})
const IPS = {
  '3.0.0.1': [16509, 'AMAZON-02', 'US'],
  '5.0.0.1': [9009, 'M247 Europe SRL', 'DE'],
  '17.0.0.1': [36183, 'Akamai Technologies', 'VN'], // iCloud Private Relay
  '66.249.66.1': [15169, 'GOOGLE', 'US'],
  '14.0.0.1': [45899, 'VNPT', 'VN'],
  '14.0.0.2': [7552, 'Viettel', 'VN'],
  '14.0.0.3': [18403, 'FPT', 'VN'],
}
const geoDir = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'geo-'))
  const asnPath = join(dir, 'asn.mmdb'), countryPath = join(dir, 'country.mmdb')
  await writeFile(asnPath, 'x')
  await writeFile(countryPath, 'x')
  return { dir, asnPath, countryPath }
}
const quiet = () => {}

test('ASN hosting → ip.datacenter; Private Relay / Google 15169 / ISP / IP lạ → không', async () => {
  const { asnPath, countryPath } = await geoDir()
  const rep = ipReputation({ geoip: { asnPath, countryPath, open: async () => fakeReader(IPS) }, lists: false, report: quiet })
  await rep.ready
  assert.deepEqual(rep.check('3.0.0.1'), { asn: 16509, asnOrg: 'AMAZON-02', country: 'US', ids: ['ip.datacenter'] })
  assert.deepEqual(rep.check('5.0.0.1').ids, ['ip.datacenter'])
  assert.deepEqual(rep.check('17.0.0.1').ids, [])
  assert.deepEqual(rep.check('66.249.66.1').ids, [])
  assert.deepEqual(rep.check('14.0.0.1'), { asn: 45899, asnOrg: 'VNPT', country: 'VN', ids: [] })
  assert.deepEqual(rep.check('9.9.9.9'), { asn: undefined, asnOrg: undefined, country: undefined, ids: [] })
  assert.deepEqual(rep.check('not-an-ip').ids, [])
})

test('thiếu file .mmdb → cảnh báo một lần, không tín hiệu, không lỗi', async () => {
  const errors = []
  const rep = ipReputation({ geoip: { asnPath: '/nope/asn.mmdb', countryPath: '/nope/c.mmdb' }, lists: false, report: (e) => errors.push(e.message) })
  await rep.ready
  await rep.refreshGeo()
  assert.equal(errors.length, 2)
  assert.match(errors[0], /GeoIP/)
  assert.deepEqual(rep.check('3.0.0.1').ids, [])
})

test('file .mmdb đổi mtime → mở reader mới, đổi tham chiếu; mtime không đổi → không mở lại', async () => {
  const { asnPath } = await geoDir()
  let n = 0
  const tables = [IPS, { '3.0.0.1': [14061, 'DIGITALOCEAN', 'US'] }]
  const rep = ipReputation({ geoip: { asnPath, open: async () => fakeReader(tables[n++]) }, lists: false, report: quiet })
  await rep.ready
  assert.equal(rep.check('3.0.0.1').asn, 16509)
  await rep.refreshGeo()
  assert.equal(n, 1)
  const later = new Date(Date.now() + 5000)
  await utimes(asnPath, later, later)
  const during = rep.check('3.0.0.1') // tra trong lúc mở reader mới vẫn dùng reader cũ
  await rep.refreshGeo()
  assert.equal(during.asn, 16509)
  assert.equal(rep.check('3.0.0.1').asn, 14061)
  assert.equal(rep.check('3.0.0.1').country, undefined) // không có countryPath
})

test('Tor: tải được → ip.tor và lưu cacheDir; tải lỗi → dùng bản cache; lists: false → không gọi mạng', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'tor-'))
  const fetchMock = mock.method(globalThis, 'fetch', async () => new Response('185.220.101.1\n\n2001:db8::1\njunk\n'))
  t.after(() => fetchMock.mock.restore())

  const a = ipReputation({ cacheDir: dir, lists: { tor: 'https://mirror.local/tor' }, report: quiet })
  await a.ready
  assert.ok(fetchMock.mock.calls.some((c) => c.arguments[0] === 'https://mirror.local/tor'))
  assert.deepEqual(a.check('185.220.101.1').ids, ['ip.tor'])
  assert.deepEqual(a.check('2001:db8::1').ids, ['ip.tor'])
  assert.match(await readFile(join(dir, 'tor-exit.txt'), 'utf8'), /185\.220\.101\.1/)

  fetchMock.mock.mockImplementation(async () => { throw new Error('offline') })
  const errors = []
  const b = ipReputation({ cacheDir: dir, report: (e) => errors.push(e.message) })
  await b.ready
  assert.deepEqual(b.check('185.220.101.1').ids, ['ip.tor'])
  assert.ok(errors.some((m) => /tor-exit.*bản cũ/.test(m)), errors.join('\n'))

  const c = ipReputation({ report: (e) => errors.push(e.message) }) // không cacheDir, tải lỗi
  await c.ready
  assert.deepEqual(c.check('185.220.101.1').ids, [])

  const calls = fetchMock.mock.callCount()
  const d = ipReputation({ cacheDir: dir, lists: false, report: quiet })
  await d.ready
  assert.equal(fetchMock.mock.callCount(), calls)
  assert.deepEqual(d.check('185.220.101.1').ids, ['ip.tor'])
})

test('Tor trả HTTP lỗi / danh sách rỗng → không ghi đè bản cũ', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'tor-'))
  await writeFile(join(dir, 'tor-exit.txt'), '185.220.101.1\n')
  const fetchMock = mock.method(globalThis, 'fetch', async () => new Response('', { status: 200 }))
  t.after(() => fetchMock.mock.restore())
  const rep = ipReputation({ cacheDir: dir, report: quiet })
  await rep.ready
  assert.deepEqual(rep.check('185.220.101.1').ids, ['ip.tor'])
  assert.equal(await readFile(join(dir, 'tor-exit.txt'), 'utf8'), '185.220.101.1\n')
})

async function server(o = {}) {
  const { asnPath, countryPath } = await geoDir()
  const store = memoryStore()
  const bot = createBotServer({
    store, lists: false, resolveSite: async () => ({ origins: [] }),
    geoip: { asnPath, countryPath, open: async () => fakeReader(IPS) }, ...o,
  })
  await bot.ready
  const send = async (ip) => { await bot.collect({ body: beacon(), headers: { 'user-agent': 'UA' }, ip }); await flush() }
  return { bot, store, send }
}

test('beacon: session có asn / asnOrg / country lúc tạo, ip.datacenter; checkRequest cũng có ip.*', async () => {
  const { bot, store, send } = await server()
  await send('3.0.0.1')
  const s = await store.getSession('demo', SID)
  assert.deepEqual([s.asn, s.asnOrg, s.country, s.asns], [16509, 'AMAZON-02', 'US', [16509]])
  assert.ok(s.signals['ip.datacenter'])
  assert.ok((await bot.checkRequest({ ip: '3.0.0.1', ua: 'Mozilla/5.0' })).reasons.includes('ip.datacenter'))
  assert.ok(!(await bot.checkRequest({ ip: '14.0.0.1', ua: 'Mozilla/5.0' })).reasons.includes('ip.datacenter'))
})

test('3 ASN trong một session → ip.asn-hopping; 2 ASN (Wi-Fi ↔ 4G nhiều lần) → không', async () => {
  const a = await server()
  for (const ip of ['14.0.0.1', '14.0.0.2', '14.0.0.1', '14.0.0.2', '14.0.0.1']) await a.send(ip)
  assert.ok(!(await a.store.getSession('demo', SID)).signals['ip.asn-hopping'])
  await a.send('14.0.0.3')
  assert.ok((await a.store.getSession('demo', SID)).signals['ip.asn-hopping'])
  assert.ok((await a.bot.getVerdict({ siteId: 'demo', sessionId: SID })).reasons.includes('ip.asn-hopping'))
})

test('không truyền geoip → không ip.*, không lỗi, beacon vẫn xử lý', async () => {
  const errors = []
  const bot = createBotServer({ store: memoryStore(), lists: false, resolveSite: async () => ({ origins: [] }), onError: (e) => errors.push(e) })
  await bot.ready
  await bot.collect({ body: beacon(), headers: { 'user-agent': 'UA' }, ip: '3.0.0.1' })
  await flush()
  const r = await bot.getVerdict({ siteId: 'demo', sessionId: SID })
  assert.ok(r && !r.reasons.some((id) => id.startsWith('ip.')))
  assert.deepEqual(errors, [])
})

test('store: asns giữ tối đa 5, không trùng, không ghi ASN rỗng', async () => {
  const st = memoryStore()
  const d = (asn) => ({ siteId: 's', sessionId: 'a', ip: '1.1.1.1', ua: 'UA', asn, signals: {}, counters: {}, pageviews: 1, leaves: 0, firstSeen: 1, lastSeen: 1 })
  await st.mergeSession(d(undefined))
  for (let i = 1; i <= 50; i++) await st.mergeSession(d(i % 7 === 0 ? 1 : i))
  assert.deepEqual((await st.getSession('s', 'a')).asns, [1, 2, 3, 4, 5])
})

test('chấm điểm (01 §Test case): ip.* là nhóm môi trường', () => {
  assert.deepEqual([v(['ip.tor']).score, v(['ip.tor']).type], [40, 'suspicious'])
  assert.deepEqual([v(['ip.asn-hopping']).score, v(['ip.asn-hopping']).type], [40, 'suspicious'])
  const vdi = v(['ip.datacenter', 'client.headless-renderer'])
  assert.deepEqual([vdi.score, vdi.type], [80, 'suspicious'])
  // chỉ tín hiệu môi trường + 1 tín hiệu trực tiếp 30 → tối đa suspicious (08 §2)
  assert.equal(v(['ip.datacenter', 'ip.tor', 'ip.asn-hopping', 'header.no-accept-language']).type, 'suspicious')
  assert.equal(score({ signals: { 'ip.datacenter': 1 }, verifiedBot: 'googlebot' }).type, 'good-bot')
})

test('getVerdict({ ua, ip }): session chỉ dùng được khi cùng UA và cùng ASN lúc tạo (02 §1)', async () => {
  const { bot, send } = await server()
  await send('14.0.0.1') // VNPT
  await send('14.0.0.2') // cùng session chuyển sang 4G Viettel
  const q = (o) => bot.getVerdict({ siteId: 'demo', sessionId: SID, ...o })
  assert.ok(await q({ ua: 'UA', ip: '14.0.0.1' }))
  assert.equal(await q({ ua: 'UA', ip: '14.0.0.2' }), null) // đổi nhà mạng giữa chừng → không session → bị challenge (02 §1)
  assert.equal(await q({ ua: 'curl/8.0', ip: '14.0.0.1' }), null) // X-Bot-Session của trình duyệt thật gửi từ UA khác
  assert.equal(await q({ ua: 'UA', ip: '3.0.0.1' }), null) // cùng UA, khác ASN
  assert.ok(await q({ ua: 'UA', ip: '9.9.9.9' })) // IP không có trong DB → chỉ xét UA
  assert.ok(await q({})) // không truyền → như cũ
  assert.equal(await bot.getVerdict({ siteId: 'demo', visitorId: VID, ua: 'UA', ip: '3.0.0.1' }), null)
})

test('getVerdict({ ua, ip }) không có GeoIP → chỉ xét UA', async () => {
  const bot = createBotServer({ store: memoryStore(), lists: false, resolveSite: async () => ({ origins: [] }) })
  await bot.collect({ body: beacon(), headers: { 'user-agent': 'UA' }, ip: '14.0.0.1' })
  await flush()
  assert.ok(await bot.getVerdict({ siteId: 'demo', sessionId: SID, ua: 'UA', ip: '3.0.0.1' }))
  assert.equal(await bot.getVerdict({ siteId: 'demo', sessionId: SID, ua: 'Other', ip: '14.0.0.1' }), null)
})

test('beacon từ ASN mới không mở được session cho ASN đó (02 §1, T2.8)', async () => {
  const { bot, send } = await server()
  await send('14.0.0.1') // trình duyệt thật, VNPT
  await send('3.0.0.1') // kẻ giữ sessionId + UA gửi một beacon từ AWS
  assert.equal(await bot.getVerdict({ siteId: 'demo', sessionId: SID, ua: 'UA', ip: '3.0.0.1' }), null)
})

test('ip.asn-hopping chỉ khi 3 ASN trong 30 phút đầu của session — tab mở nhiều giờ đi nhà → văn phòng → quán không dính', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const a = await server()
  for (const ip of ['14.0.0.1', '14.0.0.2', '14.0.0.3']) { await a.send(ip); t.mock.timers.tick(3_600_000) }
  assert.ok(!(await a.store.getSession('demo', SID)).signals['ip.asn-hopping'])
})
