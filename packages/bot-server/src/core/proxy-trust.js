import { PRIVATE } from './net.js'

const WINDOW = 1000
const MIN_SAMPLES = 100
// Loại IP của từng mẫu trong cửa sổ
const OTHER = 0
const PRIVATE_IP = 1
const DATACENTER_IP = 2

/**
 * Tự kiểm tra `trust proxy` trên 1000 beacon hợp lệ gần nhất:
 * - > 50% IP private → tắt mọi thứ theo IP (`off`);
 * - > 50% IP datacenter → CDN / LB đứng trước mà thiếu `trust proxy` (mọi khách thành IP của edge) → chỉ cảnh báo.
 * Đủ 1000 mẫu mà IP ổn → chốt: với `trust proxy: true`, beacon giả XFF private không tắt được tín hiệu IP của cả site.
 *
 * ponytail: chờ đủ 100 mẫu để một beacon nội bộ lúc khởi động không tắt nhầm;
 * đổi hạ tầng mà không restart thì không xét lại
 */
export function proxyTrust({ ipInfo, report }) {
  const win = new Uint8Array(WINDOW)
  let pos = 0
  let samples = 0
  let privates = 0
  let datacenters = 0
  let off = false
  let settled = false
  let dcWarned = false

  const kindOf = (ip) => {
    if (PRIVATE.test(ip)) return PRIVATE_IP
    return ipInfo(ip, true).ids.includes('ip.datacenter') ? DATACENTER_IP : OTHER
  }

  return {
    /** true = IP không đáng tin: bỏ mọi tín hiệu / bộ đếm / cờ theo IP. */
    get off() { return off },

    track(ip) {
      if (settled) return

      // Cửa sổ trượt: bỏ mẫu cũ ở vị trí pos, thêm mẫu mới
      const old = win[pos]
      const v = kindOf(ip)
      if (old === PRIVATE_IP) privates--
      if (old === DATACENTER_IP) datacenters--
      if (v === PRIVATE_IP) privates++
      if (v === DATACENTER_IP) datacenters++
      win[pos] = v
      pos = (pos + 1) % WINDOW
      if (samples < WINDOW) samples++

      const enough = samples >= MIN_SAMPLES
      const nowOff = enough && privates * 2 > samples
      if (nowOff && !off) {
        report(new Error(
          'bot-server: > 50% beacon có IP private / loopback — kiểm tra `trust proxy`; tạm tắt tín hiệu và giới hạn theo IP',
        ))
      }
      off = nowOff

      if (enough && datacenters * 2 > samples && !dcWarned) {
        dcWarned = true
        report(new Error(
          'bot-server: > 50% beacon từ IP datacenter — có CDN / load balancer đứng trước mà thiếu `trust proxy`? '
            + 'Mọi khách sẽ dính ip.datacenter và hạn mức chung',
        ))
      }

      if (samples === WINDOW && !nowOff) settled = true
    },
  }
}
