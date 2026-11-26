// mvp2/06 §3 — job mẫu của bên dùng: session không hoạt động 30 phút → đúng 1 bản ghi features (có lấy mẫu), đánh dấu featuresLoggedAt.
import { appendFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { toFeatures } from '@phanthanhtungg/bot-server'

export const IDLE_MS = 30 * 60_000
const DAY = 864e5
const key = (s) => s.siteId + '\n' + s.sessionId

/**
 * memoryStore không truy vấn được "session chưa ghi features" → tự giữ chỉ mục, ghi nhận qua onSessionChange (mọi session
 * được chấm điểm đều qua đó ít nhất một lần). Store có truy vấn làm idle() / markLogged() bằng index (featuresLoggedAt, lastSeen).
 */
export function memorySessions(store) {
  const known = new Map() // key → featuresLoggedAt (0 = chưa ghi)
  return {
    track(s) { if (!known.has(key(s))) known.set(key(s), 0) },
    async idle(before) {
      const out = []
      for (const [k, at] of known) {
        if (at) { if (at < before - DAY) known.delete(k); continue } // store đã hết TTL session
        const [siteId, sessionId] = k.split('\n')
        const s = await store.getSession(siteId, sessionId)
        if (!s) known.delete(k)
        else if (s.lastSeen < before) out.push(s)
      }
      return out
    },
    async markLogged(s, at) { known.set(key(s), at) },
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
 * Trả hàm chạy một lượt (gọi mỗi phút). keep(s) chạy cho mọi session nghỉ (chỗ ghi nhãn tự động), trả true nếu có đơn / có nhãn.
 * Lấy mẫu 06 §3: type ≠ human, keep hoặc có tín hiệu đối chứng `control` (mvp2.1/01 §3) → 100%, human còn lại → humanRate.
 * Session không được chọn vẫn đánh dấu featuresLoggedAt.
 */
export function featuresJob({ sessions, write, humanRate = 0.1, keep = async () => false, rescore = async (s) => s, random = Math.random, idleMs = IDLE_MS, control = 'demo.login-ok' }) {
  let running = false
  return async (now = Date.now()) => {
    if (running) return 0
    running = true
    let n = 0
    try {
      for (let s of await sessions.idle(now - idleMs)) {
        s = await rescore(s)
        const sampleRate = (await keep(s)) || s.type !== 'human' || s.signals?.[control] ? 1 : humanRate
        if (random() < sampleRate) { await write({ ...toFeatures(s), sampleRate }); n++ }
        await sessions.markLogged(s, now)
      }
    } finally { running = false }
    return n
  }
}

/** "Collection" của demo: mỗi dòng một JSON. shortcut: file JSONL, không TTL 13 tháng / xoá GDPR — site thật dùng DB (examples/mongo-store). */
export function jsonl(path) {
  return async (rec) => {
    await mkdir(dirname(path), { recursive: true })
    await appendFile(path, JSON.stringify(rec) + '\n')
  }
}
