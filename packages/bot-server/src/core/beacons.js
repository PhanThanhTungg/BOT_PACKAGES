import { LRUCache } from 'lru-cache'
import { count, limited, points } from '../store/shared-state.js'
import {
  NAV_THRESHOLDS,
  clickCounters,
  formSignals,
  hwChanged,
  loadSignals,
  leaveSignals,
  navDirectEntry,
  tzSignals,
} from '../signals/client.js'
import { bxSignals, cleanBx } from '../signals/behavior-detail.js'
import { clientValues, headerSig, uaFeatures } from '../features.js'
import { toCounts } from '../scoring.js'
import { UUID, ipBucket, ipKey, normIp, uaHash, uaOf } from './net.js'
import { okVersion, parse, validate } from './payload.js'

const DAY = 86_400_000
const BAD_PER_MIN = 60

// mvp2/04 §5: báo cáo "form bị spam" theo formType (+ số lượt đã chặn) qua session.counters.
// mvp2.1/03 §1: ck / tp / tr cộng cả khi form sạch — agent điền form không sinh form.* nào.
function formCounters(raw, formIds) {
  const counters = clickCounters(raw)
  if (!formIds.length) return counters
  const formType = typeof raw.formType == 'string' && /^[\w-]{1,32}$/.test(raw.formType) ? raw.formType : 'other'
  return { ...counters, ['form:' + formType]: 1, ...(raw.blocked === true && { formBlocked: 1 }) }
}

// mvp4/02 §2: referrer thuộc site = cùng Host với beacon, hoặc host của một origin site đã khai
const sameSiteReferrer = (ref, host, origins) =>
  !!ref && (ref === host || !!origins?.some((o) => URL.parse(o)?.host === ref))

/** 03: nhận beacon (collect → hàng đợi → processBeacon) và lượt vào bẫy (05). */
export function beacons(ctx) {
  const { opts, store, report, sites, shared, limiters, counter, rep, signalsOf, ipInfo, isRelay, trust } = ctx
  const { sessions, beaconsPerIpUa } = ctx
  const { onTrapHit, onRateLimit, maxQueue = 10_000, concurrency = 16, rateLimitPerIp = 600 } = opts

  // Nhiều worker: một beacon chờ DNS / store chậm không chặn cả hàng đợi. Store ghi nguyên tử nên chạy song song an toàn.
  // Store gom lô theo thời gian (mvp2/07 §2) cần concurrency ≥ beacon/giây × độ dài lô,
  // không thì mỗi lô chỉ có `concurrency` beacon.
  const queue = []
  const stats = { dropped: 0, sessionMismatch: 0 }
  let workers = 0
  let closing = null

  // Bước 5, khoá ip + siteId
  const limiter = limiters('rl', rateLimitPerIp, 60)
  // Bẫy riêng: crawler đập bẫy không làm rơi beacon của người cùng IP
  const trapLimit = shared.limiter('rl-trap', rateLimitPerIp, 60)

  // Beacon trượt bước 3–4, khoá ip. mvp2.1/01 §1: IP relay ×10,
  // không thì một bot gửi rác làm mất beacon của mọi người cùng IP relay
  const badLimiter = limiters('bad', BAD_PER_MIN, 60)
  const bad = (ip) => {
    const relay = isRelay(ip, true)
    return { lim: badLimiter(relay), max: BAD_PER_MIN * (relay ? 10 : 1) }
  }
  const badOver = async (ip, ipb) => {
    const { lim, max } = bad(ip)
    return (await points(lim, ipb)) >= max
  }
  const countBad = (ip, ipb) => bad(ip).lim.consume(ipb).catch(() => {})

  const flooded = shared.flags('flood', { max: 100_000, ttl: 3_600_000 }) // ip + hash(ua) từng bị giới hạn → rate.ip-flood
  const notified = new LRUCache({ max: 100_000, ttl: 60_000 }) // onRateLimit tối đa 1 lần / IP / phút (mỗi instance)
  const httpWarned = new LRUCache({ max: 10_000 }) // cảnh báo Origin http://<Host> chưa khai: 1 lần / site (mỗi instance)
  // Origin chưa khai (www, domain phụ khi endpoint khác domain): ≥ 20 beacon / 10 phút mới cảnh báo — site khác bắn hộ
  // vài beacon không làm ngập onError. 1 lần / site + origin (mỗi instance)
  const mismatchPerOrigin = counter('origin-x', 600)
  const originWarned = new LRUCache({ max: 10_000 })

  // 05: cờ bẫy. siteId + sessionId → hash(ua) của lượt bấm; ipKey → token của lượt bấm
  const trapSessions = shared.flags('trap-s', { max: 100_000, ttl: DAY })
  const trapIps = shared.flags('trap', { max: 100_000, ttl: DAY })

  // 04 §4: bộ đếm cửa sổ cố định, chỉ penalty() để đếm, không chặn
  const pvPerSession = counter('pv', 60)
  const newPerIp = counter('new-ip', 600)
  const newPerIpUa = counter('new-ipua', 600)
  const leavesPerIpUa = counter('leave-ipua', 600)
  // mvp4/02 §2: load `navigate` theo site trong 24 giờ, và số có referrer cùng site
  const navPerSite = counter('nav', 86_400)
  const navSamePerSite = counter('nav-same', 86_400)
  const navOff = shared.flags('nav-off', { max: 10_000, ttl: DAY }) // site đã tắt luật: giữ 24 giờ qua lúc bộ đếm đặt lại

  // ponytail: Array.shift O(n), maxQueue 10k thì ổn; đổi sang ring buffer nếu profiler chỉ ra
  async function drain() {
    while (queue.length) {
      try { await processBeacon(queue.shift()) } catch (e) { report(e) }
    }
    workers--
  }

  function enqueue(item) {
    queue.push(item)
    if (workers < concurrency) {
      workers++
      setImmediate(drain)
    }
  }

  // honeypot.*: session này từng bấm link bẫy, hoặc IP (+ UA) của nó từng dính bẫy
  async function trapSignals({ siteId, sessionId, ip, ua, byIp, relay }) {
    const ids = []
    const trapKey = siteId + '\n' + sessionId
    if ((await trapSessions.get(trapKey)) === uaHash(ua)) {
      ids.push('honeypot.link')
      await trapSessions.delete(trapKey)
    }

    // Cờ IP + UA của beacon, và cờ chỉ theo IP (lượt vào bẫy không có UA) áp cho mọi UA cùng IP
    const flagged = async (k) => {
      const t = await trapIps.get(k)
      return t !== undefined && t !== sessionId
    }
    if (byIp && !relay && ((await flagged(ipKey(siteId, ip, ua))) || (await flagged(ipKey(siteId, ip, ''))))) {
      ids.push('honeypot.ip-ua')
    }
    return ids
  }

  async function warnOrigin(siteId, origin) {
    const k = siteId + '\n' + origin
    if (originWarned.has(k) || (await count(mismatchPerOrigin, k)) < 20) return
    originWarned.set(k, true)
    report(new Error(`bot-server: site '${siteId}' nhận nhiều beacon từ Origin ${origin.slice(0, 200)} `
      + 'chưa khai trong `origins` — khách ở đó bị gắn server.origin-mismatch; '
      + 'khai vào `origins` nếu đó là domain của site'))
  }

  // mvp4/02 §2 chốt chặn theo site: Referrer-Policy: no-referrer làm mọi khách đều "vào thẳng"
  // → tỷ lệ cùng site < 2% trên ≥ 500 load thì không chạy luật, onError một lần / ngày
  async function sendsReferrer(siteId) {
    if ((await navOff.get(siteId)) !== undefined) return false
    const [n, same] = await Promise.all([points(navPerSite, siteId), points(navSamePerSite, siteId)])
    if (n < 500 || same >= n * 0.02) return true
    if (await navOff.claim(siteId)) {
      const msg = `nav.direct-entry: site '${siteId}' gần như không có referrer cùng site (Referrer-Policy?) — không chạy luật`
      report(new Error(msg))
    }
    return false
  }

  async function processBeacon({ beacon, headers, rawHeaders, ip, ipUa, byIp, mismatch, extra, url, origins }) {
    const now = Date.now()
    const raw = beacon.signals ?? {}
    const { siteId, sessionId, type } = beacon
    const ua = uaOf(headers['user-agent'])
    const isLoad = type === 'load' || type === 'load-leave'
    const isLeave = type === 'leave' || type === 'load-leave'

    // Origin lạ không được dùng để né luật "thiếu Sec-Fetch / Client Hints" của trang HTTP.
    // mvp2.1/03 §2: origins của site (cấu hình, client không sửa được) → @authority của chữ ký Web Bot Auth
    const server = await signalsOf({
      ip, ua, url, origins, siteId,
      headers: mismatch ? { ...headers, origin: undefined } : headers,
      verifyIp: byIp,
      method: 'POST',
    })
    const net = ipInfo(ip, byIp)
    const relay = net.ids.includes('ip.private-relay') // mvp2.1/01 §1: IP chung của nhiều người → không cờ / bộ đếm theo IP
    const ids = [...extra, ...server.ids, ...net.ids]

    // --- Tín hiệu theo loại beacon ---
    if (isLoad) {
      ids.push(...loadSignals(raw, headers))
      // Tor Browser cố ý để UTC và ra ở nước khác → không xét tz (08 §2; scoring cũng bỏ nếu ip.tor đến từ beacon khác)
      if (!net.ids.includes('ip.tor')) ids.push(...tzSignals(raw, ua, rep.offsets(net.country)))
    }

    ids.push(...(await trapSignals({ siteId, sessionId, ip, ua, byIp, relay })))

    let counters = {}
    let bx = null
    if (isLeave) {
      const leave = leaveSignals(raw)
      ids.push(...leave.signals)
      counters = leave.counters
      // mvp3/02: luật xét trên từng bx (một page view); bx rỗng / sai không lưu
      bx = cleanBx(beacon.bx)
      if (bx) ids.push(...bxSignals(bx, uaFeatures(ua).browser))
    }
    if (type === 'form') {
      const formIds = formSignals(raw)
      ids.push(...formIds)
      counters = formCounters(raw, formIds)
    }

    // --- Bộ đếm tần suất ---
    // Beacon lệch Origin (site khác bắn hộ được) / IP không đáng tin không góp vào bộ đếm theo IP, IP + UA
    const countIp = byIp && !mismatch
    const ipUaKey = siteId + '\n' + ipUa
    if (countIp && isLeave) await leavesPerIpUa.penalty(ipUaKey)
    if (byIp && isLoad) await beaconsPerIpUa.penalty(ipUaKey) // route HTML: IP + UA này có chạy JS
    // mvp4/02 §2: load vào thẳng = navigate mà referrer không thuộc site (kể cả rỗng). Không có nav → không tính
    const nav = isLoad ? beacon.nav : undefined
    const sameSite = sameSiteReferrer(beacon.referrerHost, headers.host, origins)
    const direct = nav === 'navigate' && !sameSite
    if (isLoad) {
      // UA khác không đẩy bộ đếm của session gốc
      const pv = await count(pvPerSession, siteId + '\n' + sessionId + '\n' + uaHash(ua))
      // Một mình đủ thành bot → chỉ load của document (có nav): người lật gallery SPA bằng phím chỉ tới pageviews-high
      if (pv > 90 && nav) ids.push('rate.pageviews-very-high')
      else if (pv > 30) ids.push('rate.pageviews-high')
    }

    // --- Ghi session ---
    // mvp2/06 §3: giá trị thô của beacon load đầu tiên (store chỉ ghi khi session chưa có).
    // mvp2.1/01 §3: Brave tự khai trong sec-ch-ua (chỉ qua HTTPS) — boolean trong client, không thêm trường session
    const isBrave = /"Brave"/.test(headers['sec-ch-ua'] ?? '')
    const client = isLoad && { ...clientValues(raw), ...(isBrave && { brave: true }) }
    const firstLoad = isLoad && {
      headerSig: headerSig(rawHeaders ?? Object.keys(headers).flatMap((k) => [k, ''])),
      client,
      ...(typeof raw.tz == 'string' && raw.tz.length <= 64 && { tz: raw.tz }),
    }

    let session = await store.mergeSession({
      siteId, sessionId, visitorId: beacon.visitorId, ip, ua, v: beacon.v,
      ...firstLoad,
      asn: net.asn,
      asnOrg: net.asnOrg,
      country: net.country,
      signals: toCounts(ids),
      counters,
      verifiedBot: server.verifiedBot,
      ...(bx && { bx }),
      pageviews: isLoad ? 1 : 0,
      leaves: isLeave ? 1 : 0,
      ...(nav && { navLoads: 1, directLoads: direct ? 1 : 0 }),
      firstSeen: now,
      lastSeen: now,
    })
    if (!session) {
      stats.sessionMismatch++ // mvp2/02 §1: sessionId đã có với UA khác
      return
    }

    // --- Tín hiệu cần session sau khi ghi ---
    // Session mới = beacon tải trang đầu tiên của nó.
    // ponytail: hai cửa sổ cố định (session mới, leave) không thẳng hàng — đủ cho ngưỡng thô
    const more = []
    // mvp2.1/02 §2: session trả về đã mang client của beacon load đầu → so ngay, không đọc thêm store
    if (client && hwChanged(session.client, client)) more.push('client.state-changed')
    // Chốt chặn đếm tối đa minLoads load / session: crawler goto hàng nghìn trang không kéo được tỷ lệ của site xuống.
    // Beacon lệch Origin (site khác bắn hộ) không đếm; `Origin: null` (trang no-referrer) vẫn đếm
    const forSite = nav === 'navigate'
      && session.navLoads <= NAV_THRESHOLDS.minLoads
      && !extra.includes('server.origin-mismatch')
    if (forSite) {
      await navPerSite.penalty(siteId)
      if (sameSite) await navSamePerSite.penalty(siteId)
    }
    const directEntry = nav && !session.signals?.['nav.direct-entry'] && navDirectEntry(session)
    if (directEntry && (await sendsReferrer(siteId))) more.push('nav.direct-entry')
    if (countIp && !relay && isLoad && session.pageviews === 1) {
      if ((await count(newPerIp, siteId + '\n' + ipBucket(ip))) > 50) more.push('rate.sessions-per-ip')
      const singlePage = (await count(newPerIpUa, ipUaKey)) > 20 && !(await points(leavesPerIpUa, ipUaKey))
      if (singlePage) more.push('rate.single-page-sessions')
    }

    session = (await sessions.addSessionSignals(session, now, more)) ?? session
    await sessions.classify(session)
  }

  return {
    stats,

    /** mvp2/07 §4: ngừng nhận beacon, resolve khi hàng đợi trong RAM đã xử lý xong. Gọi khi SIGTERM, rồi tự flush store của bạn. */
    close() {
      closing ??= (async () => {
        while (queue.length || workers) await new Promise((r) => setTimeout(r, 10))
      })()
      return closing
    },

    /**
     * 03 bước 3–6 và 8. Luôn resolve, không bao giờ throw.
     * body: chuỗi thô; url: path của endpoint (kiểm chữ ký Web Bot Auth); rawHeaders: req.rawHeaders (headerSig).
     */
    async collect({ body, headers = {}, rawHeaders, ip, url } = {}) {
      try {
        if (closing) return
        ip = normIp(ip)
        const ipb = ipBucket(ip)
        const byIp = !trust.off
        if (byIp && (await badOver(ip, ipb))) return

        // --- Bước 3–4: parse, schema, phiên bản, site ---
        const beacon = parse(body)
        // URL dài không biến khách thành "IP gửi beacon hỏng"
        if (typeof beacon?.path == 'string') beacon.path = beacon.path.slice(0, 2048)
        const valid = beacon && validate(beacon)
        // Lệch phiên bản (client cache cũ / client publish trước server) không phải beacon rác:
        // không đếm vào hạn mức beacon hỏng, không thì làm rơi cả beacon hợp lệ của người cùng IP
        if (valid && !okVersion(beacon.v)) return
        const site = valid && (await sites.fetch(beacon.siteId))
        if (!site) {
          if (byIp) await countBad(ip, ipb)
          return
        }
        trust.track(ip, headers['x-forwarded-for']) // chỉ beacon hợp lệ: POST rác không đẩy được tỷ lệ IP private

        // --- Origin ---
        // Cùng host qua https luôn hợp lệ (site quên khai www / apex). http:// phải khai trong origins:
        // không thì Origin `http://<host>` giả được miễn luật "thiếu Sec-Fetch" của trang HTTP.
        const origins = Array.isArray(site.origins) ? site.origins : undefined
        const origin = headers.origin
        const mismatch = typeof origin == 'string' && !origins?.includes(origin) && origin !== 'https://' + headers.host
        // `Origin: null`: sendBeacon (no-cors) trên trang Referrer-Policy: no-referrer (mặc định của helmet) —
        // khách thật gửi được, nên không gắn tín hiệu; site khác cũng tạo được nên vẫn không tin để đếm /
        // ghi cờ theo IP (như Origin lệch)
        const nullOrigin = origin === 'null'
        // `http://<Host>` chưa khai: trang HTTP của chính site mà quên khai → không gắn tín hiệu (không thì mọi khách trên
        // trang đó là bot: origin-mismatch + thiếu Sec-Fetch), cảnh báo bên dùng. Còn lại vẫn như Origin lệch: client tự
        // gửi được header này nên không được miễn luật "thiếu Sec-Fetch", không đếm theo IP
        const httpSelf = mismatch && origin === 'http://' + headers.host

        // --- Bước 5: hạn mức theo IP ---
        const ua = uaOf(headers['user-agent'])
        const ipUa = ipb + '\n' + uaHash(ua)
        const relay = isRelay(ip, byIp)
        if (byIp && (await limited(limiter(relay), ipb + '\n' + beacon.siteId))) {
          stats.dropped++
          if (!mismatch && !relay) await flooded.set(ipUa, 1) // beacon lệch Origin có thể do site khác bắn hộ → không ghi cờ
          if (onRateLimit && !notified.has(ipb)) {
            notified.set(ipb, true)
            // Không chờ hook; hook ném lỗi đồng bộ cũng thành reject → report
            Promise.resolve().then(() => onRateLimit({ ip, ua })).catch(report)
          }
          return
        }

        const extra = []
        if (mismatch && !nullOrigin && !httpSelf) {
          extra.push('server.origin-mismatch')
          await warnOrigin(beacon.siteId, origin)
        }
        if (httpSelf && !httpWarned.has(beacon.siteId)) {
          httpWarned.set(beacon.siteId, true)
          report(new Error(`bot-server: site '${beacon.siteId}' nhận beacon từ ${origin} nhưng \`origins\` chưa khai — `
            + 'khai vào `origins` nếu site còn chạy HTTP, không thì khách trên trang HTTP bị xét như HTTPS (suspicious)'))
        }
        if (byIp && !relay && (await flooded.get(ipUa)) !== undefined) extra.push('rate.ip-flood')

        // --- Bước 6: vào hàng đợi ---
        // Kiểm và đẩy vào hàng đợi liền nhau, không await ở giữa: beacon đồng thời không vượt maxQueue.
        // closing kiểm lại: close() có thể đã resolve trong lúc các await ở trên đang chờ
        if (closing) return
        if (queue.length >= maxQueue) {
          stats.dropped++
          return
        }
        enqueue({
          beacon, headers, ip, ipUa, byIp, mismatch, extra, url, origins,
          rawHeaders: Array.isArray(rawHeaders) ? rawHeaders : undefined,
        })
      } catch (e) {
        report(e)
      }
    },

    /** 05 §Xử lý ở server. Adapter lọc prefetch / cross-site trước khi gọi. Không bao giờ throw. */
    async trapHit({ siteId, ip, ua, token } = {}) {
      try {
        ip = normIp(ip)
        ua = uaOf(ua)
        const ipb = ipBucket(ip)
        const byIp = !trust.off

        // Như schema beacon: không làm khoá cache / gọi resolveSite
        if (typeof siteId != 'string' || !siteId || siteId.length > 128) return
        // Như collect: IP gửi dồn dập siteId lạ không được đẩy site thật khỏi cache / gọi resolveSite mãi
        if (byIp && (await badOver(ip, ipb))) return
        if (!(await sites.fetch(siteId))) {
          if (byIp) await countBad(ip, ipb)
          return
        }
        // Có hạn mức: vòng lặp curl vào bẫy không biến thành vô số lần ghi DB qua onTrapHit
        if (byIp && (await limited(trapLimit, ipb + '\n' + siteId))) return

        const source = UUID.test(token) ? 'js' : token === 'r' ? 'robots' : 'static'
        const { verifiedBot } = await signalsOf({ ip, ua, verifyIp: byIp })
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
            const more = await sessions.addSessionSignals(s, Date.now(), ['honeypot.link'])
            if (more) await sessions.classify(more)
          }
        }

        // Relay: một crawler dính bẫy không được gắn cờ mọi người dùng Safari iPhone cùng IP
        // (honeypot.link theo session vẫn chạy)
        if (byIp && !isRelay(ip, true)) {
          await trapIps.set(ipKey(siteId, ip, ua), source === 'js' ? token : source, ua ? undefined : 3_600_000)
        }
        try { await onTrapHit?.({ siteId, ip, ua, source, verified: false }) } catch (e) { report(e) }
      } catch (e) {
        report(e)
      }
    },
  }
}
