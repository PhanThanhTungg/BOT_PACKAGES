// mvp3/02 §1 — C5b / C5c: thống kê chuột, phím, cuộn của một page view → `bx`. Không gửi toạ độ, không gửi phím.
// Chỉ gắn listener khi init({ behaviorDetail: true }) và có consent. Mọi số liệu cộng dồn online (Welford), bộ nhớ O(1).
// Chỉ sự kiện trusted: sự kiện do script của trang / extension dispatch đã có behavior.untrusted-events.

// Welford: [n, mean, M2]. Độ lệch chuẩn quần thể (chia n), n = 0 → 0
const W = () => [0, 0, 0]
const push = (w, x) => { const d = x - w[1]; w[1] += d / ++w[0]; w[2] += d * (x - w[1]) }
const std = (w) => (w[0] ? Math.sqrt(w[2] / w[0]) : 0)

export function detail() {
  // m: bộ đếm chuột; seg: đoạn đang mở; k: phím; s: cuộn; prev: pointermove trước (jumpN / movZero)
  let m, seg, cvSum, kInt, kHold, kLast, down, coarse, kSeen, sN, sUni, burst, prev
  const reset = () => {
    m = { mN: 0, segN: 0, straight: 0, jumpN: 0, scrEq: 0, movZero: 0, coalMax: 0, kN: 0 }
    seg = null; cvSum = 0
    kInt = W(); kHold = W(); kLast = null; down = {}; coarse = true; kSeen = 0
    sN = sUni = 0; burst = null
    prev = null
  }

  // Đoạn: [điểm đầu x, y, điểm cuối x, y, thời điểm cuối, số điểm, độ dài đường đi, Welford độ dài bước]
  const endSeg = () => {
    if (seg && seg[6] >= 100 && seg[5] >= 5) {
      m.segN++
      if (Math.hypot(seg[2] - seg[0], seg[3] - seg[1]) / seg[6] > 0.99) m.straight++
      cvSum += std(seg[7]) / seg[7][1] // độ dài ≥ 100 px → trung bình bước > 0
    }
    seg = null
  }
  const point = (x, y, t) => {
    if (seg && t - seg[4] > 100) endSeg() // dừng > 100 ms
    if (!seg) { seg = [x, y, x, y, t, 1, 0, W()]; return }
    const d = Math.hypot(x - seg[2], y - seg[3])
    seg[2] = x; seg[3] = y; seg[4] = t; seg[5]++; seg[6] += d
    push(seg[7], d)
  }

  const move = (e) => {
    if (!e.isTrusted || e.pointerType != 'mouse') return
    m.mN++
    const co = e.getCoalescedEvents?.() ?? []
    m.coalMax = Math.max(m.coalMax, co.length)
    for (const p of co.length ? co : [e]) point(p.clientX, p.clientY, p.timeStamp)
    // C5c: cửa sổ có thanh trình duyệt thì trình duyệt thật luôn có screenY > clientY
    if (outerHeight > innerHeight && e.screenX === e.clientX && e.screenY === e.clientY) m.scrEq++
    if (prev) {
      const dx = e.clientX - prev[0], dy = e.clientY - prev[1]
      if (Math.hypot(dx, dy) > 300) m.jumpN++
      if ((dx || dy) && e.movementX === 0 && e.movementY === 0) m.movZero++
    }
    prev = [e.clientX, e.clientY]
  }
  const press = (e) => { if (e.isTrusted && e.pointerType == 'mouse') endSeg() }

  // Đồng hồ thô (Tor / resistFingerprinting): mọi timeStamp phím là bội số của 10 ms → không tính thống kê thời gian
  const tick = (t) => { kSeen++; if (t % 10) coarse = false }
  const key = (e) => {
    if (!e.isTrusted || e.repeat || e.isComposing || e.keyCode == 229) return
    const t = e.timeStamp
    tick(t)
    m.kN++
    if (kLast != null && t - kLast < 2000) push(kInt, t - kLast)
    kLast = t
    down[e.code] = t
  }
  const up = (e) => {
    if (!e.isTrusted || down[e.code] == null) return
    tick(e.timeStamp)
    push(kHold, e.timeStamp - down[e.code])
    delete down[e.code]
  }

  // Đợt cuộn: [deltaY, thời điểm cuối, số sự kiện, Welford khoảng thời gian]
  const endBurst = () => {
    if (burst && burst[2] >= 5 && std(burst[3]) <= Math.max(2, 0.05 * burst[3][1])) sUni += burst[2]
    burst = null
  }
  const wheel = (e) => {
    if (!e.isTrusted) return
    sN++
    const t = e.timeStamp
    if (burst && (e.deltaY !== burst[0] || t - burst[1] >= 500)) endBurst()
    if (!burst) burst = [e.deltaY, t, 1, W()]
    else { push(burst[3], t - burst[1]); burst[1] = t; burst[2]++ }
  }

  reset()
  const o = { capture: true, passive: true }
  addEventListener('pointermove', move, o)
  addEventListener('pointerdown', press, o)
  addEventListener('pointerup', press, o)
  addEventListener('keydown', key, o)
  addEventListener('keyup', up, o)
  addEventListener('wheel', wheel, o)

  return {
    reset,
    /** `bx` của page view (đóng đoạn / đợt đang mở). Không đủ mẫu → 0, không bao giờ NaN. */
    snapshot() {
      endSeg(); endBurst()
      const ok = !(coarse && kSeen) // có ít nhất một sự kiện phím và mọi timeStamp là bội số của 10 ms → bỏ
      const kIntN = ok ? kInt[0] : 0, kHoldN = ok ? kHold[0] : 0
      return {
        mN: m.mN, segN: m.segN, segStraight: m.segN ? m.straight / m.segN : 0, stepCv: m.segN ? cvSum / m.segN : 0, jumpN: m.jumpN,
        kN: m.kN, kIntN, kIntMean: kIntN ? kInt[1] : 0, kIntStd: kIntN ? std(kInt) : 0, kHoldN, kHoldStd: kHoldN ? std(kHold) : 0,
        sN, sUniform: sN ? sUni / sN : 0,
        scrEq: m.scrEq, movZero: m.movZero, coalMax: m.coalMax,
      }
    },
  }
}
