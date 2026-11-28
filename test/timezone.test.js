import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'
import { countryOffsets } from '../packages/bot-server/src/signals/ip-reputation.js'
import { tzSignals } from '../packages/bot-server/src/signals/client.js'
import { score } from '../packages/bot-server/src/scoring.js'

const SID = '11111111-1111-4111-8111-111111111111'
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Mobile Safari/537.36'
const v = (ids) => score({ signals: Object.fromEntries(ids.map((i) => [i, 1])) })
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }
const JAN = new Date('2026-01-15T12:00:00Z'), JUL = new Date('2026-07-15T12:00:00Z')

test('offset theo quốc gia, theo DST', () => {
  const jan = countryOffsets(JAN), jul = countryOffsets(JUL)
  assert.deepEqual([...jan.VN], [420])
  assert.deepEqual([...jan.DE], [60])
  assert.deepEqual([...jul.DE], [120]) // sau đổi giờ cuối tháng 3: người dùng EU không dính tz-mismatch
  assert.ok(jan.US.has(-300) && jan.US.has(-480) && jul.US.has(-240))
  assert.ok(jan.IN.has(330))
})

test('tzSignals (01 §4)', () => {
  const vn = countryOffsets(JAN).VN, jp = countryOffsets(JAN).JP
  assert.deepEqual(tzSignals({ tz: 'Asia/Bangkok', tzo: -420 }, WIN, vn), []) // Chrome Windows ở VN
  assert.deepEqual(tzSignals({ tz: 'America/New_York', tzo: 300 }, WIN, jp), ['client.tz-mismatch']) // người Mỹ ở Nhật
  assert.deepEqual(tzSignals({ tz: 'UTC', tzo: 0 }, WIN, vn), ['client.tz-utc']) // loại trừ tz-mismatch
  assert.deepEqual(tzSignals({ tz: 'Etc/UTC', tzo: 0 }, WIN, undefined), ['client.tz-utc'])
  assert.deepEqual(tzSignals({ tz: 'UTC', tzo: 0 }, ANDROID, undefined), []) // tz-utc chỉ xét desktop
  assert.deepEqual(tzSignals({ tz: 'UTC', tzo: 0 }, ANDROID, vn), ['client.tz-mismatch'])
  assert.deepEqual(tzSignals({ tz: 'Asia/Tokyo', tzo: -540 }, WIN, undefined), []) // IP không có quốc gia
  assert.deepEqual(tzSignals({ tz: 'Asia/Tokyo' }, WIN, vn), []) // thiếu tzo
  assert.deepEqual(tzSignals({ tzo: -540 }, WIN, vn), []) // thiếu tz
  assert.deepEqual(tzSignals({ tz: 'x'.repeat(65), tzo: -540 }, WIN, vn), [])
  assert.deepEqual(tzSignals({ tz: 'Asia/Tokyo', tzo: '-540' }, WIN, vn), [])
})

test('chấm điểm: họ tz, có ip.tor thì bỏ client.tz-* (08 §2, §5)', () => {
  const row = (ids) => [v(ids).score, v(ids).type]
  assert.deepEqual(row(['client.tz-mismatch']), [20, 'human']) // du lịch, máy để giờ nhà
  assert.deepEqual(row(['client.tz-mismatch', 'client.tz-utc']), [20, 'human'])
  assert.deepEqual(row(['ip.datacenter', 'client.tz-mismatch']), [60, 'suspicious']) // NordVPN
  assert.deepEqual(row(['ip.tor', 'client.tz-utc']), [40, 'suspicious']) // Tor Browser
  assert.deepEqual(row(['ip.tor', 'client.tz-mismatch']), [40, 'suspicious'])
  assert.deepEqual(row(['ip.datacenter', 'client.tz-utc']), [60, 'suspicious']) // patchright trên AWS
  assert.deepEqual(row(['client.webdriver', 'client.headless-renderer', 'ip.datacenter', 'client.tz-utc']), [100, 'bot']) // Puppeteer trên AWS
})

// Luồng beacon: GeoIP giả + Tor list trong cacheDir
const IPS = { '3.0.0.1': [16509, 'US'], '5.0.0.1': [9009, 'DE'], '14.0.0.1': [45899, 'VN'], '185.220.101.1': [60729, 'DE'] }
const reader = {
  asn: (ip) => { if (!IPS[ip]) throw new Error('nf'); return { autonomousSystemNumber: IPS[ip][0] } },
  country: (ip) => { if (!IPS[ip]) throw new Error('nf'); return { country: { isoCode: IPS[ip][1] } } },
}
async function make() {
  const dir = await mkdtemp(join(tmpdir(), 'tz-'))
  await writeFile(join(dir, 'g.mmdb'), 'x')
  await writeFile(join(dir, 'tor-exit.txt'), '185.220.101.1\n')
  const store = memoryStore()
  const p = join(dir, 'g.mmdb')
  const bot = createBotServer({ store, cacheDir: dir, lists: false, resolveSite: async () => ({ origins: [] }), geoip: { asnPath: p, countryPath: p, open: async () => reader } })
  await bot.ready
  let n = 0
  return async (ip, signals, ua = WIN) => {
    const sid = SID.slice(0, -2) + String(n++).padStart(2, '0')
    const body = JSON.stringify({ v: '1.0.0', siteId: 'demo', type: 'load', visitorId: SID, sessionId: sid, pageviewId: sid, signals })
    await bot.collect({ body, headers: { 'user-agent': ua }, ip })
    await flush()
    return Object.keys((await store.getSession('demo', sid)).signals).filter((id) => /^(ip|client\.tz)/.test(id))
  }
}

test('beacon: Windows VN dùng Asia/Bangkok không bị tz-mismatch; NordVPN DE; AWS + UTC; Tor + UTC', async () => {
  const send = await make()
  assert.deepEqual(await send('14.0.0.1', { tz: 'Asia/Bangkok', tzo: -420 }), [])
  const de = [...countryOffsets().DE][0]
  assert.deepEqual(await send('5.0.0.1', { tz: 'Asia/Ho_Chi_Minh', tzo: -420 }), ['ip.datacenter', 'client.tz-mismatch'])
  assert.deepEqual(await send('5.0.0.1', { tz: 'Europe/Berlin', tzo: -de }), ['ip.datacenter'])
  assert.deepEqual(await send('3.0.0.1', { tz: 'UTC', tzo: 0 }), ['ip.datacenter', 'client.tz-utc'])
  assert.deepEqual(await send('185.220.101.1', { tz: 'UTC', tzo: 0 }), ['ip.tor'])
  assert.deepEqual(await send('9.9.9.9', { tz: 'Asia/Tokyo', tzo: -540 }), []) // IP không có trong DB
})
