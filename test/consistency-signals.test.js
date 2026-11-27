import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setImmediate as tick } from 'node:timers/promises'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'
import { hwChanged, loadSignals } from '../packages/bot-server/src/client-signals.js'
import { score } from '../packages/bot-server/src/scoring.js'
import { featuresJob } from '../examples/express-demo/features.js'
import { toolTable } from '../examples/express-demo/weekly-stats.js'

// mvp2.1/02 — Test case
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Mobile Safari/537.36'
const ANDROID_DESKTOP = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36'
const IPAD_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36'
const KAIOS = 'Mozilla/5.0 (Mobile; LYF/F300B/LYF-F300B-001-01-15-130718-i; Android; rv:48.0) Gecko/48.0 Firefox/48.0 KAIOS/2.5'
// 00 §3: TABLE để 0 tới bản minor của T21.9 — test chạy với trọng số thật qua weights
const REAL = { weights: { 'client.touch-mismatch': 50, 'client.state-changed': 50 } }
const touch = (ua, mtp) => loadSignals({ mtp }, { 'user-agent': ua }).includes('client.touch-mismatch')

test('touch-mismatch: chỉ UA mobile (iPhone / iPad / Android Mobile, trừ KaiOS) với mtp = 0', () => {
  assert.equal(touch(IPHONE, 5), false) // Safari iPhone thật
  assert.equal(touch(ANDROID, 5), false)
  assert.equal(touch(ANDROID_DESKTOP, 0), false) // "trang cho máy tính"
  assert.equal(touch(IPAD_DESKTOP, 5), false)
  assert.equal(touch(WIN, 10), false) // laptop cảm ứng
  assert.equal(touch(KAIOS, 0), false)
  assert.equal(touch(ANDROID.replace(' Mobile', ''), 0), false) // tablet / TV
  assert.equal(touch(IPHONE, undefined), false) // client cũ không gửi mtp
  assert.equal(touch(IPHONE, 0), true) // stealth setUserAgent iPhone trên Linux
  assert.equal(touch(ANDROID, 0), true) // điện thoại gập phím bấm Android: dính, tối đa suspicious
})

test('extension đổi UA sang iPhone: platform-mismatch + touch-mismatch → họ ua 50, suspicious', () => {
  const ids = loadSignals({ mtp: 0, platform: 'Win32' }, { 'user-agent': IPHONE })
  assert.deepEqual(ids.sort(), ['client.platform-mismatch', 'client.touch-mismatch'])
  const v = score({ signals: Object.fromEntries(ids.map((id) => [id, 1])) }, REAL)
  assert.deepEqual([v.score, v.type], [50, 'suspicious'])
  assert.equal(score({ signals: { 'client.touch-mismatch': 1, 'client.ua-mismatch': 1 } }, REAL).score, 60)
})

test('hwChanged: chỉ hc / dm / mtp, bỏ khi thiếu; Brave không so hc, vẫn so dm / mtp', () => {
  assert.equal(hwChanged({ hc: 8 }, { hc: 4 }), true)
  assert.equal(hwChanged({ hc: 8 }, {}), false)
  assert.equal(hwChanged({ hc: 8, renderer: 1, iw: 1, sw: 1 }, { hc: 8, renderer: 2, iw: 2, sw: 2 }), false)
  assert.equal(hwChanged({ hc: 4, dm: 8, brave: true }, { hc: 8, dm: 8, brave: true }), false)
  assert.equal(hwChanged({ hc: 4, dm: 8, brave: true }, { hc: 4, dm: 4, brave: true }), true) // 02 §2: chỉ bỏ hc
  assert.equal(hwChanged({ mtp: 0, brave: true }, { mtp: 5, brave: true }), true)
  assert.equal(hwChanged({ hc: 4 }, { hc: 8 }), true) // Brave qua HTTP: không có client.brave
  // 02 §2: Brave xét theo beacon đầu (session.client). Bot thêm brand "Brave" vào sec-ch-ua ở beacon sau không né được so hc
  assert.equal(hwChanged({ hc: 4 }, { hc: 8, brave: true }), true)
})

test('state-changed + tampered-api: họ tamper chỉ tính 60; + touch-mismatch → bot', () => {
  assert.equal(score({ signals: { 'client.state-changed': 1, 'client.tampered-api': 1 } }, REAL).score, 60)
  assert.equal(score({ signals: { 'client.state-changed': 1, 'client.touch-mismatch': 1 } }, REAL).type, 'bot')
  // Mặc định khi phát hành (trước T21.9): tín hiệu có trong reasons nhưng không đổi điểm
  const v = score({ signals: { 'client.state-changed': 1, 'client.touch-mismatch': 1 } })
  assert.deepEqual([v.score, v.type, v.reasons.length], [0, 'human', 2])
})

const HDR = { 'user-agent': WIN, 'accept-language': 'vi', 'accept-encoding': 'gzip', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'empty', 'sec-ch-ua': '"Chromium";v="154"', 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"' }
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }

async function session(loads, headers = HDR) {
  const store = memoryStore()
  const bot = createBotServer({ store, lists: false, resolveSite: async () => ({ origins: [] }) })
  const sid = randomUUID(), vid = randomUUID()
  for (const signals of loads) {
    await bot.collect({ body: JSON.stringify({ v: '1.0.0', siteId: 'demo', type: 'load', visitorId: vid, sessionId: sid, pageviewId: randomUUID(), signals }), headers, ip: '203.0.113.7' })
    await flush()
  }
  return Object.keys((await store.getSession('demo', sid)).signals)
}

test('state-changed qua collect(): hc 8 → 4 dính; hc mất / renderer đổi / Brave HTTPS đổi hc thì không', async () => {
  assert.ok((await session([{ hc: 8 }, { hc: 4 }])).includes('client.state-changed'))
  assert.ok(!(await session([{ hc: 8 }, {}])).includes('client.state-changed'))
  assert.ok(!(await session([{ hc: 8, renderer: 'A' }, { hc: 8, renderer: 'B' }])).includes('client.state-changed'))
  const brave = { ...HDR, 'sec-ch-ua': '"Brave";v="154", "Chromium";v="154"' }
  assert.ok(!(await session([{ hc: 4 }, { hc: 8 }], brave)).includes('client.state-changed'))
  assert.ok((await session([{ mtp: 0 }, { mtp: 5 }], brave)).includes('client.state-changed'))
})

test('featuresJob: visitorHwChanged theo visitorId trong 24 giờ, Brave chỉ hc đổi thì không', async () => {
  const run = async (a, b, gap) => {
    const rows = [], vid = randomUUID(), t0 = Date.parse('2026-11-01')
    const list = [{ client: a, firstSeen: t0 }, { client: b, firstSeen: t0 + gap }].map((s, i) => ({ ...s, siteId: 'demo', sessionId: 's' + i, visitorId: vid, lastSeen: s.firstSeen, type: 'bot', signals: {} }))
    const job = featuresJob({ sessions: { idle: async () => list, markLogged: async () => {} }, write: async (r) => { rows.push(r) } })
    await job(t0 + gap + 1)
    assert.ok(!('visitorId' in rows[1]))
    return rows[1].visitorHwChanged === true
  }
  assert.equal(await run({ hc: 8 }, { hc: 4 }, 2 * 3600e3), true)
  assert.equal(await run({ hc: 8 }, { hc: 4 }, 30 * 3600e3), false)
  assert.equal(await run({ hc: 8, brave: true }, { hc: 4, brave: true }, 2 * 3600e3), false)
  assert.equal(await run({ dm: 8, brave: true }, { dm: 4, brave: true }, 2 * 3600e3), true)
})

test('weekly-stats: client.cdp trên puppeteer-default 40% → cảnh báo; playwright-default 100% → không', () => {
  const features = [], labels = []
  const add = (tool, cdp) => {
    const sessionId = randomUUID()
    features.push({ siteId: 'demo', sessionId, signals: cdp ? { 'client.cdp': 1 } : {} })
    labels.push({ siteId: 'demo', sessionId, source: 'synthetic', label: 'bot', tool })
  }
  for (let i = 0; i < 10; i++) { add('puppeteer-default', i < 4); add('playwright-default', true) }
  const { rows, warn } = toolTable(features, labels)
  assert.equal(rows.find((r) => r.id === 'client.cdp')['puppeteer-default'], '40.0%')
  assert.equal(warn.length, 1)
  assert.match(warn[0], /puppeteer-default/)
})
