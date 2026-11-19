import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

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
