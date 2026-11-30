// 04 §1–3 — tín hiệu từ UA / header / DNS của chính request. Trọng số / nhóm / họ ở scoring (06).
import { createRequire } from 'node:module'
import { Resolver } from 'node:dns/promises'
import { isbot } from 'isbot'
import { LRUCache } from 'lru-cache'
import { webBotAuth } from './web-bot-auth.js'

const DAY = 86_400_000
const HEADLESS = /HeadlessChrome|PhantomJS/
const HTTP_LIBS = [
  'curl', 'Wget', 'python-requests', 'python-urllib', 'python-httpx', 'aiohttp', 'axios', 'node-fetch', 'undici',
  'Go-http-client', 'okhttp', 'Apache-HttpClient', 'libwww-perl', 'Scrapy', 'Deno', 'Bun',
]
const HTTP_LIB = new RegExp(`(?:^|[\\s;(])(?:${HTTP_LIBS.join('|')})\\b|Java\\/|^node$`, 'i')

// §3. Kiểm lại tài liệu từng bên khi đổi. Không nhận googleusercontent.com (VM Google Cloud).
const GOOD_BOTS = [
  ['googlebot', /Googlebot|Google-InspectionTool|GoogleOther|Storebot-Google|AdsBot-Google/, ['googlebot.com', 'google.com']],
  ['bingbot', /bingbot|adidxbot/i, ['search.msn.com']],
  ['applebot', /Applebot/, ['applebot.apple.com']],
  ['yandexbot', /YandexBot|yandex\.com\/bots/, ['yandex.ru', 'yandex.net', 'yandex.com']],
  ['baiduspider', /Baiduspider/, ['baidu.com', 'baidu.jp']],
  // mvp2/01 §5: AI crawler không có reverse DNS → chỉ xác thực được theo dải IP công bố
  ['gptbot', /GPTBot/],
  ['oai-searchbot', /OAI-SearchBot/],
  ['chatgpt-user', /ChatGPT-User/],
  ['perplexitybot', /PerplexityBot/],
  ['perplexity-user', /Perplexity-User/],
]
const SUFFIXES = Object.fromEntries(GOOD_BOTS.map(([name, , s]) => [name, s]))

// Khớp nguyên token sản phẩm (`Name/…`, `; Name;`): danh sách có tên chung chung (`Code`, `Cursor`, `Dot`)
// trùng app Electron → UA có `Electron/` là người thật (§1), không xét.
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const AI_NAMES = createRequire(import.meta.url)('../../data/ai-robots.json')
const AI = new RegExp(`(?:^|[\\s;(])(?:${AI_NAMES.map(esc).join('|')})(?=[/;)\\s]|$)`, 'i')

// isbot có mẫu chuỗi con chung chung (grab, news, google, download…) trùng tên app trong UA in-app browser
// (Android WebView: `; wv)`, hoặc `Version/4.0 Chrome/` khi app bỏ `wv`; WKWebView iOS / iPad UA máy tính: `(KHTML, like Gecko)`
// không có `Safari/`) → ở đó chỉ tin khi UA tự nhận bot / spider / crawler
const IN_APP = /; wv\)|Version\/4\.0 Chrome\/|AppleWebKit\/[\d.]+ \(KHTML, like Gecko\)(?!.*Safari\/)/
// `bot` phải kết thúc token (`AhrefsBot/`, `SemrushBot;`): tên máy `CUBOT X30` không tính
const SELF_BOT = /bot(?=[/;)]|$)|spider|crawl/i

/** §1: `{ signal }` (tool / declared-bot), `{ bot }` (bot tốt tự nhận, chờ DNS) hoặc `{}` (browser). */
export function uaInfo(ua) {
  if (!ua) return { signal: 'ua.empty' }
  if (HEADLESS.test(ua)) return { signal: 'ua.headless' }
  if (HTTP_LIB.test(ua)) return { signal: 'ua.http-library' }
  const good = GOOD_BOTS.find(([, re]) => re.test(ua))
  if (good) return { bot: good[0] }
  if (!/Electron\//.test(ua) && AI.test(ua)) return { signal: 'ua.ai-crawler' }
  if (isbot(ua) && (!IN_APP.test(ua) || SELF_BOT.test(ua))) return { signal: 'ua.known-bot' }
  return {}
}

// UA không gửi Client Hints / Sec-Fetch đầy đủ dù là Chromium: iOS (WebKit) và Android WebView
// (app ghi đè UA thường bỏ `; wv` nhưng còn `Version/4.0 Chrome/`, như IN_APP — WebView đó không gửi sec-ch-ua)
const NO_HINTS = /CriOS|EdgiOS|FxiOS|; wv\)|Version\/4\.0 Chrome\//
// UA → giá trị sec-ch-ua-platform.
// Android trước Linux; Chrome Android "trang cho máy tính" có UA Linux, platform Android.
const PLATFORM = [
  [/Windows NT/, /^Windows$/],
  [/Android/, /^Android$/],
  [/CrOS/, /^Chrom(e|ium) OS$/],
  [/Macintosh/, /^macOS$/],
  [/Linux/, /^(Linux|Android)$/],
]

function chMismatch(ua, major, h) {
  const brands = [...h['sec-ch-ua'].matchAll(/"([^"]+)";\s*v="(\d+)"/g)].filter((m) => !m[1].startsWith('Not'))
  const v = brands.find((m) => m[1] === 'Chromium')
    ?? brands.find((m) => m[1] === 'Google Chrome' || m[1] === 'Microsoft Edge')
  if (v && Number(v[2]) !== major) return true

  const platform = h['sec-ch-ua-platform']?.replace(/"/g, '')
  const os = PLATFORM.find(([re]) => re.test(ua))
  if (platform && os && !os[1].test(platform)) return true

  const mobile = h['sec-ch-ua-mobile']
  return mobile != null && (mobile === '?1') !== /Mobile/.test(ua)
}

const originOf = (u) => {
  try { return new URL(u).origin } catch {}
}
const str = (v) => (typeof v == 'string' ? v : undefined)

/** mvp2.1/03 §2: `site.origins` → [{ host (kèm port nếu khác mặc định), scheme }], bỏ trùng. */
export function authorities(origins) {
  if (!Array.isArray(origins)) return []
  const out = new Map()
  for (const o of origins) {
    try {
      const u = new URL(o)
      out.set(u.protocol + u.host, { host: u.host, scheme: u.protocol.slice(0, -1) })
    } catch {}
  }
  return [...out.values()]
}

/**
 * §2, chỉ cho UA loại browser. `beacon = false` (checkRequest): request trang / API hợp lệ có Sec-Fetch khác beacon.
 * `origins`: origin site khai báo. Không phải beacon thì Origin / Referer http:// chỉ được tin khi nằm trong đây.
 */
export function headerSignals(ua, h, beacon = true, origins) {
  const out = []
  const add = (id, cond) => cond && out.push(id)
  const chrome = Number(ua.match(/Chrome\/(\d+)/)?.[1] ?? 0)
  const firefox = Number(ua.match(/Firefox\/(\d+)/)?.[1] ?? 0)

  // Trình duyệt chỉ gửi Sec-Fetch-* / Client Hints qua HTTPS hoặc localhost → trang HTTP thì bỏ hai luật "thiếu".
  // - GET cùng origin (fetch API, middleware) không có Origin → xét Referer.
  //   Không dùng req.secure: sai `trust proxy` sẽ tắt luật trên HTTPS.
  // - Beacon là POST — trình duyệt luôn gửi Origin — nên không xét Referer:
  //   beacon giả không né luật bằng `Referer: http://…`.
  // - Request API: Origin / Referer do client tự gửi → `Referer: http://x/` chỉ miễn luật khi là origin HTTP site khai báo.
  // (Beacon lệch Origin đã bị bỏ Origin ở core/beacons.js trước khi tới đây.)
  const src = h.origin ?? (beacon ? '' : originOf(h.referer)) ?? ''
  const plainHttp = /^http:\/\/(?!(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:\d+)?$)/.test(src)
  // Không Origin / Referer (gõ URL, HTTPS → HTTP bỏ Referer, beacon Origin null) hoặc Referer từ site HTTP khác:
  // Host site chỉ khai http:// → trang HTTP. Host có cả https:// thì không miễn:
  // script bỏ Origin / Referer trên site HTTPS không né được luật.
  const host = str(h.host)?.toLowerCase()
  const httpSrc = !src || src.startsWith('http://')
  const httpOnly = httpSrc && !!host && !!origins?.includes('http://' + host) && !origins.includes('https://' + host)
  const secure = !httpOnly && !(plainHttp && (beacon || !!origins?.includes(src)))
  const hints = secure && !NO_HINTS.test(ua)
  const ch = h['sec-ch-ua']
  const dest = h['sec-fetch-dest']
  const mode = h['sec-fetch-mode']
  const badDest = dest != null && dest !== 'empty'
  const badMode = mode != null && mode !== 'cors' && mode !== 'no-cors'

  add('header.no-accept-language', !h['accept-language'])
  add('header.no-accept-encoding', !h['accept-encoding'])
  add('header.no-sec-fetch', hints && Math.max(chrome, firefox) >= 100 && !h['sec-fetch-site'] && !mode)
  add('header.no-client-hints', hints && chrome >= 100 && !ch)
  add('header.ch-mismatch', chrome > 0 && !!ch && chMismatch(ua, chrome, h))
  add('header.ch-on-non-chromium', !chrome && /Firefox\/|Safari\//.test(ua) && !!ch)
  add('header.sec-fetch-invalid', beacon && (badDest || badMode))
  return out
}

async function forwardConfirmed(resolver, ip, suffixes) {
  for (const host of await resolver.reverse(ip)) {
    const h = host.toLowerCase()
    if (!suffixes.some((s) => h === s || h.endsWith('.' + s))) continue
    const addrs = await (ip.includes(':') ? resolver.resolve6(host) : resolver.resolve4(host))
    if (addrs.includes(ip)) return true
  }
  return false
}

/**
 * UA + header + xác thực bot tốt cho một request. Trả `{ ids, verifiedBot? }`.
 * - `verifyIp = false` khi `trust proxy` sai (03): IP không đáng tin → `verify.unknown`.
 * - `ranges(bot)` → BlockList dải IP công bố đã tải (mvp2/01 §5), xét trước DNS.
 * - `agentKeys(url)` → khoá Web Bot Auth (mvp2/01 §6), xét trước cả UA.
 * - `method` / `url` của request để kiểm chữ ký phủ @method / @path.
 */
export function serverSignals({ ranges, agentKeys, report } = {}) {
  const resolver = new Resolver({ timeout: 1500, tries: 1 })
  // ip + tên bot → verified / failed (24 giờ) / unknown (1 phút). fetch() gộp các lượt tra trùng đang chạy.
  const dns = new LRUCache({
    max: 10_000,
    ttl: DAY,
    fetchMethod: async (key, _, { options }) => {
      const [ip, bot] = key.split('\n')
      try {
        return (await forwardConfirmed(resolver, ip, SUFFIXES[bot])) ? 'verified' : 'failed'
      } catch (e) {
        if (e.code === 'ENOTFOUND' || e.code === 'ENODATA') return 'failed' // không có PTR / bản ghi: câu trả lời chắc chắn
        options.ttl = 60_000
        return 'unknown'
      }
    },
  })

  // mvp2/01 §5: thuộc dải → verified, không DNS. Có dải mà không thuộc: bot có reverse DNS thử DNS
  // (dải có thể chậm cập nhật), không có thì failed. Chưa có dải: như MVP1 (DNS, hoặc unknown nếu bot không có reverse DNS).
  //
  // waitDns = false (middleware, mvp2/00 §6 không gọi mạng trong đường nóng): chỉ dùng kết quả đã cache,
  // chưa có thì 'unknown' và tra DNS chạy nền — request kế tiếp từ IP đó có kết quả.
  //
  // Tối đa DNS_WAIT lượt chờ DNS cùng lúc: bot UA Googlebot từ nhiều IP với PTR chậm không giữ hết worker
  // của hàng đợi beacon. Vượt mức → như waitDns = false (verify.unknown, tra nền).
  // ponytail: beacon vượt mức không được chấm lại khi DNS xong — bot tốt thật hiếm khi gửi dồn;
  // chấm lại qua addSessionSignals nếu cần
  const DNS_WAIT = 4
  let waiting = 0
  async function verify(ip, bot, waitDns) {
    const list = ranges?.(bot)
    if (list?.check(ip, ip.includes(':') ? 'ipv6' : 'ipv4')) return 'verified'
    if (!SUFFIXES[bot]) return list ? 'failed' : 'unknown'

    const k = ip + '\n' + bot
    if (waitDns && (dns.has(k) || waiting < DNS_WAIT)) {
      waiting++
      try { return await dns.fetch(k) } finally { waiting-- }
    }
    const v = dns.get(k)
    if (v === undefined) dns.fetch(k).catch(() => {})
    return v ?? 'unknown'
  }

  // mvp2.1/03 §2: onError 1 lần / site khi site chưa khai origins, 1 lần / giờ / site khi chữ ký sai (đủ ba header)
  const noOrigins = new LRUCache({ max: 10_000 })
  const invalidWarned = new LRUCache({ max: 10_000, ttl: 3_600_000 })
  const warn = (cache, siteId, msg) => {
    const k = String(siteId)
    if (cache.has(k)) return
    cache.set(k, true)
    report?.(new Error(msg))
  }

  /**
   * Chữ ký Web Bot Auth: mục agent, 'invalid' hoặc null.
   * `beacon`: Host của endpoint khác domain → chữ ký sai coi như không ký.
   */
  function signature(headers, { origins, beacon, method, url, siteId }) {
    if (!headers || !agentKeys) return null
    const full = !!(headers.signature && headers['signature-input'] && headers['signature-agent'])
    const auth = authorities(origins)
    if (!auth.length) {
      if (full) {
        warn(noOrigins, siteId,
          'Site chưa khai `origins` nên Web Bot Auth bị tắt: khai mọi host của site trong `origins` để nhận diện agent có chữ ký')
      }
      return null
    }

    const w = webBotAuth(headers, agentKeys, { method, url }, undefined, auth)
    if (w !== 'invalid') return w
    if (beacon && !auth.some((a) => a.host === str(headers.host)?.toLowerCase())) return null
    if (full) {
      warn(invalidWarned, siteId,
        'Chữ ký Web Bot Auth sai: kiểm tra proxy có giữ các header `Signature*` không, và host của site đã khai trong `origins` chưa')
    }
    return w
  }

  async function unsigned({ ip, ua, headers, beacon, verifyIp, waitDns, origins }) {
    const u = uaInfo(ua)
    if (u.signal) return { ids: [u.signal] }
    if (!u.bot) return { ids: headers ? headerSignals(ua, headers, beacon, origins) : [] }
    const r = verifyIp && ip ? await verify(ip, u.bot, waitDns) : 'unknown'
    if (r === 'verified') return { ids: [], verifiedBot: u.bot }
    if (r === 'failed') return { ids: ['ua.fake-good-bot'] }
    // AI crawler (không có reverse DNS) chưa xác thực vẫn mang ua.ai-crawler để dashboard tách nhóm AI (04, mvp2/01 §5)
    return { ids: SUFFIXES[u.bot] ? ['verify.unknown'] : ['ua.ai-crawler', 'verify.unknown'] }
  }

  return async ({ ip, ua, headers, beacon = true, verifyIp = true, method, url, waitDns = true, origins, siteId }) => {
    // mvp2/01 §6: chữ ký → dải IP → DNS. Agent trình duyệt dùng UA Chrome bình thường nên xét trước luật UA.
    // mvp2.1/03 §2: chữ ký sai không còn là ua.fake-good-bot — gắn agent.signature-invalid (0) rồi xét tiếp như không ký
    const w = signature(headers, { origins, beacon, method, url, siteId })
    if (w && w !== 'invalid') return { ids: [], verifiedBot: w.verifiedBot }
    const r = await unsigned({ ip, ua, headers, beacon, verifyIp, waitDns, origins })
    return w ? { ...r, ids: ['agent.signature-invalid', ...r.ids] } : r
  }
}
