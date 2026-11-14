// mvp2/01 §1–3 — GeoIP (ASN, quốc gia), ASN hosting, Tor exit list. Tra cứu trong RAM; thiếu dữ liệu → không tín hiệu (fail open).
import { createRequire } from 'node:module'
import { isIP } from 'node:net'
import { join } from 'node:path'
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { Reader } from '@maxmind/geoip2-node'

const HOUR = 3_600_000
const TOR_URL = 'https://check.torproject.org/torbulkexitlist'
const require = createRequire(import.meta.url)
const HOSTING = new Set(require('../data/hosting-asn.json').map((x) => x.asn))
const ZONES = require('../data/country-zones.json')

// IP không có trong DB → AddressNotFoundError; IP sai định dạng → ValueError. Cả hai: không có dữ liệu.
const safe = (fn) => { try { return fn() } catch { return null } }
const parseTor = (text) => new Set(text.split('\n').map((s) => s.trim()).filter((s) => isIP(s)))

// "GMT+07:00" → 420, "GMT" → 0. Giữ formatter: tạo mới ~400 cái mỗi giờ chặn event loop ~20 ms.
const fmts = new Map()
const offsetOf = (timeZone, now) => {
  if (!fmts.has(timeZone)) fmts.set(timeZone, new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }))
  const v = fmts.get(timeZone).formatToParts(now).find((p) => p.type === 'timeZoneName').value
  const m = v.match(/([+-])(\d\d):(\d\d)/)
  return m ? (m[1] === '-' ? -1 : 1) * (m[2] * 60 + Number(m[3])) : 0
}

/** §4: quốc gia → tập offset hiện tại (phút) của các zone. Tính lại mỗi giờ để theo DST. */
export function countryOffsets(now = new Date()) {
  const out = {}
  for (const cc in ZONES) out[cc] = new Set(ZONES[cc].map((z) => offsetOf(z, now)))
  return out
}

/**
 * geoip: { asnPath?, countryPath?, open? } — `open(path)` thay Reader.open (test dùng reader giả).
 * lists: { tor? } | false — false: không gọi mạng, chỉ đọc file trong cacheDir.
 */
export function ipReputation({ geoip, cacheDir, lists, report }) {
  const open = geoip?.open ?? Reader.open
  const readers = {} // asn / country → ReaderModel hiện hành; đổi tham chiếu, reader cũ để GC dọn
  const mtimes = {}
  let tor = null
  let offsets = countryOffsets()

  // §2: file đổi (mtime) → mở reader mới rồi đổi tham chiếu. Thiếu file → cảnh báo một lần, không tín hiệu.
  async function refreshGeo() {
    for (const kind of ['asn', 'country']) {
      const path = geoip?.[kind + 'Path']
      if (!path) continue
      try {
        const m = (await stat(path)).mtimeMs
        if (m === mtimes[kind]) continue
        readers[kind] = await open(path)
        mtimes[kind] = m
      } catch (e) {
        if (mtimes[kind] === undefined) report(new Error(`bot-server: không mở được GeoIP ${path} (${e.message}) — chưa có tín hiệu ip.* theo ASN / quốc gia`))
        mtimes[kind] ??= null
      }
    }
  }

  const torFile = cacheDir && join(cacheDir, 'tor-exit.txt')
  async function refreshTor() {
    // lists: false → file trong cacheDir do bên dùng tự cập nhật, đọc lại mỗi lượt; còn lại chỉ đọc lúc chưa có bản nào
    if (torFile && (lists === false || !tor)) {
      const set = await readFile(torFile, 'utf8').then(parseTor, () => null)
      if (set?.size) tor = set
    }
    if (lists === false) return
    try {
      const res = await fetch(lists?.tor ?? TOR_URL, { signal: AbortSignal.timeout(30_000) })
      if (!res.ok) throw new Error('HTTP ' + res.status)
      const text = await res.text()
      const set = parseTor(text)
      if (!set.size) throw new Error('danh sách rỗng')
      tor = set
      if (torFile) {
        await mkdir(cacheDir, { recursive: true })
        await writeFile(torFile + '.tmp', text)
        await rename(torFile + '.tmp', torFile) // không để lại file dở nếu process chết giữa chừng
      }
    } catch (e) {
      report(new Error(`bot-server: tải Tor exit list lỗi (${e.message}) — ${tor ? 'dùng bản cũ' : 'chưa có tín hiệu ip.tor'}`))
    }
  }

  const ready = Promise.all([refreshGeo(), refreshTor()])
  setInterval(() => { refreshGeo(); offsets = countryOffsets() }, HOUR).unref()
  setInterval(refreshTor, HOUR / 2).unref()

  return {
    ready, refreshGeo, refreshTor,

    /** Tập offset (phút) của quốc gia, hoặc undefined. */
    offsets: (country) => offsets[country],

    /** §2–3: `{ asn?, asnOrg?, country?, ids }`. Đồng bộ, không gọi mạng. */
    check(ip) {
      const ids = []
      if (!ip) return { ids }
      const a = readers.asn && safe(() => readers.asn.asn(ip))
      const c = readers.country && safe(() => readers.country.country(ip))
      const asn = a?.autonomousSystemNumber
      if (HOSTING.has(asn)) ids.push('ip.datacenter')
      if (tor?.has(ip)) ids.push('ip.tor')
      return { asn, asnOrg: a?.autonomousSystemOrganization, country: c?.country?.isoCode, ids }
    },
  }
}
