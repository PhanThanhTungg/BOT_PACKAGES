// mvp2/04 — bẫy trong form. Chỉ đếm, không gửi nội dung form.
// Autofill / trình quản lý mật khẩu: cú bấm / Enter gửi form của người dùng vẫn là sự kiện trusted trong form.
const EVENTS = ['keydown', 'input', 'change', 'paste', 'pointerdown', 'focusin']
const NOT_TEXT = /^(hidden|submit|button|reset|image|checkbox|radio|file|color|range)$/

/** Trả protect(selector, { mode }). Listener gắn một lần trên document (capture); form đã cài thì bỏ qua. */
/** clicks(): ck / tp / tr tới lúc submit rồi đặt về 0 (mvp2.1/03 §1) — middleware() thấy click dịch chuyển trước beacon leave. */
export function formTraps(send, clicks) {
  const doc = document
  const forms = new WeakMap() // form → { trap, mode, type, first, trusted }
  let last = -1e9 // cú bấm / phím trusted gần nhất ở bất kỳ đâu: nút gửi nằm ngoài <form> (sticky footer gọi requestSubmit)

  const on = (e) => {
    const t = e.target
    if (e.isTrusted && (e.type == 'pointerdown' || e.type == 'keydown')) last = performance.now()
    const st = e.isTrusted && forms.get(t?.form ?? t?.closest?.('form'))
    if (st) { st.trusted++; st.first ??= performance.now() }
  }
  for (const type of EVENTS) doc.addEventListener(type, on, { capture: true, passive: true })

  doc.addEventListener('submit', (e) => {
    const f = e.target, st = forms.get(f)
    if (!st) return
    const hp = !!st.trap.value
    const filled = [...f.elements].filter((el) => el !== st.trap && el.value && (el.tagName == 'TEXTAREA' || (el.tagName == 'INPUT' && !NOT_TEXT.test(el.type))) && el.getClientRects().length).length
    const block = hp && st.mode == 'block'
    // Không có tương tác trusted → tính từ lúc tải trang
    send('form', { formType: st.type, hp, fillMs: Math.round(performance.now() - (st.first ?? 0)), trusted: st.trusted || +(performance.now() - last < 1000), filled, ...(block && { blocked: true }), ...clicks?.() })
    // Người thật không thấy ô bẫy nên chặn an toàn. stopPropagation: handler gửi AJAX của site trên form cũng không chạy.
    if (block) { e.preventDefault(); e.stopPropagation() }
  }, true)

  return (selector = 'form', { mode = 'detect' } = {}) => {
    (self.requestIdleCallback || setTimeout)(() => {
      try {
        for (const f of doc.querySelectorAll(selector)) {
          if (f.tagName != 'FORM' || forms.has(f)) continue
          // Cùng cách ẩn với link bẫy: đẩy ra ngoài màn hình, không opacity / display:none
          const d = doc.createElement('div')
          d.setAttribute('aria-hidden', 'true')
          d.style.cssText = 'position:absolute;top:-9999px;left:0;width:1px;height:1px;overflow:hidden' // không left âm: trang RTL
          const i = d.appendChild(doc.createElement('input'))
          i.type = 'text'
          i.name = 'bd_' + crypto.randomUUID().slice(0, 6)
          i.tabIndex = -1
          i.autocomplete = 'off'
          // 1Password / LastPass / Bitwarden / Dashlane: bỏ qua ô này
          for (const a of ['data-1p-ignore', 'data-lpignore', 'data-bwignore']) i.setAttribute(a, 'true')
          i.setAttribute('data-form-type', 'other')
          f.appendChild(d)
          forms.set(f, { trap: i, mode, type: (f.dataset.botForm || f.getAttribute('name') || f.id || '').slice(0, 32), first: null, trusted: 0 })
        }
      } catch {}
    })
  }
}
