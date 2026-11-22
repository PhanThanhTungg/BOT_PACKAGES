import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setImmediate as tick } from 'node:timers/promises'
import { createBotServer, memoryStore, toFeatures } from '@phanthanhtungg/bot-server'
import { headerSig } from '../packages/bot-server/src/features.js'

// mvp2/06 §3 — headerSig + toFeatures
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const flush = async () => { for (let i = 0; i < 20; i++) await tick() }

// Beacon Chrome thật (sendBeacon) đi qua load balancer: LB chèn x-forwarded-*, via, cf-*, x-amzn-*
const RAW = [
  'Host', 'shop.vn', 'Connection', 'keep-alive', 'Content-Length', '120',
  'sec-ch-ua-platform', '"Windows"', 'User-Agent', UA, 'sec-ch-ua', '"Chromium";v="124"', 'Content-Type', 'text/plain;charset=UTF-8',
  'sec-ch-ua-mobile', '?0', 'Accept', '*/*', 'Origin', 'https://shop.vn', 'Sec-Fetch-Site', 'same-origin', 'Sec-Fetch-Mode', 'no-cors',
  'Sec-Fetch-Dest', 'empty', 'Referer', 'https://shop.vn/', 'Accept-Encoding', 'gzip, deflate, br, zstd', 'Accept-Language', 'vi-VN,vi;q=0.9',
  'Priority', 'u=4, i', 'X-Forwarded-For', '1.2.3.4', 'X-Forwarded-Proto', 'https', 'Via', '1.1 google', 'CF-Ray', 'abc', 'X-Amzn-Trace-Id', 'Root=1',
]

test('headerSig: chữ thường, giữ thứ tự, bỏ header hạ tầng', () => {
  const sig = headerSig(RAW)
  assert.equal(sig, 'host,connection,content-length,sec-ch-ua-platform,user-agent,sec-ch-ua,content-type,sec-ch-ua-mobile,accept,origin,sec-fetch-site,sec-fetch-mode,sec-fetch-dest,referer,accept-encoding,accept-language,priority')
  assert.doesNotMatch(sig, /forwarded|via|cf-|amzn/)
})

test('collect: headerSig + giá trị client + v lấy từ beacon load đầu tiên; toFeatures không lộ IP / visitorId / path', async () => {
  const store = memoryStore()
  const bot = createBotServer({ store, lists: false, resolveSite: async () => ({ origins: ['https://shop.vn'] }) })
  const sid = randomUUID(), vid = randomUUID()
  const headers = Object.fromEntries(Array.from({ length: RAW.length / 2 }, (_, i) => [RAW[2 * i].toLowerCase(), RAW[2 * i + 1]]))
  const send = (type, signals, raw = RAW) => bot.collect({
    body: JSON.stringify({ v: '0.1.0', siteId: 'demo', type, visitorId: vid, sessionId: sid, pageviewId: randomUUID(), path: '/secret-path', referrerHost: 'ref.example', signals }),
    headers, rawHeaders: raw, ip: '203.0.113.9',
  })
  await send('load', { webdriver: false, ow: 1280, oh: 800, iw: 1280, ih: 700, langs: ['vi', 'en'], hc: 8, tz: 'Asia/Ho_Chi_Minh', tzo: -420, renderer: 'ANGLE (free text)', ua: UA, worker: { hc: 8 } })
  await flush()
  await send('load', { tzo: 0 }, ['Host', 'x', 'User-Agent', UA]) // beacon load sau không ghi đè
  await send('leave', { trusted: { click: 2 }, untrusted: {}, visibleMs: 4000 })
  await flush()

  const s = await store.getSession('demo', sid)
  assert.equal(s.headerSig, headerSig(RAW))
  assert.equal(s.tz, 'Asia/Ho_Chi_Minh')
  assert.deepEqual(s.client, { ow: 1280, oh: 800, iw: 1280, ih: 700, hc: 8, tzo: -420, webdriver: false, langs: 2, worker: true })

  const f = toFeatures(s)
  assert.equal(f.siteId, 'demo')
  assert.equal(f.sessionId, sid)
  assert.equal(f.scriptVersion, '0.1.0')
  assert.deepEqual(f.ua, { browser: 'chrome', major: 124, os: 'windows', mobile: false, inApp: false })
  assert.equal(f.behavior.pageviews, 2)
  assert.equal(f.behavior.interactions, 2)
  assert.equal(f.behavior.visibleMs, 4000)
  assert.equal(f.headerBits, 2 ** 17 - 1)
  assert.equal(f.type, s.type)
  const json = JSON.stringify(f)
  for (const pii of ['203.0.113.9', vid, '/secret-path', 'ref.example', 'free text']) assert.ok(!json.includes(pii), pii)
  assert.ok(!('ip' in f) && !('visitorId' in f) && !('path' in f) && !('referrer' in f))
  assert.equal(bot.toFeatures, toFeatures)
})

test('toFeatures: hàm thuần — cùng session → cùng kết quả, không đổi session', () => {
  const s = { siteId: 'a', sessionId: 'b', ip: '1.1.1.1', visitorId: 'v', ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1', asn: 16509, country: 'US', signals: { 'ip.datacenter': 1 }, counters: { interactions: 1 }, client: { tzo: 0 }, pageviews: 1, leaves: 0, firstSeen: 1, score: 40, type: 'suspicious' }
  const copy = structuredClone(s)
  const a = toFeatures(s)
  assert.deepEqual(toFeatures(s), a)
  assert.deepEqual(s, copy)
  assert.deepEqual(a.ua, { browser: 'safari', major: 17, os: 'ios', mobile: true, inApp: false })
  assert.equal(a.asnKind, 'hosting')
  a.signals.x = 1
  assert.deepEqual(s, copy)
})
