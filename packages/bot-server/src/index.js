import { createRequire } from 'node:module'
import { isIP } from 'node:net'
import { createHmac, hash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { Ajv } from 'ajv'
import { LRUCache } from 'lru-cache'
import { isBuiltin, score } from './scoring.js'
import { clickCounters, formSignals, hwChanged, loadSignals, leaveSignals, sessionSignals, tzSignals } from './signals/client.js'
import { serverSignals } from './signals/server.js'
import { ipReputation, v6head } from './signals/ip-reputation.js'
import { sharedState } from './store/shared-state.js'
import { clientValues, headerSig, toFeatures, uaFeatures } from './features.js'
import { bxSignals, cleanBx } from './signals/behavior-detail.js'

export { memoryStore } from './store/memory.js'
export { toFeatures } from './features.js'
// mvp3/06 §1: công cụ đo cổng bật (T3.7) chấm thử bằng đúng hàm luật / hàm điểm của package
export { bxSignals, bxEvaluable, BX_THRESHOLDS } from './signals/behavior-detail.js'
export { score } from './scoring.js'

const DAY = 864e5
const UUID_RE = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
const UUID = new RegExp(UUID_RE, 'i')
const [MAJOR, MINOR] = createRequire(import.meta.url)('../package.json').version.split('.').map(Number)
// 10. · 172.16–31. · 192.168. · 127. · 100.64/10 (CGNAT, EKS custom networking) · 169.254/16 · ::1 · fc00::/7 · fe80::/10
const PRIVATE = /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|127\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|169\.254\.|::1$|f[cd]|fe[89ab])/i
const BAD_PER_MIN = 60

// 03 bước 3 — payload 01 §6. ponytail: `signals` để tự do (signals/client.js chỉ đọc khoá đã biết, tự kiểm kiểu; body ≤ maxBodyBytes); liệt kê khoá nếu có chỗ lưu nguyên signals
const ID = { type: 'string', pattern: UUID_RE }
const validate = new Ajv({ removeAdditional: true }).compile({
  type: 'object',
  additionalProperties: false,
  required: ['v', 'siteId', 'type', 'visitorId', 'sessionId', 'pageviewId'],
  properties: {
    v: { type: 'string', pattern: '^\\d+\\.\\d+\\.\\d+$' },
    siteId: { type: 'string', minLength: 1, maxLength: 128 },
    type: { type: 'string', enum: ['load', 'leave', 'load-leave', 'form'] },
    visitorId: ID, sessionId: ID, pageviewId: ID,
    path: { type: 'string', maxLength: 2048 },
    referrerHost: { type: 'string', maxLength: 253 },
    signals: { type: 'object' },
    bx: {}, // mvp3/02 §1: kiểm tra riêng (cleanBx) — sai thì chỉ bỏ bx, không bỏ cả beacon
  },
})
// packages.md §6: cùng major, minor hiện tại và 2 bản trước
const okVersion = (v) => {
  const [a, b] = v.split('.').map(Number)
  return a === MAJOR && b <= MINOR && b >= MINOR - 2
}
// Chữ thường, bỏ port (XFF kiểu Azure `1.2.3.4:5678`, `[::1]:80`), bỏ tiền tố IPv4-mapped. Không phải IP → ''
const normIp = (ip) => {
  if (typeof ip != 'string') return ''
  ip = ip.trim().toLowerCase().replace(/^\[([^\]]+)\](?::\d+)?$/, '$1').replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1').replace(/^::ffff:(?=\d+\.)/, '')
  return isIP(ip) ? ip : ''
}
// UA thật < 1 KB; cắt ở mọi lối vào để store / so khớp UA dùng cùng một giá trị và header 16 KB không phình RAM
const uaOf = (v) => (typeof v == 'string' ? v.slice(0, 1024) : '')
// IPv6: một VPS có cả /64 → mọi bộ đếm / cờ / ràng buộc theo IP gom về /64. IP đầy đủ vẫn dùng cho DNS và dải IP.
const ipBucket = (ip) => (ip.includes(':') ? v6head(ip).map((h) => parseInt(h, 16).toString(16)).join(':') + '::/64' : ip)
const uaHash = (ua) => hash('sha1', ua, 'base64')
// 05: cờ IP + UA; không có UA thì chỉ theo IP (TTL ngắn hơn)
const ipKey = (siteId, ip, ua) => siteId + '\n' + ipBucket(ip) + (ua ? '\n' + uaHash(ua) : '')
const cookieOf = (headers, name) => new RegExp(`(?:^|;\\s*)${name}=([^;]*)`).exec(headers?.cookie ?? '')?.[1]
const sha256 = (s) => hash('sha256', s)
// Node / Express res: thêm một Set-Cookie, giữ các cookie response đã đặt
const addCookie = (res, c) => {
  if (!res?.setHeader) return
  const prev = res.getHeader?.('set-cookie')
  res.setHeader('Set-Cookie', prev ? [prev].flat().concat(c) : c)
}
// 00 §4 route HTML: GET trang. wget / curl / requests gửi Accept */* không Sec-Fetch → cũng tính; fetch() của trình duyệt luôn có Sec-Fetch-Dest
const isPage = (req) => {
  const a = String(req.headers?.accept ?? '')
  return req.method === 'GET' && (a.includes('text/html') || (!req.headers?.['sec-fetch-dest'] && (!a || a.trim() === '*/*')))
}
const SKIPPED = () => ({ type: 'skipped', score: 0, reasons: [], cleared: false })
const parse = (body) => {
  try { return JSON.parse(body) } catch { return null }
}

/** packages.md §5. */
export function createBotServer(opts = {}) {
  const { store, resolveSite, onSessionChange, onTrapHit, onRateLimit, onAuthAttack, onNoScriptTraffic, onError, maxQueue = 10_000, maxBodyBytes = 8192, concurrency = 16, rateLimitPerIp = 600, challengeRateLimitPerIp = 120, geoip, cacheDir, lists, redis } = opts
  if (!store || !resolveSite) throw new TypeError('createBotServer: cần `store` và `resolveSite`')

  const queue = []
  const stats = { dropped: 0, sessionMismatch: 0 }
  // Nhiều worker: một beacon chờ DNS / store chậm không chặn cả hàng đợi. Store ghi nguyên tử nên chạy song song an toàn.
  // Store gom lô theo thời gian (mvp2/07 §2) cần concurrency ≥ beacon/giây × độ dài lô, không thì mỗi lô chỉ có `concurrency` beacon.
  const WORKERS = concurrency
  let workers = 0
  let closing = null

  const report = (err) => {
    try { onError?.(err) } catch {}
  }

  // Bước 4: cache cả null (false). fetch() gộp các lượt tra trùng đang chờ.
  const origins = new LRUCache({ max: 10_000, ttl: 5 * 60_000 }) // origin của các site đã tra → CORS (adapter)
  const sites = new LRUCache({
    max: 10_000, ttl: 5 * 60_000,
    fetchMethod: async (siteId) => {
      const site = (await resolveSite(siteId)) ?? false
      if (Array.isArray(site?.origins)) for (const o of site.origins) origins.set(o, true)
      return site
    },
  })
  // mvp2/07 §1: bộ đếm và cờ qua một chỗ — RAM, hoặc Redis khi bên dùng truyền `redis`
  const shared = sharedState({ redis, report })
  // mvp2.1/01 §1: IP iCloud Private Relay (nhiều người chung một IP) → hạn mức ×10, bộ đếm riêng. (relay) => limiter
  const limiters = (name, points, duration) => {
    const a = shared.limiter(name, points, duration), b = shared.limiter(name + '-pr', points * 10, duration)
    return (relay) => (relay ? b : a)
  }
  const limiter = limiters('rl', rateLimitPerIp, 60) // bước 5, khoá ip + siteId
  const trapLimit = shared.limiter('rl-trap', rateLimitPerIp, 60) // bẫy riêng: crawler đập bẫy không làm rơi beacon của người cùng IP
  // beacon trượt bước 3–4, khoá ip. mvp2.1/01 §1: IP relay ×10, không thì một bot gửi rác làm mất beacon của mọi người cùng IP relay
  const badLim = limiters('bad', BAD_PER_MIN, 60)
  const bad = (ip) => { const r = isRelay(ip, true); return { lim: badLim(r), max: BAD_PER_MIN * (r ? 10 : 1) } }
  const badOver = async (ip, ipb) => { const { lim, max } = bad(ip); return (await lim.get(ipb))?.consumedPoints >= max }
  const flooded = shared.flags('flood', { max: 100_000, ttl: 3_600_000 }) // ip + hash(ua) từng bị giới hạn → rate.ip-flood
  const notified = new LRUCache({ max: 100_000, ttl: 60_000 }) // onRateLimit tối đa 1 lần / IP / phút (mỗi instance)
  // 05: cờ bẫy. siteId + sessionId → hash(ua) của lượt bấm; ipKey → token của lượt bấm
  const trapSessions = shared.flags('trap-s', { max: 100_000, ttl: DAY })
  const trapIps = shared.flags('trap', { max: 100_000, ttl: DAY })

  // Tự kiểm tra `trust proxy` trên 1000 beacon hợp lệ gần nhất: > 50% IP private → tắt mọi thứ theo IP;
  // > 50% IP datacenter → CDN / LB đứng trước mà thiếu `trust proxy` (mọi khách thành IP của edge) → chỉ cảnh báo.
  // Đủ 1000 mẫu mà IP ổn → chốt: với `trust proxy: true`, beacon giả XFF private không tắt được tín hiệu IP của cả site.
  // ponytail: chờ đủ 100 mẫu để một beacon nội bộ lúc khởi động không tắt nhầm; đổi hạ tầng mà không restart thì không xét lại
  const win = new Uint8Array(1000) // bit 1: private, bit 2: datacenter
  let wi = 0, wn = 0, wPriv = 0, wDc = 0, ipOff = false, ipOk = false, dcWarned = false
  function trackIp(ip) {
    if (ipOk) return
    const v = PRIVATE.test(ip) ? 1 : ipInfo(ip, true).ids.includes('ip.datacenter') ? 2 : 0
    wPriv += (v & 1) - (win[wi] & 1)
    wDc += (v >> 1) - (win[wi] >> 1)
    win[wi] = v
    wi = (wi + 1) % win.length
    if (wn < win.length) wn++
    const off = wn >= 100 && wPriv * 2 > wn
    if (off && !ipOff) report(new Error('bot-server: > 50% beacon có IP private / loopback — kiểm tra `trust proxy`; tạm tắt tín hiệu và giới hạn theo IP'))
    ipOff = off
    if (wn >= 100 && wDc * 2 > wn && !dcWarned) {
      dcWarned = true
      report(new Error('bot-server: > 50% beacon từ IP datacenter — có CDN / load balancer đứng trước mà thiếu `trust proxy`? Mọi khách sẽ dính ip.datacenter và hạn mức chung'))
    }
    if (wn === win.length && !off) ipOk = true
  }

  // ponytail: Array.shift O(n), maxQueue 10k thì ổn; đổi sang ring buffer nếu profiler chỉ ra
  async function drain() {
    while (queue.length) {
      try { await processBeacon(queue.shift()) } catch (e) { report(e) }
    }
    workers--
  }

  const rep = ipReputation({ geoip, cacheDir, lists, report })
  // IP không đáng tin (`trust proxy` sai) → không tra uy tín IP
  const signalsOf = serverSignals({ ranges: rep.ranges, agentKeys: rep.agentKeys, report })
  // Một request tra 2–3 lần (tín hiệu, session, clearance); BlockList quét tuyến tính → nhớ 1 phút (dải IP cập nhật theo ngày)
  const ipCache = new LRUCache({ max: 10_000, ttl: 60_000 })
  const ipInfo = (ip, byIp) => {
    if (!byIp) return { ids: [] }
    let v = ipCache.get(ip)
    if (!v) ipCache.set(ip, (v = rep.check(ip)))
    return v
  }
  const isRelay = (ip, byIp) => byIp && rep.isRelay(ip) // không qua ipInfo: beacon hỏng không phải tra GeoIP / dải cloud
  // mvp2/02 §1: session chỉ dùng được với đúng UA tạo ra nó và đúng ASN lúc tạo. Thiếu GeoIP / ASN → chỉ xét UA.
  // Không dùng tập asns: asns lớn lên theo beacon, nên ai giữ sessionId gửi một beacon từ mạng mới là mở được session ở đó.
  // Người đổi Wi-Fi ↔ 4G giữa chừng chỉ bị challenge (spec chấp nhận).
  // mvp2.1/01 §1: lối ra Private Relay thuộc 3 ASN → không so ASN khi IP hiện tại là relay và session đã từng đi qua relay.
  const usable = (s, ua, ip) => {
    if (ua !== undefined && s.ua !== uaOf(ua)) return false
    if (ip === undefined) return true
    const net = ipInfo(normIp(ip), !ipOff)
    if (net.ids.includes('ip.private-relay') && s.signals?.['ip.private-relay']) return true
    return net.asn == null || s.asn == null || s.asn === net.asn
  }

  const toCounts = (ids) => Object.fromEntries(ids.map((id) => [id, 1]))

  // mvp2/08 §2: tín hiệu của bên dùng phải khai trong extraSignals và không trùng id của package
  const extra = opts.extraSignals ?? {}
  for (const id in extra) if (isBuiltin(id)) report(new Error(`extraSignals: '${id}' trùng id của package — bỏ qua`))
  const declared = (id) => Object.hasOwn(extra, id) && !isBuiltin(id)
  // signals: mảng id hoặc { id: số } → id hợp lệ; id bỏ đi báo onError một lần cho cả lượt
  const userIds = (signals, where) => {
    const ids = Array.isArray(signals) ? signals : Object.keys(signals ?? {})
    const bad = ids.filter((id) => !declared(id))
    if (bad.length) report(new Error(`${where}: bỏ tín hiệu chưa khai trong extraSignals / trùng id của package: ${bad.join(', ')}`))
    return ids.filter(declared)
  }

  // mvp2/03: PoW + clearance. Không có clearanceSecret → tắt hẳn. Phần tử đầu dùng để ký, mọi phần tử dùng để kiểm (xoay khoá).
  const secrets = [opts.clearanceSecret].flat().filter((k) => typeof k == 'string' && k)
  const difficulty = { human: 50_000, suspicious: 500_000, ...opts.challengeDifficulty }
  const clearanceTtl = { session: 30 * 60_000, anonymous: 10 * 60_000, ...opts.clearanceTtl }
  const usedSalts = shared.flags('ch', { max: 100_000, ttl: 5 * 60_000 })
  // /bd/c: mỗi lượt có thể đọc store. Riêng với beacon: người thật cần 1–2 bài / 30 phút (một bot.challenge() ≤ 6 request),
  // còn đây là trần số clearance một IP mua được. mvp2.1/01 §2: hai lớp — chung (×5, mọi lượt, trước khi đọc store) và gốc
  // (lượt không phải session human cùng UA, xét sau khi đã đọc session). CGNAT người thật tới ~300 lượt mới 403. Relay: cả hai ×10.
  const chAll = limiters('rl-ch-all', challengeRateLimitPerIp * 5, 600)
  const chBase = limiters('rl-ch', challengeRateLimitPerIp, 600)
  const over = (lim, ip) => !ipOff && lim(isRelay(ip, true)).consume(ipBucket(ip)).then(() => false, () => true)
  // Lời giải đúng theo IP trong 10 phút: độ khó × 2^(⌊a / 10⌋ + ⌊b / 50⌋), a = lời giải không phải session human cùng UA,
  // b = của session human (mọi tuổi: login.html giải lúc tải trang). Trần CH_MAX (~5–15 s JS). IP relay không đếm.
  // ponytail: chỉ theo ipBucket; bot xoay proxy dân cư không bị tăng (giới hạn đã biết của PoW)
  const CH_STEP = 10, CH_STEP_HUMAN = 50, CH_MAX = 5_000_000
  const MATURE_MS = 10_000 // session trẻ hơn (giờ server, client không giả được) chưa được bài human — chỉ để chọn bài gốc
  const solvedPerIp = shared.limiter('ch-ok', 1, 600), solvedHumanPerIp = shared.limiter('ch-ok-h', 1, 600)
  const mac = (key, s) => createHmac('sha256', key).update(s).digest('base64url')
  const macOk = (s, sig) => typeof sig == 'string' && secrets.some((k) => {
    const a = Buffer.from(mac(k, s)), b = Buffer.from(sig)
    return a.length === b.length && timingSafeEqual(a, b)
  })
  // Clearance không session: gắn IP (không chỉ ASN) và tối đa ANON_USES request — một lời giải không mở cổng cho
  // cả mạng / cả 10 phút. ponytail: hằng số; người dùng ad-blocker vượt mức thì giải lại (~1–2 s, không UI).
  const ANON_USES = 20
  const ipTag = (ip) => sha256('ip\n' + ipBucket(ip)).slice(0, 22)

  // 03 §3: chữ ký, hạn, site, UA, ASN (nếu có GeoIP); sid = session đang dùng, hoặc null khi request không có session hợp lệ
  // (khi đó thêm IP + số lần dùng). Trả true / false.
  async function clearanceOk(token, { site, ua, ip, session, countUse }) {
    const [p, sig] = String(token).split('.')
    if (!p || !macOk(p, sig)) return false
    let c
    try { c = JSON.parse(Buffer.from(p, 'base64url')) } catch { return false }
    if (!(c.exp > Date.now()) || c.site !== site || c.ua !== uaHash(ua)) return false
    const asn = ipInfo(ip, !ipOff).asn
    if (c.asn != null && asn != null && c.asn !== asn && !(c.relay && isRelay(ip, !ipOff))) return false // mvp2.1/01 §1
    if (c.ip !== undefined && c.ip !== ipTag(ip)) return false // không session, hoặc session cấp trên IP datacenter
    if (c.sid !== null) return c.sid === session?.sessionId
    if (session) return false
    return !countUse || (await count(anonUses, sig)) <= ANON_USES
  }

  // packages §5, 00 §4 bước 1: luật UA + header + uy tín IP trên một request — dùng chung cho checkRequest() và middleware().
  // waitDns = false: middleware không chờ DNS xác thực bot tốt (chỉ dùng kết quả đã cache).
  async function requestSignals({ siteId, ip, ua, headers, method, url, waitDns = true }) {
    const origins = typeof siteId == 'string' ? (await sites.fetch(siteId))?.origins : undefined
    const s = await signalsOf({ ip, ua, headers, beacon: false, verifyIp: !ipOff, method, url, waitDns, origins: Array.isArray(origins) ? origins : undefined, siteId })
    return { ids: [...s.ids, ...ipInfo(ip, !ipOff).ids], verifiedBot: s.verifiedBot }
  }

  // 04 §4: bộ đếm cửa sổ cố định, chỉ penalty() để đếm, không chặn
  const counter = (name, duration) => shared.limiter(name, 1, duration)
  const pvPerSession = counter('pv', 60), newPerIp = counter('new-ip', 600), newPerIpUa = counter('new-ipua', 600), leavesPerIpUa = counter('leave-ipua', 600)
  const count = async (rl, key) => (await rl.penalty(key)).consumedPoints
  // 00 §4 bước 2: tần suất theo route, chỉ đếm (ngưỡng theo route nên so ở ngoài)
  const apiPerSession = counter('api-s', 60), apiPerIp = counter('api-ip', 60)
  const anonUses = counter('clr-anon', Math.ceil(clearanceTtl.anonymous / 1000)) // lượt dùng clearance không session, khoá = chữ ký

  // mvp2/05: bộ đếm kết quả login do site báo. Chỉ giữ sha256(siteId + key viết thường), TTL ≤ 15 phút, không ghi vào store.
  const AUTH = { multiKeySession: 5, multiKeyIp: 20, keyTargeted: 5, routeAttempts: 100, routeFailRatio: 0.6, ...opts.authThresholds }
  const afSession = shared.sets('af-s', { max: 100_000, ttl: 600_000 }) // session → key sai
  const afIp = shared.sets('af-i', { max: 100_000, ttl: 600_000 }) // ip → key sai
  const afKey = shared.sets('af-k', { max: 100_000, ttl: 900_000 }) // key → ip sai
  const afRoute = counter('af-r', 900), afRouteFail = counter('af-rf', 900)
  const attackNotified = shared.flags('af-attack', { max: 10_000, ttl: 900_000 }) // onAuthAttack 1 lần / route / 15 phút
  const keyHash = (site, key) => sha256(site + String(key).toLowerCase())
  const isAttack = (attempts, fails) => attempts >= AUTH.routeAttempts && fails / attempts >= AUTH.routeFailRatio
  const reqCtx = new WeakMap() // req → { site, sid, ip, route }: middleware() ghi, reportOutcome() đọc
  let warnedNoBot = false

  // 00 §4 route HTML: trang / beacon load theo site + IP + hash(UA), cửa sổ 10 phút
  const htmlPages = counter('html', 600), htmlNoCookie = counter('html-nc', 600), beaconsPerIpUa = counter('beacon', 600)
  const noScriptNotified = shared.flags('noscript', { max: 100_000, ttl: 600_000 })
  async function htmlCheck(req, res, withCookie) {
    const c = reqCtx.get(req)
    // skip / lỗi / có _bds hợp lệ (khách đã có beacon) / IP không đáng tin / bot tốt đã xác thực (Googlebot… không phải scraper ẩn)
    if (!c || c.sid || !c.ip || c.verified) return
    const ua = uaOf(req.headers['user-agent'])
    const hasCookie = cookieOf(req.headers, '_bdc') !== undefined
    if (withCookie && !hasCookie) addCookie(res, `_bdc=${randomBytes(12).toString('base64url')}; Path=/; HttpOnly; SameSite=Lax`)
    const k = `${c.site}\n${c.ip}\n${uaHash(ua)}`
    const pages = await count(htmlPages, k)
    const noCk = withCookie && !hasCookie ? await count(htmlNoCookie, k) : 0
    if (pages < 20 || (await beaconsPerIpUa.get(k))?.consumedPoints) return
    const noCookie = withCookie && (noCk || (await htmlNoCookie.get(k))?.consumedPoints || 0) >= pages * 0.9
    req.bot.reasons.push('html.no-beacon', ...(noCookie ? ['html.no-cookie'] : []))
    if (await noScriptNotified.claim(k)) {
      try { await onNoScriptTraffic?.({ siteId: c.site, ip: c.ip, ua, pages, ...(withCookie && { noCookie }) }) } catch (e) { report(e) }
    }
  }

  // Luật cấp session (02 C5) và tín hiệu của session mới (04 §4) → ghi thêm một delta không đổi pageviews / thời gian
  async function addSessionSignals(session, now, more = []) {
    const ids = [...more, ...sessionSignals(session, now)]
    if (!ids.length) return null
    const { siteId, sessionId, visitorId, ip, ua, firstSeen, lastSeen } = session
    return store.mergeSession({ siteId, sessionId, visitorId, ip, ua, signals: toCounts(ids), counters: {}, pageviews: 0, leaves: 0, firstSeen, lastSeen })
  }

  // Ghi thêm tín hiệu vào session đã có rồi chấm lại (addSignals, auth.multi-key-session). Trả session sau khi chấm.
  async function pushSignals(session, ids) {
    const more = await addSessionSignals(session, Date.now(), ids)
    return more ? classify(more) : session
  }

  // Chấm điểm (06) → raiseType → onSessionChange nếu nhãn đổi. Trả nhãn sau khi nâng.
  async function classify(session) {
    const v = score(session, opts)
    const raised = await store.raiseType(session, v.type, v.rank, v.score)
    const next = { ...session, score: Math.max(session.score, v.score), ...(raised && { type: v.type, typeRank: v.rank }) }
    if (raised) try { await onSessionChange?.(next, raised.prevType) } catch (e) { report(e) }
    return next
  }

  async function processBeacon({ beacon, headers, rawHeaders, ip, ipUa, byIp, mismatch, extra, url, origins }) {
    const now = Date.now()
    const raw = beacon.signals ?? {}
    const { siteId, sessionId, type } = beacon
    const ua = uaOf(headers['user-agent'])
    // Origin lạ không được dùng để né luật "thiếu Sec-Fetch / Client Hints" của trang HTTP
    // mvp2.1/03 §2: origins của site (cấu hình, client không sửa được) → @authority của chữ ký Web Bot Auth
    const server = await signalsOf({ ip, ua, headers: mismatch ? { ...headers, origin: undefined } : headers, verifyIp: byIp, method: 'POST', url, origins, siteId })
    const net = ipInfo(ip, byIp)
    const relay = net.ids.includes('ip.private-relay') // mvp2.1/01 §1: IP chung của nhiều người → không cờ / bộ đếm theo IP
    const ids = [...extra, ...server.ids, ...net.ids]
    const isLoad = type === 'load' || type === 'load-leave', isLeave = type === 'leave' || type === 'load-leave'
    if (isLoad) {
      ids.push(...loadSignals(raw, headers))
      // Tor Browser cố ý để UTC và ra ở nước khác → không xét tz (08 §2; scoring cũng bỏ nếu ip.tor đến từ beacon khác)
      if (!net.ids.includes('ip.tor')) ids.push(...tzSignals(raw, ua, rep.offsets(net.country)))
    }
    const trapKey = siteId + '\n' + sessionId
    if ((await trapSessions.get(trapKey)) === uaHash(ua)) {
      ids.push('honeypot.link')
      await trapSessions.delete(trapKey)
    }
    // Cờ IP + UA của beacon, và cờ chỉ theo IP (lượt vào bẫy không có UA) áp cho mọi UA cùng IP
    const flagged = async (k) => { const t = await trapIps.get(k); return t !== undefined && t !== sessionId }
    if (byIp && !relay && ((await flagged(ipKey(siteId, ip, ua))) || (await flagged(ipKey(siteId, ip, ''))))) ids.push('honeypot.ip-ua')
    let counters = {}
    let bx = null
    if (isLeave) {
      const l = leaveSignals(raw)
      ids.push(...l.signals)
      counters = l.counters
      // mvp3/02: luật xét trên từng bx (một page view); bx rỗng / sai không lưu
      bx = cleanBx(beacon.bx)
      if (bx) ids.push(...bxSignals(bx, uaFeatures(ua).browser))
    }
    // mvp2/04 §5: báo cáo "form bị spam" theo formType (+ số lượt đã chặn) qua session.counters
    // mvp2.1/03 §1: ck / tp / tr cộng cả khi form sạch — agent điền form không sinh form.* nào
    if (type === 'form') {
      const f = formSignals(raw)
      ids.push(...f)
      counters = clickCounters(raw)
      if (f.length) {
        const ft = typeof raw.formType == 'string' && /^[\w-]{1,32}$/.test(raw.formType) ? raw.formType : 'other'
        Object.assign(counters, { ['form:' + ft]: 1, ...(raw.blocked === true && { formBlocked: 1 }) })
      }
    }

    // Beacon lệch Origin (site khác bắn hộ được) / IP không đáng tin không góp vào bộ đếm theo IP, IP + UA
    const countIp = byIp && !mismatch
    const ipUaKey = siteId + '\n' + ipUa
    if (countIp && isLeave) await leavesPerIpUa.penalty(ipUaKey)
    if (byIp && isLoad) await beaconsPerIpUa.penalty(ipUaKey) // route HTML: IP + UA này có chạy JS
    if (isLoad) {
      const pv = await count(pvPerSession, siteId + '\n' + sessionId + '\n' + uaHash(ua)) // UA khác không đẩy bộ đếm của session gốc
      if (pv > 90) ids.push('rate.pageviews-very-high')
      else if (pv > 30) ids.push('rate.pageviews-high')
    }

    // mvp2/06 §3: giá trị thô của beacon load đầu tiên (store chỉ ghi khi session chưa có)
    // mvp2.1/01 §3: Brave tự khai trong sec-ch-ua (chỉ qua HTTPS) — boolean trong client, không thêm trường session
    const client = isLoad && { ...clientValues(raw), ...(/"Brave"/.test(headers['sec-ch-ua'] ?? '') && { brave: true }) }
    let session = await store.mergeSession({
      siteId, sessionId, visitorId: beacon.visitorId, ip, ua, v: beacon.v,
      ...(isLoad && { headerSig: headerSig(rawHeaders ?? Object.keys(headers).flatMap((k) => [k, ''])), client, ...(typeof raw.tz == 'string' && raw.tz.length <= 64 && { tz: raw.tz }) }),
      asn: net.asn, asnOrg: net.asnOrg, country: net.country,
      signals: toCounts(ids), counters, verifiedBot: server.verifiedBot, ...(bx && { bx }),
      pageviews: isLoad ? 1 : 0,
      leaves: isLeave ? 1 : 0,
      firstSeen: now, lastSeen: now,
    })
    if (!session) { stats.sessionMismatch++; return } // mvp2/02 §1: sessionId đã có với UA khác

    // Session mới = beacon tải trang đầu tiên của nó. ponytail: hai cửa sổ cố định (session mới, leave) không thẳng hàng — đủ cho ngưỡng thô
    const more = []
    // mvp2.1/02 §2: session trả về đã mang client của beacon load đầu → so ngay, không đọc thêm store
    if (client && hwChanged(session.client, client)) more.push('client.state-changed')
    if (countIp && !relay && isLoad && session.pageviews === 1) {
      if ((await count(newPerIp, siteId + '\n' + ipBucket(ip))) > 50) more.push('rate.sessions-per-ip')
      if ((await count(newPerIpUa, ipUaKey)) > 20 && !(await leavesPerIpUa.get(ipUaKey))?.consumedPoints) more.push('rate.single-page-sessions')
    }
    session = (await addSessionSignals(session, now, more)) ?? session
    await classify(session)
  }

  return {
    maxBodyBytes,
    stats,
    /** mvp2/07 §4: ngừng nhận beacon, resolve khi hàng đợi trong RAM đã xử lý xong. Gọi khi SIGTERM, rồi tự flush store của bạn. */
    close() {
      closing ??= (async () => { while (queue.length || workers) await new Promise((r) => setTimeout(r, 10)) })()
      return closing
    },

    /** mvp2/06 §3: bản ghi đặc trưng không PII — bên dùng gọi khi coi session đã kết thúc. */
    toFeatures,

    /** Lượt nạp đầu GeoIP / Tor list xong (thành công hay không). Không cần chờ: trước lúc đó chỉ thiếu tín hiệu ip.*. */
    ready: rep.ready.then(() => {}),

    /** Adapter dùng cho CORS (03 bước 1): origin thuộc một site đã tra gần đây. */
    corsAllowed: (origin) => origins.has(origin),

    /** 03 bước 3–6 và 8. body: chuỗi thô; url: path của endpoint (kiểm chữ ký Web Bot Auth); rawHeaders: req.rawHeaders (headerSig). Luôn resolve, không bao giờ throw. */
    async collect({ body, headers = {}, rawHeaders, ip, url } = {}) {
      try {
        if (closing) return
        ip = normIp(ip)
        const ipb = ipBucket(ip)
        const byIp = !ipOff
        if (byIp && (await badOver(ip, ipb))) return

        const beacon = parse(body)
        if (typeof beacon?.path == 'string') beacon.path = beacon.path.slice(0, 2048) // URL dài không biến khách thành "IP gửi beacon hỏng"
        const site = beacon && validate(beacon) && okVersion(beacon.v) && (await sites.fetch(beacon.siteId))
        if (!site) {
          if (byIp) await bad(ip).lim.consume(ipb).catch(() => {})
          return
        }
        trackIp(ip) // chỉ beacon hợp lệ: POST rác không đẩy được tỷ lệ IP private

        const origin = headers.origin
        // Cùng host qua https luôn hợp lệ (site quên khai www / apex). http:// phải khai trong origins: không thì Origin
        // `http://<host>` giả được miễn luật "thiếu Sec-Fetch" của trang HTTP.
        const mismatch = typeof origin == 'string' && !(Array.isArray(site.origins) && site.origins.includes(origin)) && origin !== 'https://' + headers.host
        // `Origin: null`: sendBeacon (no-cors) trên trang Referrer-Policy: no-referrer (mặc định của helmet) — khách thật gửi được,
        // nên không gắn tín hiệu; site khác cũng tạo được nên vẫn không tin để đếm / ghi cờ theo IP (như Origin lệch)
        const nullOrigin = origin === 'null'
        const ua = uaOf(headers['user-agent'])
        const ipUa = ipb + '\n' + uaHash(ua)
        const relay = isRelay(ip, byIp)
        if (byIp) {
          const over = await limiter(relay).consume(ipb + '\n' + beacon.siteId).then(() => false, () => true)
          if (over) {
            stats.dropped++
            if (!mismatch && !relay) await flooded.set(ipUa, 1) // beacon lệch Origin có thể do site khác bắn hộ → không ghi cờ
            if (onRateLimit && !notified.has(ipb)) {
              notified.set(ipb, true)
              ;(async () => onRateLimit({ ip, ua }))().catch(report)
            }
            return
          }
        }

        const extra = []
        if (mismatch && !nullOrigin) extra.push('server.origin-mismatch')
        if (byIp && !relay && (await flooded.get(ipUa)) !== undefined) extra.push('rate.ip-flood')
        // Kiểm và đẩy vào hàng đợi liền nhau, không await ở giữa: beacon đồng thời không vượt maxQueue.
        // closing kiểm lại: close() có thể đã resolve trong lúc các await ở trên đang chờ
        if (closing) return
        if (queue.length >= maxQueue) { stats.dropped++; return }
        queue.push({ beacon, headers, rawHeaders: Array.isArray(rawHeaders) ? rawHeaders : undefined, ip, ipUa, byIp, mismatch, extra, url, origins: Array.isArray(site.origins) ? site.origins : undefined })
        if (workers < WORKERS) { workers++; setImmediate(drain) }
      } catch (e) {
        report(e)
      }
    },

    /** 05 §Xử lý ở server. Adapter lọc prefetch / cross-site trước khi gọi. Không bao giờ throw. */
    async trapHit({ siteId, ip, ua, token } = {}) {
      try {
        ip = normIp(ip)
        const ipb = ipBucket(ip)
        ua = uaOf(ua)
        if (typeof siteId != 'string' || !siteId || siteId.length > 128) return // như schema beacon: không làm khoá cache / gọi resolveSite
        // Như collect: IP gửi dồn dập siteId lạ không được đẩy site thật khỏi cache / gọi resolveSite mãi
        if (!ipOff && (await badOver(ip, ipb))) return
        if (!(await sites.fetch(siteId))) {
          if (!ipOff) await bad(ip).lim.consume(ipb).catch(() => {})
          return
        }
        // Có hạn mức: vòng lặp curl vào bẫy không biến thành vô số lần ghi DB qua onTrapHit
        if (!ipOff && (await trapLimit.consume(ipb + '\n' + siteId).then(() => false, () => true))) return
        const source = UUID.test(token) ? 'js' : token === 'r' ? 'robots' : 'static'
        const { verifiedBot } = await signalsOf({ ip, ua, verifyIp: !ipOff })
        if (verifiedBot) {
          try { await onTrapHit?.({ siteId, ip, ua, source, verified: true, verifiedBot }) } catch (e) { report(e) }
          return
        }
        if (source === 'js') {
          const k = siteId + '\n' + token
          await trapSessions.set(k, uaHash(ua))
          const s = await store.getSession(siteId, token)
          if (s && s.ua === ua) {
            await trapSessions.delete(k)
            const more = await addSessionSignals(s, Date.now(), ['honeypot.link'])
            if (more) await classify(more)
          }
        }
        // Relay: một crawler dính bẫy không được gắn cờ mọi người dùng Safari iPhone cùng IP (honeypot.link theo session vẫn chạy)
        if (!ipOff && !isRelay(ip, true)) await trapIps.set(ipKey(siteId, ip, ua), source === 'js' ? token : source, ua ? undefined : 3_600_000)
        try { await onTrapHit?.({ siteId, ip, ua, source, verified: false }) } catch (e) { report(e) }
      } catch (e) {
        report(e)
      }
    },

    /**
     * Có thể nâng nhãn: `behavior.no-leave` phụ thuộc thời gian nên xét lại ở đây (06 §Tổng hợp điểm).
     * Truyền `ua` / `ip` của request đang dùng session → lệch UA / ASN thì coi như không có session (null).
     */
    async getVerdict({ siteId, sessionId, visitorId, ua, ip }) {
      let s = sessionId
        ? await store.getSession(siteId, sessionId)
        : await store.findLatestByVisitor(siteId, visitorId, Date.now() - DAY)
      if (!s || s.typeRank < 0 || !usable(s, ua, ip)) return null
      const more = await addSessionSignals(s, Date.now())
      if (more) s = await classify(more)
      return { type: s.type, score: s.score, reasons: Object.keys(s.signals) }
    },

    /**
     * 03 §1 bước 2. null = tắt (không clearanceSecret → 404); false = 403; { retryAfter } khi session chưa được ghi.
     * Session khác UA / đã là bot vẫn nhận bài bình thường, chỉ không bao giờ được cấp clearance (không lộ lý do).
     */
    async issueChallenge({ siteId, sessionId, ua, ip } = {}) {
      if (!secrets.length) return null
      ip = normIp(ip)
      if (await over(chAll, ip)) return false
      if (typeof siteId != 'string' || !(await sites.fetch(siteId))) return false
      ua = uaOf(ua)
      if (sessionId && !UUID.test(sessionId)) return false
      const s = sessionId ? await store.getSession(siteId, sessionId) : null
      const human = !!s && s.typeRank === 0 && s.ua === ua
      // retryAfter trước hạn mức gốc: login.html xin bài trước khi beacon load tới, không phát bài nên chỉ cần chAll (mvp2.1/01 §2)
      if (sessionId && !s) return { retryAfter: 1 }
      if (!human && (await over(chBase, ip))) return false
      const sid = s ? sessionId : ''
      // Một beacon giả là có session human → bài human chỉ cho session đủ tuổi
      let max = human && Date.now() - s.firstSeen >= MATURE_MS ? difficulty.human : difficulty.suspicious
      if (!ipOff && !isRelay(ip, true)) {
        const k = ipBucket(ip)
        const [a, b] = await Promise.all([solvedPerIp.get(k), solvedHumanPerIp.get(k)].map((p) => p.then((x) => x?.consumedPoints ?? 0)))
        max = Math.min(max * 2 ** (Math.floor(a / CH_STEP) + Math.floor(b / CH_STEP_HUMAN)), Math.max(max, CH_MAX))
      }
      const salt = randomBytes(12).toString('hex')
      const challenge = sha256(salt + randomInt(0, max + 1))
      const exp = Date.now() + 5 * 60_000
      return { algorithm: 'SHA-256', challenge, salt, maxNumber: max, signature: mac(secrets[0], [challenge, siteId, sid, exp].join('\n')), exp }
    },

    /** 03 §1 bước 4. null = tắt; false = 403 (sai / hết hạn / đã dùng / session không được cấp); { token, maxAge }. */
    async redeemChallenge({ siteId, sessionId, salt, number, signature, exp, ua, ip } = {}) {
      if (!secrets.length) return null
      ip = normIp(ip)
      ua = uaOf(ua)
      if (await over(chAll, ip)) return false
      const sid = sessionId ?? ''
      // salt đúng dạng issueChallenge sinh ra: không cho dời chữ số từ number sang salt (cùng hash, salt "mới")
      if (typeof siteId != 'string' || typeof salt != 'string' || !/^[0-9a-f]{24}$/.test(salt) || !Number.isInteger(number) || number < 0) return false
      if (!(typeof exp == 'number' && exp > Date.now()) || (sid && !UUID.test(sid))) return false
      const challenge = sha256(salt + number)
      if (!macOk([challenge, siteId, sid, exp].join('\n'), signature)) return false
      if (!(await usedSalts.claim(challenge))) return false // chống dùng lại lời giải theo bài (Redis: dùng chung mọi instance)
      const s = sid ? await store.getSession(siteId, sid) : null
      const ok = !sid || (s && usable(s, ua, ip) && s.type !== 'bot')
      const human = !!s && ok && s.typeRank === 0 // usable() đã so UA
      if (!human && (await over(chBase, ip))) return false
      if (!ok) return false
      const net = ipInfo(ip, !ipOff)
      const relay = net.ids.includes('ip.private-relay')
      if (!ipOff && !relay) await (human ? solvedHumanPerIp : solvedPerIp).penalty(ipBucket(ip))
      const maxAge = sid ? clearanceTtl.session : clearanceTtl.anonymous
      // Không session, hoặc IP datacenter (một ASN cloud = cả AWS / GCP, gắn ASN không giữ được gì) → gắn cả IP
      const byIpTag = !sid || net.ids.includes('ip.datacenter')
      const p = Buffer.from(JSON.stringify({ site: siteId, sid: sid || null, ua: uaHash(ua), asn: net.asn ?? null, ...(byIpTag && { ip: ipTag(ip) }), ...(relay && { relay: true }), exp: Date.now() + maxAge })).toString('base64url')
      return { token: p + '.' + mac(secrets[0], p), maxAge }
    },

    /**
     * mvp2/05: site báo kết quả login, gọi sau middleware(). Không throw, không chờ.
     * key: định danh tài khoản — chỉ hash của nó vào bộ đếm có TTL.
     */
    reportOutcome(req, { ok, key } = {}) {
      const c = req && reqCtx.get(req)
      if (!c) {
        // Có req.bot mà không có ngữ cảnh = request bị skip → bỏ qua lặng lẽ
        if (!req?.bot && !warnedNoBot) { warnedNoBot = true; report(new Error('reportOutcome: không có req.bot — mount bot.middleware() trước route này')) }
        return
      }
      ;(async () => {
        const { site, sid, ip, route, relay } = c
        const rk = `${site}\n${route}`
        const attempts = await count(afRoute, rk)
        const fails = ok ? (await afRouteFail.get(rk))?.consumedPoints ?? 0 : await count(afRouteFail, rk)
        if (isAttack(attempts, fails) && (await attackNotified.claim(rk))) {
          try { await onAuthAttack?.({ siteId: site, route, attempts, failRatio: fails / attempts }) } catch (e) { report(e) }
        }
        if (ok || key == null || key === '') return
        const kh = keyHash(site, key)
        if (ip) await Promise.all([relay ? null : afIp.add(`${site}\n${ip}`, kh), afKey.add(`${site}\n${kh}`, ip)]) // relay: không auth.multi-key-ip
        if (sid && (await afSession.add(`${site}\n${sid}`, kh)) >= AUTH.multiKeySession) {
          const s = await store.getSession(site, sid)
          if (s) await pushSignals(s, ['auth.multi-key-session'])
        }
      })().catch(report)
    },

    /**
     * mvp2/08 §2: nạp tín hiệu bên dùng (đã khai trong extraSignals) vào session rồi chấm lại — có thể nâng nhãn.
     * signals: mảng id hoặc { id: số }. Trả { type, score, reasons } hoặc null nếu không có session.
     */
    async addSignals({ siteId, sessionId, signals } = {}) {
      let s = typeof sessionId == 'string' ? await store.getSession(siteId, sessionId) : null
      if (!s) return null
      const ids = userIds(signals, 'addSignals')
      if (ids.length) s = await pushSignals(s, ids)
      return { type: s.type, score: s.score, reasons: Object.keys(s.signals) }
    },

    /** Không đọc / ghi store. Luật header chỉ chạy khi có `headers`. */
    async checkRequest({ siteId, ip, ua, headers, signals, method, url } = {}) {
      ua = uaOf(typeof ua == 'string' ? ua : headers?.['user-agent'])
      const r = await requestSignals({ siteId, ip: normIp(ip), ua, headers, method, url })
      const sig = { ...toCounts(userIds(signals, 'checkRequest')), ...toCounts(r.ids) }
      const { type, score: sc } = score({ signals: sig, verifiedBot: r.verifiedBot }, opts)
      return { type, score: sc, reasons: Object.keys(sig), ...(type === 'good-bot' && rep.isAgent(r.verifiedBot) && { agent: true }) }
    },

    /**
     * 00 §4: middleware kiểu Express / Connect, luôn gắn `req.bot = { type, score, reasons, cleared }` rồi gọi next(). Không chặn.
     * siteId: chuỗi hoặc (req) => chuỗi. skip(req) → 'skipped'. apiRateLimit: { session, ip } | (req) => { session, ip } | null.
     */
    middleware({ siteId, skip, apiRateLimit = opts.apiRateLimit, authKey = opts.authKey, html } = {}) {
      if (!siteId) throw new TypeError('middleware: cần `siteId`')
      async function judge(req) {
        if (skip?.(req)) return SKIPPED()
        const headers = req.headers ?? {}
        const site = typeof siteId == 'function' ? siteId(req) : siteId
        const ua = uaOf(headers['user-agent'])
        const ip = normIp(req.ip ?? req.socket?.remoteAddress)
        const url = req.originalUrl ?? req.url ?? ''
        // Bước 3: X-Bot-Session, không có thì cookie _bds. Chỉ dùng khi cùng UA (và cùng ASN nếu có GeoIP).
        const sid = headers['x-bot-session'] ?? cookieOf(headers, '_bds')
        let [r, s] = await Promise.all([
          requestSignals({ siteId: site, ip, ua, headers, method: req.method, url, waitDns: false }),
          UUID.test(sid) ? store.getSession(site, sid) : null,
        ])
        const ids = [...r.ids]
        if (s && !usable(s, ua, ip)) { s = null; ids.push('api.session-mismatch') }
        if (!s) ids.push('api.no-session')

        // Bước 2: theo route (baseUrl + path, không query). shortcut: path có id (/items/123) đếm riêng từng id — gom theo req.route nếu cần
        const route = (req.baseUrl ?? '') + (req.path ?? url.split('?')[0])
        const lim = typeof apiRateLimit == 'function' ? apiRateLimit(req) : apiRateLimit
        const key = authKey?.(req)
        const ipb = ipBucket(ip), rk = `${site}\n${route}`, points = (p) => p.then((x) => x?.consumedPoints ?? 0)
        const relay = isRelay(ip, !ipOff) // mvp2.1/01 §1: không api.burst-ip / auth.multi-key-ip theo IP relay
        // Các bộ đếm độc lập → song song: Redis chậm 30 ms là 30 ms, không phải 6 × 30 ms (00 §6)
        const [perSession, perIp, keysOfIp, ipsOfKey, attempts, fails] = await Promise.all([
          lim !== null && s ? count(apiPerSession, `${site}\n${s.sessionId}\n${route}`) : 0,
          lim !== null && !ipOff && !relay ? count(apiPerIp, `${site}\n${ipb}\n${route}`) : 0,
          // mvp2/05: từ kết quả login đã báo → có hiệu lực từ request kế tiếp. multi-key-session nằm sẵn trong session.
          ipOff || relay ? 0 : afIp.size(`${site}\n${ipb}`),
          key != null && key !== '' ? afKey.size(`${site}\n${keyHash(site, key)}`) : 0,
          points(afRoute.get(rk)),
          points(afRouteFail.get(rk)),
        ])
        if (perSession > (lim?.session ?? 120)) ids.push('api.burst-session')
        if (perIp > (lim?.ip ?? 600)) ids.push('api.burst-ip')
        reqCtx.set(req, { site, sid: s?.sessionId, ip: ipOff ? null : ipb, route, relay, verified: !!r.verifiedBot })
        if (keysOfIp >= AUTH.multiKeyIp) ids.push('auth.multi-key-ip')
        if (ipsOfKey >= AUTH.keyTargeted) ids.push('auth.key-targeted')
        if (attempts && isAttack(attempts, fails)) ids.push('auth.route-attack')

        // Bước 5 (03 §3): X-Bot-Clearance, không có thì cookie _bdk. Không đổi type / score (trọng số 0).
        const token = headers['x-bot-clearance'] ?? cookieOf(headers, '_bdk')
        const cleared = !!secrets.length && !!token && (await clearanceOk(token, { site, ua, ip, session: s, countUse: !html }))
        if (secrets.length && token) ids.push(cleared ? 'challenge.passed' : 'challenge.invalid')

        // Bước 4: tín hiệu session + request, mỗi id một lần. Chỉ tính trong bộ nhớ, không ghi gì vào session.
        const sig = { ...s?.signals, ...toCounts(s ? sessionSignals(s, Date.now()) : []), ...toCounts(ids) }
        const vb = r.verifiedBot ?? s?.verifiedBot
        const v = score({ signals: sig, verifiedBot: vb }, opts)
        const type = !s ? (v.type === 'bot' ? 'bot' : 'unknown') : s.typeRank > v.rank ? s.type : v.type // nhãn session chỉ nâng
        // mvp2.1/03 §3: agent hành động thay một người (Web Bot Auth kind 'agent'); type vẫn là good-bot
        return { type, score: v.score, reasons: Object.keys(sig), cleared, ...(type === 'good-bot' && rep.isAgent(vb) && { agent: true }) }
      }
      return async (req, res, next) => {
        if (html && !isPage(req)) { req.bot = SKIPPED(); return next() }
        try { req.bot = await judge(req) } catch (e) {
          report(e)
          req.bot = { type: 'unknown', score: 0, reasons: ['api.no-session'], cleared: false }
        }
        // Chỉ báo cáo qua hook + reason trọng số 0: không ghi session, không chặn
        if (html) try { await htmlCheck(req, res, !!html.cookie) } catch (e) { report(e) }
        next()
      }
    },
  }
}
