import { LRUCache } from 'lru-cache'

const DAY = 86_400_000
const key = (a, b) => `${a}\n${b}`
const add = (into, from = {}) => {
  for (const k in from) into[k] = (into[k] ?? 0) + from[k]
}

/**
 * Store trong RAM cho dev / site nhỏ một instance; restart là mất (packages.md §5 Store).
 * Mỗi hàm chạy đồng bộ trong một tick nên tự nhiên là nguyên tử.
 */
export function memoryStore({ max = 100_000, ttl = DAY } = {}) {
  const sessions = new LRUCache({ max, ttl })
  // siteId+visitorId → khoá session mới nhất (không giữ object: session bị đẩy khỏi `sessions` phải được giải phóng)
  const latest = new LRUCache({ max, ttl })

  return {
    async getSession(siteId, sessionId) {
      const s = sessions.get(key(siteId, sessionId))
      return s ? structuredClone(s) : null
    },

    async mergeSession(d) {
      const k = key(d.siteId, d.sessionId)
      let s = sessions.get(k)
      if (s && s.ua !== d.ua) return null // mvp2/02 §1: session gắn với UA tạo ra nó
      if (!s) {
        s = {
          siteId: d.siteId,
          sessionId: d.sessionId,
          visitorId: d.visitorId,
          ip: d.ip,
          ua: d.ua,
          v: d.v,
          signals: {},
          score: 0,
          type: null,
          typeRank: -1,
          pageviews: 0,
          leaves: 0,
          navLoads: 0,
          directLoads: 0,
          counters: {},
          firstSeen: d.firstSeen,
          lastSeen: d.lastSeen,
          asn: d.asn,
          asnOrg: d.asnOrg,
          country: d.country,
          asns: [],
        }
      }
      // mvp2/01 §2: tập ASN đã gặp, tối đa 5 (đủ để kết luận ≥ 3)
      if (d.asn != null && s.asns.length < 5 && !s.asns.includes(d.asn)) s.asns.push(d.asn)
      if (d.verifiedBot) s.verifiedBot = d.verifiedBot // 04 §3: xác thực DNS thành công
      // mvp2/06 §3: của beacon load đầu tiên
      for (const f of ['headerSig', 'client', 'tz']) {
        if (d[f] !== undefined && s[f] === undefined) s[f] = d[f]
      }
      // mvp3/02 §1: nối bx của page view, giữ 10 phần tử đầu (server đã bỏ bx rỗng)
      if (d.bx) {
        s.bx ??= []
        if (s.bx.length < 10) s.bx.push(d.bx)
      }

      add(s.signals, d.signals)
      add(s.counters, d.counters)
      s.pageviews += d.pageviews ?? 0
      s.leaves += d.leaves ?? 0
      s.navLoads += d.navLoads ?? 0 // mvp4/02 §2
      s.directLoads += d.directLoads ?? 0
      s.firstSeen = Math.min(s.firstSeen, d.firstSeen)
      s.lastSeen = Math.max(s.lastSeen, d.lastSeen)
      sessions.set(k, s) // làm mới TTL

      if (s.visitorId) {
        const vk = key(s.siteId, s.visitorId)
        const cur = sessions.get(latest.get(vk) ?? '')
        if (!cur || s.lastSeen >= cur.lastSeen) latest.set(vk, k)
      }
      return structuredClone(s)
    },

    async raiseType(session, newType, newRank, newScore) {
      const s = sessions.get(key(session.siteId, session.sessionId))
      if (!s) return null
      s.score = Math.max(s.score, newScore)
      if (newRank <= s.typeRank) return null
      const prevType = s.type
      s.type = newType
      s.typeRank = newRank
      return { prevType }
    },

    async findLatestByVisitor(siteId, visitorId, sinceMs) {
      const s = sessions.get(latest.get(key(siteId, visitorId)) ?? '')
      return s && s.lastSeen >= sinceMs ? structuredClone(s) : null
    },
  }
}
