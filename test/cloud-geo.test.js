import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { ipReputation } from '../packages/bot-server/src/signals/ip-reputation.js'

const quiet = () => {}
const AWS = 'https://ip-ranges.amazonaws.com/ip-ranges.json'
const DO = 'https://digitalocean.com/geo/google.csv'
const LINODE = 'https://geoip.linode.com/'

// fetch giả theo bảng URL → body (chuỗi / Buffer); URL khác → 404
function fakeFetch(t, bodies) {
  const f = mock.method(globalThis, 'fetch', async (url) => (bodies[url] != null ? new Response(bodies[url]) : new Response('nope', { status: 404 })))
  t.after(() => f.mock.restore())
  return f
}
const urls = (f) => f.mock.calls.map((c) => String(c.arguments[0]))

test('dải IP cloud công bố (JSON AWS, CSV DigitalOcean, geofeed Linode) → ip.datacenter dù ASN không trong danh sách', async (t) => {
  fakeFetch(t, {
    [AWS]: JSON.stringify({ prefixes: [{ ip_prefix: '3.5.140.0/22', service: 'AMAZON' }], ipv6_prefixes: [{ ipv6_prefix: '2600:1f00::/24' }] }),
    [DO]: '5.101.96.0/21,NL,NL-NH,Amsterdam,1098 XH\n',
    [LINODE]: '# geofeed\n# ip_prefix, alpha2code\n2600:3c00::/32,US,US-TX,Richardson,\n45.33.0.0/17,US,,,\n',
  })
  const rep = ipReputation({ report: quiet })
  await rep.ready
  for (const ip of ['3.5.140.9', '2600:1f00::1', '5.101.96.1', '2600:3c00::5', '45.33.1.1']) assert.deepEqual(rep.check(ip).ids, ['ip.datacenter'], ip)
  assert.deepEqual(rep.check('14.0.0.1').ids, [])
})

test('lists.cloudRanges đổi / thêm URL (Azure Service Tags qua mirror); lists: false → không gọi mạng, đọc bản cacheDir', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cloud-'))
  const f = fakeFetch(t, {
    'https://mirror.local/azure.json': JSON.stringify({ values: [{ properties: { addressPrefixes: ['20.33.0.0/16', '2603:1000::/40'] } }] }),
    'https://mirror.local/aws.json': JSON.stringify({ prefixes: [{ ip_prefix: '52.95.0.0/16' }] }),
  })
  const rep = ipReputation({ cacheDir: dir, lists: { cloudRanges: { azure: 'https://mirror.local/azure.json', aws: 'https://mirror.local/aws.json' } }, report: quiet })
  await rep.ready
  assert.ok(!urls(f).includes(AWS))
  assert.deepEqual(rep.check('20.33.4.4').ids, ['ip.datacenter'])
  assert.deepEqual(rep.check('2603:1000::1').ids, ['ip.datacenter'])

  const n = f.mock.callCount()
  const off = ipReputation({ cacheDir: dir, lists: false, report: quiet })
  await off.ready
  assert.equal(f.mock.callCount(), n)
  assert.deepEqual(off.check('52.95.1.1').ids, ['ip.datacenter']) // tên mặc định (aws) đọc từ cacheDir
})

// DB-IP Lite: tên file theo tháng; reader giả nhận lại đúng bytes đã giải nén
const month = (d) => d.toISOString().slice(0, 7)
const dbip = (kind, m) => `https://download.db-ip.com/free/dbip-${kind}-lite-${m}.mmdb.gz`
const READERS = {
  asn: { asn: () => ({ autonomousSystemNumber: 16509, autonomousSystemOrganization: 'Amazon.com, Inc.' }) },
  country: { country: () => ({ country: { isoCode: 'US' } }) },
}
const openBuffer = (buf) => READERS[buf.toString()]

test('không truyền geoip → tự tải DB-IP Lite tháng này (gzip), lưu cacheDir; có ASN / quốc gia', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'dbip-'))
  const now = new Date()
  const f = fakeFetch(t, { [dbip('asn', month(now))]: gzipSync('asn'), [dbip('country', month(now))]: gzipSync('country') })
  const rep = ipReputation({ cacheDir: dir, report: quiet, openBuffer })
  await rep.ready
  assert.ok(urls(f).includes(dbip('asn', month(now))))
  assert.deepEqual(rep.check('3.0.0.1'), { asn: 16509, asnOrg: 'Amazon.com, Inc.', country: 'US', ids: ['ip.datacenter'] })
  assert.equal(await readFile(join(dir, 'geo-asn.mmdb'), 'utf8'), 'asn')

  // Khởi động lại khi bản cache đã là của tháng này → không tải lại
  const n = f.mock.callCount()
  const again = ipReputation({ cacheDir: dir, report: quiet, openBuffer })
  await again.ready
  assert.equal(urls(f).slice(n).filter((u) => u.includes('db-ip')).length, 0)
  assert.equal(again.check('3.0.0.1').country, 'US')
})

test('đầu tháng chưa có file tháng này (404) → lấy tháng trước', async (t) => {
  const prev = new Date()
  prev.setUTCDate(1)
  prev.setUTCMonth(prev.getUTCMonth() - 1)
  fakeFetch(t, { [dbip('asn', month(prev))]: gzipSync('asn'), [dbip('country', month(prev))]: gzipSync('country') })
  const rep = ipReputation({ report: quiet, openBuffer })
  await rep.ready
  assert.equal(rep.check('3.0.0.1').asn, 16509)
})

test('lists.geo đổi URL; lists: false + cacheDir rỗng → không gọi mạng, không ASN, không lỗi; có file → đọc', async (t) => {
  const f = fakeFetch(t, { 'https://mirror.local/asn.mmdb': 'asn' })
  const rep = ipReputation({ lists: { geo: { asn: 'https://mirror.local/asn.mmdb', country: 'https://mirror.local/none' } }, report: quiet, openBuffer })
  await rep.ready
  assert.equal(rep.check('3.0.0.1').asn, 16509)
  assert.equal(rep.check('3.0.0.1').country, undefined)

  const dir = await mkdtemp(join(tmpdir(), 'dbip-off-'))
  const n = f.mock.callCount()
  const off = ipReputation({ cacheDir: dir, lists: false, report: quiet, openBuffer })
  await off.ready
  assert.equal(f.mock.callCount(), n)
  assert.deepEqual(off.check('3.0.0.1'), { asn: undefined, asnOrg: undefined, country: undefined, ids: [] })

  await writeFile(join(dir, 'geo-asn.mmdb'), 'asn')
  const cached = ipReputation({ cacheDir: dir, lists: false, report: quiet, openBuffer })
  await cached.ready
  assert.equal(f.mock.callCount(), n)
  assert.equal(cached.check('3.0.0.1').asn, 16509)
})

test('truyền geoip → không tải DB-IP', async (t) => {
  const f = fakeFetch(t, {})
  const rep = ipReputation({ geoip: { asnPath: '/nope/a.mmdb' }, report: quiet })
  await rep.ready
  assert.ok(!urls(f).some((u) => u.includes('db-ip')))
})
