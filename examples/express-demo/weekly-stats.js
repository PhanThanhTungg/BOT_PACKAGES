// mvp2/06 §4, 08 §3, mvp2.1/01 §3, mvp2.1/02 §2–3, mvp3/06 §1 — số liệu nội bộ hằng tuần từ data/features.jsonl
// + data/labels.jsonl của express-demo. In bảng, không dashboard.
//   node weekly-stats.js [--days 7] [--dir data] [--control demo.login-ok]
//     [--bx-thresholds '{"mouseStepCv":0.12}'] [--bx-weights '{…}'] [--mvp21-enabled]
// Site dùng DB: cùng các phép tính bằng aggregate trên collection features / labels.
// Site thật: --control <tín hiệu đối chứng của site>.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { bxEvaluable, bxSignals, score } from '@phanthanhtungg/bot-server'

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
    const ls = lab.get(key(f)) ?? []
    const ids = Object.keys(f.signals ?? {})
    const interacted = f.behavior?.interactions > 0
    const honeypot = ids.some((id) => id.startsWith('honeypot.') || id === 'form.honeypot')
    if (!interacted || ls.includes('bot') || honeypot) return false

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

/**
 * Đếm theo nhóm trên **số bản ghi thật** (không nhân 1 / sampleRate):
 * Map 'nhóm\ngiá trị' → { group, value, n, c: { id: số session }, hw }.
 */
export function groupCounts(rows) {
  const out = new Map()
  for (const f of rows) {
    for (const [group, of] of Object.entries(GROUPS)) {
      const value = String(of(f) ?? '?')
      const k = group + '\n' + value
      let e = out.get(k)
      if (!e) {
        e = { group, value, n: 0, c: {}, hw: 0 }
        out.set(k, e)
      }

      e.n++
      // mvp2.1/02 §2: chỉ đo, không phải luật → không vào bảng cảnh báo
      if (f.visitorHwChanged) e.hw++
      for (const id in f.signals) e.c[id] = (e.c[id] ?? 0) + 1
    }
  }

  const asns = [...out.values()].filter((x) => x.group === 'asn').sort((a, b) => b.n - a.n)
  for (const e of asns.slice(20)) out.delete('asn\n' + e.value)
  return out
}

/**
 * Bảng tần suất tín hiệu trên nhóm đối chứng theo nhóm, chỉ nhóm ≥ minGroup bản ghi.
 * Cảnh báo (điều kiện chặn bật trọng số, 00 §3): > 1% **và** ≥ minCount session trong nhóm;
 * tăng > 2 lần so với tuần trước (tuần này ≥ minCount).
 * `ignore`: id là chiều tách nhóm / bằng chứng người thật, không phải luật (tín hiệu đối chứng, ip.private-relay).
 */
export function controlTable(
  cur,
  prev = new Map(),
  { minGroup = 200, minCount = 5, ignore = ['demo.login-ok', 'ip.private-relay'] } = {},
) {
  const rows = []
  for (const [k, e] of cur) {
    if (e.n < minGroup) continue

    const p = prev.get(k)
    for (const [id, c] of Object.entries(e.c)) {
      if (ignore.includes(id)) continue

      const rate = c / e.n
      const before = p?.n ? (p.c[id] ?? 0) / p.n : null
      const overOnePct = rate > 0.01 && c >= minCount
      const doubled = before !== null && c >= minCount && rate > 2 * before
      const alert = [overOnePct && '> 1%', doubled && '×2 so với tuần trước'].filter(Boolean).join(', ')
      rows.push({
        nhóm: e.group,
        giá_trị: e.value,
        session: e.n,
        id,
        tỷ_lệ: pct(c, e.n),
        tuần_trước: before === null ? '—' : pct(before, 1),
        cảnh_báo: alert,
      })
    }
  }

  return rows.sort((a, b) =>
    a.nhóm.localeCompare(b.nhóm) || a.giá_trị.localeCompare(b.giá_trị) || a.id.localeCompare(b.id))
}

/** mvp2.1/02 §2: tần suất visitorHwChanged trên nhóm đối chứng, nhóm ≥ minGroup bản ghi. */
export const hwTable = (cur, minGroup = 200) =>
  [...cur.values()]
    .filter((e) => e.n >= minGroup)
    .map((e) => ({ nhóm: e.group, giá_trị: e.value, session: e.n, visitorHwChanged: pct(e.hw, e.n) }))

// Ca của bot-matrix mà client.cdp phải bắt được; < 90% → spike lại trên Chrome mới
export const CDP_TOOLS = ['puppeteer-default', 'playwright-default']

/**
 * mvp2.1/02 §3: tỷ lệ mọi tín hiệu client.* (+ behavior.click-teleport, visitorHwChanged) trên nhãn synthetic
 * theo `tool`. Nhãn cũ không có tool → '?'.
 * Trả { rows: [{ id, [tool]: tỷ lệ }], warn: [chuỗi] }.
 */
export function toolTable(features, labels) {
  const synthetic = labels.filter((l) => l.source === 'synthetic')
  const tool = new Map(synthetic.map((l) => [key(l), l.tool ?? '?']))
  const by = {}
  for (const f of features) {
    if (tool.has(key(f))) (by[tool.get(key(f))] ??= []).push(f)
  }

  // mvp2.1/03 §1: ca *-login-click của bot-matrix
  const ids = new Set(['client.cdp', 'behavior.click-teleport'])
  for (const rows of Object.values(by)) {
    for (const f of rows) {
      for (const id in f.signals) {
        if (id.startsWith('client.')) ids.add(id)
      }
    }
  }

  const has = (f, id) => (id === 'visitorHwChanged' ? f.visitorHwChanged : f.signals?.[id])
  const rate = (t, id) => by[t].filter((f) => has(f, id)).length / by[t].length
  const tools = Object.keys(by).sort()
  const rowIds = [...[...ids].sort(), 'visitorHwChanged']
  const rows = !tools.length ? [] : rowIds.map((id) => ({
    id,
    ...Object.fromEntries(tools.map((t) => [t, pct(rate(t, id), 1)])),
  }))

  const warn = CDP_TOOLS
    .filter((t) => by[t] && rate(t, 'client.cdp') < 0.9)
    .map((t) =>
      `⚠ client.cdp trên ${t} = ${pct(rate(t, 'client.cdp'), 1)} < 90% — kiểm lại trên Chrome mới; ` +
      `chết thật thì weights['client.cdp'] = 0 và ghi vào MVP1 06`)
  return { rows, warn }
}

// mvp3/06 §1 — cổng bật của tín hiệu MVP3. Luật chấm lại bằng đúng hàm của bot-server (bxSignals), không viết lại ở đây.
export const BX_IDS = [
  'behavior.robotic-mouse',
  'behavior.synthetic-input',
  'behavior.robotic-typing',
  'behavior.uniform-scroll',
]
export const BX_WEIGHTS = {
  'behavior.robotic-mouse': 50,
  'behavior.synthetic-input': 50,
  'behavior.robotic-typing': 60,
  'behavior.uniform-scroll': 40,
}
// Điều 4: MVP2.1 chưa bật trọng số → chấm thử với cả ba ở mức xấu nhất (50, trực tiếp)
export const MVP21_WEIGHTS = { 'client.touch-mismatch': 50, 'client.state-changed': 50, 'behavior.click-teleport': 50 }

/** Id MVP3 dính trên bản ghi features với ngưỡng `t` (mỗi id tối đa một lần, xét từng phần tử của features.bx). */
export const bxHits = (f, t) => new Set((f.bx ?? []).flatMap((x) => bxSignals(x, f.ua?.browser, t)))

/** Điều 1: nhóm có ≥ minGroup session đối chứng; null = không nhóm nào đủ ("điều 1 không đủ mẫu"). */
export function bxGate1(ctl, t, { minGroup = 200, minCount = 5 } = {}) {
  const withHits = ctl.map((f) => ({ ...f, signals: Object.fromEntries([...bxHits(f, t)].map((id) => [id, 1])) }))
  const counts = groupCounts(withHits)
  const groups = [...counts.values()].filter((e) => e.n >= minGroup)
  if (!groups.length) return null

  return groups.flatMap((e) => BX_IDS.map((id) => {
    const c = e.c[id] ?? 0
    const tooMany = c / e.n > 0.01 && c >= minCount
    return { id, nhóm: e.group, giá_trị: e.value, session: e.n, dính: c, tỷ_lệ: pct(c, e.n), đạt: !tooMany }
  }))
}

/**
 * Điều 2: session internal-human xét được từng luật, chỉ nhãn có visitorId (máy QA). Đạt: ≥ minN session,
 * ≥ minMachines máy, không máy nào > maxShare, tỷ lệ dính < maxRate. Không ca dính → cận trên 95% ≈ 3 / n.
 */
export function bxGate2(
  features,
  labels,
  t,
  { minN = 600, minMachines = 10, maxShare = 0.2, maxRate = 0.005 } = {},
) {
  const qaLabels = labels.filter((l) => l.source === 'internal-human' && l.visitorId)
  const vid = new Map(qaLabels.map((l) => [key(l), l.visitorId]))
  const rows = features.filter((f) => vid.has(key(f)))

  return BX_IDS.map((id) => {
    const ev = rows.filter((f) => (f.bx ?? []).some((x) => bxEvaluable(x, t)[id]))
    const per = new Map()
    for (const f of ev) {
      const machine = vid.get(key(f))
      per.set(machine, (per.get(machine) ?? 0) + 1)
    }

    const n = ev.length
    const hit = ev.filter((f) => bxHits(f, t).has(id)).length
    const top = n ? Math.max(...per.values()) / n : 0
    return {
      id,
      session: n,
      máy: per.size,
      máy_nhiều_nhất: pct(top, 1),
      dính: hit,
      tỷ_lệ: pct(hit, n),
      cận_trên_3_n: !hit && n ? pct(3 / n, 1) : '—',
      đạt: n >= minN && per.size >= minMachines && top <= maxShare && hit / n < maxRate,
    }
  })
}

/**
 * Điều 4: chấm lại với trọng số dự kiến W của cả bản phát hành. base = signals bỏ id MVP3 (bản shadow dính theo
 * ngưỡng xuất phát); hit = id định bật (có trong W) dính với ngưỡng `t`. Trả session đổi sang bot để xem tay + số
 * session có đủ 10 bx (xét thiếu).
 */
export function bxGate4(groups, W, t) {
  const planned = BX_IDS.filter((id) => W[id] > 0)
  const out = { bot: [], full: 0 }
  for (const [nhóm, rows] of Object.entries(groups)) {
    for (const f of rows) {
      if ((f.bx?.length ?? 0) >= 10) out.full++

      const hit = [...bxHits(f, t)].filter((id) => planned.includes(id))
      if (!hit.length) continue

      const base = Object.fromEntries(Object.entries(f.signals ?? {}).filter(([id]) => !BX_IDS.includes(id)))
      const withHit = { ...base, ...Object.fromEntries(hit.map((id) => [id, 1])) }
      const before = score({ signals: base }).type
      const after = score({ signals: withHit }, { weights: W }).type
      if (after === 'bot' && before !== 'bot') {
        out.bot.push({ nhóm, sessionId: f.sessionId, mới: hit.join(' '), kèm: Object.keys(base).join(' ') })
      }
    }
  }
  return out
}

function bxReport({ features, labels, ctl, t, W }) {
  console.log(`
MVP3 — cổng bật (mvp3/06 §1). Ngưỡng: ${JSON.stringify(t)}. Trọng số chấm thử: ${JSON.stringify(W)}`)

  const g1 = bxGate1(ctl, t)
  if (g1) console.table(g1)
  else console.log('Điều 1: không đủ mẫu (không nhóm nào ≥ 200 session đối chứng) — không tính là đạt')

  console.log('Điều 2: internal-human (chỉ nhãn có visitorId)')
  console.table(bxGate2(features, labels, t))

  console.log('Điều 3: ma trận người thật — ghi tay ở kết quả T3.6, script không đo')

  const ih = new Set(labels.filter((l) => l.source === 'internal-human').map(key))
  const g4 = bxGate4({
    'đối chứng': ctl.filter((f) => !ih.has(key(f))),
    'internal-human': features.filter((f) => ih.has(key(f))),
  }, W, t)
  const g4Note = g4.bot.length ? ' — xem tay từng session, internal-human phải là 0' : ''
  console.log(`Điều 4: ${g4.bot.length} session đổi sang bot${g4Note}`)
  if (g4.bot.length) console.table(g4.bot)
  console.log(`Giới hạn: ${g4.full} session có đủ 10 bx (page view sau thứ 10 không được chấm lại)`)
}

function main() {
  const { values: o } = parseArgs({
    options: {
      days: { type: 'string', default: '7' },
      dir: { type: 'string', default: fileURLToPath(new URL('data', import.meta.url)) },
      control: { type: 'string', default: 'demo.login-ok' },
      // mvp3/06 §1: ngưỡng đang cân nhắc (ghi đè BX_THRESHOLDS), trọng số định bật của bản phát hành,
      // MVP2.1 đã bật trọng số chưa
      'bx-thresholds': { type: 'string', default: '{}' },
      'bx-weights': { type: 'string', default: JSON.stringify(BX_WEIGHTS) },
      'mvp21-enabled': { type: 'boolean', default: false },
    },
  })

  const span = Number(o.days) * 864e5
  const since = Date.now() - span
  const read = (f) => {
    try {
      return readFileSync(join(o.dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    } catch {
      return []
    }
  }
  const all = read('features.jsonl')
  const features = all.filter((f) => f.createdAt >= since)
  const labels = read('labels.jsonl')
  const synthetic = new Set(labels.filter((l) => l.source === 'synthetic').map(key))
  const w = (f) => 1 / (f.sampleRate || 1) // hiệu chỉnh lấy mẫu (human 10%) — chỉ cho bảng tham khảo

  // Cổng bật trọng số: tần suất tín hiệu trên nhóm đối chứng, theo từng nhóm
  const ctl = controlGroup(features, labels, o.control)
  const lastWeek = all.filter((f) => f.createdAt >= since - span && f.createdAt < since)
  const prev = controlGroup(lastWeek, labels, o.control)
  const table = controlTable(groupCounts(ctl), groupCounts(prev), { ignore: [o.control, 'ip.private-relay'] })
  const tooFew = ctl.length < 200 ? ' Toàn site chưa đủ 200 → kéo dài log-only.' : ''
  console.log(
    `\nNhóm đối chứng (${o.control} hoặc nhãn human, ${o.days} ngày): ${ctl.length} bản ghi. ` +
    `Chỉ in nhóm ≥ 200 bản ghi.${tooFew}`,
  )
  if (table.length) console.table(table)

  const warn = table.filter((r) => r.cảnh_báo)
  const warnText = `⚠ ${warn.length} cảnh báo theo nhóm — sửa luật trước khi bật trọng số; ` +
    'xem tay ck / tp / tr và ua của các session đó'
  console.log(warn.length ? warnText : 'Không có cảnh báo theo nhóm.')

  const hw = hwTable(groupCounts(ctl))
  if (hw.length) {
    console.log('\nPhần cứng đổi xuyên session cùng visitorId (≤ 24 giờ) trên nhóm đối chứng — chỉ đo')
    console.table(hw)
  }

  // Tín hiệu client theo ca của bot-matrix: biết ngay khi một tín hiệu chết (Chrome / V8 vá)
  const tools = toolTable(features, labels)
  if (tools.rows.length) {
    console.log('\nNhãn synthetic theo tool')
    console.table(tools.rows)
  }
  for (const msg of tools.warn) console.log(msg)

  // Tham khảo (không dùng làm cổng): human có tương tác thật vs nhãn synthetic — lẫn cả bot bị bắt đúng lúc log-only
  const human = features.filter((f) => f.type === 'human' && f.behavior?.interactions > 0)
  const synth = features.filter((f) => synthetic.has(key(f)))
  const freq = (rows, weigh) => {
    const n = rows.reduce((a, f) => a + weigh(f), 0)
    const c = {}
    for (const f of rows) {
      for (const id in f.signals) c[id] = (c[id] ?? 0) + weigh(f)
    }
    return { n, c }
  }
  const h = freq(human, w)
  const s = freq(synth, () => 1)
  console.log(
    `\nTham khảo — human có tương tác thật: ${human.length} bản ghi (≈ ${Math.round(h.n)} session sau hiệu chỉnh), ` +
    `synthetic: ${synth.length}`,
  )
  const ids = Object.keys({ ...h.c, ...s.c }).sort()
  console.table(ids.map((id) => ({
    id,
    human: pct(h.c[id] ?? 0, h.n),
    synthetic: pct(s.c[id] ?? 0, s.n),
    cảnh_báo: (h.c[id] ?? 0) / h.n > 0.01 ? '> 1% trên human' : '',
  })))

  const thresholds = JSON.parse(o['bx-thresholds'])
  const weights = { ...JSON.parse(o['bx-weights']), ...(!o['mvp21-enabled'] && MVP21_WEIGHTS) }
  bxReport({ features, labels, ctl, t: thresholds, W: weights })

  // Số nhãn theo source và tuần (điều kiện bắt đầu MVP3)
  const week = (iso) => {
    const d = new Date(iso)
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
    return d.toISOString().slice(0, 10)
  }
  const byWeek = {}
  for (const l of labels) {
    const k = week(l.createdAt)
    byWeek[k] ??= {}
    byWeek[k][l.source] = (byWeek[k][l.source] ?? 0) + 1
  }
  console.log('\nSố nhãn theo tuần (thứ Hai) và source')
  console.table(Object.entries(byWeek).sort().map(([k, v]) => ({ tuần: k, ...v })))

  // Tỷ lệ "Không phải bot" trên đơn bị gắn cờ: cần nhãn merchant (bên dùng có màn hình đơn / form bị gắn cờ, 06 §2)
  // — nhãn mới nhất có hiệu lực
  const merchantLabels = labels
    .filter((x) => x.source === 'merchant')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const merchant = new Map()
  for (const l of merchantLabels) merchant.set(l.siteId + '\n' + (l.orderId ?? l.sessionId), l.label)
  const notBot = [...merchant.values()].filter((x) => x === 'human').length
  const ratio = merchant.size ? `${notBot} / ${merchant.size} = ${pct(notBot, merchant.size)}` : 'chưa có nhãn merchant'
  console.log(`\n"Không phải bot" / đơn bị gắn cờ: ${ratio}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
