// Chuẩn hoá IP / UA / cookie của request và khoá bộ đếm dẫn từ chúng — hàm thuần, dùng chung mọi lối vào.
import { isIP } from 'node:net'
import { hash } from 'node:crypto'
import { v6head } from '../signals/ip-reputation.js'

export const UUID_RE = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
export const UUID = new RegExp(UUID_RE, 'i')

// 10. · 172.16–31. · 192.168. · 127. · 100.64/10 (CGNAT, EKS custom networking) · 169.254/16 · ::1 · fc00::/7 · fe80::/10
export const PRIVATE =
  /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|127\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|169\.254\.|::1$|f[cd]|fe[89ab])/i

/** Chữ thường, bỏ port, bỏ tiền tố IPv4-mapped. Không phải IP → ''. */
export const normIp = (ip) => {
  if (typeof ip != 'string') return ''
  ip = ip
    .trim()
    .toLowerCase()
    .replace(/^\[([^\]]+)\](?::\d+)?$/, '$1') // [::1]:80
    .replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1') // XFF kiểu Azure: 1.2.3.4:5678
    .replace(/^::ffff:(?=\d+\.)/, '')
  return isIP(ip) ? ip : ''
}

// UA thật < 1 KB; cắt ở mọi lối vào để store / so khớp UA dùng cùng một giá trị và header 16 KB không phình RAM
export const uaOf = (v) => (typeof v == 'string' ? v.slice(0, 1024) : '')

// IPv6: một VPS có cả /64 → mọi bộ đếm / cờ / ràng buộc theo IP gom về /64.
// IP đầy đủ vẫn dùng cho DNS và dải IP.
export const ipBucket = (ip) => {
  if (!ip.includes(':')) return ip
  return v6head(ip).map((h) => parseInt(h, 16).toString(16)).join(':') + '::/64'
}

export const uaHash = (ua) => hash('sha1', ua, 'base64')
export const sha256 = (s) => hash('sha256', s)

// 05: cờ IP + UA; không có UA thì chỉ theo IP (TTL ngắn hơn)
export const ipKey = (siteId, ip, ua) => siteId + '\n' + ipBucket(ip) + (ua ? '\n' + uaHash(ua) : '')

export const cookieOf = (headers, name) => new RegExp(`(?:^|;\\s*)${name}=([^;]*)`).exec(headers?.cookie ?? '')?.[1]

// Node / Express res: thêm một Set-Cookie, giữ các cookie response đã đặt
export const addCookie = (res, cookie) => {
  if (!res?.setHeader) return
  const prev = res.getHeader?.('set-cookie')
  res.setHeader('Set-Cookie', prev ? [prev].flat().concat(cookie) : cookie)
}

// 00 §4 route HTML: GET trang. wget / curl / requests gửi Accept */* không Sec-Fetch → cũng tính;
// fetch() của trình duyệt luôn có Sec-Fetch-Dest
export const isPage = (req) => {
  if (req.method !== 'GET') return false
  const accept = String(req.headers?.accept ?? '')
  if (accept.includes('text/html')) return true
  return !req.headers?.['sec-fetch-dest'] && (!accept || accept.trim() === '*/*')
}
