// mvp2/01 §1–5 — GeoIP (ASN, quốc gia), ASN hosting, Tor exit list, dải IP bot công bố. Tra cứu trong RAM; thiếu dữ liệu → không tín hiệu (fail open).
import { createRequire } from 'node:module'
import { BlockList, isIP } from 'node:net'
import { join } from 'node:path'
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { Reader } from '@maxmind/geoip2-node'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const TOR_URL = 'https://check.torproject.org/torbulkexitlist'
// §5: dải IP bot công bố, kiểm URL 14/11/2026. Khoá = verifiedBot trong server-signals.js.
// Không lấy user-triggered-fetchers*.json của Google: UA của chúng không thuộc token googlebot.
const GOOGLE = 'https://developers.google.com/static/search/apis/ipranges/'
const BOT_RANGES = {
  googlebot: [GOOGLE + 'googlebot.json', GOOGLE + 'special-crawlers.json'],
  bingbot: ['https://www.bing.com/toolbox/bingbot.json'],
  applebot: ['https://search.developer.apple.com/applebot.json'],
  gptbot: ['https://openai.com/gptbot.json'],
  'oai-searchbot': ['https://openai.com/searchbot.json'],
  'chatgpt-user': ['https://openai.com/chatgpt-user.json'],
  perplexitybot: ['https://www.perplexity.ai/perplexitybot.json'],
  'perplexity-user': ['https://www.perplexity.ai/perplexity-user.json'],
}
const require = createRequire(import.meta.url)
const HOSTING = new Set(require('../data/hosting-asn.json').map((x) => x.asn))
const ZONES = require('../data/country-zones.json')

// IP không có trong DB → AddressNotFoundError; IP sai định dạng → ValueError. Cả hai: không có dữ liệu.
const safe = (fn) => { try { return fn() } catch { return null } }
const lines = (text) => text.split('\n').map((s) => s.trim()).filter(Boolean)
const ips = (text) => lines(text).filter((s) => isIP(s))
const ipSet = (items) => (items.length ? new Set(items.filter((s) => isIP(s))) : null)
// {"prefixes":[{"ipv4Prefix":"1.2.3.0/24"},{"ipv6Prefix":"…"}]} → ["1.2.3.0/24", …]
const prefixes = (text) => JSON.parse(text).prefixes.map((p) => p.ipv4Prefix ?? p.ipv6Prefix)
const blockList = (items) => {
  const b = new BlockList()
  let n = 0
  for (const cidr of items) {
    const [addr, len] = String(cidr).split('/')
    const v = isIP(addr)
    if (!v || !/^\d+$/.test(len)) continue
    try { b.addSubnet(addr, Number(len), v === 6 ? 'ipv6' : 'ipv4'); n++ } catch {} // prefix quá dài → RangeError
  }
  return n ? b : null
}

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
 * lists: { tor?, botRanges?: { [bot]: url | url[] } } | false — false: không gọi mạng, chỉ đọc file trong cacheDir.
 */
export function ipReputation({ geoip, cacheDir, lists, report }) {
  const open = geoip?.open ?? Reader.open
  const readers = {} // asn / country → ReaderModel hiện hành; đổi tham chiếu, reader cũ để GC dọn
  const mtimes = {}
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

  // Danh sách tải định kỳ (§1, §5): đọc bản trong cacheDir khi chưa có bản nào (lists: false → đọc lại mỗi lượt, file do
  // bên dùng tự cập nhật), rồi tải về nếu được phép; lưu bản tốt gần nhất, mỗi dòng một mục. Lỗi → giữ bản đang có.
  function remoteList(file, urls, extract, build, every) {
    const path = cacheDir && join(cacheDir, file)
    const list = { value: null }
    const use = (items) => { const v = build(items); if (v) list.value = v; return v }
    list.refresh = async () => {
      if (path && (lists === false || !list.value)) use(lines(await readFile(path, 'utf8').catch(() => '')))
      if (lists === false) return
      try {
        const items = []
        for (const url of urls) {
          const res = await fetch(url, { signal: AbortSignal.timeout(30_000) })
          if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
          items.push(...extract(await res.text()))
        }
        if (!use(items)) throw new Error('danh sách rỗng')
        if (path) {
          await mkdir(cacheDir, { recursive: true })
          await writeFile(path + '.tmp', items.join('\n') + '\n')
          await rename(path + '.tmp', path) // không để lại file dở nếu process chết giữa chừng
        }
      } catch (e) {
        report(new Error(`bot-server: tải ${file} lỗi (${e.message}) — ${list.value ? 'dùng bản cũ' : 'chưa có dữ liệu'}`))
      }
    }
    setInterval(list.refresh, every).unref()
    return list
  }
  const tor = remoteList('tor-exit.txt', [lists?.tor ?? TOR_URL], ips, ipSet, HOUR / 2)
  const ranges = {}
  for (const [bot, urls] of Object.entries({ ...BOT_RANGES, ...lists?.botRanges })) ranges[bot] = remoteList(`bot-ranges-${bot}.txt`, [urls].flat(), prefixes, blockList, DAY)

  const ready = Promise.all([refreshGeo(), tor.refresh(), ...Object.values(ranges).map((l) => l.refresh())])
  setInterval(() => { refreshGeo(); offsets = countryOffsets() }, HOUR).unref()

  return {
    ready, refreshGeo, refreshTor: tor.refresh,

    /** §5: BlockList dải IP đã tải của bot, hoặc undefined (chưa tải được). */
    ranges: (bot) => ranges[bot]?.value ?? undefined,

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
      if (tor.value?.has(ip)) ids.push('ip.tor')
      return { asn, asnOrg: a?.autonomousSystemOrganization, country: c?.country?.isoCode, ids }
    },
  }
}
