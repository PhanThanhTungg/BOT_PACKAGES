// mvp2/01 §1–6, mvp2.1/01 §1 (iCloud Private Relay) — GeoIP (ASN, quốc gia), ASN hosting, dải IP cloud,
// Tor exit list, dải IP bot công bố, khoá Web Bot Auth.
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

// mvp2.1/01 §1: CSV `prefix,country,region,city,` (kiểm 26/11/2026: ~285 nghìn dải, ~12 MB, IPv6 không hẹp hơn /64)
const PRIVATE_RELAY_URL = 'https://mask-api.icloud.com/egress-ip-ranges.csv'

// §5: dải IP bot công bố, kiểm URL 14/11/2026. Khoá = verifiedBot trong signals/server.js.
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
const monthOf = (d) => d.toISOString().slice(0, 7)
const dbipUrl = (kind, d) => `https://download.db-ip.com/free/dbip-${kind}-lite-${monthOf(d)}.mmdb.gz`

const require = createRequire(import.meta.url)
const HOSTING = new Set(require('../../data/hosting-asn.json').map((x) => x.asn))
const ZONES = require('../../data/country-zones.json')
const AGENTS = require('../../data/signature-agents.json')

// IP không có trong DB → AddressNotFoundError; IP sai định dạng → ValueError. Cả hai: không có dữ liệu.
const safe = (fn) => {
  try { return fn() } catch { return null }
}

const lines = (text) => text.split('\n').map((s) => s.trim()).filter(Boolean)
const ips = (text) => lines(text).filter((s) => isIP(s))
const ipSet = (items) => (items.length ? new Set(items.filter((s) => isIP(s))) : null)

// {"prefixes":[{"ipv4Prefix":"1.2.3.0/24"},{"ipv6Prefix":"…"}]} → ["1.2.3.0/24", …]
const prefixes = (text) => JSON.parse(text).prefixes.map((p) => p.ipv4Prefix ?? p.ipv6Prefix)
// Mọi chuỗi dạng CIDR trong file (JSON AWS / GCP / Oracle / Azure, CSV geofeed DigitalOcean / Linode);
// blockList lọc chuỗi sai
const cidrs = (text) => [...new Set(text.match(/[0-9a-f:.]+\/\d{1,3}/gi) ?? [])]
// §6: JWKS → mỗi khoá Ed25519 một dòng; dựng Map keyid (thumbprint RFC 7638 / 8037) → KeyObject
const jwks = (text) => JSON.parse(text).keys
  .filter((k) => k.kty === 'OKP' && k.crv === 'Ed25519' && typeof k.x == 'string')
  .map((k) => JSON.stringify({ crv: k.crv, kty: k.kty, x: k.x }))

const keyMap = (items) => {
  const m = new Map()
  for (const s of items) {
    try {
      const keyid = createHash('sha256').update(s).digest('base64url')
      m.set(keyid, createPublicKey({ key: JSON.parse(s), format: 'jwk' }))
    } catch {}
  }
  return m.size ? m : null
}

// Giải mã theo từng khối mạng thay vì res.text(): file 12 MB (Private Relay) giải mã một lần chặn event loop ~20 ms
const textOf = async (res) => {
  const parts = []
  for await (const s of res.body.pipeThrough(new TextDecoderStream())) parts.push(s)
  return parts.join('')
}

const family = (ip) => (ip.includes(':') ? 'ipv6' : 'ipv4')

/** IPv6 đầy đủ → 4 nhóm hex đầu (64 bit cao). Đuôi IPv4 nhúng (`::ffff:1.2.3.4`) tính là 2 nhóm. */
export const v6head = (ip) => {
  const [a, b] = ip.split('::')
  const head = a ? a.split(':') : []
  const tail = b ? b.split(':') : []
  for (const g of [head, tail]) {
    if (g.at(-1)?.includes('.')) g.splice(-1, 1, '0', '0')
  }
  if (b === undefined) return head.slice(0, 4)

  const zeros = Array(Math.max(0, 8 - head.length - tail.length)).fill('0')
  return [...head, ...zeros, ...tail].slice(0, 4)
}

const v4num = (ip) => ip.split('.').reduce((n, x) => n * 256 + Number(x), 0)
const v6num = (ip) => {
  const [a, b, c, d] = v6head(ip).map((h) => parseInt(h, 16) || 0)
  return (BigInt(a * 65536 + b) << 32n) | BigInt(c * 65536 + d)
}

const tick = () => new Promise(setImmediate)

// Typed array tự lớn: giá trị ghi thẳng vào vùng nhớ ngoài heap, không giữ hàng trăm nghìn số / BigInt sống qua GC
const buf = (Arr) => {
  let a = new Arr(1024)
  let n = 0
  return {
    push(x) {
      if (n === a.length) {
        const bigger = new Arr(n * 2)
        bigger.set(a)
        a = bigger
      }
      a[n++] = x
    },
    get: () => a.subarray(0, n),
  }
}

// Hợp các khoảng đóng [S[i], E[i]]: sắp xếp S và E riêng (sort native của typed array, không comparator),
// quét như đếm ngoặc. Đọc BigUint64Array cấp phát BigInt mỗi phần tử → nhường event loop giữa chừng.
const union = async (S, E, Arr, chunk) => {
  S.sort()
  await tick()
  E.sort()
  await tick()

  const os = buf(Arr)
  const oe = buf(Arr)
  for (let i = 0, j = 0, depth = 0, k = 0; j < E.length; k++) {
    if (i < S.length && S[i] <= E[j]) {
      if (depth++ === 0) os.push(S[i])
      i++
    } else {
      if (--depth === 0) oe.push(E[j])
      j++
    }
    if (k % chunk === chunk - 1) await tick()
  }
  return [os.get(), oe.get()]
}

// Khoảng cuối có start ≤ x, rồi xét x ≤ end
const inside = ([s, e], x) => {
  let lo = 0
  let hi = s.length - 1
  while (lo <= hi) {
    const m = (lo + hi) >>> 1
    if (s[m] <= x) lo = m + 1
    else hi = m - 1
  }
  return hi >= 0 && x <= e[hi]
}

/**
 * mvp2.1/01 §1: văn bản (mỗi dòng `CIDR[,…]`) → `{ size, has(ip) }` tra bằng tìm nhị phân,
 * hoặc null nếu không có dải nào.
 * IPv4: Uint32Array; IPv6: 64 bit cao (BigUint64Array), dải hẹp hơn /64 làm tròn ra /64.
 * Nhường event loop mỗi `chunk` dòng: nạp lại ~300 nghìn dải không chặn beacon.
 * Không dùng net.BlockList: quét tuyến tính.
 */
export async function rangeSet(texts, chunk = 2000) {
  const s4 = buf(Uint32Array)
  const e4 = buf(Uint32Array)
  const s6 = buf(BigUint64Array)
  const e6 = buf(BigUint64Array)

  let n = 0
  for (const t of texts) {
    for (let i = 0; i < t.length;) {
      let j = t.indexOf('\n', i)
      if (j < 0) j = t.length
      const line = t.slice(i, j)
      i = j + 1

      const comma = line.indexOf(',')
      const [addr, l] = (comma < 0 ? line : line.slice(0, comma)).trim().split('/')
      const len = Number(l)
      const v = isIP(addr)
      if (v === 4 && len >= 0 && len <= 32) {
        const size = 2 ** (32 - len)
        const x = v4num(addr)
        const start = x - (x % size)
        s4.push(start)
        e4.push(start + size - 1)
      } else if (v === 6 && len >= 0 && len <= 128) {
        const size = 1n << BigInt(64 - Math.min(len, 64))
        const x = v6num(addr)
        const start = x - (x % size)
        s6.push(start)
        e6.push(start + size - 1n)
      }

      if (++n % chunk === 0) await tick()
    }
  }

  const v4 = await union(s4.get(), e4.get(), Uint32Array, chunk * 5)
  const v6 = await union(s6.get(), e6.get(), BigUint64Array, chunk * 5)
  const size = v4[0].length + v6[0].length
  if (!size) return null

  const has = (ip) => {
    const v = isIP(ip)
    return v === 4 ? inside(v4, v4num(ip)) : v === 6 && inside(v6, v6num(ip))
  }
  return { size, has }
}

const blockList = (items) => {
  const b = new BlockList()
  let n = 0
  for (const cidr of items) {
    const [addr, len] = String(cidr).split('/')
    const v = isIP(addr)
    if (!v || !/^\d+$/.test(len)) continue
    try {
      b.addSubnet(addr, Number(len), v === 6 ? 'ipv6' : 'ipv4')
      n++
    } catch {} // prefix quá dài → RangeError
  }
  return n ? b : null
}

// "GMT+07:00" → 420, "GMT" → 0. Giữ formatter: tạo mới ~400 cái mỗi giờ chặn event loop ~20 ms.
const fmts = new Map()
const offsetOf = (timeZone, now) => {
  if (!fmts.has(timeZone)) {
    fmts.set(timeZone, new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }))
  }
  const v = fmts.get(timeZone).formatToParts(now).find((p) => p.type === 'timeZoneName').value
  const m = v.match(/([+-])(\d\d):(\d\d)/)
  return m ? (m[1] === '-' ? -1 : 1) * (m[2] * 60 + Number(m[3])) : 0
}

/** §4: quốc gia → tập offset hiện tại (phút) của các zone. Tính lại mỗi giờ để theo DST. */
export function countryOffsets(now = new Date()) {
  const out = {}
  for (const cc in ZONES) {
    out[cc] = new Set(ZONES[cc].map((z) => offsetOf(z, now)))
  }
  return out
}

// Tải URL đầu tiên trả 200. Mỗi mục: url, hoặc [url, tháng của bản đó]
async function fetchFirstOk(urls) {
  for (const u of urls) {
    const [url, month] = [u].flat()
    const res = await fetch(url, { signal: AbortSignal.timeout(120_000) })
    if (res.ok) return { buf: Buffer.from(await res.arrayBuffer()), month }
  }
  return null
}

/**
 * geoip: { asnPath?, countryPath?, open? } — `open(path)` thay Reader.open (test dùng reader giả).
 *   Không truyền → DB-IP Lite.
 * lists: {
 *   tor?, privateRelay?: url | false, botRanges?, cloudRanges?: { [name]: url | url[] },
 *   geo?: { asn?, country? }, signatureAgents?: { [agentUrl]: dirUrl }
 * } | false — false: không gọi mạng, chỉ đọc file trong cacheDir.
 * openBuffer: thay Reader.openBuffer (test).
 */
export function ipReputation({ geoip, cacheDir, lists, report, openBuffer = Reader.openBuffer }) {
  const open = geoip?.open ?? Reader.open
  const readers = {} // asn / country → ReaderModel hiện hành; đổi tham chiếu, reader cũ để GC dọn
  const mtimes = {}
  let offsets = countryOffsets()

  // §2: file GeoIP của bên dùng đổi (mtime) → mở reader mới rồi đổi tham chiếu. Thiếu file → cảnh báo một lần, không tín hiệu.
  async function refreshGeoFiles() {
    for (const kind of ['asn', 'country']) {
      const path = geoip?.[kind + 'Path']
      if (!path) continue
      try {
        const m = (await stat(path)).mtimeMs
        if (m === mtimes[kind]) continue
        readers[kind] = await open(path)
        mtimes[kind] = m
      } catch (e) {
        if (mtimes[kind] === undefined) {
          report(new Error(`bot-server: không mở được GeoIP ${path} (${e.message}) — chưa có tín hiệu ip.* theo ASN / quốc gia`))
        }
        mtimes[kind] ??= null
      }
    }
  }

  // §1: không truyền geoip → DB-IP Lite. Bản trong cacheDir đổi mtime (lists: false — bên dùng tự cập nhật) → mở lại;
  // tải khi chưa có bản của tháng này.
  // shortcut: bản tháng trước tải lúc đầu tháng được tính là của tháng này (mtime file) nên khởi động lại
  // không thử tải lại tới tháng sau — đổi sang lưu tháng nguồn nếu DB-IP phát hành trễ nhiều.
  const months = {}
  async function refreshDbip() {
    const now = new Date()
    const month = monthOf(now)
    const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))

    for (const kind of ['asn', 'country']) {
      const path = cacheDir && join(cacheDir, `geo-${kind}.mmdb`)
      try {
        const m = path && (await stat(path).catch(() => null))?.mtime
        if (m && +m !== mtimes[kind]) {
          readers[kind] = openBuffer(await readFile(path))
          mtimes[kind] = +m
          months[kind] = monthOf(m)
        }
        if (lists === false || months[kind] === month) continue

        const urls = lists?.geo
          ? [lists.geo[kind]].filter(Boolean)
          : [[dbipUrl(kind, now), month], [dbipUrl(kind, prev), monthOf(prev)]]
        const got = await fetchFirstOk(urls)
        if (!got) throw new Error('không tải được')

        let buf = got.buf
        if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf)
        readers[kind] = openBuffer(buf) // file hỏng → ném lỗi, giữ reader cũ
        months[kind] = got.month ?? month

        if (path) {
          await mkdir(cacheDir, { recursive: true })
          await writeFile(path + '.tmp', buf)
          await rename(path + '.tmp', path)
          mtimes[kind] = +(await stat(path)).mtime
        }
      } catch (e) {
        const fallback = readers[kind] ? 'dùng bản cũ' : 'chưa có tín hiệu ip.* theo ASN / quốc gia'
        report(new Error(`bot-server: DB-IP Lite ${kind} lỗi (${e.message}) — ${fallback}`))
      }
    }
  }
  const refreshGeo = geoip ? refreshGeoFiles : refreshDbip

  // Danh sách tải định kỳ (§1, §5): đọc bản trong cacheDir khi chưa có bản nào (lists: false → đọc lại mỗi lượt,
  // file do bên dùng tự cập nhật), rồi tải về nếu được phép; lưu bản tốt gần nhất, mỗi dòng một mục.
  // Lỗi → giữ bản đang có. build có thể async (dựng xong mới thay bản cũ); parse: văn bản file cache → items.
  function remoteList(file, urls, extract, build, every, parse = lines) {
    const path = cacheDir && join(cacheDir, file)
    const list = { value: null }
    const use = async (items) => {
      const v = await build(items)
      if (v) list.value = v
      return v
    }

    list.refresh = async () => {
      if (path && (lists === false || !list.value)) {
        await use(parse(await readFile(path, 'utf8').catch(() => '')))
      }
      if (lists === false) return

      try {
        const items = []
        for (const url of urls) {
          const res = await fetch(url, { signal: AbortSignal.timeout(30_000) })
          if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
          items.push(...extract(await textOf(res)))
        }
        if (!(await use(items))) throw new Error('danh sách rỗng')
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

  // --- Các danh sách ---
  const tor = remoteList('tor-exit.txt', [lists?.tor ?? TOR_URL], ips, ipSet, HOUR / 2)

  const ranges = {}
  for (const [bot, urls] of Object.entries({ ...BOT_RANGES, ...lists?.botRanges })) {
    ranges[bot] = remoteList(`bot-ranges-${bot}.txt`, [urls].flat(), prefixes, blockList, DAY)
  }

  // shortcut: BlockList quét tuyến tính — ~20 nghìn dải cloud ≈ 0,12 ms / IP không thuộc dải;
  // đổi sang tìm nhị phân trên khoảng nếu p95 sát 20 ms
  const cloud = Object.entries({ ...CLOUD_RANGES, ...lists?.cloudRanges }).map(([name, urls]) =>
    remoteList(`cloud-ranges-${name}.txt`, [urls].flat(), cidrs, blockList, DAY))
  const inCloud = (ip) => isIP(ip) && cloud.some((l) => l.value?.check(ip, family(ip)))

  // §6: chỉ agent trong data/signature-agents.json (hoặc bên dùng khai qua lists.signatureAgents)
  // — không fetch URL lấy từ header.
  // mvp2.1/03 §3: kind 'agent' (hành động thay một người → req.bot.agent) hoặc 'crawler'; mặc định 'agent'
  const agents = new Map()
  for (const a of AGENTS) {
    agents.set(a.agent, {
      verifiedBot: a.verifiedBot,
      kind: a.kind ?? 'agent',
      dir: a.directory ?? a.agent + '/.well-known/http-message-signatures-directory',
    })
  }
  for (const [agent, dir] of Object.entries(lists?.signatureAgents ?? {})) {
    agents.set(agent, { verifiedBot: new URL(agent).host, kind: 'agent', ...agents.get(agent), dir })
  }
  const agentBots = new Set([...agents.values()].filter((a) => a.kind === 'agent').map((a) => a.verifiedBot))
  for (const [agent, a] of agents) {
    a.list = remoteList(`signature-agent-${new URL(agent).host}.txt`, [a.dir], jwks, keyMap, DAY)
  }

  // mvp2.1/01 §1: nguyên văn CSV (không tách dòng một mạch — rangeSet tự tách theo khối)
  const whole = (t) => [t]
  const relay = lists?.privateRelay === false
    ? null
    : remoteList('private-relay.csv', [lists?.privateRelay ?? PRIVATE_RELAY_URL], whole, rangeSet, DAY, whole)

  // --- Nạp lần đầu + lịch cập nhật ---
  const all = [
    tor,
    ...(relay ? [relay] : []),
    ...Object.values(ranges),
    ...cloud,
    ...[...agents.values()].map((a) => a.list),
  ]
  const ready = Promise.all([refreshGeo(), ...all.map((l) => l.refresh())])
  setInterval(() => {
    offsets = countryOffsets()
  }, HOUR).unref()
  // File của bên dùng: xem mtime mỗi giờ. DB-IP: tải mỗi ngày (chỉ tải thật khi sang tháng mới)
  setInterval(refreshGeo, geoip ? HOUR : DAY).unref()

  return {
    ready,
    refreshGeo,

    /** §6: `{ keys, verifiedBot, kind }` của agent trong danh sách (keys null khi chưa tải được), hoặc undefined. */
    agentKeys(url) {
      const a = agents.get(url)
      return a && { keys: a.list.value, verifiedBot: a.verifiedBot, kind: a.kind }
    },

    /**
     * mvp2.1/01 §1: IP thuộc dải iCloud Private Relay (tìm nhị phân, ~1 µs — không cần GeoIP / dải cloud).
     * Chưa tải → false.
     */
    isRelay: (ip) => !!relay?.value?.has(ip),

    /** mvp2.1/03 §3: verifiedBot đến từ một mục Web Bot Auth `kind: 'agent'`. */
    isAgent: (verifiedBot) => agentBots.has(verifiedBot),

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

      // Lối ra relay nằm trên Akamai / Cloudflare / Fastly: không bao giờ kèm ip.datacenter
      if (relay?.value?.has(ip)) ids.push('ip.private-relay')
      else if (HOSTING.has(asn) || inCloud(ip)) ids.push('ip.datacenter')
      if (tor.value?.has(ip)) ids.push('ip.tor')

      return { asn, asnOrg: a?.autonomousSystemOrganization, country: c?.country?.isoCode, ids }
    },
  }
}
