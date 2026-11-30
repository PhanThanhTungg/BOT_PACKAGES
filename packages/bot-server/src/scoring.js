// 06 — chấm điểm & phân loại. Bảng tín hiệu: requirements/mvp1/06-scoring.md (nguồn chính).
const D = 'direct'
const E = 'env'

const TABLE = {
  'client.webdriver': [100, D],
  'client.automation-globals': [100, D],
  'client.cdp': [60, E],
  'client.ua-mismatch': [60, D],
  'client.headless-renderer': [40, E],
  'client.zero-window': [40, E],
  'client.no-window-chrome': [40, E],
  'client.platform-mismatch': [40, D],
  'client.no-languages': [30, E],
  'client.no-plugins': [30, E],
  'client.no-browser-ui': [30, E],
  'client.notification-mismatch': [30, E],
  'client.uach-mismatch': [50, D],
  'client.tampered-api': [60, D],
  'client.worker-mismatch': [60, D],
  'client.worker-ua-mismatch': [50, D],
  'client.tampered-render': [0, E],
  // mvp2.1 — 0 cho tới bản minor của T21.9 (00 §3: chạy log-only ≥ 2 tuần, qua ma trận người thật). Đo / thử: weights: { id: 50 }
  'client.touch-mismatch': [0, D], // mvp2.1/02
  'client.state-changed': [0, D],
  'behavior.click-teleport': [0, D], // mvp2.1/03 §1, họ riêng
  // mvp1/02 §C5: 60 (< 70) — người thật chỉ đọc trên trang có script / extension dispatch sự kiện giả; cần thêm một họ trực tiếp
  'behavior.untrusted-events': [60, D],
  'behavior.click-without-pointer': [50, D],
  'behavior.no-interaction': [40, D],
  'behavior.no-leave': [40, D],
  // mvp3/06 §1 — 0 (shadow) tới bản minor bật trọng số của MVP3 (T3.5b, qua cổng bật). Dự kiến: mouse 50, synthetic 50, typing 60, scroll 40
  'behavior.robotic-mouse': [0, D],
  'behavior.synthetic-input': [0, D],
  'behavior.robotic-typing': [0, D],
  'behavior.uniform-scroll': [0, D],
  'ua.empty': [80, D],
  'ua.headless': [100, D],
  'ua.http-library': [100, D],
  'ua.ai-crawler': [0, E],
  'ua.known-bot': [0, E],
  'ua.fake-good-bot': [100, D],
  'verify.unknown': [0, E],
  'agent.signature-invalid': [0, E], // mvp2.1/03 §2 — chữ ký Web Bot Auth sai / thiếu, xét tiếp như không ký
  'header.no-accept-language': [30, D],
  'header.no-accept-encoding': [30, D],
  'header.no-sec-fetch': [40, D],
  'header.no-client-hints': [40, D],
  'header.ch-mismatch': [50, D],
  'header.ch-on-non-chromium': [50, D],
  'header.sec-fetch-invalid': [50, D],
  'server.origin-mismatch': [40, D],
  'rate.pageviews-high': [40, D],
  'rate.pageviews-very-high': [80, D],
  'rate.sessions-per-ip': [40, E],
  'rate.single-page-sessions': [40, D],
  'rate.ip-flood': [40, E],
  'honeypot.link': [100, D],
  'honeypot.ip-ua': [40, E],
  // mvp2/08 §1
  'ip.datacenter': [40, E],
  'ip.tor': [40, E],
  'ip.asn-hopping': [40, E],
  'ip.private-relay': [0, E], // mvp2.1/01 §1 — chỉ báo cáo / tách nhóm
  'client.tz-mismatch': [20, E],
  'client.tz-utc': [20, E],
  // mvp2/08 §1 — chỉ trong req.bot của middleware(), không ghi vào session
  'api.burst-session': [40, D],
  'api.burst-ip': [40, E],
  'api.no-session': [0, E],
  'api.session-mismatch': [0, E],
  'challenge.passed': [0, E],
  'challenge.invalid': [0, E],
  // mvp2/05 — multi-key-session ghi vào session; còn lại chỉ trong req.bot. key-targeted / route-attack nói về mục tiêu → 0
  'auth.multi-key-session': [70, D],
  'auth.multi-key-ip': [40, E],
  'auth.key-targeted': [0, E],
  'auth.route-attack': [0, E],
  // mvp2/04 §4 — fast-submit môi trường: autofill điền 3 ô bằng một click rồi gửi ngay
  'form.honeypot': [100, D],
  'form.fast-submit': [40, E],
  'form.untrusted-fill': [50, D],
  // mvp2/00 §4 route HTML — chỉ báo cáo
  'html.no-beacon': [0, E],
  'html.no-cookie': [0, E],
  // mvp4/00 §4 — 0 (shadow) tới bản minor bật trọng số của MVP4 (T4.9). Dự kiến 40. Luôn môi trường: bộ đếm IP + UA
  'html.no-assets': [0, E],
  'nav.direct-entry': [0, D], // mvp4/02, dự kiến 40
  'client.gpu-mismatch': [0, D], // mvp4/03 §1, dự kiến 50
}
// Họ: các tín hiệu cùng một sự việc, chỉ tính cái nặng nhất. Id khác là họ riêng.
const FAMILY = {
  'client.ua-mismatch': 'ua',
  'client.platform-mismatch': 'ua',
  'client.uach-mismatch': 'ua',
  'client.worker-ua-mismatch': 'ua',
  'client.touch-mismatch': 'ua',
  'client.gpu-mismatch': 'ua', // mvp4/00 §4: cùng sự việc "khai nền tảng sai"
  'header.ch-mismatch': 'ua',
  'header.ch-on-non-chromium': 'ua',

  'client.tampered-api': 'tamper',
  'client.worker-mismatch': 'tamper',
  'client.state-changed': 'tamper',

  'rate.pageviews-high': 'pageviews',
  'rate.pageviews-very-high': 'pageviews',

  'client.tz-utc': 'tz',
  'client.tz-mismatch': 'tz',

  // mvp3/06 §1: cùng luồng pointermove
  'behavior.robotic-mouse': 'mouse',
  'behavior.synthetic-input': 'mouse',

  // Cùng một nguyên nhân: trang HTTP, proxy / CDN / antivirus bỏ header, trình duyệt Chromium cũ / OEM → một mình không thành bot
  'header.no-sec-fetch': 'hdr',
  'header.no-client-hints': 'hdr',
  'header.no-accept-encoding': 'hdr',

  // Cùng một nguyên nhân: script của trang / extension dispatch sự kiện giả khi khách chưa tương tác
  // (app trì hoãn JS, theme gọi el.click(), trình quản lý mật khẩu tự gửi form)
  'behavior.untrusted-events': 'untrusted',
  'behavior.click-without-pointer': 'untrusted',
}

const DECLARED = ['ua.known-bot', 'ua.ai-crawler', 'verify.unknown']
const RANK = { human: 0, suspicious: 1, 'declared-bot': 2, bot: 3, 'good-bot': 4 }
const THRESHOLDS = { bot: 70, suspicious: 40, direct: 40, directFamilies: 2 }
const STRONG = 70 // một tín hiệu trực tiếp ≥ 70 một mình đủ thành bot

/** Id do package định nghĩa — extraSignals không được trùng. */
export const isBuiltin = (id) => Object.hasOwn(TABLE, id)

/** Mảng id → { id: 1 }, dạng `signals` mà score() và store nhận. */
export const toCounts = (ids) => Object.fromEntries(ids.map((id) => [id, 1]))

const sum = (o) => Math.min(100, Object.values(o).reduce((a, b) => a + b, 0))

// Trọng số / nhóm / họ của một id.
// Id của bên dùng (extraSignals, không trùng id package) → theo khai báo; họ tách không gian tên với họ của package.
// Id lạ khác: trọng số từ `weights`, nhóm môi trường, họ riêng.
function ruleOf(id, weights, extra) {
  const builtin = TABLE[id]
  const x = !builtin && Object.hasOwn(extra, id) ? extra[id] : null
  return {
    weight: weights[id] ?? builtin?.[0] ?? (Number(x?.weight) || 0),
    group: builtin?.[1] ?? (x?.group === 'direct' ? D : E),
    family: FAMILY[id] ?? (x?.family ? 'x:' + x.family : id),
  }
}

/** session: { signals: { id: count }, verifiedBot? }. opts: { weights?, thresholds?, extraSignals? } (packages.md §5, mvp2/08 §2). */
export function score(session, opts = {}) {
  const signals = session.signals ?? {}
  const weights = opts.weights ?? {}
  const extra = opts.extraSignals ?? {}
  const t = { ...THRESHOLDS, ...opts.thresholds }
  const reasons = Object.keys(signals)
  const tor = 'ip.tor' in signals

  const all = {} // họ → trọng số lớn nhất
  const direct = {} // như trên, chỉ tín hiệu trực tiếp
  let maxDirect = 0
  for (const id of reasons) {
    if (tor && id.startsWith('client.tz-')) continue // mvp2/08 §2

    const { weight, group, family } = ruleOf(id, weights, extra)
    all[family] = Math.max(all[family] ?? 0, weight)
    if (group === D && weight > 0) {
      direct[family] = Math.max(direct[family] ?? 0, weight)
      maxDirect = Math.max(maxDirect, weight)
    }
  }

  const sc = sum(all)
  // bot cần đủ bằng chứng trực tiếp: nhiều họ, hoặc một tín hiệu mạnh
  const manyFamilies = Object.keys(direct).length >= t.directFamilies
  const enoughDirect = sum(direct) >= t.direct && (manyFamilies || maxDirect >= STRONG)

  let type = 'human'
  if (session.verifiedBot) type = 'good-bot'
  else if (sc >= t.bot && enoughDirect) type = 'bot'
  else if (DECLARED.some((id) => id in signals)) type = 'declared-bot'
  else if (sc >= t.suspicious) type = 'suspicious'

  return { type, rank: RANK[type], score: sc, reasons }
}
