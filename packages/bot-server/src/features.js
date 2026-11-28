// mvp2/06 §3 — dữ liệu đặc trưng cho MVP3. Không IP, visitorId, path, referrer.

/** Tăng khi đổi ý nghĩa / cấu trúc bản ghi. */
// 2: mvp2.1/01 §3 (brave, privateRelay, mtp / sw / sh / dpr); 3: mvp3/02 bx; 4: mvp4/02 navLoads / directLoads
export const FEATURE_VERSION = 4

// §3.1: chỉ header do trình duyệt sinh ra; thứ tự trong mảng = bit trong headerBits
const BROWSER_HEADERS = [
  'host', 'connection', 'content-length',
  'sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform',
  'user-agent', 'content-type', 'accept', 'origin',
  'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest',
  'referer', 'accept-encoding', 'accept-language', 'priority',
]

/**
 * §3.1: rawHeaders kiểu Node `[tên, giá trị, tên, giá trị…]` → tên viết thường,
 * giữ thứ tự, bỏ header hạ tầng, nối bằng `,`.
 */
export function headerSig(rawHeaders) {
  const out = []
  for (let i = 0; i < rawHeaders.length; i += 2) {
    const n = String(rawHeaders[i]).toLowerCase()
    if (BROWSER_HEADERS.includes(n) && !out.includes(n)) out.push(n)
  }
  return out.join(',')
}

// Giá trị thô của beacon `load` (MVP1 02 + tzo) được giữ trong session:
// chỉ số / boolean, mảng → độ dài; không chuỗi tự do
const NUM = ['ow', 'oh', 'iw', 'ih', 'plugins', 'hc', 'dm', 'tzo', 'mtp', 'sw', 'sh', 'dpr']
const BOOL = ['webdriver', 'chrome', 'cdp']
const LEN = ['globals', 'langs', 'tampered', 'tamperedRender']

/** Beacon `load` → `session.client`. Payload chưa qua kiểm kiểu: sai kiểu thì bỏ. */
export function clientValues(s) {
  const out = {}
  for (const k of NUM) {
    if (typeof s[k] == 'number' && Number.isFinite(s[k])) out[k] = s[k]
  }
  for (const k of BOOL) {
    if (typeof s[k] == 'boolean') out[k] = s[k]
  }
  for (const k of LEN) {
    if (Array.isArray(s[k])) out[k] = s[k].length
  }
  if (s.worker !== undefined) out.worker = !!s.worker && typeof s.worker == 'object'
  return out
}

// Regex UA kiểu MVP1: thứ tự quan trọng (Edge / Opera / Samsung có chữ Chrome; Chrome có chữ Safari)
const BROWSERS = [
  ['edge', /Edg(?:e|A|iOS)?\/(\d+)/],
  ['opera', /OPR\/(\d+)/],
  ['samsung', /SamsungBrowser\/(\d+)/],
  ['firefox', /(?:Firefox|FxiOS)\/(\d+)/],
  ['chrome', /(?:Chrome|CriOS)\/(\d+)/],
  ['safari', /Version\/(\d+)[^ ]* (?:Mobile\/\S+ )?Safari/],
]
const OSES = [
  ['windows', /Windows/],
  ['android', /Android/],
  ['ios', /iPhone|iPad|iPod/],
  ['macos', /Macintosh|Mac OS X/],
  ['chromeos', /CrOS/],
  ['linux', /Linux/],
]
const IN_APP = /FBAN|FBAV|Instagram|Zalo|Line\/|; wv\)/

export function uaFeatures(ua) {
  const [browser, match] = BROWSERS.map(([name, re]) => [name, re.exec(ua)]).find(([, m]) => m) ?? ['other', null]
  return {
    browser,
    major: match ? Number(match[1]) : null,
    os: OSES.find(([, re]) => re.test(ua))?.[0] ?? 'other',
    mobile: /Mobi|iPhone|iPod/.test(ua),
    inApp: IN_APP.test(ua),
  }
}

/**
 * §3 Nội dung. Hàm thuần: cùng session → cùng kết quả, không đổi session.
 * Bên dùng tự thêm `sampleRate` và bộ đếm riêng của mình (đơn hàng, giỏ…) vào bản ghi trả về.
 */
export function toFeatures(session) {
  const s = session ?? {}
  const sig = s.signals ?? {}
  const names = s.headerSig ? s.headerSig.split(',') : []
  const headerBits = BROWSER_HEADERS.reduce((bits, h, i) => (names.includes(h) ? bits | (1 << i) : bits), 0)
  return {
    siteId: s.siteId,
    sessionId: s.sessionId,
    createdAt: s.firstSeen,
    scriptVersion: s.v ?? null,
    featureVersion: FEATURE_VERSION,
    ua: { ...uaFeatures(s.ua ?? ''), ...(s.client?.brave && { browser: 'brave' }) }, // Brave có UA giống hệt Chrome
    asn: s.asn ?? null,
    asnKind: s.asn == null ? null : sig['ip.datacenter'] ? 'hosting' : 'other',
    privateRelay: !!sig['ip.private-relay'],
    country: s.country ?? null,
    client: { ...s.client },
    behavior: {
      ...s.counters,
      pageviews: s.pageviews ?? 0,
      leaves: s.leaves ?? 0,
      navLoads: s.navLoads ?? 0,
      directLoads: s.directLoads ?? 0,
    },
    headerBits,
    headerSig: s.headerSig ?? null,
    signals: { ...sig },
    bx: (s.bx ?? []).map((x) => ({ ...x })), // mvp3/02 §1: tối đa 10 page view đầu có bx
    score: s.score ?? 0,
    type: s.type ?? null,
  }
}
