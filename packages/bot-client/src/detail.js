// mvp3/02 §1 — C5b / C5c: thống kê chuột, phím, cuộn của một page view → `bx`. Không gửi toạ độ, không gửi phím.
// Chỉ gắn listener khi init({ behaviorDetail: true }) và có consent. Mọi số liệu cộng dồn online (Welford), bộ nhớ O(1).
// Chỉ sự kiện trusted: sự kiện do script của trang / extension dispatch đã có behavior.untrusted-events.

const LISTEN = { capture: true, passive: true }

// Welford. Độ lệch chuẩn quần thể (chia n), n = 0 → 0
const stats = () => ({ n: 0, mean: 0, m2: 0 })
const push = (w, x) => {
  const d = x - w.mean
  w.mean += d / ++w.n
  w.m2 += d * (x - w.mean)
}
const std = (w) => (w.n ? Math.sqrt(w.m2 / w.n) : 0)

export function detail() {
  let m // bộ đếm chuột
  let seg // đoạn chuột đang mở
  let cvSum
  let kInt
  let kHold
  let kLast
  let down
  let coarse
  let kSeen
  let sN
  let sUni
  let burst // đợt cuộn đang mở
  let prev // pointermove trước (jumpN / movZero)

  const reset = () => {
    m = { mN: 0, segN: 0, straight: 0, jumpN: 0, scrEq: 0, movZero: 0, coalMax: 0, kN: 0 }
    seg = null
    cvSum = 0
    kInt = stats()
    kHold = stats()
    kLast = null
    down = {}
    coarse = true
    kSeen = 0
    sN = 0
    sUni = 0
    burst = null
    prev = null
  }

  // Đoạn: điểm đầu (x0, y0), điểm cuối (x, y), thời điểm cuối t, số điểm n, độ dài đường đi len, độ dài từng bước
  const endSeg = () => {
    const long = seg && seg.len >= 100 && seg.n >= 5
    if (long) {
      m.segN++
      if (Math.hypot(seg.x - seg.x0, seg.y - seg.y0) / seg.len > 0.99) m.straight++
      cvSum += std(seg.steps) / seg.steps.mean // độ dài ≥ 100 px → trung bình bước > 0
    }
    seg = null
  }
  const point = (x, y, t) => {
    if (seg && t - seg.t > 100) endSeg() // dừng > 100 ms
    if (!seg) {
      seg = { x0: x, y0: y, x, y, t, n: 1, len: 0, steps: stats() }
      return
    }

    const d = Math.hypot(x - seg.x, y - seg.y)
    seg.x = x
    seg.y = y
    seg.t = t
    seg.n++
    seg.len += d
    push(seg.steps, d)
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
      const dx = e.clientX - prev[0]
      const dy = e.clientY - prev[1]
      if (Math.hypot(dx, dy) > 300) m.jumpN++
      if ((dx || dy) && e.movementX === 0 && e.movementY === 0) m.movZero++
    }
    prev = [e.clientX, e.clientY]
  }
  const press = (e) => {
    if (e.isTrusted && e.pointerType == 'mouse') endSeg()
  }

  // Đồng hồ thô (Tor / resistFingerprinting): mọi timeStamp phím là bội số của 10 ms → không tính thống kê thời gian
  const tick = (t) => {
    kSeen++
    if (t % 10) coarse = false
  }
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

  // Đợt cuộn: deltaY dy, thời điểm cuối t, số sự kiện n, khoảng thời gian giữa các sự kiện
  const endBurst = () => {
    const uniform = burst && burst.n >= 5 && std(burst.gaps) <= Math.max(2, 0.05 * burst.gaps.mean)
    if (uniform) sUni += burst.n
    burst = null
  }
  const wheel = (e) => {
    if (!e.isTrusted) return
    sN++

    const t = e.timeStamp
    if (burst && (e.deltaY !== burst.dy || t - burst.t >= 500)) endBurst()
    if (!burst) {
      burst = { dy: e.deltaY, t, n: 1, gaps: stats() }
      return
    }

    push(burst.gaps, t - burst.t)
    burst.t = t
    burst.n++
  }

  reset()
  addEventListener('pointermove', move, LISTEN)
  addEventListener('pointerdown', press, LISTEN)
  addEventListener('pointerup', press, LISTEN)
  addEventListener('keydown', key, LISTEN)
  addEventListener('keyup', up, LISTEN)
  addEventListener('wheel', wheel, LISTEN)

  return {
    reset,
    /** `bx` của page view (đóng đoạn / đợt đang mở). Không đủ mẫu → 0, không bao giờ NaN. */
    snapshot() {
      endSeg()
      endBurst()

      // Có ít nhất một sự kiện phím và mọi timeStamp là bội số của 10 ms → bỏ thống kê thời gian phím
      const coarseClock = coarse && kSeen
      const kIntN = coarseClock ? 0 : kInt.n
      const kHoldN = coarseClock ? 0 : kHold.n
      return {
        mN: m.mN,
        segN: m.segN,
        segStraight: m.segN ? m.straight / m.segN : 0,
        stepCv: m.segN ? cvSum / m.segN : 0,
        jumpN: m.jumpN,
        kN: m.kN,
        kIntN,
        kIntMean: kIntN ? kInt.mean : 0,
        kIntStd: kIntN ? std(kInt) : 0,
        kHoldN,
        kHoldStd: kHoldN ? std(kHold) : 0,
        sN,
        sUniform: sN ? sUni / sN : 0,
        scrEq: m.scrEq,
        movZero: m.movZero,
        coalMax: m.coalMax,
      }
    },
  }
}
