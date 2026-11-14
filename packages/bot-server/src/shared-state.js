// mvp2/07 §1 — bộ đếm tần suất và cờ: RAM như MVP1, hoặc Redis (instance ioredis bên dùng truyền) dùng chung giữa các instance.
// Redis lỗi / treo → bộ đếm chuyển sang bản memory (insuranceLimiter), cờ đọc lỗi = không có cờ. Mọi lệnh Redis tối đa 50 ms
// kể cả khi bên dùng quên commandTimeout / để enableOfflineQueue: không bao giờ làm chậm response 204.
import { LRUCache } from 'lru-cache'
import { RateLimiterMemory, RateLimiterRedis, RLWrapperTimeouts } from 'rate-limiter-flexible'

const TIMEOUT = 50
const PREFIX = 'bd:'

const within = (p) => {
  let timer
  return Promise.race([p, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('redis timeout')), TIMEOUT) })]).finally(() => clearTimeout(timer))
}

export function sharedState({ redis, report }) {
  let warned = 0 // Redis down → báo onError tối đa 1 lần / phút, không theo từng beacon
  const safe = (name, fn, fallback) => within(Promise.resolve().then(fn)).catch((e) => {
    if (Date.now() - warned > 60_000) { warned = Date.now(); report(new Error(`bot-server: redis lỗi ở ${name} (${e.message}) — tạm dùng RAM / bỏ qua cờ`)) }
    return fallback
  })
  return {
    /** Bộ đếm `rate-limiter-flexible` (consume / penalty / get). name: tách khoá giữa các bộ đếm trên Redis. */
    limiter(name, points, duration) {
      const memory = new RateLimiterMemory({ points, duration })
      if (!redis) return memory
      const store = new RateLimiterRedis({ storeClient: redis, keyPrefix: PREFIX + name, points, duration, insuranceLimiter: memory })
      return new RLWrapperTimeouts({ limiter: store, timeoutMs: TIMEOUT, insuranceLimiter: memory })
    },

    /** Cờ có hạn: async get / set(key, value, ttlMs?) / delete. Redis: SET bd:<name>:<key> value PX ttl. */
    flags(name, { max, ttl }) {
      if (!redis) {
        const c = new LRUCache({ max, ttl })
        return { get: async (k) => c.get(k), set: async (k, v, t = ttl) => { c.set(k, v, { ttl: t }) }, delete: async (k) => { c.delete(k) } }
      }
      const key = (k) => `${PREFIX}${name}:${k}`
      return {
        get: async (k) => (await safe(name, () => redis.get(key(k)), null)) ?? undefined,
        set: async (k, v, t = ttl) => { await safe(name, () => redis.set(key(k), String(v), 'PX', t)) },
        delete: async (k) => { await safe(name, () => redis.del(key(k))) },
      }
    },
  }
}
