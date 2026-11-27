// 02 C5 — chỉ đếm, không lưu toạ độ / nội dung phím.

const TRUSTED = ['mousemove', 'touchstart', 'wheel', 'keydown', 'click']
const UNTRUSTED = ['mousemove', 'pointerdown', 'keydown', 'touchstart', 'click']
const PTR = '_bd_p' // mvp2.1/03 §1: [last, run] trong sessionStorage — chỉ trong tab, không gửi đi

export function behavior() {
  const doc = document
  let trusted, untrusted, visibleMs, since, ck, tp, tr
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
  let last = null, run = 0, moves = 0, jump = false, back = false, fresh = true
  try { const [l, r] = JSON.parse(sessionStorage[PTR]); if (Array.isArray(l)) last = l; run = +r || 0 } catch {}
  const save = () => { try { sessionStorage[PTR] = JSON.stringify([last, run]) } catch {} }
  const far = (e, px) => !last || Math.hypot(e.clientX - last[0], e.clientY - last[1]) > px
  const move = (e) => {
    jump = !back && far(e, fresh ? 300 : 50) // move đầu của trang: bố cục mới có thể dời nút → 300 px
    back = fresh = false
    moves++
    last = [e.clientX, e.clientY]
  }
  const press = (e) => {
    if (e.pointerType != 'mouse' || e.button) return
    ck++
    // back: con trỏ có thể đã đổi chỗ mà trang không thấy move → miễn đúng một lần bấm
    if (back) back = false
    else if (far(e, 24) || (moves == 1 && jump)) { tp++; if (++run == 3) tr++ }
    else run = 0
    moves = fresh = 0 // last giờ là chỗ bấm của trang này, không còn đọc từ sessionStorage
    last = [e.clientX, e.clientY]
    save()
  }
  const away = () => { back = true }

  const on = (e) => {
    const c = e.isTrusted ? TRUSTED.includes(e.type) && trusted : UNTRUSTED.includes(e.type) && untrusted
    if (c) c[e.type] = (c[e.type] || 0) + 1
    if (e.isTrusted) e.type == 'mousemove' ? move(e) : e.type == 'pointerdown' && press(e)
  }
  for (const type of new Set([...TRUSTED, ...UNTRUSTED])) addEventListener(type, on, { capture: true, passive: true })
  // Ra ngoài cửa sổ / vào iframe, PDF nhúng: trang cha không nhận mousemove
  addEventListener('mouseout', (e) => { const r = e.relatedTarget; if (e.isTrusted && (!r || /^(IFRAME|EMBED|OBJECT)$/.test(r.tagName))) away() }, { capture: true, passive: true })
  // Không capture: chỉ blur của chính window (popup <select> / date picker / autofill, Alt+Tab), không phải blur của ô nhập
  // Mọi lối bật back chỉ nhận sự kiện trusted: script dispatch blur giả trước mỗi click thì được miễn mãi
  addEventListener('blur', (e) => { if (e.isTrusted && e.target === self) away() })
  addEventListener('pageshow', (e) => { if (e.isTrusted && e.persisted) away() })
  addEventListener('dragend', (e) => { if (e.isTrusted) away() }) // kéo-thả HTML5: trình duyệt không bắn mousemove trong lúc kéo
  addEventListener('pagehide', save) // Back của chuột / Alt+←: trang sau so với chỗ con trỏ thật, không phải chỗ bấm cuối
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState == 'visible') { since ??= performance.now(); away() }
    else if (since != null) { visibleMs += performance.now() - since; since = null }
  })

  // Lấy ck / tp / tr rồi đặt về 0: beacon form gửi phần tới lúc submit, leave sau đó chỉ gửi phần còn lại
  const clicks = () => { const c = ck ? { ck, tp, tr } : {}; ck = tp = tr = 0; return c }

  return {
    reset,
    clicks,
    snapshot: () => ({ trusted, untrusted, visibleMs: Math.round(visibleMs + (since != null ? performance.now() - since : 0)), ...clicks() }),
  }
}
