// 02 — quy giá trị thô của bot-client ra id tín hiệu. Trọng số / nhóm / họ ở scoring (06).
// Payload chưa qua schema (03) → mọi phép so sánh tự kiểm kiểu, sai kiểu thì coi như không có (fail open).
import { uaFeatures } from '../features.js'

const isStr = (x) => typeof x == 'string'
const count = (x) => (typeof x == 'number' && x > 0 && x < Infinity ? x : 0)
const sum = (o, keys) => keys.reduce((a, k) => a + count(o?.[k]), 0)

// Ngoại lệ của no-window-chrome / no-plugins / no-browser-ui: mobile, iOS, Android WebView, in-app browser
const NOT_DESKTOP = /Mobi|Android|iPhone|iPad|iPod|CriOS|FxiOS|EdgiOS|; wv\)|FBAN|FBAV|Instagram|Zalo|Line\//i

// UA → regex mà navigator.platform phải khớp.
// Android trước Linux (UA Android có chữ Linux); iPadOS bản desktop báo Mac.
const OS = [
  [/Windows/, /^Win/],
  [/Android/, /Linux|Android|arm/i],
  [/iPhone|iPad|iPod/, /^(iPhone|iPad|iPod|MacIntel)/],
  [/Macintosh|Mac OS X/, /^Mac/],
  [/Linux|CrOS/, /Linux/],
]

const brands = (h) => [...h.matchAll(/"([^"]*)";\s*v="([^"]*)"/g)].map((m) => m[1] + ';' + m[2]).sort().join()

function uachMismatch(u, h) {
  if (!u || typeof u != 'object') return false
  const ua = h['sec-ch-ua']
  const platform = h['sec-ch-ua-platform']
  const mobile = h['sec-ch-ua-mobile']
  if (isStr(ua) && Array.isArray(u.brands) && brands(ua) !== [...u.brands].map(String).sort().join()) return true
  if (isStr(platform) && isStr(u.platform) && platform.replace(/"/g, '') !== u.platform) return true
  return isStr(mobile) && typeof u.mobile == 'boolean' && (mobile === '?1') !== u.mobile
}

// worker-mismatch so sánh các khoá này giữa window và Worker.
// Trình duyệt thật làm lệch khoá nào (ma trận 00 §9) thì bỏ khoá đó.
const WORKER_KEYS = ['hc', 'dm', 'langs', 'renderer']
const same = (a, b) => a == null || b == null || String(a) === String(b)
const differ = (a, b) => isStr(a) && isStr(b) && a !== b

// mvp4/03 §1: renderer phần mềm (đã có client.headless-renderer) và máy ảo / VDI (người thật) không xét
const VIRTUAL = /SwiftShader|llvmpipe|Software|VMware|VirtualBox|Parallels|Microsoft Basic Render/i
const MOBILE_GPU = /Adreno|Mali|PowerVR/
// Hệ điều hành theo UA → renderer mâu thuẫn chắc chắn
const GPU_CONFLICT = {
  windows: (r) => /Apple M|Apple GPU|Metal/.test(r) || (MOBILE_GPU.test(r) && !(/ANGLE/.test(r) && /Direct3D/.test(r))),
  macos: (r) => /Direct3D|D3D11/.test(r) || MOBILE_GPU.test(r),
  android: (r) => /Direct3D|Metal|Apple/.test(r),
  // 'WebKit WebGL': WebKit không có WEBGL_debug_renderer_info → chuỗi chung, không phải GPU khác
  ios: (r) => !/^Apple( GPU)?$/.test(r) && !/^(WebKit|Mozilla)\b/.test(r),
}

/**
 * mvp4/03 §1 (C3e): GPU thật lộ ra dưới UA giả của anti-detect browser. `ua` = uaFeatures(UA), `renderer` = WebGL renderer.
 * Chỉ cặp chắc chắn mâu thuẫn; renderer rỗng / phần mềm / máy ảo → false.
 */
export function gpuMismatch(ua, renderer) {
  if (!isStr(renderer) || !renderer || VIRTUAL.test(renderer)) return false
  return !!GPU_CONFLICT[ua.os]?.(renderer)
}

/** Tín hiệu từ beacon `load` / `load-leave` (C1–C3d). `headers` là header của chính beacon. */
export function loadSignals(s, headers = {}) {
  const out = []
  const add = (id, cond) => cond && out.push(id)
  const ua = isStr(headers['user-agent']) ? headers['user-agent'] : ''
  const desktop = !NOT_DESKTOP.test(ua)
  const has = (a) => Array.isArray(a) && a.length > 0
  const os = OS.find(([re]) => re.test(ua))
  const w = s.worker && typeof s.worker == 'object' ? s.worker : null
  const browserMajor = Number(ua.match(/(?:Chrome|Firefox)\/(\d+)/)?.[1])
  // mvp2.1/02 §1: chỉ chiều "UA mobile mà không cảm ứng". KaiOS (phím bấm, có Android Mobile trong UA) loại trừ
  const touchUa = (/iPhone|iPad/.test(ua) || (/Android/.test(ua) && /Mobile/.test(ua))) && !/KAIOS/i.test(ua)

  add('client.webdriver', s.webdriver === true)
  add('client.automation-globals', has(s.globals))
  add('client.cdp', s.cdp === true)
  add('client.ua-mismatch', isStr(s.ua) && ua !== '' && s.ua !== ua)
  add('client.headless-renderer', isStr(s.renderer) && /SwiftShader|llvmpipe|Software/i.test(s.renderer))
  add('client.zero-window', s.ow === 0 && s.oh === 0)
  add('client.no-window-chrome', desktop && /Chrome\//.test(ua) && s.chrome === false)
  add('client.no-languages', Array.isArray(s.langs) && s.langs.length === 0)
  add('client.no-plugins', desktop && browserMajor >= 100 && s.plugins === 0)
  add('client.platform-mismatch', !!os && isStr(s.platform) && s.platform !== '' && !os[1].test(s.platform))
  add('client.no-browser-ui', desktop && typeof s.ow == 'number' && s.ow > 0 && s.ow === s.iw && s.oh === s.ih)
  add('client.uach-mismatch', uachMismatch(s.uach, headers))
  add('client.notification-mismatch', Array.isArray(s.notif) && s.notif[0] === 'denied' && s.notif[1] === 'prompt')
  add('client.tampered-api', has(s.tampered))
  add('client.worker-mismatch', !!w && WORKER_KEYS.some((k) => !same(w[k], s[k])))
  add('client.worker-ua-mismatch', !!w && (differ(w.ua, s.ua) || differ(w.platform, s.platform)))
  add('client.tampered-render', has(s.tamperedRender))
  add('client.touch-mismatch', touchUa && s.mtp === 0)
  add('client.gpu-mismatch', gpuMismatch(uaFeatures(ua), s.renderer))
  return out
}

/**
 * mvp2.1/02 §2: `first` = session.client (beacon load đầu), `cur` = clientValues của beacon load hiện tại.
 * Bên nào thiếu thì bỏ qua.
 * Brave làm nhiễu hc theo seed, seed đổi khi tắt Shields / khởi động lại → bỏ hc. dm vẫn so (02 §2):
 * ma trận người thật T21.9 và nhóm ua.browser = brave lúc log-only cho biết Brave có đổi dm không; có thì bỏ luôn dm.
 */
export function hwChanged(first, cur) {
  // Chỉ beacon đầu: sec-ch-ua do script tự gửi được, thêm "Brave" ở beacon sau không được tắt so hc
  const keys = first?.brave ? ['dm', 'mtp'] : ['hc', 'dm', 'mtp']
  return keys.some((k) => first?.[k] != null && cur?.[k] != null && first[k] !== cur[k])
}

const UTC = ['UTC', 'Etc/UTC', 'Etc/GMT', 'GMT']

/**
 * mvp2/01 §4 (C3c), beacon `load`.
 * `offsets`: tập offset hiện tại của quốc gia theo IP (undefined → không xét tz-mismatch).
 * So offset chứ không so tên zone: Chrome Windows ở VN báo `Asia/Bangkok`.
 * tz-utc loại trừ tz-mismatch (cùng một sự việc).
 */
export function tzSignals(s, ua, offsets) {
  if (!isStr(s.tz) || s.tz.length > 64 || !Number.isInteger(s.tzo)) return []
  if (UTC.includes(s.tz) && !NOT_DESKTOP.test(ua)) return ['client.tz-utc']
  return offsets && !offsets.has(-s.tzo) ? ['client.tz-mismatch'] : []
}

const INTERACTION = ['mousemove', 'touchstart', 'wheel', 'keydown', 'click']
const FAKE = ['mousemove', 'pointerdown', 'keydown', 'touchstart']

/** mvp2.1/03 §1: bộ đếm click dịch chuyển của beacon `leave` / `load-leave` / `form` → cộng vào session.counters. */
export function clickCounters(s) {
  const out = {}
  for (const k of ['ck', 'tp', 'tr']) {
    if (count(s?.[k])) out[k] = Math.round(count(s[k]))
  }
  return out
}

/** Beacon `leave` / `load-leave` (C5): tín hiệu cấp page view + bộ đếm cộng vào session. */
export function leaveSignals(s) {
  const interactions = sum(s.trusted, INTERACTION)
  const visibleMs = count(s.visibleMs)
  const signals = []
  if (!interactions && sum(s.untrusted, FAKE) > 0) signals.push('behavior.untrusted-events')
  if (!interactions && count(s.untrusted?.click) > 0) signals.push('behavior.click-without-pointer')

  const counters = {
    interactions,
    longViews: visibleMs >= 2000 ? 1 : 0,
    visibleMs: Math.round(visibleMs),
    ...clickCounters(s),
  }
  return { signals, counters }
}

/** mvp2/04 §4: beacon `form`. Form đăng nhập chỉ xét honeypot — trình quản lý mật khẩu điền và gửi ngay. */
export function formSignals(s) {
  const out = []
  s ??= {}
  if (s.hp === true) out.push('form.honeypot')
  if (s.formType === 'login') return out

  const filled = count(s.filled)
  const untrusted = filled >= 2 && s.trusted === 0
  const fast = filled >= 2 && typeof s.fillMs == 'number' && s.fillMs >= 0 && s.fillMs < 1500
  // §4: fast-submit chỉ góp khi đã có bằng chứng trực tiếp khác — Chrome autofill / 1Password rồi bấm gửi dễ < 1,5 s
  if (fast && (s.hp === true || untrusted)) out.push('form.fast-submit')
  if (untrusted) out.push('form.untrusted-fill')
  return out
}

/** mvp4/02 §2: ngưỡng xuất phát của nav.direct-entry, chọn lại ở T4.9. */
export const NAV_THRESHOLDS = Object.freeze({ minLoads: 5, ratio: 0.8 })

/**
 * mvp4/02 §2 (A12): gần như mọi trang của session đều vào thẳng (load `navigate` không có referrer cùng site).
 * Trừ 1 vì trang đầu của session luôn vào thẳng. Store chưa lưu navLoads / directLoads → false.
 */
export function navDirectEntry(session, t = NAV_THRESHOLDS) {
  const n = session.navLoads ?? 0
  const d = session.directLoads ?? 0
  return n >= t.minLoads && d - 1 >= t.ratio * (n - 1)
}

/** Luật cấp session (C5), chỉ trả tín hiệu session chưa có. Xét ở mỗi beacon và ở getVerdict(). */
export function sessionSignals(session, now) {
  const c = session.counters ?? {}
  const out = []

  if ((c.longViews ?? 0) >= 3 && !c.interactions) out.push('behavior.no-interaction')

  // mvp2.1/03 §1: tỷ lệ cộng dồn, hoặc một chuỗi ≥ 3 lần bấm dịch chuyển liên tiếp
  // (agent trong tab người dùng, click pha loãng)
  const ck = c.ck ?? 0
  const teleportRatio = ck >= 3 && (c.tp ?? 0) / ck >= 0.8
  if (teleportRatio || (c.tr ?? 0) >= 1) out.push('behavior.click-teleport')

  // 60 giây: Ctrl+click chép sessionStorage sang tab mới → vài `load` cùng sessionId, chưa có `leave` ngay
  if (session.pageviews >= 3 && !session.leaves && now - session.lastSeen >= 60_000) out.push('behavior.no-leave')

  // mvp2/01 §3: Wi-Fi ↔ 4G chỉ 2 ASN. Chỉ xét khi session còn trẻ (≤ 30 phút): proxy xoay theo request đủ 3 ASN
  // trong vài giây, còn tab mở nhiều giờ / nhiều ngày đi nhà → văn phòng → quán thì không.
  // Tín hiệu đã gắn thì giữ (lọc ở dưới).
  // ponytail: không lưu thời điểm từng ASN; bot giữ session > 30 phút rồi mới xoay thì lọt
  const young = session.lastSeen - session.firstSeen <= 30 * 60_000
  if ((session.asns?.length ?? 0) >= 3 && young) out.push('ip.asn-hopping')

  return out.filter((id) => !session.signals?.[id])
}
