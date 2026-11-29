import { LRUCache } from 'lru-cache'
import { toFeatures } from './features.js'
import { serverSignals } from './signals/server.js'
import { ipReputation } from './signals/ip-reputation.js'
import { sharedState } from './store/shared-state.js'
import { proxyTrust } from './core/proxy-trust.js'
import { sessions as createSessions } from './core/sessions.js'
import { beacons } from './core/beacons.js'
import { challenges } from './core/challenge.js'
import { authAttack } from './core/auth-attack.js'
import { requests } from './core/requests.js'

const MINUTE = 60_000

/**
 * packages.md §5: dựng mọi module trong core/ trên cùng một ngữ cảnh
 * (store, bộ đếm, uy tín IP) rồi gom thành API công khai.
 */
export function createBotServer(opts = {}) {
  const { store, resolveSite, onError, maxBodyBytes = 8192, geoip, cacheDir, lists, redis } = opts
  if (!store || !resolveSite) throw new TypeError('createBotServer: cần `store` và `resolveSite`')

  const report = (err) => {
    try { onError?.(err) } catch {}
  }

  // Bước 4: cache cả null (false). fetch() gộp các lượt tra trùng đang chờ.
  const origins = new LRUCache({ max: 10_000, ttl: 5 * MINUTE }) // origin của các site đã tra → CORS (adapter)
  const sites = new LRUCache({
    max: 10_000,
    ttl: 5 * MINUTE,
    fetchMethod: async (siteId) => {
      const site = (await resolveSite(siteId)) ?? false
      if (Array.isArray(site?.origins)) {
        for (const o of site.origins) origins.set(o, true)
      }
      return site
    },
  })

  // mvp2/07 §1: bộ đếm và cờ qua một chỗ — RAM, hoặc Redis khi bên dùng truyền `redis`.
  // Bản RAM: mỗi lần gọi limiter() là một bộ đếm mới → bộ đếm dùng ở nhiều module phải tạo một lần ở đây.
  const shared = sharedState({ redis, report })

  // mvp2.1/01 §1: IP iCloud Private Relay (nhiều người chung một IP) → hạn mức ×10, bộ đếm riêng.
  // Trả về (relay) => limiter.
  const limiters = (name, points, duration) => {
    const normal = shared.limiter(name, points, duration)
    const relayed = shared.limiter(name + '-pr', points * 10, duration)
    return (relay) => (relay ? relayed : normal)
  }

  // 04 §4: bộ đếm cửa sổ cố định, chỉ penalty() để đếm, không chặn
  const counter = (name, duration) => shared.limiter(name, 1, duration)

  const rep = ipReputation({ geoip, cacheDir, lists, report })
  const signalsOf = serverSignals({ ranges: rep.ranges, agentKeys: rep.agentKeys, report })

  // Một request tra 2–3 lần (tín hiệu, session, clearance); BlockList quét tuyến tính
  // → nhớ 1 phút (dải IP cập nhật theo ngày)
  const ipCache = new LRUCache({ max: 10_000, ttl: MINUTE })

  // IP không đáng tin (`trust proxy` sai) → byIp = false, không tra uy tín IP
  const ipInfo = (ip, byIp) => {
    if (!byIp) return { ids: [] }
    let info = ipCache.get(ip)
    if (!info) ipCache.set(ip, (info = rep.check(ip)))
    return info
  }

  // Không qua ipInfo: beacon hỏng không phải tra GeoIP / dải cloud
  const isRelay = (ip, byIp) => byIp && rep.isRelay(ip)

  const trust = proxyTrust({ ipInfo, report })

  const ctx = {
    opts,
    store,
    report,
    sites,
    shared,
    limiters,
    counter,
    rep,
    signalsOf,
    ipInfo,
    isRelay,
    trust,
    // 00 §4 route HTML: beacon load theo site + IP + hash(UA) — beacon ghi, middleware html đọc
    beaconsPerIpUa: counter('beacon', 600),
    // mvp4/01 §1: lượt tải CSS mồi theo IP + hash(UA) — h.asset ghi, middleware html đọc
    assetsPerIpUa: counter('asset', 600),
  }
  ctx.sessions = createSessions(ctx)
  ctx.challenge = challenges(ctx)
  ctx.auth = authAttack(ctx)

  const ingest = beacons(ctx)
  const request = requests(ctx)
  const { sessions, challenge } = ctx

  return {
    maxBodyBytes,
    stats: ingest.stats,
    close: ingest.close,

    /** mvp2/06 §3: bản ghi đặc trưng không PII — bên dùng gọi khi coi session đã kết thúc. */
    toFeatures,

    /** Lượt nạp đầu GeoIP / Tor list xong (thành công hay không). Không cần chờ: trước lúc đó chỉ thiếu tín hiệu ip.*. */
    ready: rep.ready.then(() => {}),

    /** Adapter dùng cho CORS (03 bước 1): origin thuộc một site đã tra gần đây. */
    corsAllowed: (origin) => origins.has(origin),

    collect: ingest.collect,
    trapHit: ingest.trapHit,
    assetHit: request.assetHit,
    getVerdict: sessions.getVerdict,
    addSignals: sessions.addSignals,
    issueChallenge: challenge.issueChallenge,
    redeemChallenge: challenge.redeemChallenge,
    reportOutcome: request.reportOutcome,
    checkRequest: request.checkRequest,
    middleware: request.middleware,
  }
}
