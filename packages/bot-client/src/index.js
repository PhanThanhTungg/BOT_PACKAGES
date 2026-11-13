import { cheap, heavy } from './signals.js'
import { behavior } from './behavior.js'
import { trapHtml } from './trap.js'

const V = '0.1.0'
let bot

const uuid = () => crypto.randomUUID()
// Storage bị chặn (Safari riêng tư…) → ID tạm trong trang
const id = (store, k) => { try { return (self[store]['_bd_' + k] ||= uuid()) } catch { return uuid() } }

/** packages.md §4. Thiếu endpoint / siteId thì không làm gì; mọi lỗi bị nuốt. */
export function init(opts = {}) {
  try {
    if (bot || self.__bd || !opts.endpoint || !opts.siteId) return bot
    self.__bd = 1
    // ponytail: beacon tối thiểu cho 02 — prerender, tab nền, bfcache, SPA, consent → 01
    bot = { sessionId: id('sessionStorage', 's'), visitorId: id('localStorage', 'v'), pageview() {} }
    const pageviewId = uuid()
    const b = behavior()
    const env = cheap()
    let loaded = false, left = false

    const send = (type, signals) => {
      const body = JSON.stringify({
        v: V, siteId: opts.siteId, type, visitorId: bot.visitorId, sessionId: bot.sessionId, pageviewId,
        path: location.pathname, referrerHost: document.referrer && new URL(document.referrer).host, signals,
      })
      try { if (navigator.sendBeacon(opts.endpoint, body)) return } catch {}
      fetch(opts.endpoint, { method: 'POST', body, keepalive: true }).catch(() => {})
    }
    const leave = () => {
      if (left) return
      left = true
      if (loaded) send('leave', b.snapshot())
      else { loaded = true; send('load-leave', { ...env, ...b.snapshot() }) }
    }

    ;(self.requestIdleCallback || setTimeout)(async () => {
      if (opts.trapPath) try { document.body.insertAdjacentHTML('beforeend', trapHtml(`${opts.trapPath}/${encodeURIComponent(opts.siteId)}/${bot.sessionId}`)) } catch {}
      try { Object.assign(env, await heavy()) } catch {}
      if (!loaded) { loaded = true; send('load', env) }
    })
    addEventListener('pagehide', leave)
    document.addEventListener('visibilitychange', () => document.visibilityState == 'hidden' && leave())
  } catch {}
  return bot
}
