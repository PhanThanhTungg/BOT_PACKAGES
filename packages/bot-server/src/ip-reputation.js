// mvp2/01 §1–6 — GeoIP (ASN, quốc gia), ASN hosting, dải IP cloud, Tor exit list, dải IP bot công bố, khoá Web Bot Auth.
// Tra cứu trong RAM; thiếu dữ liệu → không tín hiệu (fail open).
import { createRequire } from 'node:module'
import { createHash, createPublicKey } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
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
// §1: dải IP cloud công bố, kiểm URL 14/11/2026. Azure Service Tags không có URL cố định (tên file đổi mỗi tuần,
// trang tải không gọi được tự động) → không mặc định; bên dùng tự đưa bản mirror qua lists.cloudRanges.azure.
const CLOUD_RANGES = {
  aws: 'https://ip-ranges.amazonaws.com/ip-ranges.json',
  gcp: 'https://www.gstatic.com/ipranges/cloud.json',
  oracle: 'https://docs.oracle.com/en-us/iaas/tools/public_ip_ranges.json',
  digitalocean: 'https://digitalocean.com/geo/google.csv',
  linode: 'https://geoip.linode.com/',
}
// §1: DB-IP Lite (CC BY 4.0, cùng định dạng mmdb — databaseType "DBIP-ASN-Lite (compat=GeoLite2-ASN)", kiểm 14/11/2026).
// Tên file theo tháng; đầu tháng chưa phát hành (404) thì lấy tháng trước.
const dbipUrl = (kind, d) => `https://download.db-ip.com/free/dbip-${kind}-lite-${d.toISOString().slice(0, 7)}.mmdb.gz`
const require = createRequire(import.meta.url)
const HOSTING = new Set(require('../data/hosting-asn.json').map((x) => x.asn))
const ZONES = require('../data/country-zones.json')
const AGENTS = require('../data/signature-agents.json')

// IP không có trong DB → AddressNotFoundError; IP sai định dạng → ValueError. Cả hai: không có dữ liệu.
const safe = (fn) => { try { return fn() } catch { return null } }
const lines = (text) => text.split('\n').map((s) => s.trim()).filter(Boolean)
const ips = (text) => lines(text).filter((s) => isIP(s))
const ipSet = (items) => (items.length ? new Set(items.filter((s) => isIP(s))) : null)
// {"prefixes":[{"ipv4Prefix":"1.2.3.0/24"},{"ipv6Prefix":"…"}]} → ["1.2.3.0/24", …]
const prefixes = (text) => JSON.parse(text).prefixes.map((p) => p.ipv4Prefix ?? p.ipv6Prefix)
// Mọi chuỗi dạng CIDR trong file (JSON AWS / GCP / Oracle / Azure, CSV geofeed DigitalOcean / Linode); blockList lọc chuỗi sai
const cidrs = (text) => [...new Set(text.match(/[0-9a-f:.]+\/\d{1,3}/gi) ?? [])]
// §6: JWKS → mỗi khoá Ed25519 một dòng; dựng Map keyid (thumbprint RFC 7638 / 8037) → KeyObject
const jwks = (text) => JSON.parse(text).keys.filter((k) => k.kty === 'OKP' && k.crv === 'Ed25519' && typeof k.x == 'string').map((k) => JSON.stringify({ crv: k.crv, kty: k.kty, x: k.x }))
const keyMap = (items) => {
  const m = new Map()
  for (const s of items) try { m.set(createHash('sha256').update(s).digest('base64url'), createPublicKey({ key: JSON.parse(s), format: 'jwk' })) } catch {}
  return m.size ? m : null
}
const family = (ip) => (ip.includes(':') ? 'ipv6' : 'ipv4')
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
 * geoip: { asnPath?, countryPath?, open? } — `open(path)` thay Reader.open (test dùng reader giả). Không truyền → DB-IP Lite.
 * lists: { tor?, botRanges?, cloudRanges?: { [name]: url | url[] }, geo?: { asn?, country? }, signatureAgents?: { [agentUrl]: dirUrl } }
 *   | false — false: không gọi mạng, chỉ đọc file trong cacheDir. `openBuffer` thay Reader.openBuffer (test).
 */
export function ipReputation({ geoip, cacheDir, lists, report, openBuffer = Reader.openBuffer }) {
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

  // §1: không truyền geoip → DB-IP Lite. Bản trong cacheDir đổi mtime (lists: false — bên dùng tự cập nhật) → mở lại;
  // tải khi chưa có bản của tháng này. shortcut: bản tháng trước tải lúc đầu tháng được tính là của tháng này
  // (mtime file) nên khởi động lại không thử tải lại tới tháng sau — đổi sang lưu tháng nguồn nếu DB-IP phát hành trễ nhiều.
  const months = {}
  async function refreshDbip() {
    const now = new Date(), month = now.toISOString().slice(0, 7)
    for (const kind of ['asn', 'country']) {
      const path = cacheDir && join(cacheDir, `geo-${kind}.mmdb`)
      try {
        const m = path && (await stat(path).catch(() => null))?.mtime
        if (m && +m !== mtimes[kind]) {
          readers[kind] = openBuffer(await readFile(path))
          mtimes[kind] = +m
          months[kind] = m.toISOString().slice(0, 7)
        }
        if (lists === false || months[kind] === month) continue
        const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
        const urls = lists?.geo ? [lists.geo[kind]].filter(Boolean) : [[dbipUrl(kind, now), month], [dbipUrl(kind, prev), prev.toISOString().slice(0, 7)]]
        let buf, from
        for (const u of urls) {
          const [url, mon] = [u].flat()
          const res = await fetch(url, { signal: AbortSignal.timeout(120_000) })
          if (res.ok) { buf = Buffer.from(await res.arrayBuffer()); from = mon ?? month; break }
        }
        if (!buf) throw new Error('không tải được')
        if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf)
        readers[kind] = openBuffer(buf) // file hỏng → ném lỗi, giữ reader cũ
        months[kind] = from
        if (path) {
          await mkdir(cacheDir, { recursive: true })
          await writeFile(path + '.tmp', buf)
          await rename(path + '.tmp', path)
          mtimes[kind] = +(await stat(path)).mtime
        }
      } catch (e) {
        report(new Error(`bot-server: DB-IP Lite ${kind} lỗi (${e.message}) — ${readers[kind] ? 'dùng bản cũ' : 'chưa có tín hiệu ip.* theo ASN / quốc gia'}`))
      }
    }
  }
  const refreshGeoAll = geoip ? refreshGeo : refreshDbip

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

  // shortcut: BlockList quét tuyến tính — ~20 nghìn dải cloud ≈ 0,12 ms / IP không thuộc dải; đổi sang tìm nhị phân trên khoảng nếu p95 sát 20 ms
  const cloud = Object.entries({ ...CLOUD_RANGES, ...lists?.cloudRanges }).map(([name, urls]) => remoteList(`cloud-ranges-${name}.txt`, [urls].flat(), cidrs, blockList, DAY))
  // §6: chỉ agent trong data/signature-agents.json (hoặc bên dùng khai qua lists.signatureAgents) — không fetch URL lấy từ header
  const agents = new Map(AGENTS.map((a) => [a.agent, { verifiedBot: a.verifiedBot, dir: a.directory ?? a.agent + '/.well-known/http-message-signatures-directory' }]))
  for (const [agent, dir] of Object.entries(lists?.signatureAgents ?? {})) agents.set(agent, { verifiedBot: agents.get(agent)?.verifiedBot ?? new URL(agent).host, dir })
  for (const [agent, a] of agents) a.list = remoteList(`signature-agent-${new URL(agent).host}.txt`, [a.dir], jwks, keyMap, DAY)

  const all = [tor, ...Object.values(ranges), ...cloud, ...[...agents.values()].map((a) => a.list)]
  const ready = Promise.all([refreshGeoAll(), ...all.map((l) => l.refresh())])
  setInterval(() => { refreshGeo(); offsets = countryOffsets() }, HOUR).unref()
  if (!geoip) setInterval(refreshDbip, DAY).unref()

  return {
    ready, refreshGeo: refreshGeoAll, refreshTor: tor.refresh,

    /** §6: `{ keys, verifiedBot }` của agent trong danh sách (keys null khi chưa tải được), hoặc undefined. */
    agentKeys(url) {
      const a = agents.get(url)
      return a && { keys: a.list.value, verifiedBot: a.verifiedBot }
    },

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
      if (HOSTING.has(asn) || (isIP(ip) && cloud.some((l) => l.value?.check(ip, family(ip))))) ids.push('ip.datacenter')
      if (tor.value?.has(ip)) ids.push('ip.tor')
      return { asn, asnOrg: a?.autonomousSystemOrganization, country: c?.country?.isoCode, ids }
    },
  }
}
