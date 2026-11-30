import { randomBytes } from 'node:crypto'
import { score, toCounts } from '../scoring.js'
import { sessionSignals } from '../signals/client.js'
import { count, points } from '../store/shared-state.js'
import { UUID, addCookie, cookieOf, ipBucket, isPage, normIp, uaHash, uaOf } from './net.js'

const SKIPPED = () => ({ type: 'skipped', score: 0, reasons: [], cleared: false })
const FAILED = () => ({ type: 'unknown', score: 0, reasons: ['api.no-session'], cleared: false })

// mvp2.1/03 §3: agent hành động thay một người (Web Bot Auth kind 'agent'); type vẫn là good-bot
const agentFlag = (type, rep, verifiedBot) => type === 'good-bot' && rep.isAgent(verifiedBot) && { agent: true }

/** 00 §4: chấm request (checkRequest / middleware), route HTML không chạy JS, báo kết quả login (reportOutcome). */
export function requests(ctx) {
  const { opts, store, report, sites, shared, counter, rep, signalsOf, ipInfo, isRelay, trust } = ctx
  const { sessions, challenge, auth, beaconsPerIpUa, assetsPerIpUa } = ctx
  const { onNoScriptTraffic, assetPath = '/_s/site.css' } = opts
  // URL riêng mỗi lần render: service worker / cache trình duyệt không trả lại CSS mồi thay server. Không kiểm r
  const assetTag = () => `<link rel="stylesheet" href="${assetPath}?r=${randomBytes(6).toString('base64url')}">`

  // 00 §4 bước 2: tần suất theo route, chỉ đếm (ngưỡng theo route nên so ở ngoài)
  const apiPerSession = counter('api-s', 60)
  const apiPerIp = counter('api-ip', 60)
  // 00 §4 route HTML: trang / beacon load theo site + IP + hash(UA), cửa sổ 10 phút
  const htmlPages = counter('html', 600)
  const htmlNoCookie = counter('html-nc', 600)
  const htmlAll = counter('html-all', 600) // mvp4/01 §1: html.no-assets đếm cả request có session
  const noScriptNotified = shared.flags('noscript', { max: 100_000, ttl: 600_000 })

  // req → { site, sid, ip, route, relay, verified }: middleware() ghi, reportOutcome() / htmlCheck() đọc
  const reqCtx = new WeakMap()
  let warnedNoBot = false

  // packages §5, 00 §4 bước 1: luật UA + header + uy tín IP trên một request — dùng chung cho checkRequest() và middleware().
  // waitDns = false: middleware không chờ DNS xác thực bot tốt (chỉ dùng kết quả đã cache).
  async function requestSignals({ siteId, ip, ua, headers, method, url, waitDns = true }) {
    // resolveSite lỗi: báo onError, chấm tiếp như site chưa khai origins (checkRequest không ném)
    const site = typeof siteId == 'string' ? await sites.fetch(siteId).catch(report) : undefined
    const origins = Array.isArray(site?.origins) ? site.origins : undefined
    const verifyIp = !trust.off
    const s = await signalsOf({ ip, ua, headers, beacon: false, verifyIp, method, url, waitDns, origins, siteId })
    return { ids: [...s.ids, ...ipInfo(ip, verifyIp).ids], verifiedBot: s.verifiedBot }
  }

  // Bước 2: theo route. Các bộ đếm độc lập → song song: Redis chậm 30 ms là 30 ms, không phải 6 × 30 ms (00 §6)
  async function rateSignals(req, { site, session, route, ipb, relay, apiRateLimit, authKey }) {
    const lim = typeof apiRateLimit == 'function' ? apiRateLimit(req) : apiRateLimit
    const byIp = !trust.off && !relay // mvp2.1/01 §1: không api.burst-ip / auth.multi-key-ip theo IP relay
    const [perSession, perIp, authIds] = await Promise.all([
      lim !== null && session ? count(apiPerSession, `${site}\n${session.sessionId}\n${route}`) : 0,
      lim !== null && byIp ? count(apiPerIp, `${site}\n${ipb}\n${route}`) : 0,
      auth.signals({ site, ipb, route, key: authKey?.(req), byIp }),
    ])

    const ids = []
    if (perSession > (lim?.session ?? 120)) ids.push('api.burst-session')
    if (perIp > (lim?.ip ?? 600)) ids.push('api.burst-ip')
    return [...ids, ...authIds]
  }

  // html.no-beacon: IP + UA ≥ 20 trang không session mà không có beacon nào → scraper không chạy JS. Trả { noCookie } / null
  async function noBeacon(req, res, k, withCookie) {
    const missingCookie = withCookie && cookieOf(req.headers, '_bdc') === undefined
    if (missingCookie) {
      addCookie(res, `_bdc=${randomBytes(12).toString('base64url')}; Path=/; HttpOnly; SameSite=Lax`)
    }

    const pages = await count(htmlPages, k)
    const noCk = missingCookie ? await count(htmlNoCookie, k) : 0
    if (pages < 20 || (await points(beaconsPerIpUa, k))) return null

    return { noCookie: withCookie && (noCk || (await points(htmlNoCookie, k))) >= pages * 0.9 }
  }

  // Route HTML. mvp4/01 §1: html.no-assets (≥ 20 trang, không tải CSS mồi → không phải trình duyệt) xét độc lập với
  // beacon và _bds: một beacon giả không miễn được. Chỉ báo cáo qua hook + reason trọng số 0: không ghi session, không chặn.
  async function htmlCheck(req, res, withCookie) {
    const c = reqCtx.get(req)
    // skip / lỗi / IP không đáng tin / bot tốt đã xác thực / bot tự khai tên (coccocbot, bot xem trước link):
    // luật tìm scraper giấu mặt, bot tự khai đã có nhãn declared-bot
    const declared = req.bot.reasons.some((r) => r === 'ua.known-bot' || r === 'ua.ai-crawler')
    if (!c || !c.ip || c.verified || declared) return
    // Trình duyệt prefetch HTML mà chưa tải CSS
    const h = req.headers
    if (/prefetch|prerender/i.test(`${h['sec-purpose'] ?? ''} ${h.purpose ?? ''}`)) return

    const ua = uaOf(h['user-agent'])
    const uah = uaHash(ua)
    const k = `${c.site}\n${c.ip}\n${uah}`
    // Có _bds hợp lệ = khách đã có beacon → không xét html.no-beacon
    const [pages, nb] = await Promise.all([count(htmlAll, k), c.sid ? null : noBeacon(req, res, k, withCookie)])
    // shortcut: khoá CSS mồi không có site (đường dẫn cố định không mang siteId), nhiều site chung một bot-server
    // thì tải CSS ở site này miễn cả site kia — thêm siteId vào assetTag nếu cần tách
    const noAssets = pages >= 20 && !(await points(assetsPerIpUa, `${c.ip}\n${uah}`))
    if (nb) req.bot.reasons.push('html.no-beacon', ...(nb.noCookie ? ['html.no-cookie'] : []))
    if (noAssets) req.bot.reasons.push('html.no-assets')
    if (!nb && !noAssets) return

    if (await noScriptNotified.claim(k)) {
      try {
        const cookie = withCookie && nb && { noCookie: nb.noCookie }
        await onNoScriptTraffic?.({ siteId: c.site, ip: c.ip, ua, pages, noAssets, noBeacon: !!nb, ...cookie })
      } catch (e) {
        report(e)
      }
    }
  }

  return {
    /** mvp4/01 §1: một lượt tải CSS mồi (h.asset). IP không đáng tin / thiếu UA → không đếm. Không đọc store, không throw. */
    async assetHit({ ip, ua } = {}) {
      ip = normIp(ip)
      ua = uaOf(ua)
      if (trust.off || !ip || !ua) return
      try { await assetsPerIpUa.penalty(`${ipBucket(ip)}\n${uaHash(ua)}`) } catch (e) { report(e) }
    },

    /**
     * mvp2/05: site báo kết quả login, gọi sau middleware(). Không throw, không chờ.
     * key: định danh tài khoản — chỉ hash của nó vào bộ đếm có TTL.
     */
    reportOutcome(req, { ok, key } = {}) {
      const c = req && reqCtx.get(req)
      if (!c) {
        // Có req.bot mà không có ngữ cảnh = request bị skip → bỏ qua lặng lẽ
        if (!req?.bot && !warnedNoBot) {
          warnedNoBot = true
          report(new Error('reportOutcome: không có req.bot — mount bot.middleware() trước route này'))
        }
        return
      }
      auth.record(c, { ok, key }).catch(report)
    },

    /** Không đọc / ghi store. Luật header chỉ chạy khi có `headers`. */
    async checkRequest({ siteId, ip, ua, headers, signals, method, url } = {}) {
      ua = uaOf(typeof ua == 'string' ? ua : headers?.['user-agent'])
      const r = await requestSignals({ siteId, ip: normIp(ip), ua, headers, method, url })
      const sig = { ...toCounts(sessions.userIds(signals, 'checkRequest')), ...toCounts(r.ids) }
      const { type, score: sc } = score({ signals: sig, verifiedBot: r.verifiedBot }, opts)
      return { type, score: sc, reasons: Object.keys(sig), ...agentFlag(type, rep, r.verifiedBot) }
    },

    /**
     * 00 §4: middleware kiểu Express / Connect, luôn gắn `req.bot = { type, score, reasons, cleared }` rồi gọi next().
     * Không chặn. siteId: chuỗi hoặc (req) => chuỗi. skip(req) → 'skipped'.
     * apiRateLimit: { session, ip } | (req) => { session, ip } | null.
     * anonymousClearance: false → clearance không session không tính là cleared (route dữ liệu quý, mvp4/00 T4.7).
     */
    middleware({
      siteId,
      skip,
      apiRateLimit = opts.apiRateLimit,
      authKey = opts.authKey,
      html,
      anonymousClearance = true,
    } = {}) {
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
        if (s && !sessions.usable(s, ua, ip)) {
          s = null
          ids.push('api.session-mismatch')
        }
        if (!s) ids.push('api.no-session')

        // Route = baseUrl + path, không query; 256 ký tự đầu: path dài ngẫu nhiên không giữ được RAM qua khoá bộ đếm.
        // shortcut: path có id (/items/123) đếm riêng từng id — gom theo req.route nếu cần
        const route = ((req.baseUrl ?? '') + (req.path ?? url.split('?')[0])).slice(0, 256)
        const ipb = ipBucket(ip)
        const relay = isRelay(ip, !trust.off)
        ids.push(...(await rateSignals(req, { site, session: s, route, ipb, relay, apiRateLimit, authKey })))
        reqCtx.set(req, {
          site,
          sid: s?.sessionId,
          ip: trust.off ? null : ipb,
          route,
          relay,
          verified: !!r.verifiedBot,
        })

        // Bước 5 (03 §3): X-Bot-Clearance, không có thì cookie _bdk. Không đổi type / score (trọng số 0).
        const token = headers['x-bot-clearance'] ?? cookieOf(headers, '_bdk')
        // mvp4/00 T4.7: anonymousClearance false → token không session hợp lệ: cleared = false, không thêm reason
        const ok = challenge.enabled && token
          ? await challenge.clearanceOk(token, {
            site, ua, ip,
            session: s,
            countUse: !html,
            anonymous: anonymousClearance,
          })
          : undefined
        const cleared = ok === true
        if (ok != null) ids.push(ok ? 'challenge.passed' : 'challenge.invalid')

        // Bước 4: tín hiệu session + request, mỗi id một lần. Chỉ tính trong bộ nhớ, không ghi gì vào session.
        const sig = { ...s?.signals, ...toCounts(s ? sessionSignals(s, Date.now()) : []), ...toCounts(ids) }
        const vb = r.verifiedBot ?? s?.verifiedBot
        const v = score({ signals: sig, verifiedBot: vb }, opts)
        // Không session: chỉ 'bot' hoặc 'unknown'. Có session: nhãn session chỉ nâng, không hạ.
        let type = v.type
        if (!s) type = v.type === 'bot' ? 'bot' : 'unknown'
        else if (s.typeRank > v.rank) type = s.type
        return { type, score: v.score, reasons: Object.keys(sig), cleared, ...agentFlag(type, rep, vb) }
      }

      return async (req, res, next) => {
        if (html && !isPage(req)) {
          req.bot = SKIPPED()
          return next()
        }

        try {
          req.bot = await judge(req)
        } catch (e) {
          report(e)
          req.bot = FAILED()
        }

        if (html) {
          req.bot.assetTag = assetTag() // mvp4/01 §1: site in vào <head> của layout
          try { await htmlCheck(req, res, !!html.cookie) } catch (e) { report(e) }
        }
        next()
      }
    },
  }
}
