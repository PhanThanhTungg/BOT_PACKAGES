// 02 C5 — chỉ đếm, không lưu toạ độ / nội dung phím.

const TRUSTED = ['mousemove', 'touchstart', 'wheel', 'keydown', 'click']
const UNTRUSTED = ['mousemove', 'pointerdown', 'keydown', 'touchstart', 'click']

export function behavior() {
  const doc = document
  let trusted, untrusted, visibleMs, since
  const reset = () => {
    trusted = {}
    untrusted = {}
    visibleMs = 0
    since = doc.visibilityState == 'visible' ? performance.now() : null
  }
  reset()

  const on = (e) => {
    const c = e.isTrusted ? TRUSTED.includes(e.type) && trusted : UNTRUSTED.includes(e.type) && untrusted
    if (c) c[e.type] = (c[e.type] || 0) + 1
  }
  for (const type of new Set([...TRUSTED, ...UNTRUSTED])) addEventListener(type, on, { capture: true, passive: true })
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState == 'visible') since ??= performance.now()
    else if (since != null) { visibleMs += performance.now() - since; since = null }
  })

  return {
    reset,
    snapshot: () => ({ trusted, untrusted, visibleMs: Math.round(visibleMs + (since != null ? performance.now() - since : 0)) }),
  }
}
