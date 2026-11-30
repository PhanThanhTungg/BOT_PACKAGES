// mvp2/06 §1 — collection `labels` của bên dùng (demo: JSONL). Package không sở hữu nhãn.
import { readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { jsonl } from './features.js'

const lines = (path) => {
  try {
    return readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  } catch {
    return []
  }
}
const key = (siteId, sessionId) => siteId + '\n' + sessionId

/**
 * { siteId, sessionId, label: 'bot' | 'human' | 'fraud', source, weight, tool?, visitorId?, createdAt }
 * (tool: ca của bot-matrix, mvp2.1/02 §3; visitorId: máy QA của nhãn internal-human — features không có visitorId,
 * mvp3/06 §1 điều 2 đếm số máy). has() → session đã có nhãn (lấy mẫu features 100%).
 */
export function labelStore(path) {
  const write = jsonl(path)
  const seen = new Set(lines(path).map((l) => key(l.siteId, l.sessionId)))
  return {
    has: (siteId, sessionId) => seen.has(key(siteId, sessionId)),
    async add({ siteId, sessionId, label, source, weight = 1, tool, visitorId }) {
      seen.add(key(siteId, sessionId))
      await write({
        siteId,
        sessionId,
        label,
        source,
        weight,
        ...(tool && { tool }),
        ...(visitorId && { visitorId }),
        createdAt: new Date().toISOString(),
      })
    },
  }
}

/**
 * visitorId của các máy QA (mỗi máy khai một lần ở /qa.html). Nhãn internal-human theo visitorId,
 * không theo IP văn phòng.
 */
export function qaVisitors(path) {
  let ids = new Set()
  try {
    ids = new Set(JSON.parse(readFileSync(path, 'utf8')))
  } catch {}

  return {
    has: (id) => ids.has(id),
    async add(id) {
      ids.add(id)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, JSON.stringify([...ids]))
    },
  }
}

const HONEYPOT = ['honeypot.link', 'form.honeypot']

/**
 * Hook `keep` của featuresJob: lúc session đóng, ghi nhãn tự động (honeypot, internal-human), rồi trả có nhãn hay không.
 * Mỗi session chỉ qua job một lần nên không ghi trùng.
 */
export function autoLabel({ labels, qa }) {
  return async (s) => {
    const honeypot = HONEYPOT.some((id) => s.signals?.[id])
    if (honeypot) {
      await labels.add({ siteId: s.siteId, sessionId: s.sessionId, label: 'bot', source: 'honeypot' })
    } else if (qa.has(s.visitorId)) {
      await labels.add({
        siteId: s.siteId,
        sessionId: s.sessionId,
        label: 'human',
        source: 'internal-human',
        visitorId: s.visitorId,
      })
    }

    return labels.has(s.siteId, s.sessionId)
  }
}
