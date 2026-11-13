import { score } from './scoring.js'
import { loadSignals, leaveSignals, sessionSignals } from './client-signals.js'

export { memoryStore } from './store-memory.js'

const DAY = 864e5
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** packages.md §5. */
export function createBotServer(opts = {}) {
  const { store, resolveSite, onSessionChange, onTrapHit, onError, maxQueue = 10_000, maxBodyBytes = 8192 } = opts
  if (!store || !resolveSite) throw new TypeError('createBotServer: cần `store` và `resolveSite`')

  const queue = []
  const stats = { dropped: 0 }
  let draining = false

  const report = (err) => {
    try { onError?.(err) } catch {}
  }

  // ponytail: Array.shift O(n), maxQueue 10k thì ổn; đổi sang ring buffer nếu profiler chỉ ra
  async function drain() {
    while (queue.length) {
      try { await processBeacon(queue.shift()) } catch (e) { report(e) }
    }
    draining = false
  }

  const toCounts = (ids) => Object.fromEntries(ids.map((id) => [id, 1]))

  // Luật cấp session (02 C5) có thể thêm tín hiệu → ghi thêm một delta không đổi pageviews / thời gian
  async function addSessionSignals(session, now) {
    const ids = sessionSignals(session, now)
    if (!ids.length) return null
    const { siteId, sessionId, visitorId, ip, ua, firstSeen, lastSeen } = session
    return store.mergeSession({ siteId, sessionId, visitorId, ip, ua, signals: toCounts(ids), counters: {}, pageviews: 0, leaves: 0, firstSeen, lastSeen })
  }

  // Chấm điểm (06) → raiseType → onSessionChange nếu nhãn đổi. Trả nhãn sau khi nâng.
  async function classify(session) {
    const v = score(session, opts)
    const raised = await store.raiseType(session, v.type, v.rank, v.score)
    const next = raised ? { ...session, type: v.type, typeRank: v.rank, score: Math.max(session.score, v.score) } : session
    if (raised) try { await onSessionChange?.(next, raised.prevType) } catch (e) { report(e) }
    return next
  }

  async function processBeacon({ beacon, headers, ip }) {
    // ponytail: tín hiệu server (04) chưa có
    const now = Date.now()
    const raw = beacon.signals && typeof beacon.signals == 'object' ? beacon.signals : {}
    const ids = beacon.type === 'leave' ? [] : loadSignals(raw, headers)
    let counters = {}
    if (beacon.type !== 'load') {
      const l = leaveSignals(raw)
      ids.push(...l.signals)
      counters = l.counters
    }
    let session = await store.mergeSession({
      siteId: beacon.siteId, sessionId: beacon.sessionId, visitorId: beacon.visitorId,
      ip, ua: headers['user-agent'] ?? '',
      signals: toCounts(ids), counters,
      pageviews: beacon.type === 'leave' ? 0 : 1,
      leaves: beacon.type === 'load' ? 0 : 1,
      firstSeen: now, lastSeen: now,
    })
    if (!session) return
    session = (await addSessionSignals(session, now)) ?? session
    await classify(session)
  }

  return {
    maxBodyBytes,
    stats,

    /** body: chuỗi thô. Luôn resolve, không bao giờ throw. */
    async collect({ body, headers = {}, ip } = {}) {
      try {
        // ponytail: chỉ parse + resolveSite; schema ajv, cache site, rate limit, Origin → 03
        const beacon = JSON.parse(body)
        if (typeof beacon?.siteId !== 'string' || typeof beacon.sessionId !== 'string') return
        if (!(await resolveSite(beacon.siteId))) return
        if (queue.length >= maxQueue) { stats.dropped++; return }
        queue.push({ beacon, headers, ip })
        if (!draining) { draining = true; setImmediate(drain) }
      } catch (e) {
        if (!(e instanceof SyntaxError)) report(e)
      }
    },

    async trapHit({ siteId, ip, ua, token }) {
      if (!(await resolveSite(siteId))) return
      // ponytail: cờ session / IP+UA và xác thực bot tốt → 05
      const source = UUID.test(token) ? 'js' : token === 'r' ? 'robots' : 'static'
      try { await onTrapHit?.({ siteId, ip, ua, source, verified: false }) } catch (e) { report(e) }
    },

    /** Có thể nâng nhãn: `behavior.no-leave` phụ thuộc thời gian nên xét lại ở đây (06 §Tổng hợp điểm). */
    async getVerdict({ siteId, sessionId, visitorId }) {
      let s = sessionId
        ? await store.getSession(siteId, sessionId)
        : await store.findLatestByVisitor(siteId, visitorId, Date.now() - DAY)
      if (!s || s.typeRank < 0) return null
      const more = await addSessionSignals(s, Date.now())
      if (more) s = await classify(more)
      return { type: s.type, score: s.score, reasons: Object.keys(s.signals) }
    },

    async checkRequest({ siteId, ip, ua, headers, signals } = {}) {
      // ponytail: luật UA / header / DNS (04) chưa có
      const { type, score: sc, reasons } = score({ signals: { ...signals } }, opts)
      return { type, score: sc, reasons }
    },
  }
}
