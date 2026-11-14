// mvp2/07 §1 — bộ đếm tần suất và cờ: RAM như MVP1, hoặc Redis (instance ioredis bên dùng truyền) dùng chung giữa các instance.
// Redis lỗi / treo → bộ đếm chuyển sang bản memory (insuranceLimiter), cờ đọc lỗi = không có cờ. Mọi lệnh Redis tối đa 50 ms
// kể cả khi bên dùng quên commandTimeout / để enableOfflineQueue: không bao giờ làm chậm response 204.
import { LRUCache } from 'lru-cache'
import { RateLimiterMemory, RateLimiterRedis } from 'rate-limiter-flexible'

const TIMEOUT = 50
const PREFIX = 'bd:'
// ≥ 3 lệnh lỗi / quá 50 ms trong 1 giây → bỏ qua Redis 5 giây: beacon gọi vài lệnh nối tiếp, mỗi lệnh chờ 50 ms là response chậm 150 ms.
// Một lệnh chậm lẻ (GC, CPU bận) không ngắt.
const DOWN_MS = 5000, TRIP = 3

const within = (p) => {
  let timer
  return Promise.race([p, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('redis timeout')), TIMEOUT) })]).finally(() => clearTimeout(timer))
}

export function sharedState({ redis, report }) {
  let warned = 0 // Redis down → báo onError tối đa 1 lần / phút, không theo từng beacon
  let downUntil = 0, fails = 0, failsSince = 0
  const down = () => Date.now() < downUntil
  const fail = (name, e) => {
    const now = Date.now()
    if (now - failsSince > 1000) { fails = 0; failsSince = now }
    if (++fails >= TRIP) downUntil = now + DOWN_MS
    if (Date.now() - warned > 60_000) { warned = Date.now(); report(new Error(`bot-server: redis lỗi ở ${name} (${e.message}) — tạm dùng RAM / bỏ qua cờ`)) }
  }
  const safe = (name, fn, fallback) => (down() ? Promise.resolve(fallback) : within(Promise.resolve().then(fn)).catch((e) => { fail(name, e); return fallback }))
  return {
    /** Bộ đếm `rate-limiter-flexible` (consume / penalty / get). name: tách khoá giữa các bộ đếm trên Redis. */
    limiter(name, points, duration) {
      const memory = new RateLimiterMemory({ points, duration })
      if (!redis) return memory
      const store = new RateLimiterRedis({ storeClient: redis, keyPrefix: PREFIX + name, points, duration, insuranceLimiter: memory })
      // consume() từ chối bằng RateLimiterRes khi vượt hạn mức (không phải lỗi); Error = Redis lỗi / quá 50 ms → bản memory
      const call = (m) => async (...a) => {
        if (down()) return memory[m](...a)
        try { return await within(store[m](...a)) } catch (e) {
          if (!(e instanceof Error)) throw e
          fail(name, e)
          return memory[m](...a)
        }
      }
      return { consume: call('consume'), penalty: call('penalty'), get: call('get') }
    },

    /**
     * Đếm phần tử khác nhau trong cửa sổ cố định ttl (ms) tính từ lần thêm đầu: async add(key, member) → số phần tử; size(key).
     * Redis: SADD + EXPIRE NX + SCARD một pipeline. Luôn đếm cả trong RAM: Redis lỗi → dùng số của instance này.
     */
    sets(name, { max, ttl, cap = 1000 }) {
      const c = new LRUCache({ max, ttl })
      const add = (k, m) => {
        let s = c.get(k)
        if (!s) c.set(k, (s = new Set()))
        if (s.size < cap) s.add(m) // ngưỡng đều nhỏ hơn cap nhiều; chặn một khoá phình RAM
        return s.size
      }
      const size = (k) => c.get(k)?.size ?? 0
      if (!redis) return { add: async (k, m) => add(k, m), size: async (k) => size(k) }
      const key = (k) => `${PREFIX}${name}:${k}`
      return {
        add: async (k, m) => {
          const n = add(k, m)
          const r = await safe(name, () => redis.pipeline().sadd(key(k), m).expire(key(k), Math.ceil(ttl / 1000), 'NX').scard(key(k)).exec(), null)
          const [err, v] = r?.[2] ?? [true]
          return err ? n : Math.max(n, v)
        },
        size: async (k) => Math.max(size(k), (await safe(name, () => redis.scard(key(k)), 0)) ?? 0),
      }
    },

    /**
     * Cờ có hạn: async get / set(key, value, ttlMs?) / delete / claim(key) (true đúng một lần trong ttl — chống dùng lại).
     * Redis: SET bd:<name>:<key> value PX ttl [NX]. claim khi Redis lỗi → giữ trong RAM của instance này.
     */
    flags(name, { max, ttl }) {
      const c = new LRUCache({ max, ttl })
      const local = (k) => (c.has(k) ? false : (c.set(k, 1), true))
      if (!redis) {
        return { get: async (k) => c.get(k), set: async (k, v, t = ttl) => { c.set(k, v, { ttl: t }) }, delete: async (k) => { c.delete(k) }, claim: async (k) => local(k) }
      }
      const key = (k) => `${PREFIX}${name}:${k}`
      return {
        get: async (k) => (await safe(name, () => redis.get(key(k)), null)) ?? undefined,
        set: async (k, v, t = ttl) => { await safe(name, () => redis.set(key(k), String(v), 'PX', t)) },
        delete: async (k) => { await safe(name, () => redis.del(key(k))) },
        claim: async (k) => {
          const r = await safe(name, () => redis.set(key(k), '1', 'PX', ttl, 'NX'), undefined)
          if (r === undefined) return local(k)
          if (r === 'OK') c.set(k, 1) // nhớ cả trong RAM: Redis mất sau đó vẫn chặn được dùng lại ở instance này
          return r === 'OK'
        },
      }
    },
  }
}
