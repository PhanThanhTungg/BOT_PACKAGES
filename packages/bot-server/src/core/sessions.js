import { isBuiltin, score, toCounts } from '../scoring.js'
import { sessionSignals } from '../signals/client.js'
import { normIp, uaOf } from './net.js'

const DAY = 86_400_000

const verdictOf = (s) => ({ type: s.type, score: s.score, reasons: Object.keys(s.signals) })

/** Đọc / ghi thêm tín hiệu / chấm lại session trong store — dùng chung cho beacon, bẫy, challenge, middleware. */
export function sessions({ opts, store, report, ipInfo, trust }) {
  const { onSessionChange } = opts

  // mvp2/02 §1: session chỉ dùng được với đúng UA tạo ra nó và đúng ASN lúc tạo. Thiếu GeoIP / ASN → chỉ xét UA.
  // Không dùng tập asns: asns lớn lên theo beacon, nên ai giữ sessionId gửi một beacon từ mạng mới
  // là mở được session ở đó. Người đổi Wi-Fi ↔ 4G giữa chừng chỉ bị challenge (spec chấp nhận).
  // mvp2.1/01 §1: lối ra Private Relay thuộc 3 ASN → không so ASN khi IP hiện tại là relay
  // và session đã từng đi qua relay.
  const usable = (s, ua, ip) => {
    if (ua !== undefined && s.ua !== uaOf(ua)) return false
    if (ip === undefined) return true

    const net = ipInfo(normIp(ip), !trust.off)
    if (net.ids.includes('ip.private-relay') && s.signals?.['ip.private-relay']) return true
    return net.asn == null || s.asn == null || s.asn === net.asn
  }

  // mvp2/08 §2: tín hiệu của bên dùng phải khai trong extraSignals và không trùng id của package
  const extra = opts.extraSignals ?? {}
  for (const id in extra) {
    if (isBuiltin(id)) report(new Error(`extraSignals: '${id}' trùng id của package — bỏ qua`))
  }
  const declared = (id) => Object.hasOwn(extra, id) && !isBuiltin(id)

  // signals: mảng id hoặc { id: số } → id hợp lệ; id bỏ đi báo onError một lần cho cả lượt
  const userIds = (signals, where) => {
    const ids = Array.isArray(signals) ? signals : Object.keys(signals ?? {})
    const bad = ids.filter((id) => !declared(id))
    if (bad.length) {
      report(new Error(`${where}: bỏ tín hiệu chưa khai trong extraSignals / trùng id của package: ${bad.join(', ')}`))
    }
    return ids.filter(declared)
  }

  // Luật cấp session (02 C5) và tín hiệu của session mới (04 §4) → ghi thêm một delta không đổi pageviews / thời gian
  async function addSessionSignals(session, now, more = []) {
    const ids = [...more, ...sessionSignals(session, now)]
    if (!ids.length) return null

    const { siteId, sessionId, visitorId, ip, ua, firstSeen, lastSeen } = session
    return store.mergeSession({
      siteId, sessionId, visitorId, ip, ua, firstSeen, lastSeen,
      signals: toCounts(ids),
      counters: {},
      pageviews: 0,
      leaves: 0,
    })
  }

  // Chấm điểm (06) → raiseType → onSessionChange nếu nhãn đổi. Trả nhãn sau khi nâng.
  async function classify(session) {
    const v = score(session, opts)
    const raised = await store.raiseType(session, v.type, v.rank, v.score)
    const next = {
      ...session,
      score: Math.max(session.score, v.score),
      ...(raised && { type: v.type, typeRank: v.rank }),
    }
    if (raised) {
      try { await onSessionChange?.(next, raised.prevType) } catch (e) { report(e) }
    }
    return next
  }

  // Ghi thêm tín hiệu vào session đã có rồi chấm lại (addSignals, auth.multi-key-session). Trả session sau khi chấm.
  async function pushSignals(session, ids) {
    const more = await addSessionSignals(session, Date.now(), ids)
    return more ? classify(more) : session
  }

  return {
    usable,
    userIds,
    addSessionSignals,
    classify,
    pushSignals,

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
      return verdictOf(s)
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
      return verdictOf(s)
    },
  }
}
