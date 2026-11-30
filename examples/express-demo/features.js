// mvp2/06 §3 — job mẫu của bên dùng: session không hoạt động 30 phút → đúng 1 bản ghi features (có lấy mẫu),
// đánh dấu featuresLoggedAt.
import { appendFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { toFeatures } from '@phanthanhtungg/bot-server'

export const IDLE_MS = 30 * 60_000
const DAY = 864e5
const key = (s) => s.siteId + '\n' + s.sessionId

/**
 * memoryStore không truy vấn được "session chưa ghi features" → tự giữ chỉ mục, ghi nhận qua onSessionChange
 * (mọi session được chấm điểm đều qua đó ít nhất một lần). Store có truy vấn làm idle() / markLogged() bằng index
 * (featuresLoggedAt, lastSeen).
 */
export function memorySessions(store) {
  const known = new Map() // key → featuresLoggedAt (0 = chưa ghi)
  return {
    track(s) {
      if (!known.has(key(s))) known.set(key(s), 0)
    },
    async idle(before) {
      const out = []
      for (const [k, at] of known) {
        if (at) {
          // store đã hết TTL session
          if (at < before - DAY) known.delete(k)
          continue
        }

        const [siteId, sessionId] = k.split('\n')
        const s = await store.getSession(siteId, sessionId)
        if (!s) known.delete(k)
        else if (s.lastSeen < before) out.push(s)
      }
      return out
    },
    async markLogged(s, at) {
      known.set(key(s), at)
    },
  }
}

/**
 * MVP1 06 §Tổng hợp điểm: `behavior.no-leave` phụ thuộc thời gian, bot đóng context thì không còn beacon nào để xét lại →
 * chấm lại bằng getVerdict() (có thể nâng nhãn, gọi onSessionChange) rồi đọc lại session trước khi ghi features.
 */
export const rescoreWith = (bot, store) => async (s) => {
  await bot.getVerdict({ siteId: s.siteId, sessionId: s.sessionId })
  return (await store.getSession(s.siteId, s.sessionId)) ?? s
}

/**
 * mvp2.1/02 §2 — chỉ đo, không chấm điểm: so hc / dm / mtp với session gần nhất đã xử lý của cùng visitorId
 * (bắt đầu trong 24 giờ), rồi ghi đè mục. Brave làm nhiễu hc theo seed → bỏ hc, vẫn so dm / mtp
 * (như client.state-changed của package).
 * ponytail: Map trong RAM, mất khi khởi động lại / không chung giữa các instance — đủ để đo tần suất
 */
function visitorHwChanged(visitors, s) {
  const c = s.client
  if (!s.visitorId || !c) return false

  const prev = visitors.get(s.visitorId)
  visitors.set(s.visitorId, { firstSeen: s.firstSeen, hc: c.hc, dm: c.dm, mtp: c.mtp, brave: c.brave })
  if (!prev || Math.abs(s.firstSeen - prev.firstSeen) > DAY) return false

  const keys = prev.brave || c.brave ? ['dm', 'mtp'] : ['hc', 'dm', 'mtp']
  return keys.some((k) => prev[k] != null && c[k] != null && prev[k] !== c[k])
}

/**
 * Trả hàm chạy một lượt (gọi mỗi phút). keep(s) chạy cho mọi session nghỉ (chỗ ghi nhãn tự động), trả true nếu có
 * đơn / có nhãn.
 * Lấy mẫu 06 §3: type ≠ human, keep hoặc có tín hiệu đối chứng `control` (mvp2.1/01 §3) → 100%,
 * human còn lại → humanRate.
 * Session không được chọn vẫn đánh dấu featuresLoggedAt (và vẫn vào phép so visitorHwChanged).
 */
export function featuresJob({
  sessions,
  write,
  humanRate = 0.1,
  keep = async () => false,
  rescore = async (s) => s,
  random = Math.random,
  idleMs = IDLE_MS,
  control = 'demo.login-ok',
}) {
  let running = false
  const visitors = new Map() // visitorId → { firstSeen, hc, dm, mtp, brave } — visitorId không vào bản ghi
  return async (now = Date.now()) => {
    if (running) return 0

    running = true
    let n = 0
    try {
      for (let s of await sessions.idle(now - idleMs)) {
        s = await rescore(s)
        const hw = visitorHwChanged(visitors, s)
        const fullSample = (await keep(s)) || s.type !== 'human' || s.signals?.[control]
        const sampleRate = fullSample ? 1 : humanRate
        if (random() < sampleRate) {
          await write({ ...toFeatures(s), sampleRate, ...(hw && { visitorHwChanged: true }) })
          n++
        }
        await sessions.markLogged(s, now)
      }
      for (const [k, v] of visitors) if (v.firstSeen < now - DAY) visitors.delete(k)
    } finally {
      running = false
    }
    return n
  }
}

/**
 * "Collection" của demo: mỗi dòng một JSON.
 * shortcut: file JSONL, không TTL 13 tháng / xoá GDPR — site thật dùng DB (examples/mongo-store).
 */
export function jsonl(path) {
  return async (rec) => {
    await mkdir(dirname(path), { recursive: true })
    await appendFile(path, JSON.stringify(rec) + '\n')
  }
}
