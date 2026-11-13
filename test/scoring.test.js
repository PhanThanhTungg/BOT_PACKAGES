import test from 'node:test'
import assert from 'node:assert/strict'
import { score } from '../packages/bot-server/src/scoring.js'

const v = (ids, opts) => score({ signals: Object.fromEntries(ids.map((i) => [i, 1])) }, opts)
const DC = { weights: { 'ip.datacenter': 40 } }
const NO_CDP = { weights: { 'client.cdp': 0 } }
const PLAYWRIGHT = ['rate.single-page-sessions', 'rate.sessions-per-ip', 'client.headless-renderer']

test('bảng ví dụ của spec', () => {
  const rows = [
    [[], undefined, 0, 'human'],
    [['client.cdp'], undefined, 60, 'suspicious'],
    [['client.webdriver', 'client.headless-renderer'], undefined, 100, 'bot'],
    [['client.webdriver', 'client.automation-globals'], undefined, 100, 'bot'],
    [['client.cdp', 'behavior.click-without-pointer'], undefined, 100, 'suspicious'],
    [['client.cdp', 'behavior.no-interaction', 'behavior.no-leave'], undefined, 100, 'bot'],
    [['client.tampered-api', 'behavior.click-without-pointer'], undefined, 100, 'bot'],
    [['client.cdp', 'client.tampered-api'], undefined, 100, 'suspicious'],
    [PLAYWRIGHT, undefined, 100, 'suspicious'],
    [[...PLAYWRIGHT, 'client.cdp'], undefined, 100, 'suspicious'],
    // spec ghi "header.* vẫn một họ", nhưng header.no-* là trực tiếp, không gộp họ → họ thứ hai
    [[...PLAYWRIGHT, 'header.no-accept-language'], undefined, 100, 'bot'],
    [['ua.fake-good-bot'], undefined, 100, 'bot'],
    [['ua.http-library'], undefined, 100, 'bot'],
    [['rate.pageviews-high'], undefined, 40, 'suspicious'],
    [['honeypot.link'], undefined, 100, 'bot'],
    [['honeypot.ip-ua'], undefined, 40, 'suspicious'],
    [['client.platform-mismatch', 'header.ch-mismatch'], undefined, 50, 'suspicious'],
    [['client.worker-ua-mismatch', 'header.ch-mismatch'], undefined, 50, 'suspicious'],
    [['client.tampered-render'], undefined, 0, 'human'],
    [['ip.datacenter', 'behavior.click-without-pointer'], DC, 90, 'suspicious'],
    [['client.cdp', 'ip.datacenter'], DC, 100, 'suspicious'],
    // C2 không đạt: ba dòng Puppeteer + stealth
    [['client.cdp', 'behavior.click-without-pointer'], NO_CDP, 50, 'suspicious'],
    [['client.cdp'], NO_CDP, 0, 'human'],
    [['client.cdp', 'behavior.no-interaction', 'behavior.no-leave'], NO_CDP, 80, 'bot'],
  ]
  for (const [ids, opts, sc, type] of rows) {
    const r = v(ids, opts)
    assert.deepEqual([r.score, r.type], [sc, type], ids.join(' + '))
  }
  const g = score({ signals: {}, verifiedBot: 'googlebot' })
  assert.deepEqual([g.type, g.rank], ['good-bot', 4])
  assert.equal(score({ signals: { 'ua.http-library': 1 }, verifiedBot: 'googlebot' }).type, 'good-bot')
})

test('họ: chỉ tính tín hiệu nặng nhất', () => {
  const ua = v(['client.ua-mismatch', 'header.ch-mismatch'])
  assert.equal(ua.score, 60)
  assert.deepEqual(ua.reasons.sort(), ['client.ua-mismatch', 'header.ch-mismatch'])
  const t = v(['client.tampered-api', 'client.worker-mismatch'])
  assert.deepEqual([t.score, t.type], [60, 'suspicious'])
  assert.equal(v(['client.tampered-api', 'client.worker-mismatch', 'behavior.no-interaction']).type, 'bot')
  const pv = v(['rate.pageviews-high', 'rate.pageviews-very-high'])
  assert.deepEqual([pv.score, pv.type], [80, 'bot'])
  assert.equal(score({ signals: { 'client.cdp': 5 } }).score, 60)
})

test('nhóm: môi trường không mở khoá bot', () => {
  assert.equal(v(['client.headless-renderer', 'client.zero-window', 'header.no-accept-language']).type, 'suspicious')
  assert.equal(v(['client.headless-renderer', 'behavior.click-without-pointer']).type, 'suspicious')
  assert.equal(v(['client.headless-renderer', 'behavior.click-without-pointer', 'header.no-sec-fetch']).type, 'bot')
  const u = v(['behavior.untrusted-events'])
  assert.deepEqual([u.type, u.rank], ['bot', 3])
  const env = v(['client.cdp', 'client.headless-renderer'])
  assert.deepEqual([env.score, env.type, env.rank], [100, 'suspicious', 1])
})

test('ghi đè weights / thresholds', () => {
  const one = { thresholds: { directFamilies: 1 } }
  assert.equal(v(['client.headless-renderer', 'behavior.click-without-pointer'], one).type, 'bot')
  assert.equal(v(['client.cdp'], one).type, 'suspicious')
  const cdp0 = v(['client.cdp'], NO_CDP)
  assert.deepEqual([cdp0.score, cdp0.type, cdp0.rank, cdp0.reasons], [0, 'human', 0, ['client.cdp']])
  assert.equal(v(['client.tampered-api', 'behavior.no-interaction'], { weights: { 'behavior.no-interaction': 0 } }).type, 'suspicious')
  const u0 = v(['behavior.untrusted-events', 'client.headless-renderer'], { weights: { 'behavior.untrusted-events': 0 } })
  assert.deepEqual([u0.score, u0.type], [40, 'suspicious'])
  assert.deepEqual([v(['ip.datacenter']).score, v(['ip.datacenter']).type], [0, 'human'])
})

test('declared-bot', () => {
  const k = v(['ua.known-bot'])
  assert.deepEqual([k.type, k.rank], ['declared-bot', 2])
  assert.equal(v(['ua.ai-crawler']).type, 'declared-bot')
  assert.equal(v(['verify.unknown']).type, 'declared-bot')
  assert.equal(v(['ua.known-bot', 'honeypot.link']).type, 'bot')
})
