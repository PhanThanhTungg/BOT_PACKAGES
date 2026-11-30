// mvp2/04 — bẫy trong form. Chỉ đếm, không gửi nội dung form.
// Autofill / trình quản lý mật khẩu: cú bấm / Enter gửi form của người dùng vẫn là sự kiện trusted trong form.
const EVENTS = ['keydown', 'input', 'change', 'paste', 'pointerdown', 'focusin']
const NOT_TEXT = /^(hidden|submit|button|reset|image|checkbox|radio|file|color|range)$/
const LISTEN = { capture: true, passive: true }

const isText = (el) => el.tagName == 'TEXTAREA' || (el.tagName == 'INPUT' && !NOT_TEXT.test(el.type))
const countFilled = (form, trap) =>
  [...form.elements].filter((el) => el !== trap && el.value && isText(el) && el.getClientRects().length).length
// getAttribute: <input name="id"> (form sản phẩm Shopify) che f.id.
// Có ô mật khẩu → login: trình quản lý mật khẩu tự điền và tự gửi (form.untrusted-fill), cả khi site không khai
// data-bot-form. Form đăng ký muốn xét đủ thì khai data-bot-form="signup"
const formType = (f) => {
  const login = f.querySelector('input[type=password]') && 'login'
  return (f.dataset.botForm || login || f.getAttribute('name') || f.getAttribute('id') || '').slice(0, 32)
}

// Cùng cách ẩn với link bẫy: đẩy ra ngoài màn hình, không opacity / display:none
function addTrap(form) {
  const box = document.createElement('div')
  box.setAttribute('aria-hidden', 'true')
  box.style.cssText = 'position:absolute;top:-9999px;left:0;width:1px;height:1px;overflow:hidden' // không left âm: trang RTL

  const input = box.appendChild(document.createElement('input'))
  input.type = 'text'
  // Không dùng crypto.randomUUID: chỉ có trên HTTPS / Safari ≥ 15.4. Tên chỉ cần khác nhau, không cần bí mật
  input.name = 'bd_' + Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, '0')
  input.tabIndex = -1
  input.autocomplete = 'off'
  // 1Password / LastPass / Bitwarden / Dashlane: bỏ qua ô này
  for (const a of ['data-1p-ignore', 'data-lpignore', 'data-bwignore']) input.setAttribute(a, 'true')
  input.setAttribute('data-form-type', 'other')

  form.appendChild(box)
  return input
}

/**
 * Trả protect(selector, { mode }). Listener gắn một lần trên document (capture); form đã cài thì bỏ qua.
 * clicks(): ck / tp / tr tới lúc submit rồi đặt về 0 (mvp2.1/03 §1) — middleware() thấy click dịch chuyển trước beacon leave.
 */
export function formTraps(send, clicks) {
  const doc = document
  const forms = new WeakMap() // form → { trap, mode, type, first, trusted }
  let last = -1e9 // cú bấm / phím trusted gần nhất ở bất kỳ đâu: nút gửi nằm ngoài <form> (sticky footer gọi requestSubmit)

  const on = (e) => {
    if (!e.isTrusted) return
    if (e.type == 'pointerdown' || e.type == 'keydown') last = performance.now()

    const t = e.target
    const st = forms.get(t?.form ?? t?.closest?.('form'))
    if (!st) return
    st.trusted++
    st.first ??= performance.now()
  }
  for (const type of EVENTS) doc.addEventListener(type, on, LISTEN)

  doc.addEventListener('submit', (e) => {
    const f = e.target
    const st = forms.get(f)
    if (!st) return

    const hp = !!st.trap.value
    const block = hp && st.mode == 'block'
    send('form', {
      formType: st.type,
      hp,
      fillMs: Math.round(performance.now() - (st.first ?? 0)), // không có tương tác trusted → tính từ lúc tải trang
      trusted: st.trusted || +(performance.now() - last < 1000),
      filled: countFilled(f, st.trap),
      ...(block && { blocked: true }),
      ...clicks?.(),
    })

    // Người thật không thấy ô bẫy nên chặn an toàn. stopPropagation: handler gửi AJAX của site trên form cũng không chạy.
    if (block) {
      e.preventDefault()
      e.stopPropagation()
    }
  }, true)

  return (selector = 'form', { mode = 'detect' } = {}) => {
    (self.requestIdleCallback || setTimeout)(() => {
      try {
        for (const f of doc.querySelectorAll(selector)) {
          // Từng form: ô tên lạ (name="getAttribute"…) che thuộc tính của form này không bỏ các form sau
          try {
            if (f.tagName != 'FORM' || forms.has(f)) continue
            const type = formType(f)
            forms.set(f, { trap: addTrap(f), mode, type, first: null, trusted: 0 })
          } catch {}
        }
      } catch {}
    })
  }
}
