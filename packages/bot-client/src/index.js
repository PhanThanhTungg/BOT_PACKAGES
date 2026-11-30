import { cheap, heavy } from './signals.js'
import { behavior } from './behavior.js'
import { trapHtml } from './trap.js'
import { solveChallenge } from './challenge.js'
import { formTraps } from './form.js'
import { detail } from './detail.js'

const V = '1.0.1'

// randomUUID chỉ có trên HTTPS (secure context) và Safari ≥ 15.4 / Chrome ≥ 92 → tự ghép v4 từ getRandomValues
const randomHex = (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)
const uuid = () => crypto.randomUUID?.() ?? '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, randomHex)

// Storage bị chặn (Safari riêng tư…) → ID tạm trong trang
const id = (store, k) => {
  try {
    return (self[store]['_bd_' + k] ||= uuid())
  } catch {
    return uuid()
  }
}

// Server gắn session với UA tạo ra nó. UA đổi trong cùng tab (Chrome cập nhật rồi khôi phục tab, bật "trang cho máy tính")
// → session cũ bỏ mọi beacon, không cấp clearance → tab mắc kẹt. Tạo session mới. Tab chưa ghi UA (client cũ) thì giữ
const sessionFor = (ua) => {
  try {
    const s = sessionStorage
    if (s._bd_u != null && s._bd_u !== ua) delete s._bd_s
    s._bd_u = ua
  } catch {}
  return id('sessionStorage', 's')
}

const consented = (consent) => {
  try {
    return (consent ?? (() => true))() !== false
  } catch {
    return false
  }
}

// Cookie chung mọi tab, sessionId theo tab → ghi lại khi tab được focus và ngay trước submit
// (form POST mang đúng session của tab gửi)
function syncCookie(sessionId) {
  const write = () => {
    document.cookie = `_bds=${sessionId}; Path=/; SameSite=Lax; Secure`
  }
  write()
  addEventListener('focus', write)
  document.addEventListener('submit', write, true)
}

function post(endpoint, body) {
  try {
    if (navigator.sendBeacon(endpoint, body)) return
  } catch {}
  fetch(endpoint, { method: 'POST', body, keepalive: true }).catch(() => {})
}

/**
 * packages.md §4. Thiếu endpoint / siteId thì không làm gì; mọi lỗi bị nuốt.
 * Gọi lại (kể cả từ bản build khác) trả cùng object.
 */
export function init(opts = {}) {
  try {
    if (self.__bd) return self.__bd
    if (!opts.endpoint || !opts.siteId) return
    const ok = consented(opts.consent)
    // 01 §5: requireConsent → chưa đồng ý thì không chạy; site gọi lại init() sau khi khách đồng ý
    if (opts.requireConsent && !ok) return

    const doc = document
    const bot = (self.__bd = {
      sessionId: sessionFor(navigator.userAgent),
      visitorId: ok ? id('localStorage', 'v') : uuid(),
    })

    // mvp2/00 §4: site gắn vào fetch tới API của mình; cookie cho form POST / điều hướng (cùng consent với localStorage)
    let clearance
    bot.headers = () => ({ 'X-Bot-Session': bot.sessionId, ...(clearance && { 'X-Bot-Clearance': clearance }) })
    // mvp2/03 §2: Promise<boolean>; token giữ trong bộ nhớ, headers() gắn kèm (server cũng đặt cookie _bdk)
    bot.challenge = async () => {
      const token = await solveChallenge(opts.challengePath, opts.siteId, bot.sessionId)
      if (token) clearance = token
      return !!token
    }
    if (opts.cookie && ok) syncCookie(bot.sessionId)

    const b = behavior()
    // mvp3/02 §1: option của site (pháp lý cho phép) và consent của khách
    // — thiếu một trong hai thì không gắn listener, không có bx
    const d = opts.behaviorDetail && ok ? detail() : null
    const env = cheap()

    // Page view hiện tại. Chưa có pageviewId = trang chưa từng hiện (prerender / tab nền) → không beacon nào
    let pageviewId
    let path
    let loaded
    let left
    let ready
    // mvp4/02 §1: loại điều hướng của document, chỉ gửi ở beacon load đầu tiên — load của SPA / bfcache không phải điều hướng mới
    let navType
    try {
      navType = performance.getEntriesByType('navigation')[0]?.type
    } catch {}

    const send = (type, signals, bx) => {
      const isLoad = type == 'load' || type == 'load-leave'
      const body = JSON.stringify({
        v: V,
        siteId: opts.siteId,
        type,
        visitorId: bot.visitorId,
        sessionId: bot.sessionId,
        pageviewId,
        path,
        referrerHost: doc.referrer && new URL(doc.referrer).host,
        nav: isLoad ? navType : undefined,
        signals,
        bx,
      })
      if (isLoad) navType = undefined
      post(opts.endpoint, body)
    }

    // mvp2/04: bot.protectForms(selector = 'form', { mode: 'detect' | 'block' }), gọi sau init()
    let protect
    bot.protectForms = (selector, o) => {
      try {
        protect ||= formTraps(send, b.clicks)
        protect(selector, o)
      } catch {}
    }

    const load = (signals) => {
      if (loaded) return
      loaded = true
      send('load', signals)
    }
    const leave = () => {
      if (left || !pageviewId) return
      left = true
      const bx = d?.snapshot()
      if (loaded) {
        send('leave', b.snapshot(), bx)
      } else {
        loaded = true
        send('load-leave', { ...env, ...b.snapshot() }, bx)
      }
    }
    const begin = () => {
      pageviewId = uuid()
      path = location.pathname
      loaded = false
      left = false
      b.reset()
      d?.reset()
    }
    // 01 §3 bfcache / SPA: page view mới không chạy lại phần nặng. Phần nặng chưa xong → load của page view mới chờ nó
    // (đổi route ngay sau khi tải trang không làm mất tín hiệu nặng)
    const next = () => {
      leave()
      begin()
      if (ready) load(env)
    }
    const nav = () => {
      try {
        if (pageviewId && location.pathname !== path) next()
      } catch {}
    }

    const plantTrap = () => {
      try {
        const href = `${opts.trapPath}/${encodeURIComponent(opts.siteId)}/${bot.sessionId}`
        doc.body.insertAdjacentHTML('beforeend', trapHtml(href))
      } catch {}
    }
    const first = () => {
      if (pageviewId || doc.prerendering || doc.visibilityState != 'visible') return
      begin()
      ;(self.requestIdleCallback || setTimeout)(async () => {
        if (opts.trapPath) plantTrap()
        try {
          Object.assign(env, await heavy())
        } catch {}
        ready = true
        load(env)
      })
    }

    first()
    doc.addEventListener('prerenderingchange', first)
    doc.addEventListener('visibilitychange', () => (doc.visibilityState == 'hidden' ? leave() : first()))
    addEventListener('pagehide', leave)
    addEventListener('pageshow', (e) => {
      if (e.persisted && pageviewId) next()
    })
    self.navigation?.addEventListener('currententrychange', nav)
    addEventListener('popstate', nav)
    bot.pageview = nav
    return bot
  } catch {}
}
