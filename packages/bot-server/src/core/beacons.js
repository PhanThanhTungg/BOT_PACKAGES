import { LRUCache } from 'lru-cache'
import { count } from '../store/shared-state.js'
import { clickCounters, formSignals, hwChanged, loadSignals, leaveSignals, tzSignals } from '../signals/client.js'
import { bxSignals, cleanBx } from '../signals/behavior-detail.js'
import { clientValues, headerSig, uaFeatures } from '../features.js'
import { UUID, ipBucket, ipKey, normIp, uaHash, uaOf } from './net.js'
import { okVersion, parse, validate } from './payload.js'
import { toCounts } from './sessions.js'

const DAY = 864e5
const BAD_PER_MIN = 60

/** 03: nhận beacon (collect → hàng đợi → processBeacon) và lượt vào bẫy (05). */
export function beacons({ opts, store, report, sites, shared, limiters, counter, rep, signalsOf, ipInfo, isRelay, trust, sessions, beaconsPerIpUa }) {
  const { onTrapHit, onRateLimit, maxQueue = 10_000, concurrency = 16, rateLimitPerIp = 600 } = opts
  const queue = []
  const stats = { dropped: 0, sessionMismatch: 0 }
  // Nhiều worker: một beacon chờ DNS / store chậm không chặn cả hàng đợi. Store ghi nguyên tử nên chạy song song an toàn.
  // Store gom lô theo thời gian (mvp2/07 §2) cần concurrency ≥ beacon/giây × độ dài lô, không thì mỗi lô chỉ có `concurrency` beacon.
  const WORKERS = concurrency
  let workers = 0
  let closing = null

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
  // 04 §4: bộ đếm cửa sổ cố định, chỉ penalty() để đếm, không chặn
  const pvPerSession = counter('pv', 60), newPerIp = counter('new-ip', 600), newPerIpUa = counter('new-ipua', 600), leavesPerIpUa = counter('leave-ipua', 600)

  // ponytail: Array.shift O(n), maxQueue 10k thì ổn; đổi sang ring buffer nếu profiler chỉ ra
  async function drain() {
    while (queue.length) {
      try { await processBeacon(queue.shift()) } catch (e) { report(e) }
    }
    workers--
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
    session = (await sessions.addSessionSignals(session, now, more)) ?? session
    await sessions.classify(session)
  }

  return {
    stats,

    /** mvp2/07 §4: ngừng nhận beacon, resolve khi hàng đợi trong RAM đã xử lý xong. Gọi khi SIGTERM, rồi tự flush store của bạn. */
    close() {
      closing ??= (async () => { while (queue.length || workers) await new Promise((r) => setTimeout(r, 10)) })()
      return closing
    },

    /** 03 bước 3–6 và 8. body: chuỗi thô; url: path của endpoint (kiểm chữ ký Web Bot Auth); rawHeaders: req.rawHeaders (headerSig). Luôn resolve, không bao giờ throw. */
    async collect({ body, headers = {}, rawHeaders, ip, url } = {}) {
      try {
        if (closing) return
        ip = normIp(ip)
        const ipb = ipBucket(ip)
        const byIp = !trust.off
        if (byIp && (await badOver(ip, ipb))) return

        const beacon = parse(body)
        if (typeof beacon?.path == 'string') beacon.path = beacon.path.slice(0, 2048) // URL dài không biến khách thành "IP gửi beacon hỏng"
        const site = beacon && validate(beacon) && okVersion(beacon.v) && (await sites.fetch(beacon.siteId))
        if (!site) {
          if (byIp) await bad(ip).lim.consume(ipb).catch(() => {})
          return
        }
        trust.track(ip) // chỉ beacon hợp lệ: POST rác không đẩy được tỷ lệ IP private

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
        if (!trust.off && (await badOver(ip, ipb))) return
        if (!(await sites.fetch(siteId))) {
          if (!trust.off) await bad(ip).lim.consume(ipb).catch(() => {})
          return
        }
        // Có hạn mức: vòng lặp curl vào bẫy không biến thành vô số lần ghi DB qua onTrapHit
        if (!trust.off && (await trapLimit.consume(ipb + '\n' + siteId).then(() => false, () => true))) return
        const source = UUID.test(token) ? 'js' : token === 'r' ? 'robots' : 'static'
        const { verifiedBot } = await signalsOf({ ip, ua, verifyIp: !trust.off })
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
        // Relay: một crawler dính bẫy không được gắn cờ mọi người dùng Safari iPhone cùng IP (honeypot.link theo session vẫn chạy)
        if (!trust.off && !isRelay(ip, true)) await trapIps.set(ipKey(siteId, ip, ua), source === 'js' ? token : source, ua ? undefined : 3_600_000)
        try { await onTrapHit?.({ siteId, ip, ua, source, verified: false }) } catch (e) { report(e) }
      } catch (e) {
        report(e)
      }
    },
  }
}
