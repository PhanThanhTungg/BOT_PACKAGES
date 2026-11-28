import { PRIVATE } from './net.js'

// Tự kiểm tra `trust proxy` trên 1000 beacon hợp lệ gần nhất: > 50% IP private → tắt mọi thứ theo IP (`off`);
// > 50% IP datacenter → CDN / LB đứng trước mà thiếu `trust proxy` (mọi khách thành IP của edge) → chỉ cảnh báo.
// Đủ 1000 mẫu mà IP ổn → chốt: với `trust proxy: true`, beacon giả XFF private không tắt được tín hiệu IP của cả site.
// ponytail: chờ đủ 100 mẫu để một beacon nội bộ lúc khởi động không tắt nhầm; đổi hạ tầng mà không restart thì không xét lại
export function proxyTrust({ ipInfo, report }) {
  const win = new Uint8Array(1000) // bit 1: private, bit 2: datacenter
  let wi = 0, wn = 0, wPriv = 0, wDc = 0, off = false, ok = false, dcWarned = false
  return {
    /** true = IP không đáng tin: bỏ mọi tín hiệu / bộ đếm / cờ theo IP. */
    get off() { return off },
    track(ip) {
      if (ok) return
      const v = PRIVATE.test(ip) ? 1 : ipInfo(ip, true).ids.includes('ip.datacenter') ? 2 : 0
      wPriv += (v & 1) - (win[wi] & 1)
      wDc += (v >> 1) - (win[wi] >> 1)
      win[wi] = v
      wi = (wi + 1) % win.length
      if (wn < win.length) wn++
      const nowOff = wn >= 100 && wPriv * 2 > wn
      if (nowOff && !off) report(new Error('bot-server: > 50% beacon có IP private / loopback — kiểm tra `trust proxy`; tạm tắt tín hiệu và giới hạn theo IP'))
      off = nowOff
      if (wn >= 100 && wDc * 2 > wn && !dcWarned) {
        dcWarned = true
        report(new Error('bot-server: > 50% beacon từ IP datacenter — có CDN / load balancer đứng trước mà thiếu `trust proxy`? Mọi khách sẽ dính ip.datacenter và hạn mức chung'))
      }
      if (wn === win.length && !nowOff) ok = true
    },
  }
}
