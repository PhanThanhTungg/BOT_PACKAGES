import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { count, limited, points } from '../store/shared-state.js'
import { UUID, ipBucket, normIp, sha256, uaHash, uaOf } from './net.js'
import { parse } from './payload.js'

// Lời giải đúng theo IP trong 10 phút: độ khó × 2^(⌊a / 10⌋ + ⌊b / 50⌋),
//   a = lời giải không phải session human cùng UA,
//   b = của session human (mọi tuổi: login.html giải lúc tải trang).
// Trần CH_MAX (~1 s desktop, ~5–7 s Android tầm trung — người thật trên CGNAT cũng chịu). IP relay không đếm.
// shortcut: chưa đo trên Android thật, đo rồi chỉnh
// ponytail: chỉ theo ipBucket; bot xoay proxy dân cư không bị tăng (giới hạn đã biết của PoW)
const CH_STEP = 10
const CH_STEP_HUMAN = 50
const CH_MAX = 1_000_000
const CHALLENGE_TTL = 5 * 60_000

// Session trẻ hơn (giờ server, client không giả được) chưa được bài human — chỉ để chọn bài gốc
const MATURE_MS = 10_000

// Clearance không session: gắn IP (không chỉ ASN) và tối đa ANON_USES request — một lời giải không mở cổng
// cho cả mạng / cả 10 phút. ponytail: hằng số; người dùng ad-blocker vượt mức thì giải lại (~1–2 s, không UI).
const ANON_USES = 20

const SALT_RE = /^[0-9a-f]{24}$/

const ipTag = (ip) => sha256('ip\n' + ipBucket(ip)).slice(0, 22)
const mac = (key, s) => createHmac('sha256', key).update(s).digest('base64url')

/** mvp2/03: PoW + clearance. Không có clearanceSecret → tắt hẳn (`enabled` = false). */
export function challenges(ctx) {
  const { opts, store, report, sites, shared, limiters, counter, ipInfo, isRelay, trust, sessions } = ctx
  const { challengeRateLimitPerIp = 120 } = opts
  // Phần tử đầu dùng để ký, mọi phần tử dùng để kiểm (xoay khoá).
  const secrets = [opts.clearanceSecret].flat().filter((k) => typeof k == 'string' && k)
  const difficulty = { human: 50_000, suspicious: 500_000, ...opts.challengeDifficulty }
  const clearanceTtl = { session: 30 * 60_000, anonymous: 10 * 60_000, ...opts.clearanceTtl }
  const usedSalts = shared.flags('ch', { max: 100_000, ttl: CHALLENGE_TTL })

  // /bd/c: mỗi lượt có thể đọc store. Riêng với beacon: người thật cần 1–2 bài / 30 phút
  // (một bot.challenge() ≤ 6 request), còn đây là trần số clearance một IP mua được.
  // mvp2.1/01 §2: hai lớp — chung (×5, mọi lượt, trước khi đọc store) và gốc (lượt không phải
  // session human cùng UA, xét sau khi đã đọc session). CGNAT người thật tới ~300 lượt mới 403. Relay: cả hai ×10.
  // Gốc khoá theo IP + UA: bot proxy dân cư làm cạn hạn mức của một IP CGNAT thì chỉ UA của nó bị 403
  const chAll = limiters('rl-ch-all', challengeRateLimitPerIp * 5, 600)
  const chBase = limiters('rl-ch', challengeRateLimitPerIp, 600)
  const over = (lim, ip, ua) => {
    const key = ipBucket(ip) + (ua ? '\n' + uaHash(ua) : '')
    return !trust.off && limited(lim(isRelay(ip, true)), key)
  }

  const solvedPerIp = shared.limiter('ch-ok', 1, 600)
  const solvedHumanPerIp = shared.limiter('ch-ok-h', 1, 600)
  // Lượt dùng clearance không session, khoá = chữ ký
  const anonUses = counter('clr-anon', Math.ceil(clearanceTtl.anonymous / 1000))

  const macOk = (s, sig) => {
    if (typeof sig != 'string') return false
    const given = Buffer.from(sig)
    return secrets.some((k) => {
      const expected = Buffer.from(mac(k, s))
      return expected.length === given.length && timingSafeEqual(expected, given)
    })
  }

  // Độ khó tăng theo số lời giải đúng gần đây của IP (xem đầu file)
  async function maxNumber(base, ip) {
    if (trust.off || isRelay(ip, true)) return base
    const k = ipBucket(ip)
    const [a, b] = await Promise.all([points(solvedPerIp, k), points(solvedHumanPerIp, k)])
    const scaled = base * 2 ** (Math.floor(a / CH_STEP) + Math.floor(b / CH_STEP_HUMAN))
    return Math.min(scaled, Math.max(base, CH_MAX))
  }

  // Lỗi store / resolveSite → onError rồi 403; không ném ra adapter (adapter chỉ thấy 403, không ai biết vì sao)
  const safe = (f) => async (a) => {
    try {
      return await f(a)
    } catch (e) {
      report(e)
      return false
    }
  }

  return {
    enabled: secrets.length > 0,

    // 03 §3: chữ ký, hạn, site, UA, ASN (nếu có GeoIP). sid = session đang dùng, hoặc null khi request
    // không có session hợp lệ (khi đó thêm IP + số lần dùng). Trả true / false;
    // null = token không session hợp lệ nhưng route không nhận (mvp4/00 T4.7 `anonymousClearance: false`).
    async clearanceOk(token, { site, ua, ip, session, countUse, anonymous = true }) {
      const [payload, sig] = String(token).split('.')
      if (!payload || !macOk(payload, sig)) return false

      const c = parse(Buffer.from(payload, 'base64url').toString())
      if (!(c?.exp > Date.now()) || c.site !== site || c.ua !== uaHash(ua)) return false

      const asn = ipInfo(ip, !trust.off).asn
      const relayOk = c.relay && isRelay(ip, !trust.off) // mvp2.1/01 §1
      if (c.asn != null && asn != null && c.asn !== asn && !relayOk) return false
      if (c.ip !== undefined && c.ip !== ipTag(ip)) return false // không session, hoặc session cấp trên IP datacenter

      if (c.sid !== null) return c.sid === session?.sessionId
      if (session) return false
      if (!anonymous) return null
      return !countUse || (await count(anonUses, sig)) <= ANON_USES
    },

    /**
     * 03 §1 bước 2. null = tắt (không clearanceSecret → 404); false = 403; { retryAfter } khi session chưa được ghi.
     * Session khác UA / đã là bot vẫn nhận bài bình thường, chỉ không bao giờ được cấp clearance (không lộ lý do).
     */
    issueChallenge: safe(async ({ siteId, sessionId, ua, ip } = {}) => {
      if (!secrets.length) return null
      ip = normIp(ip)
      if (await over(chAll, ip)) return false
      if (typeof siteId != 'string' || !(await sites.fetch(siteId))) return false

      ua = uaOf(ua)
      if (sessionId && !UUID.test(sessionId)) return false
      const s = sessionId ? await store.getSession(siteId, sessionId) : null
      const human = !!s && s.typeRank === 0 && s.ua === ua

      // retryAfter trước hạn mức gốc: login.html xin bài trước khi beacon load tới,
      // không phát bài nên chỉ cần chAll (mvp2.1/01 §2)
      if (sessionId && !s) return { retryAfter: 1 }
      if (!human && (await over(chBase, ip, ua))) return false

      // Một beacon giả là có session human → bài human chỉ cho session đủ tuổi
      const mature = human && Date.now() - s.firstSeen >= MATURE_MS
      const max = await maxNumber(mature ? difficulty.human : difficulty.suspicious, ip)

      const sid = s ? sessionId : ''
      const salt = randomBytes(12).toString('hex')
      const challenge = sha256(salt + randomInt(0, max + 1))
      const exp = Date.now() + CHALLENGE_TTL
      const signature = mac(secrets[0], [challenge, siteId, sid, exp].join('\n'))
      return { algorithm: 'SHA-256', challenge, salt, maxNumber: max, signature, exp }
    }),

    /** 03 §1 bước 4. null = tắt; false = 403 (sai / hết hạn / đã dùng / session không được cấp); { token, maxAge }. */
    redeemChallenge: safe(async ({ siteId, sessionId, salt, number, signature, exp, ua, ip } = {}) => {
      if (!secrets.length) return null
      ip = normIp(ip)
      ua = uaOf(ua)
      if (await over(chAll, ip)) return false

      const sid = sessionId ?? ''
      if (typeof siteId != 'string') return false
      // salt đúng dạng issueChallenge sinh ra: không cho dời chữ số từ number sang salt (cùng hash, salt "mới")
      if (typeof salt != 'string' || !SALT_RE.test(salt)) return false
      if (!Number.isInteger(number) || number < 0) return false
      if (!(typeof exp == 'number' && exp > Date.now())) return false
      if (sid && !UUID.test(sid)) return false

      const challenge = sha256(salt + number)
      if (!macOk([challenge, siteId, sid, exp].join('\n'), signature)) return false
      // Chống dùng lại lời giải theo bài (Redis: dùng chung mọi instance)
      if (!(await usedSalts.claim(challenge))) return false

      const s = sid ? await store.getSession(siteId, sid) : null
      const ok = !sid || (s && sessions.usable(s, ua, ip) && s.type !== 'bot')
      const human = !!s && ok && s.typeRank === 0 // usable() đã so UA
      if (!human && (await over(chBase, ip, ua))) return false
      if (!ok) return false

      const net = ipInfo(ip, !trust.off)
      const relay = net.ids.includes('ip.private-relay')
      if (!trust.off && !relay) await (human ? solvedHumanPerIp : solvedPerIp).penalty(ipBucket(ip))

      const maxAge = sid ? clearanceTtl.session : clearanceTtl.anonymous
      // Không session, hoặc IP datacenter (một ASN cloud = cả AWS / GCP, gắn ASN không giữ được gì) → gắn cả IP
      const bindIp = !sid || net.ids.includes('ip.datacenter')
      const claims = {
        site: siteId,
        sid: sid || null,
        ua: uaHash(ua),
        asn: net.asn ?? null,
        ...(bindIp && { ip: ipTag(ip) }),
        ...(relay && { relay: true }),
        exp: Date.now() + maxAge,
      }
      const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
      return { token: payload + '.' + mac(secrets[0], payload), maxAge }
    }),
  }
}
