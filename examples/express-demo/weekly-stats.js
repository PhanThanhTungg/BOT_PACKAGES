// mvp2/06 §4, 08 §3, mvp2.1/01 §3, mvp2.1/02 §2–3 — số liệu nội bộ hằng tuần từ data/features.jsonl + data/labels.jsonl của express-demo. In bảng, không dashboard.
//   node weekly-stats.js [--days 7] [--dir data] [--control demo.login-ok]
// Site dùng DB: cùng các phép tính bằng aggregate trên collection features / labels. Site thật: --control <tín hiệu đối chứng của site>.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const key = (x) => x.siteId + '\n' + x.sessionId
const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) + '%' : '—')

/**
 * mvp2.1/01 §3: nhóm đối chứng = tương tác thật, **mọi type**, có tín hiệu đối chứng `control` hoặc nhãn human
 * (internal-human, merchant); loại session có nhãn bot (synthetic, honeypot) hoặc tín hiệu honeypot.* / form.honeypot.
 */
export function controlGroup(features, labels, control = 'demo.login-ok') {
  const lab = new Map()
  for (const l of labels) lab.set(key(l), [...(lab.get(key(l)) ?? []), l.label])
  return features.filter((f) => {
    const ls = lab.get(key(f)) ?? [], ids = Object.keys(f.signals ?? {})
    if (!(f.behavior?.interactions > 0) || ls.includes('bot') || ids.some((id) => id.startsWith('honeypot.') || id === 'form.honeypot')) return false
    return !!f.signals?.[control] || ls.includes('human')
  })
}

export const GROUPS = {
  'ua.browser': (f) => f.ua?.browser,
  'ua.os': (f) => f.ua?.os,
  'in-app': (f) => (f.ua?.inApp ? 'in-app' : 'không'),
  asnKind: (f) => f.asnKind,
  privateRelay: (f) => (f.privateRelay ? 'relay' : 'không'),
  asn: (f) => f.asn, // chỉ 20 ASN nhiều session nhất: thấy CGNAT nhà mạng
}

/** Đếm theo nhóm trên **số bản ghi thật** (không nhân 1 / sampleRate): Map 'nhóm\ngiá trị' → { group, value, n, c: { id: số session }, hw }. */
export function groupCounts(rows) {
  const out = new Map()
  for (const f of rows) {
    for (const [group, of] of Object.entries(GROUPS)) {
      const value = String(of(f) ?? '?'), k = group + '\n' + value
      let e = out.get(k)
      if (!e) out.set(k, (e = { group, value, n: 0, c: {}, hw: 0 }))
      e.n++
      if (f.visitorHwChanged) e.hw++ // mvp2.1/02 §2: chỉ đo, không phải luật → không vào bảng cảnh báo
      for (const id in f.signals) e.c[id] = (e.c[id] ?? 0) + 1
    }
  }
  for (const e of [...out.values()].filter((x) => x.group === 'asn').sort((a, b) => b.n - a.n).slice(20)) out.delete('asn\n' + e.value)
  return out
}

/**
 * Bảng tần suất tín hiệu trên nhóm đối chứng theo nhóm, chỉ nhóm ≥ minGroup bản ghi. Cảnh báo (điều kiện chặn bật trọng số, 00 §3):
 * > 1% **và** ≥ minCount session trong nhóm; tăng > 2 lần so với tuần trước (tuần này ≥ minCount).
 * `ignore`: id là chiều tách nhóm / bằng chứng người thật, không phải luật (tín hiệu đối chứng, ip.private-relay).
 */
export function controlTable(cur, prev = new Map(), { minGroup = 200, minCount = 5, ignore = ['demo.login-ok', 'ip.private-relay'] } = {}) {
  const rows = []
  for (const [k, e] of cur) {
    if (e.n < minGroup) continue
    const p = prev.get(k)
    for (const [id, c] of Object.entries(e.c)) {
      if (ignore.includes(id)) continue
      const rate = c / e.n, before = p?.n ? (p.c[id] ?? 0) / p.n : null
      const alert = [rate > 0.01 && c >= minCount && '> 1%', before !== null && c >= minCount && rate > 2 * before && '×2 so với tuần trước'].filter(Boolean).join(', ')
      rows.push({ nhóm: e.group, giá_trị: e.value, session: e.n, id, tỷ_lệ: pct(c, e.n), tuần_trước: before === null ? '—' : pct(before, 1), cảnh_báo: alert })
    }
  }
  return rows.sort((a, b) => a.nhóm.localeCompare(b.nhóm) || a.giá_trị.localeCompare(b.giá_trị) || a.id.localeCompare(b.id))
}

/** mvp2.1/02 §2: tần suất visitorHwChanged trên nhóm đối chứng, nhóm ≥ minGroup bản ghi. */
export const hwTable = (cur, minGroup = 200) =>
  [...cur.values()].filter((e) => e.n >= minGroup).map((e) => ({ nhóm: e.group, giá_trị: e.value, session: e.n, visitorHwChanged: pct(e.hw, e.n) }))

// Ca của bot-matrix mà client.cdp phải bắt được; < 90% → spike lại trên Chrome mới
export const CDP_TOOLS = ['puppeteer-default', 'playwright-default']

/**
 * mvp2.1/02 §3: tỷ lệ mọi tín hiệu client.* (+ behavior.click-teleport, visitorHwChanged) trên nhãn synthetic theo `tool`. Nhãn cũ không có tool → '?'.
 * Trả { rows: [{ id, [tool]: tỷ lệ }], warn: [chuỗi] }.
 */
export function toolTable(features, labels) {
  const tool = new Map(labels.filter((l) => l.source === 'synthetic').map((l) => [key(l), l.tool ?? '?']))
  const by = {}
  for (const f of features) if (tool.has(key(f))) (by[tool.get(key(f))] ??= []).push(f)
  const ids = new Set(['client.cdp', 'behavior.click-teleport']) // mvp2.1/03 §1: ca *-login-click của bot-matrix
  for (const rows of Object.values(by)) for (const f of rows) for (const id in f.signals) if (id.startsWith('client.')) ids.add(id)
  const has = (f, id) => (id === 'visitorHwChanged' ? f.visitorHwChanged : f.signals?.[id])
  const rate = (t, id) => by[t].filter((f) => has(f, id)).length / by[t].length
  const tools = Object.keys(by).sort()
  const rows = !tools.length ? [] : [...[...ids].sort(), 'visitorHwChanged'].map((id) => ({ id, ...Object.fromEntries(tools.map((t) => [t, pct(rate(t, id), 1)])) }))
  const warn = CDP_TOOLS.filter((t) => by[t] && rate(t, 'client.cdp') < 0.9)
    .map((t) => `⚠ client.cdp trên ${t} = ${pct(rate(t, 'client.cdp'), 1)} < 90% — kiểm lại trên Chrome mới; chết thật thì weights['client.cdp'] = 0 và ghi vào MVP1 06`)
  return { rows, warn }
}

function main() {
  const { values: o } = parseArgs({ options: { days: { type: 'string', default: '7' }, dir: { type: 'string', default: fileURLToPath(new URL('data', import.meta.url)) }, control: { type: 'string', default: 'demo.login-ok' } } })
  const span = Number(o.days) * 864e5, since = Date.now() - span
  const read = (f) => { try { return readFileSync(join(o.dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }
  const all = read('features.jsonl')
  const features = all.filter((f) => f.createdAt >= since)
  const labels = read('labels.jsonl')
  const synthetic = new Set(labels.filter((l) => l.source === 'synthetic').map(key))
  const w = (f) => 1 / (f.sampleRate || 1) // hiệu chỉnh lấy mẫu (human 10%) — chỉ cho bảng tham khảo

  // Cổng bật trọng số: tần suất tín hiệu trên nhóm đối chứng, theo từng nhóm
  const ctl = controlGroup(features, labels, o.control)
  const prev = controlGroup(all.filter((f) => f.createdAt >= since - span && f.createdAt < since), labels, o.control)
  const table = controlTable(groupCounts(ctl), groupCounts(prev), { ignore: [o.control, 'ip.private-relay'] })
  console.log(`\nNhóm đối chứng (${o.control} hoặc nhãn human, ${o.days} ngày): ${ctl.length} bản ghi. Chỉ in nhóm ≥ 200 bản ghi.${ctl.length < 200 ? ' Toàn site chưa đủ 200 → kéo dài log-only.' : ''}`)
  if (table.length) console.table(table)
  const warn = table.filter((r) => r.cảnh_báo)
  console.log(warn.length ? `⚠ ${warn.length} cảnh báo theo nhóm — sửa luật trước khi bật trọng số; xem tay ck / tp / tr và ua của các session đó` : 'Không có cảnh báo theo nhóm.')
  const hw = hwTable(groupCounts(ctl))
  if (hw.length) { console.log('\nPhần cứng đổi xuyên session cùng visitorId (≤ 24 giờ) trên nhóm đối chứng — chỉ đo'); console.table(hw) }

  // Tín hiệu client theo ca của bot-matrix: biết ngay khi một tín hiệu chết (Chrome / V8 vá)
  const tools = toolTable(features, labels)
  if (tools.rows.length) { console.log('\nNhãn synthetic theo tool'); console.table(tools.rows) }
  for (const w of tools.warn) console.log(w)

  // Tham khảo (không dùng làm cổng): human có tương tác thật vs nhãn synthetic — lẫn cả bot bị bắt đúng lúc log-only
  const human = features.filter((f) => f.type === 'human' && f.behavior?.interactions > 0)
  const synth = features.filter((f) => synthetic.has(key(f)))
  const freq = (rows, weigh) => {
    const n = rows.reduce((a, f) => a + weigh(f), 0), c = {}
    for (const f of rows) for (const id in f.signals) c[id] = (c[id] ?? 0) + weigh(f)
    return { n, c }
  }
  const h = freq(human, w), s = freq(synth, () => 1)
  console.log(`\nTham khảo — human có tương tác thật: ${human.length} bản ghi (≈ ${Math.round(h.n)} session sau hiệu chỉnh), synthetic: ${synth.length}`)
  console.table(Object.keys({ ...h.c, ...s.c }).sort().map((id) => ({ id, human: pct(h.c[id] ?? 0, h.n), synthetic: pct(s.c[id] ?? 0, s.n), cảnh_báo: (h.c[id] ?? 0) / h.n > 0.01 ? '> 1% trên human' : '' })))

  // Số nhãn theo source và tuần (điều kiện bắt đầu MVP3)
  const week = (iso) => { const d = new Date(iso); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10) }
  const byWeek = {}
  for (const l of labels) { const k = week(l.createdAt); byWeek[k] ??= {}; byWeek[k][l.source] = (byWeek[k][l.source] ?? 0) + 1 }
  console.log('\nSố nhãn theo tuần (thứ Hai) và source')
  console.table(Object.entries(byWeek).sort().map(([k, v]) => ({ tuần: k, ...v })))

  // Tỷ lệ "Không phải bot" trên đơn bị gắn cờ: cần nhãn merchant (bên dùng có màn hình đơn / form bị gắn cờ, 06 §2) — nhãn mới nhất có hiệu lực
  const merchant = new Map()
  for (const l of labels.filter((x) => x.source === 'merchant').sort((a, b) => a.createdAt.localeCompare(b.createdAt))) merchant.set(l.siteId + '\n' + (l.orderId ?? l.sessionId), l.label)
  const notBot = [...merchant.values()].filter((x) => x === 'human').length
  console.log(`\n"Không phải bot" / đơn bị gắn cờ: ${merchant.size ? `${notBot} / ${merchant.size} = ${pct(notBot, merchant.size)}` : 'chưa có nhãn merchant'}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
