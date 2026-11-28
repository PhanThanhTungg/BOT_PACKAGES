// 02 C5 — chỉ đếm, không lưu toạ độ / nội dung phím.

const TRUSTED = ['mousemove', 'touchstart', 'wheel', 'keydown', 'click']
const UNTRUSTED = ['mousemove', 'pointerdown', 'keydown', 'touchstart', 'click']
const PTR = '_bd_p' // mvp2.1/03 §1: [last, run] trong sessionStorage — chỉ trong tab, không gửi đi
const LISTEN = { capture: true, passive: true }

export function behavior() {
  const doc = document
  let trusted
  let untrusted
  let visibleMs
  let since
  let ck
  let tp
  let tr

  const reset = () => {
    trusted = {}
    untrusted = {}
    visibleMs = 0
    ck = tp = tr = 0
    since = doc.visibilityState == 'visible' ? performance.now() : null
  }
  reset()

  // mvp2.1/03 §1 — click dịch chuyển. Trạng thái con trỏ (last / moves / run) không reset khi đổi route SPA.
  // ponytail: ngưỡng 24 / 50 / 300 px theo spec, chưa qua spike T21.7 trên Chrome / Firefox / Safari + trackpad
  let last = null
  let run = 0
  let moves = 0
  let jump = false
  let back = false
  let fresh = true
  try {
    const [l, r] = JSON.parse(sessionStorage[PTR])
    if (Array.isArray(l)) last = l
    run = +r || 0
  } catch {}

  const save = () => {
    try {
      sessionStorage[PTR] = JSON.stringify([last, run])
    } catch {}
  }
  const far = (e, px) => !last || Math.hypot(e.clientX - last[0], e.clientY - last[1]) > px

  const move = (e) => {
    jump = !back && far(e, fresh ? 300 : 50) // move đầu của trang: bố cục mới có thể dời nút → 300 px
    back = false
    fresh = false
    moves++
    last = [e.clientX, e.clientY]
  }

  const press = (e) => {
    if (e.pointerType != 'mouse' || e.button) return
    ck++

    // back: con trỏ có thể đã đổi chỗ mà trang không thấy move → miễn đúng một lần bấm
    const teleported = far(e, 24) || (moves == 1 && jump)
    if (back) {
      back = false
    } else if (teleported) {
      tp++
      if (++run == 3) tr++
    } else {
      run = 0
    }

    moves = 0
    fresh = false // last giờ là chỗ bấm của trang này, không còn đọc từ sessionStorage
    last = [e.clientX, e.clientY]
    save()
  }

  const away = () => {
    back = true
  }

  const on = (e) => {
    const counts = e.isTrusted ? TRUSTED.includes(e.type) && trusted : UNTRUSTED.includes(e.type) && untrusted
    if (counts) counts[e.type] = (counts[e.type] || 0) + 1

    if (!e.isTrusted) return
    if (e.type == 'mousemove') move(e)
    if (e.type == 'pointerdown') press(e)
  }
  for (const type of new Set([...TRUSTED, ...UNTRUSTED])) addEventListener(type, on, LISTEN)

  // Ra ngoài cửa sổ / vào iframe, PDF nhúng: trang cha không nhận mousemove
  addEventListener('mouseout', (e) => {
    const to = e.relatedTarget
    if (e.isTrusted && (!to || /^(IFRAME|EMBED|OBJECT)$/.test(to.tagName))) away()
  }, LISTEN)
  // Không capture: chỉ blur của chính window (popup <select> / date picker / autofill, Alt+Tab), không phải blur của ô nhập
  // Mọi lối bật back chỉ nhận sự kiện trusted: script dispatch blur giả trước mỗi click thì được miễn mãi
  addEventListener('blur', (e) => {
    if (e.isTrusted && e.target === self) away()
  })
  addEventListener('pageshow', (e) => {
    if (e.isTrusted && e.persisted) away()
  })
  // Kéo-thả HTML5: trình duyệt không bắn mousemove trong lúc kéo
  addEventListener('dragend', (e) => {
    if (e.isTrusted) away()
  })
  addEventListener('pagehide', save) // Back của chuột / Alt+←: trang sau so với chỗ con trỏ thật, không phải chỗ bấm cuối
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState == 'visible') {
      since ??= performance.now()
      away()
    } else if (since != null) {
      visibleMs += performance.now() - since
      since = null
    }
  })

  // Lấy ck / tp / tr rồi đặt về 0: beacon form gửi phần tới lúc submit, leave sau đó chỉ gửi phần còn lại
  const clicks = () => {
    const c = ck ? { ck, tp, tr } : {}
    ck = tp = tr = 0
    return c
  }
  const visibleNow = () => Math.round(visibleMs + (since != null ? performance.now() - since : 0))

  return {
    reset,
    clicks,
    snapshot: () => ({ trusted, untrusted, visibleMs: visibleNow(), ...clicks() }),
  }
}
