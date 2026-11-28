import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { controlGroup, controlTable, groupCounts } from '../examples/express-demo/weekly-stats.js'

// mvp2/06 §4 — script số liệu hằng tuần của express-demo: hiệu chỉnh lấy mẫu, cột synthetic, nhãn theo tuần, merchant mới nhất
test('weekly-stats: tần suất tín hiệu có hiệu chỉnh sampleRate', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bd-weekly-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const now = Date.now()
  const f = (sessionId, type, signals, sampleRate, interactions = 1) => ({ siteId: 'demo', sessionId, createdAt: now, type, signals, sampleRate, behavior: { interactions }, ua: { browser: 'chrome', os: 'windows', inApp: false } })
  writeFileSync(join(dir, 'features.jsonl'), [
    f('h1', 'human', { 'client.tz-mismatch': 1 }, 0.1), // đại diện 10 session
    f('h2', 'human', {}, 1),
    f('h3', 'human', { 'ip.tor': 1 }, 1, 0), // không tương tác → không tính vào cột human
    f('s1', 'bot', { 'client.webdriver': 1 }, 1),
  ].map((x) => JSON.stringify(x)).join('\n'))
  const at = new Date(now).toISOString()
  writeFileSync(join(dir, 'labels.jsonl'), [
    { siteId: 'demo', sessionId: 's1', label: 'bot', source: 'synthetic', createdAt: at },
    { siteId: 'demo', sessionId: 'h2', orderId: 'o1', label: 'human', source: 'merchant', createdAt: '2026-01-01T00:00:00Z' },
    { siteId: 'demo', sessionId: 'h2', orderId: 'o1', label: 'bot', source: 'merchant', createdAt: '2026-01-02T00:00:00Z' },
  ].map((x) => JSON.stringify(x)).join('\n'))
  const out = execFileSync(process.execPath, ['examples/express-demo/weekly-stats.js', '--dir', dir], { encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '0' } }) // terminal thật → test runner bật màu cho process con, console.table chèn mã ANSI
  assert.match(out, /'client\.tz-mismatch'\s*│\s*'90\.9%'\s*│\s*'0\.0%'\s*│\s*'> 1% trên human'/)
  assert.match(out, /'client\.webdriver'\s*│\s*'0\.0%'\s*│\s*'100\.0%'/)
  assert.doesNotMatch(out, /ip\.tor/)
  assert.match(out, /"Không phải bot" \/ đơn bị gắn cờ: 0 \/ 1 = 0\.0%/) // nhãn mới nhất có hiệu lực
})

// mvp2.1/01 §3 — nhóm đối chứng, bảng theo nhóm
let n = 0
const rec = ({ browser = 'chrome', signals = {}, type = 'human', sampleRate = 1, login = true } = {}) => ({
  siteId: 'demo', sessionId: `s${n++}`, type, sampleRate, ua: { browser, os: 'windows', inApp: false }, asn: 45899, asnKind: 'other', privateRelay: false,
  behavior: { interactions: 3 }, signals: { ...(login && { 'demo.login-ok': 1 }), ...signals },
})
const many = (k, o, sig, hit) => Array.from({ length: k }, (_, i) => rec({ ...o, signals: i < hit ? { [sig]: 1 } : {} }))
const table = (rows, prev = [], labels = []) => controlTable(groupCounts(controlGroup(rows, labels)), groupCounts(controlGroup(prev, labels)))
const row = (t, nhóm, giá_trị, id) => t.find((r) => r.nhóm === nhóm && r.giá_trị === giá_trị && r.id === id)

test('tín hiệu 3% trên nhóm Brave (500), 0,2% toàn site → cảnh báo nhóm Brave; demo.login-ok không tự cảnh báo', () => {
  const rows = [...many(500, { browser: 'brave' }, 'x.rule', 15), ...many(7000, {}, 'x.rule', 0)]
  const t = table(rows)
  assert.match(row(t, 'ua.browser', 'brave', 'x.rule').cảnh_báo, /> 1%/)
  assert.equal(row(t, 'ua.os', 'windows', 'x.rule').cảnh_báo, '') // 15 / 7500 = 0,2%
  assert.ok(!t.some((r) => r.id === 'demo.login-ok'))
})

test('1,5% trên nhóm 200 (3 session) → không cảnh báo; nhóm 150 → không in', () => {
  assert.equal(row(table(many(200, {}, 'x.rule', 3)), 'ua.browser', 'chrome', 'x.rule').cảnh_báo, '')
  assert.equal(table(many(150, {}, 'x.rule', 10)).length, 0)
})

test('4% trên human vô danh (không đối chứng), 0% trên đối chứng → không cảnh báo', () => {
  const anon = Array.from({ length: 500 }, (_, i) => rec({ login: false, signals: i < 20 ? { 'x.rule': 1 } : {} }))
  const t = table([...anon, ...many(300, {}, 'x.rule', 0)])
  assert.ok(!t.some((r) => r.id === 'x.rule'))
})

test('đối chứng: mọi type (suspicious vẫn tính); loại nhãn synthetic / honeypot.link / form.honeypot; nhãn human không cần tín hiệu', () => {
  const sus = rec({ type: 'suspicious', signals: { 'x.rule': 1 } })
  const synth = rec(), trap = rec({ signals: { 'honeypot.link': 1 } }), form = rec({ signals: { 'form.honeypot': 1 } })
  const merchant = rec({ login: false }), idle = { ...rec(), behavior: { interactions: 0 } }
  const labels = [{ siteId: 'demo', sessionId: synth.sessionId, label: 'bot', source: 'synthetic' }, { siteId: 'demo', sessionId: merchant.sessionId, label: 'human', source: 'merchant' }]
  assert.deepEqual(controlGroup([sus, synth, trap, form, merchant, idle], labels).map((f) => f.sessionId), [sus.sessionId, merchant.sessionId])
})

test('nhóm 150 bản ghi sampleRate 1 + 100 bản ghi sampleRate 0.1 → 250 ≥ 200 → in (không tính thành 1.150)', () => {
  const rows = [...many(150, {}, 'x.rule', 1), ...Array.from({ length: 100 }, () => rec({ login: false, sampleRate: 0.1 }))]
  const labels = rows.slice(150).map((f) => ({ siteId: 'demo', sessionId: f.sessionId, label: 'human', source: 'merchant' }))
  assert.equal(row(table(rows, [], labels), 'ua.browser', 'chrome', 'x.rule').session, 250)
})

test('tăng > 2 lần so với tuần trước (tuần này ≥ 5) → cảnh báo; < 5 session → không', () => {
  const prev = many(1000, {}, 'x.rule', 3) // 0,3%
  assert.match(row(table(many(1000, {}, 'x.rule', 8), prev), 'ua.browser', 'chrome', 'x.rule').cảnh_báo, /×2/) // 0,8%
  assert.equal(row(table(many(1000, {}, 'x.rule', 4), prev), 'ua.browser', 'chrome', 'x.rule').cảnh_báo, '')
})

test('nhóm asn: chỉ 20 ASN nhiều session nhất', () => {
  const rows = Array.from({ length: 25 }, (_, a) => Array.from({ length: 10 + a }, () => ({ ...rec(), asn: a }))).flat()
  const asns = [...groupCounts(rows).values()].filter((e) => e.group === 'asn').map((e) => Number(e.value))
  assert.deepEqual(asns.sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i + 5))
})

// mvp3/06 §1 — công cụ đo cổng bật (T3.7)
import { BX_WEIGHTS, MVP21_WEIGHTS, bxGate1, bxGate2, bxGate4 } from '../examples/express-demo/weekly-stats.js'
const TYPING = { mN: 3, kN: 15, kIntN: 14, kIntStd: 0.5, kHoldN: 15, kHoldStd: 0.2 }
const HUMAN_TYPING = { mN: 40, kN: 15, kIntN: 14, kIntStd: 60, kHoldN: 15, kHoldStd: 25 }
const SCROLL = { sN: 25, sUniform: 1 }
const fx = (sessionId, bx, signals = {}) => ({ siteId: 'demo', sessionId, ua: { browser: 'chrome', os: 'windows', inApp: false }, behavior: { interactions: 3 }, signals: { 'demo.login-ok': 1, ...signals }, bx })
const ih = (sessionId, visitorId) => ({ siteId: 'demo', sessionId, label: 'human', source: 'internal-human', ...(visitorId && { visitorId }) })

test('bxGate1: không nhóm nào ≥ 200 → null (điều 1 không đủ mẫu); đủ nhóm → tỷ lệ chấm lại theo ngưỡng đang cân nhắc', () => {
  assert.equal(bxGate1([fx('a', [TYPING])], {}), null)
  const rows = Array.from({ length: 300 }, (_, i) => fx('c' + i, [i < 6 ? TYPING : HUMAN_TYPING]))
  const r = bxGate1(rows, {}).find((x) => x.id === 'behavior.robotic-typing' && x.nhóm === 'ua.browser')
  assert.deepEqual([r.session, r.dính, r.đạt], [300, 6, false]) // 2% và ≥ 5 session
  const loose = bxGate1(rows, { typingIntStd: 0.1, typingHoldStd: 0.1 }).find((x) => x.id === 'behavior.robotic-typing' && x.nhóm === 'ua.browser')
  assert.deepEqual([loose.dính, loose.đạt], [0, true])
})

test('bxGate2: chỉ nhãn có visitorId; đếm session xét được, số máy, máy nhiều nhất, cận trên 3 / n', () => {
  const features = [], labels = []
  for (let i = 0; i < 660; i++) { features.push(fx('q' + i, [HUMAN_TYPING])); labels.push(ih('q' + i, 'm' + (i % 11))) }
  features.push(fx('nov', [TYPING])); labels.push(ih('nov')) // nhãn cũ không visitorId → không tính
  features.push(fx('noev', [{ mN: 3, kN: 4, kIntN: 3, kIntStd: 1, kHoldN: 4, kHoldStd: 1 }])); labels.push(ih('noev', 'm0')) // không xét được
  const r = bxGate2(features, labels, {}).find((x) => x.id === 'behavior.robotic-typing')
  assert.deepEqual([r.session, r.máy, r.dính, r.cận_trên_3_n, r.đạt], [660, 11, 0, '0.5%', true])
  // Một máy chiếm > 20% → không đạt
  for (let i = 0; i < 200; i++) { features.push(fx('x' + i, [HUMAN_TYPING])); labels.push(ih('x' + i, 'm0')) }
  assert.equal(bxGate2(features, labels, {}).find((x) => x.id === 'behavior.robotic-typing').đạt, false)
})

test('bxGate4: chấm chung cả bộ — typing 60 + scroll 40 → bot dù từng tín hiệu riêng chỉ suspicious; MVP2.1 tính ở 50', () => {
  const W = { ...BX_WEIGHTS, ...MVP21_WEIGHTS }
  const groups = {
    'đối chứng': [fx('both', [TYPING, SCROLL], { 'behavior.robotic-typing': 1 }), fx('one', [TYPING]), fx('tele', [TYPING], { 'behavior.click-teleport': 1 }), fx('none', [HUMAN_TYPING])],
    'internal-human': [fx('ten', Array(10).fill(HUMAN_TYPING))],
  }
  const r = bxGate4(groups, W, {})
  assert.deepEqual(r.bot.map((x) => [x.nhóm, x.sessionId, x.mới]), [['đối chứng', 'both', 'behavior.robotic-typing behavior.uniform-scroll'], ['đối chứng', 'tele', 'behavior.robotic-typing']])
  assert.equal(r.full, 1)
  // Không định bật uniform-scroll → 'both' chỉ còn typing 60 → suspicious
  assert.deepEqual(bxGate4(groups, { ...W, 'behavior.uniform-scroll': 0 }, {}).bot.map((x) => x.sessionId), ['tele'])
})
