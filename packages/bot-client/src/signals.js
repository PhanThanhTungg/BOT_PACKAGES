// 02 — C1, C2, C3, C3d. Chỉ thu giá trị thô; server quy ra tín hiệu. Tự viết, BotD chỉ làm tham chiếu (02 §BotD).

import { S } from './s.js'

const GLOBALS = [
  S('__playwright__binding__'),
  S('__pwInitScripts'),
  S('_phantom'),
  S('callPhantom'),
  S('__nightmare'),
  S('domAutomation'),
  S('__selenium_unwrapped'),
  S('__webdriver_evaluate'),
]
const WD = S('webdriver')
// Đúng mẫu ChromeDriver (`cdc_` + 22 ký tự + `_`, vd cdc_adoQpoasnfa76pfcZLmcfl_Array): biến / form `name` của site
// bắt đầu bằng cdc_ (trung tâm CDC, "change data capture") không thành client.automation-globals (100)
const CDC = new RegExp('^\\$?' + S('cdc_') + '[a-zA-Z0-9]{22}_')
const API = [WD, 'plugins', 'mimeTypes', 'languages', 'hardwareConcurrency', 'deviceMemory']
const RENDER = [
  ['HTMLCanvasElement', 'toDataURL'],
  ['CanvasRenderingContext2D', 'getImageData'],
  ['WebGLRenderingContext', 'getParameter'],
  ['AudioBuffer', 'getChannelData'],
]
const NATIVE = /^function [^(]*\(\) \{\s*\[native code\]\s*\}$/

const t = async (f) => {
  try {
    return await f()
  } catch {}
}

/** Kiểm tra rẻ, chạy ngay (C1, C3). */
export function cheap() {
  const w = window
  const d = document
  const n = navigator
  const u = n.userAgentData

  const globals = GLOBALS.filter((k) => k in w || k in d)
  for (const k of [...Object.getOwnPropertyNames(w), ...Object.getOwnPropertyNames(d)]) {
    if (CDC.test(k)) globals.push(k)
  }

  return {
    [WD]: n[WD] === true, // khoá payload vẫn là `webdriver` (server không cần keymap)
    globals,
    ua: n.userAgent,
    platform: n.platform,
    ow: w.outerWidth,
    oh: w.outerHeight,
    iw: w.innerWidth,
    ih: w.innerHeight,
    chrome: typeof w.chrome != 'undefined',
    langs: [...(n.languages || [])],
    plugins: n.plugins?.length,
    hc: n.hardwareConcurrency,
    dm: n.deviceMemory,
    mtp: n.maxTouchPoints, // mvp2.1/02 §1
    sw: w.screen?.width,
    sh: w.screen?.height,
    dpr: Math.round(w.devicePixelRatio * 100) / 100,
    uach: u && { brands: u.brands?.map((b) => b.brand + ';' + b.version), platform: u.platform, mobile: u.mobile },
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone, // mvp2/01 §4
    tzo: new Date().getTimezoneOffset(),
  }
}

/** Phần nặng, chạy lúc rảnh (C2, WebGL, quyền, C3d). */
export async function heavy() {
  const hit = cdp()
  const out = {
    renderer: await t(() => renderer(document.createElement('canvas'))),
    notif: await t(notifications),
    tampered: await t(tamperedApi),
    tamperedRender: await t(tamperedRender),
    worker: await t(worker),
  }
  out.cdp = hit()
  return out
}

// C2 — spike 13/11/2026, Chrome 154: getter `stack` trên prototype của lớp con Error còn chạy khi Runtime của CDP bật
// (Puppeteer / Playwright, headless lẫn có giao diện), không chạy khi không có CDP. Getter trên chính Error đã bị vá.
function cdp() {
  let hit = false
  try {
    class E extends Error {
      get stack() {
        hit = true
        return ''
      }
    }
    const e = new E()
    delete e.stack
    console.debug(e)
  } catch {}
  return () => hit
}

// Không phụ thuộc biến ngoài: chuỗi hoá để chạy lại trong Worker. Thử RENDERER trước (Firefox trả renderer thật,
// không kèm cảnh báo deprecated của WEBGL_debug_renderer_info); Chromium / Safari trả 'WebKit WebGL' thì mới dùng extension.
function renderer(c) {
  const g = c.getContext('webgl')
  if (!g) return
  let r = g.getParameter(7937)
  if (r === 'WebKit WebGL' && g.getExtension('WEBGL_debug_renderer_info')) r = g.getParameter(37446)
  g.getExtension('WEBGL_lose_context')?.loseContext()
  return r
}

async function notifications() {
  const permission = Notification.permission
  const status = await navigator.permissions.query({ name: 'notifications' })
  return [permission, status.state]
}

// Bộ phép thử kiểu CreepJS. Chỉ `toString` không đủ (stealth vá cả Function.prototype.toString), nên thêm:
// có `prototype`, chuỗi prototype, gọi bằng `new`, gọi với `this` sai (hàm native luôn ném / reject vì kiểm tra brand).
async function fake(f) {
  if (typeof f != 'function') return false

  const looksNative = NATIVE.test(Function.prototype.toString.call(f))
  if (!looksNative || 'prototype' in f || Object.getPrototypeOf(f) !== Function.prototype) return true
  try {
    new f()
    return true
  } catch {}
  try {
    await f.call({}, { name: 'notifications' })
    return true
  } catch {}
  return false
}

async function tamperedApi() {
  const n = navigator
  const p = Navigator.prototype
  const out = Object.getPrototypeOf(n) === p ? [] : ['prototype']
  for (const k of API) {
    const d = Object.getOwnPropertyDescriptor(p, k)
    if (Object.prototype.hasOwnProperty.call(n, k) || (d && ('value' in d || await fake(d.get)))) out.push(k)
  }
  if (await fake(self.Permissions?.prototype.query)) out.push('permissions.query')
  return out
}

async function tamperedRender() {
  const out = []
  for (const [c, m] of RENDER) {
    if (await fake(self[c]?.prototype[m])) out.push(c + '.' + m)
  }
  return out
}

// CSP chặn `worker-src blob:`, lỗi, quá 500 ms → undefined (fail open).
function worker() {
  return new Promise((res) => {
    let w
    let u
    const done = (v) => {
      clearTimeout(timer)
      try {
        w?.terminate()
        URL.revokeObjectURL(u)
      } catch {}
      res(v)
    }
    const timer = setTimeout(done, 500)

    try {
      const src = `const n=navigator,f=${renderer};let r;try{r=f(new OffscreenCanvas(1,1))}catch{}` +
        'postMessage({hc:n.hardwareConcurrency,dm:n.deviceMemory,langs:[...(n.languages||[])],' +
        'renderer:r,ua:n.userAgent,platform:n.platform})'
      u = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))
      w = new Worker(u)
      w.onmessage = (e) => done(e.data)
      w.onerror = () => done()
    } catch {
      done()
    }
  })
}
