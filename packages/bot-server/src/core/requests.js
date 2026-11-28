import { randomBytes } from 'node:crypto'
import { score, toCounts } from '../scoring.js'
import { sessionSignals } from '../signals/client.js'
import { count } from '../store/shared-state.js'
import { UUID, addCookie, cookieOf, ipBucket, isPage, normIp, uaHash, uaOf } from './net.js'

const SKIPPED = () => ({ type: 'skipped', score: 0, reasons: [], cleared: false })
const FAILED = () => ({ type: 'unknown', score: 0, reasons: ['api.no-session'], cleared: false })

// mvp2.1/03 §3: agent hành động thay một người (Web Bot Auth kind 'agent'); type vẫn là good-bot
const agentFlag = (type, rep, verifiedBot) => type === 'good-bot' && rep.isAgent(verifiedBot) && { agent: true }

/** 00 §4: chấm request (checkRequest / middleware), route HTML không chạy JS, báo kết quả login (reportOutcome). */
export function requests(ctx) {
  const { opts, store, report, sites, shared, counter, rep, signalsOf, ipInfo, isRelay, trust } = ctx
  const { sessions, challenge, auth, beaconsPerIpUa } = ctx
  const { onNoScriptTraffic } = opts

  // 00 §4 bước 2: tần suất theo route, chỉ đếm (ngưỡng theo route nên so ở ngoài)
  const apiPerSession = counter('api-s', 60)
  const apiPerIp = counter('api-ip', 60)
  // 00 §4 route HTML: trang / beacon load theo site + IP + hash(UA), cửa sổ 10 phút
  const htmlPages = counter('html', 600)
  const htmlNoCookie = counter('html-nc', 600)
  const noScriptNotified = shared.flags('noscript', { max: 100_000, ttl: 600_000 })

  // req → { site, sid, ip, route, relay, verified }: middleware() ghi, reportOutcome() / htmlCheck() đọc
  const reqCtx = new WeakMap()
  let warnedNoBot = false

  // packages §5, 00 §4 bước 1: luật UA + header + uy tín IP trên một request — dùng chung cho checkRequest() và middleware().
  // waitDns = false: middleware không chờ DNS xác thực bot tốt (chỉ dùng kết quả đã cache).
  async function requestSignals({ siteId, ip, ua, headers, method, url, waitDns = true }) {
    const site = typeof siteId == 'string' ? await sites.fetch(siteId) : undefined
    const origins = Array.isArray(site?.origins) ? site.origins : undefined
    const s = await signalsOf({ ip, ua, headers, beacon: false, verifyIp: !trust.off, method, url, waitDns, origins, siteId })
    return { ids: [...s.ids, ...ipInfo(ip, !trust.off).ids], verifiedBot: s.verifiedBot }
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

  // Route HTML: nhiều trang từ một IP + UA mà không có beacon nào → scraper không chạy JS.
  // Chỉ báo cáo qua hook + reason trọng số 0: không ghi session, không chặn.
  async function htmlCheck(req, res, withCookie) {
    const c = reqCtx.get(req)
    // skip / lỗi / có _bds hợp lệ (khách đã có beacon) / IP không đáng tin / bot tốt đã xác thực (Googlebot… không phải scraper ẩn)
    if (!c || c.sid || !c.ip || c.verified) return

    const ua = uaOf(req.headers['user-agent'])
    const hasCookie = cookieOf(req.headers, '_bdc') !== undefined
    if (withCookie && !hasCookie) {
      addCookie(res, `_bdc=${randomBytes(12).toString('base64url')}; Path=/; HttpOnly; SameSite=Lax`)
    }

    const k = `${c.site}\n${c.ip}\n${uaHash(ua)}`
    const pages = await count(htmlPages, k)
    const noCk = withCookie && !hasCookie ? await count(htmlNoCookie, k) : 0
    if (pages < 20 || (await beaconsPerIpUa.get(k))?.consumedPoints) return

    const noCookie = withCookie && (noCk || (await htmlNoCookie.get(k))?.consumedPoints || 0) >= pages * 0.9
    req.bot.reasons.push('html.no-beacon', ...(noCookie ? ['html.no-cookie'] : []))

    if (await noScriptNotified.claim(k)) {
      try {
        await onNoScriptTraffic?.({ siteId: c.site, ip: c.ip, ua, pages, ...(withCookie && { noCookie }) })
      } catch (e) {
        report(e)
      }
    }
  }

  return {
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
    middleware({ siteId, skip, apiRateLimit = opts.apiRateLimit, authKey = opts.authKey, html, anonymousClearance = true } = {}) {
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

        // Route = baseUrl + path, không query.
        // shortcut: path có id (/items/123) đếm riêng từng id — gom theo req.route nếu cần
        const route = (req.baseUrl ?? '') + (req.path ?? url.split('?')[0])
        const ipb = ipBucket(ip)
        const relay = isRelay(ip, !trust.off)
        ids.push(...(await rateSignals(req, { site, session: s, route, ipb, relay, apiRateLimit, authKey })))
        reqCtx.set(req, { site, sid: s?.sessionId, ip: trust.off ? null : ipb, route, relay, verified: !!r.verifiedBot })

        // Bước 5 (03 §3): X-Bot-Clearance, không có thì cookie _bdk. Không đổi type / score (trọng số 0).
        const token = headers['x-bot-clearance'] ?? cookieOf(headers, '_bdk')
        // mvp4/00 T4.7: anonymousClearance false → token không session hợp lệ: cleared = false, không thêm reason
        const ok = challenge.enabled && !!token
          ? await challenge.clearanceOk(token, { site, ua, ip, session: s, countUse: !html, anonymous: anonymousClearance })
          : undefined
        const cleared = ok === true
        if (ok != null) ids.push(ok ? 'challenge.passed' : 'challenge.invalid')

        // Bước 4: tín hiệu session + request, mỗi id một lần. Chỉ tính trong bộ nhớ, không ghi gì vào session.
        const sig = { ...s?.signals, ...toCounts(s ? sessionSignals(s, Date.now()) : []), ...toCounts(ids) }
        const vb = r.verifiedBot ?? s?.verifiedBot
        const v = score({ signals: sig, verifiedBot: vb }, opts)
        // Không session: chỉ 'bot' hoặc 'unknown'. Có session: nhãn session chỉ nâng, không hạ.
        const type = !s ? (v.type === 'bot' ? 'bot' : 'unknown') : s.typeRank > v.rank ? s.type : v.type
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
          try { await htmlCheck(req, res, !!html.cookie) } catch (e) { report(e) }
        }
        next()
      }
    },
  }
}
