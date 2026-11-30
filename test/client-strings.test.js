import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

// mvp2/02 §3 + 00 §6 — bundle sau build: không còn chuỗi automation dạng chữ, vẫn phát hiện được, ≤ 10 KB gzip
const dir = new URL('../packages/bot-client/', import.meta.url)
const BANNED = ['webdriver', 'cdc_', '__playwright', 'callPhantom', '_phantom', '__nightmare', 'domAutomation', '__selenium', '__pwInitScripts']

test('build: bundle không chứa webdriver / cdc_ / __playwright…, ≤ 10 KB gzip', () => {
  execFileSync(process.execPath, ['build.js'], { cwd: dir, stdio: 'pipe' })
  for (const f of ['dist/bot-client.js', 'dist/bot-client.mjs']) {
    const src = readFileSync(new URL(f, dir))
    for (const s of BANNED) assert.ok(!src.includes(s), `${f} còn chuỗi ${s}`)
    assert.ok(gzipSync(src).length <= 10 * 1024, `${f}: ${gzipSync(src).length} B gzip`)
  }
})

test('bundle đã mã hoá vẫn phát hiện navigator.webdriver, cdc_, __playwright__binding__; khoá payload vẫn là webdriver; biến cdc_ của site không tính', async () => {
  const g = globalThis, sent = [], idle = []
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible', prerendering: false, referrer: '', body: { insertAdjacentHTML() {} } })
  const win = new EventTarget()
  Object.assign(g, {
    self: g, window: g, document: doc, location: { pathname: '/' }, sessionStorage: {}, localStorage: {},
    addEventListener: win.addEventListener.bind(win), requestIdleCallback: (f) => idle.push(f),
    __playwright__binding__: () => {}, cdc_adoQpoasnfa76pfcZLmcfl_Array: [],
    cdc_config: {}, // biến của site (trung tâm CDC, "change data capture"), không phải ChromeDriver
  })
  Object.defineProperty(g, 'navigator', { configurable: true, value: { userAgent: 'UA', webdriver: true, languages: ['vi'], sendBeacon: (_, b) => sent.push(JSON.parse(b)) } })
  console.debug = () => {}
  const { init } = await import(new URL('dist/bot-client.mjs', dir) + '?t=' + Date.now())
  init({ endpoint: '/bd/e', siteId: 'demo' })
  await Promise.all(idle.splice(0).map((f) => f()))
  const load = sent.find((b) => b.type === 'load')
  assert.equal(load.signals.webdriver, true)
  assert.ok(load.signals.globals.includes('__playwright__binding__'))
  assert.ok(load.signals.globals.includes('cdc_adoQpoasnfa76pfcZLmcfl_Array'))
  assert.ok(!load.signals.globals.includes('cdc_config'))
})
