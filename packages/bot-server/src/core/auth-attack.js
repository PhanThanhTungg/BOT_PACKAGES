import { count, points } from '../store/shared-state.js'
import { sha256 } from './net.js'

const hasKey = (key) => key != null && key !== ''

// mvp2/05: bộ đếm kết quả login do site báo.
// Chỉ giữ sha256(siteId + key đã chuẩn hoá), TTL ≤ 15 phút, không ghi vào store.
export function authAttack({ opts, store, report, shared, counter, sessions }) {
  const { onAuthAttack } = opts
  const AUTH = {
    multiKeySession: 5,
    multiKeyIp: 20,
    keyTargeted: 5,
    routeAttempts: 100,
    routeFailRatio: 0.6,
    ...opts.authThresholds,
  }

  const failedKeysOfSession = shared.sets('af-s', { max: 100_000, ttl: 600_000 })
  const failedKeysOfIp = shared.sets('af-i', { max: 100_000, ttl: 600_000 })
  const failedIpsOfKey = shared.sets('af-k', { max: 100_000, ttl: 900_000 })
  const routeAttempts = counter('af-r', 900)
  const routeFails = counter('af-rf', 900)
  const attackNotified = shared.flags('af-attack', { max: 10_000, ttl: 900_000 }) // onAuthAttack 1 lần / route / 15 phút

  // Dấu cách thừa (bàn phím iOS sau email gợi ý), NFC / NFD (bộ gõ tiếng Việt) → cùng một tài khoản
  const keyHash = (site, key) => sha256(site + String(key).trim().normalize('NFC').toLowerCase())
  const isAttack = (attempts, fails) => attempts >= AUTH.routeAttempts && fails / attempts >= AUTH.routeFailRatio

  return {
    /**
     * Tín hiệu auth.* của một request, từ kết quả login đã báo → có hiệu lực từ request kế tiếp.
     * multi-key-session nằm sẵn trong session. byIp = false: IP không đáng tin / relay → không auth.multi-key-ip.
     */
    async signals({ site, ipb, route, key, byIp }) {
      const rk = `${site}\n${route}`
      const [keysOfIp, ipsOfKey, attempts, fails] = await Promise.all([
        byIp ? failedKeysOfIp.size(`${site}\n${ipb}`) : 0,
        hasKey(key) ? failedIpsOfKey.size(`${site}\n${keyHash(site, key)}`) : 0,
        points(routeAttempts, rk),
        points(routeFails, rk),
      ])

      const ids = []
      if (keysOfIp >= AUTH.multiKeyIp) ids.push('auth.multi-key-ip')
      if (ipsOfKey >= AUTH.keyTargeted) ids.push('auth.key-targeted')
      if (attempts && isAttack(attempts, fails)) ids.push('auth.route-attack')
      return ids
    },

    /** Ghi một kết quả login. Tham số đầu: ngữ cảnh middleware đã lưu cho request. */
    async record({ site, sid, ip, route, relay }, { ok, key }) {
      const rk = `${site}\n${route}`
      const attempts = await count(routeAttempts, rk)
      const fails = ok ? await points(routeFails, rk) : await count(routeFails, rk)
      if (isAttack(attempts, fails) && (await attackNotified.claim(rk))) {
        try {
          await onAuthAttack?.({ siteId: site, route, attempts, failRatio: fails / attempts })
        } catch (e) {
          report(e)
        }
      }

      if (ok || !hasKey(key)) return

      const kh = keyHash(site, key)
      if (ip) {
        await Promise.all([
          relay ? null : failedKeysOfIp.add(`${site}\n${ip}`, kh), // relay: không auth.multi-key-ip
          failedIpsOfKey.add(`${site}\n${kh}`, ip),
        ])
      }
      if (sid && (await failedKeysOfSession.add(`${site}\n${sid}`, kh)) >= AUTH.multiKeySession) {
        const s = await store.getSession(site, sid)
        if (s) await sessions.pushSignals(s, ['auth.multi-key-session'])
      }
    },
  }
}
