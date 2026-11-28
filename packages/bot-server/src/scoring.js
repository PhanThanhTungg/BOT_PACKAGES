// 06 — chấm điểm & phân loại. Bảng tín hiệu: requirements/mvp1/06-scoring.md (nguồn chính).
const D = 'direct', E = 'env'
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
  'behavior.untrusted-events': [80, D],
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
}
// Họ: các tín hiệu cùng một sự việc, chỉ tính cái nặng nhất. Id khác là họ riêng.
const FAMILY = {
  'client.ua-mismatch': 'ua', 'client.platform-mismatch': 'ua', 'client.uach-mismatch': 'ua',
  'client.worker-ua-mismatch': 'ua', 'header.ch-mismatch': 'ua', 'header.ch-on-non-chromium': 'ua', 'client.touch-mismatch': 'ua',
  'client.tampered-api': 'tamper', 'client.worker-mismatch': 'tamper', 'client.state-changed': 'tamper',
  'rate.pageviews-high': 'pageviews', 'rate.pageviews-very-high': 'pageviews',
  'client.tz-utc': 'tz', 'client.tz-mismatch': 'tz',
  'behavior.robotic-mouse': 'mouse', 'behavior.synthetic-input': 'mouse', // mvp3/06 §1: cùng luồng pointermove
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

/** session: { signals: { id: count }, verifiedBot? }. opts: { weights?, thresholds?, extraSignals? } (packages.md §5, mvp2/08 §2). */
export function score(session, opts = {}) {
  const weights = opts.weights ?? {}
  const extra = opts.extraSignals ?? {}
  const t = { ...THRESHOLDS, ...opts.thresholds }
  const reasons = Object.keys(session.signals ?? {})
  const all = {}, direct = {}
  let maxDirect = 0
  const tor = 'ip.tor' in (session.signals ?? {})
  for (const id of reasons) {
    if (tor && id.startsWith('client.tz-')) continue // mvp2/08 §2
    // Id của bên dùng (extraSignals, không trùng id package) → trọng số / nhóm / họ đã khai; họ tách không gian tên với họ của package.
    // Id lạ khác: trọng số từ `weights`, nhóm môi trường, họ riêng.
    const x = TABLE[id] ? null : Object.hasOwn(extra, id) ? extra[id] : null
    const w = weights[id] ?? TABLE[id]?.[0] ?? (Number(x?.weight) || 0)
    const f = FAMILY[id] ?? (x?.family ? 'x:' + x.family : id)
    all[f] = Math.max(all[f] ?? 0, w)
    if ((TABLE[id]?.[1] ?? (x?.group === 'direct' ? D : E)) === D && w > 0) {
      direct[f] = Math.max(direct[f] ?? 0, w)
      maxDirect = Math.max(maxDirect, w)
    }
  }
  const sc = sum(all)
  const type = session.verifiedBot ? 'good-bot'
    : sc >= t.bot && sum(direct) >= t.direct && (Object.keys(direct).length >= t.directFamilies || maxDirect >= STRONG) ? 'bot'
    : DECLARED.some((id) => id in (session.signals ?? {})) ? 'declared-bot'
    : sc >= t.suspicious ? 'suspicious'
    : 'human'
  return { type, rank: RANK[type], score: sc, reasons }
}
