// mvp2/06 §4, 08 §3 — số liệu nội bộ hằng tuần từ data/features.jsonl + data/labels.jsonl của express-demo. In bảng, không dashboard.
//   node weekly-stats.js [--days 7] [--dir data]
// Site dùng DB: cùng các phép tính bằng aggregate trên collection features / labels.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const { values: o } = parseArgs({ options: { days: { type: 'string', default: '7' }, dir: { type: 'string', default: new URL('data', import.meta.url).pathname } } })
const since = Date.now() - Number(o.days) * 864e5
const read = (f) => { try { return readFileSync(join(o.dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) } catch { return [] } }

const features = read('features.jsonl').filter((f) => f.createdAt >= since)
const labels = read('labels.jsonl')
const synthetic = new Set(labels.filter((l) => l.source === 'synthetic').map((l) => l.siteId + '\n' + l.sessionId))
const w = (f) => 1 / (f.sampleRate || 1) // hiệu chỉnh lấy mẫu (human 10%)
const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) + '%' : '—')

// Tần suất từng tín hiệu: human có tương tác thật vs nhãn synthetic. > 1% trên human → giảm trọng số / sửa luật trước khi bật (08 §3)
const human = features.filter((f) => f.type === 'human' && f.behavior?.interactions > 0)
const synth = features.filter((f) => synthetic.has(f.siteId + '\n' + f.sessionId))
const freq = (rows, weigh) => {
  const n = rows.reduce((a, f) => a + weigh(f), 0), c = {}
  for (const f of rows) for (const id in f.signals) c[id] = (c[id] ?? 0) + weigh(f)
  return { n, c }
}
const h = freq(human, w), s = freq(synth, () => 1)
console.log(`\nTần suất tín hiệu (${o.days} ngày) — human có tương tác thật: ${human.length} bản ghi (≈ ${Math.round(h.n)} session sau hiệu chỉnh), synthetic: ${synth.length}`)
console.table(Object.keys({ ...h.c, ...s.c }).sort().map((id) => ({ id, human: pct(h.c[id] ?? 0, h.n), synthetic: pct(s.c[id] ?? 0, s.n), cảnh_báo: (h.c[id] ?? 0) / h.n > 0.01 ? '> 1% trên human' : '' })))

// Tỷ lệ human theo họ trình duyệt / hệ điều hành / in-app: phát hiện nhóm người dùng bị đối xử sai
for (const [name, key] of [['trình duyệt', (f) => f.ua?.browser], ['hệ điều hành', (f) => f.ua?.os], ['in-app browser', (f) => (f.ua?.inApp ? 'in-app' : 'không')]]) {
  const g = {}
  for (const f of features) { const k = key(f) ?? '?'; g[k] ??= { all: 0, human: 0 }; g[k].all += w(f); if (f.type === 'human') g[k].human += w(f) }
  console.log(`\nTỷ lệ human theo ${name}`)
  console.table(Object.entries(g).map(([k, v]) => ({ [name]: k, session: Math.round(v.all), human: pct(v.human, v.all) })))
}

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
