// mvp2/01 §6 — Web Bot Auth: HTTP Message Signatures (RFC 9421) theo draft-ietf-webbotauth-httpsig-protocol-01.
// Chỉ Ed25519, chỉ node:crypto. Khoá lấy từ agentKeys(url) (thư mục khoá đã tải sẵn)
// — không bao giờ fetch URL trong header.
import { verify } from 'node:crypto'

const SKEW = 300 // giây lệch đồng hồ cho created / expires
const KEY = '[a-z*][a-z0-9_.*-]*'
const PARAM = `;${KEY}(?:=(?:"[^"\\\\]*"|[^;,\\s]*))?`
// Neo vào đầu member (đầu chuỗi / sau dấu phẩy): không neo thì matchAll thử lại KEY ở mọi vị trí
// → O(n²) trên header của attacker
const INPUT = new RegExp(`(?:^|,)\\s*(${KEY})=(\\(([^),]*)\\)((?:${PARAM})*))`, 'g')
const SIG = new RegExp(`(?:^|,)\\s*(${KEY})=:([A-Za-z0-9+/=]*):`, 'g')
const MAX_LEN = 2048 // vài chữ ký Ed25519 ~ 300 ký tự mỗi cái; dài hơn → coi như không ký
const DICT = new RegExp(`(?:^|,)\\s*(${KEY})="([^"\\\\]*)"\\s*(?=,|$)`, 'g')
const PARAMS = /;([a-z*][a-z0-9_.*-]*)(?:=(?:"([^"]*)"|([^;]*)))?/g
const COMPONENT = /"([^"]+)"((?:;[a-z][a-z0-9-]*(?:="[^"]*")?)*)/g

const str = (v) => (Array.isArray(v) ? v.join(', ') : typeof v == 'string' ? v : undefined)
const params = (s) => Object.fromEntries([...s.matchAll(PARAMS)].map((m) => [m[1], m[2] ?? m[3] ?? true]))

// Dạng dictionary `sig1="https://a"` (member có tham số bị bỏ, §5.2.1) hoặc dạng cũ chuỗi trần `"https://a"` → { '': url }
function agentDict(v) {
  const legacy = v.match(/^\s*"([^"\\]*)"\s*$/)
  if (legacy) return { '': legacy[1] }
  return Object.fromEntries([...v.matchAll(DICT)].map((m) => [m[1], m[2]]))
}

/**
 * headers: header thường (chữ thường).
 * req: { method?, url? } để tính @method / @path / @query / @target-uri.
 * agentKeys(url) → { keys: Map<keyid, KeyObject> | null, verifiedBot, kind } | undefined (agent không có trong danh sách).
 * authorities: [{ host, scheme }] lấy từ `site.origins` (mvp2.1/03 §2) — @authority / @target-uri chỉ thử các host này,
 * không bao giờ dùng header `Host` (phát lại chữ ký sang site khác). Rỗng → không xét chữ ký nào (null).
 *
 * Trả về:
 * - mục agent ({ verifiedBot, kind }) khi đúng chữ ký;
 * - 'invalid' khi sai / hết hạn / agent đã biết mà thiếu Signature*;
 * - null: như không ký.
 */
export function webBotAuth(headers, agentKeys, req = {}, now = Date.now() / 1000, authorities = []) {
  const input = str(headers['signature-input'])
  const sigHeader = str(headers.signature)
  const agentHeader = str(headers['signature-agent'])
  if (!agentHeader || agentHeader.length > MAX_LEN || !authorities.length) return null
  const dict = agentDict(agentHeader)
  // mvp2.1/03 §2: Signature-Agent của agent đã biết mà thiếu Signature / Signature-Input → sai (không gọi onError ở server)
  if (!input || !sigHeader) return Object.values(dict).some((u) => agentKeys(u)) ? 'invalid' : null
  if (input.length > MAX_LEN || sigHeader.length > MAX_LEN) return null

  const sigs = Object.fromEntries([...sigHeader.matchAll(SIG)].map((m) => [m[1], m[2]]))
  const url = typeof req.url == 'string' ? req.url : undefined
  const q = url?.indexOf('?') ?? -1
  const derived = ({ host, scheme }) => ({
    '@authority': host,
    '@method': req.method?.toUpperCase(),
    '@path': url && (q < 0 ? url : url.slice(0, q)),
    '@query': url && (q < 0 ? '?' : url.slice(q)),
    '@target-uri': url && `${scheme}://${host}${url}`,
  })

  let invalid = false
  for (const [, label, sigParams, list, rawParams] of input.matchAll(INPUT)) {
    const p = params(rawParams)
    if (p.tag !== 'web-bot-auth') continue
    const comps = [...list.matchAll(COMPONENT)].map((m) => ({ id: m[0], name: m[1], p: params(m[2]), raw: m[2] }))
    if (!comps.some((c) => c.name === '@authority' && !c.raw)) continue
    const sa = comps.find((c) => c.name === 'signature-agent')
    const agentUrl = sa && (sa.p.key ? dict[sa.p.key] : dict[''] ?? dict[label])
    const agent = agentUrl && agentKeys(agentUrl)
    // Khoá lạ: draft bảo bỏ chữ ký; cũng tránh gắn nhầm khi agent vừa xoay khoá mà bản cache chưa có
    const key = agent?.keys?.get(p.keyid)
    if (!key || (p.alg && p.alg !== 'ed25519')) continue

    const created = Number(p.created)
    const expires = Number(p.expires)
    const fresh = created <= now + SKEW && expires >= now - SKEW && !!sigs[label]
    const sig = Buffer.from(sigs[label] ?? '', 'base64')
    // Mỗi host trong origins một lần verify (~0,1 ms); khớp một host là đủ
    let computable = false
    for (const auth of authorities) {
      const d = derived(auth)
      const values = comps.map((c) => {
        if (c.name.startsWith('@')) return c.raw ? undefined : d[c.name]
        if (c.raw && !c.p.key) return undefined // ;sf / ;bs / ;req… chưa hỗ trợ
        if (c.p.key) return dict[c.p.key] === undefined ? undefined : `"${dict[c.p.key]}"`
        return str(headers[c.name])?.trim()
      })
      if (values.some((v) => v === undefined)) continue // phủ thành phần không tính được → như không ký
      computable = true
      if (!fresh) break
      const base = comps
        .map((c, i) => `${c.id}: ${values[i]}`)
        .concat(`"@signature-params": ${sigParams}`)
        .join('\n')
      try {
        if (verify(null, Buffer.from(base), key, sig)) return agent
      } catch {}
    }
    if (computable) invalid = true
  }
  return invalid ? 'invalid' : null
}
