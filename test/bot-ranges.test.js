import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Resolver } from 'node:dns/promises'
import { setImmediate as tick } from 'node:timers/promises'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'
import { ipReputation } from '../packages/bot-server/src/signals/ip-reputation.js'
import { serverSignals } from '../packages/bot-server/src/signals/server.js'

const GPTBOT = 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot'
const GOOGLEBOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
const json = (...p) => JSON.stringify({ creationTime: '2026-11-14T00:00:00', prefixes: p.map((x) => (x.includes(':') ? { ipv6Prefix: x } : { ipv4Prefix: x })) })
const BODIES = {
  'https://openai.com/gptbot.json': json('132.196.86.0/24', '2a0b:4140::/32', 'bad/99', '1.2.3.4/40'),
  'https://developers.google.com/static/search/apis/ipranges/googlebot.json': json('66.249.64.0/27'),
  'https://developers.google.com/static/search/apis/ipranges/special-crawlers.json': json('66.249.90.0/27'),
}
const quiet = () => {}

// fetch giả: URL có trong BODIES → JSON, URL khác → 404. DNS giả: đếm lượt reverse, không trả PTR.
function fakeNet(t, { offline = false } = {}) {
  const f = mock.method(globalThis, 'fetch', async (url) => {
    if (offline) throw new Error('offline')
    return BODIES[url] ? new Response(BODIES[url]) : new Response('nope', { status: 404 })
  })
  const dns = { reverse: 0 }
  const r = mock.method(Resolver.prototype, 'reverse', async () => { dns.reverse++; throw Object.assign(new Error('no ptr'), { code: 'ENOTFOUND' }) })
  t.after(() => { f.mock.restore(); r.mock.restore() })
  return { fetch: f, dns }
}
const verifier = async (o) => {
  const rep = ipReputation({ report: quiet, ...o })
  await rep.ready
  return serverSignals({ ranges: rep.ranges })
}

test('GPTBot từ dải OpenAI → verified, không DNS; từ VPS → ua.fake-good-bot (01 §5)', async (t) => {
  const net = fakeNet(t)
  const check = await verifier({})
  assert.deepEqual(await check({ ip: '132.196.86.7', ua: GPTBOT }), { ids: [], verifiedBot: 'gptbot' })
  assert.deepEqual(await check({ ip: '2a0b:4140:1::1', ua: GPTBOT }), { ids: [], verifiedBot: 'gptbot' })
  assert.deepEqual(await check({ ip: '3.0.0.1', ua: GPTBOT }), { ids: ['ua.fake-good-bot'] })
  assert.equal(net.dns.reverse, 0)
})

test('Googlebot trong dải Google → verified không DNS; ngoài dải → vẫn thử DNS', async (t) => {
  const net = fakeNet(t)
  const check = await verifier({})
  assert.deepEqual(await check({ ip: '66.249.64.5', ua: GOOGLEBOT }), { ids: [], verifiedBot: 'googlebot' })
  assert.deepEqual(await check({ ip: '66.249.90.1', ua: GOOGLEBOT }), { ids: [], verifiedBot: 'googlebot' }) // special-crawlers.json
  assert.equal(net.dns.reverse, 0)
  assert.deepEqual(await check({ ip: '3.0.0.1', ua: GOOGLEBOT }), { ids: ['ua.fake-good-bot'] })
  assert.equal(net.dns.reverse, 1)
})

test('mất mạng, không cacheDir → như MVP1: GPTBot ua.ai-crawler + verify.unknown, Googlebot qua DNS; không lỗi', async (t) => {
  const net = fakeNet(t, { offline: true })
  const errors = []
  const check = await verifier({ report: (e) => errors.push(e.message) })
  assert.deepEqual(await check({ ip: '132.196.86.7', ua: GPTBOT }), { ids: ['ua.ai-crawler', 'verify.unknown'] })
  await check({ ip: '66.249.64.5', ua: GOOGLEBOT })
  assert.equal(net.dns.reverse, 1)
  assert.ok(errors.some((m) => /bot-ranges-gptbot.*chưa có/.test(m)))
})

test('tải được → lưu cacheDir; lần sau mất mạng → dùng bản cache; lists: false → không gọi mạng', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'ranges-'))
  const net = fakeNet(t)
  await verifier({ cacheDir: dir })
  assert.equal(await readFile(join(dir, 'bot-ranges-gptbot.txt'), 'utf8'), '132.196.86.0/24\n2a0b:4140::/32\nbad/99\n1.2.3.4/40\n')

  net.fetch.mock.mockImplementation(async () => { throw new Error('offline') })
  const cached = await verifier({ cacheDir: dir })
  assert.deepEqual(await cached({ ip: '132.196.86.7', ua: GPTBOT }), { ids: [], verifiedBot: 'gptbot' })

  const calls = net.fetch.mock.callCount()
  const off = await verifier({ cacheDir: dir, lists: false })
  assert.equal(net.fetch.mock.callCount(), calls)
  assert.deepEqual(await off({ ip: '132.196.86.7', ua: GPTBOT }), { ids: [], verifiedBot: 'gptbot' })
  assert.deepEqual(await off({ ip: '3.0.0.1', ua: GPTBOT }), { ids: ['ua.fake-good-bot'] })
})

test('lists.botRanges đổi URL (mirror nội bộ)', async (t) => {
  const net = fakeNet(t)
  BODIES['https://mirror.local/gpt.json'] = json('10.9.0.0/16')
  t.after(() => delete BODIES['https://mirror.local/gpt.json'])
  const check = await verifier({ lists: { botRanges: { gptbot: 'https://mirror.local/gpt.json' } } })
  assert.ok(net.fetch.mock.calls.some((c) => c.arguments[0] === 'https://mirror.local/gpt.json'))
  assert.deepEqual(await check({ ip: '10.9.1.1', ua: GPTBOT }), { ids: [], verifiedBot: 'gptbot' })
  assert.deepEqual(await check({ ip: '132.196.86.7', ua: GPTBOT }), { ids: ['ua.fake-good-bot'] })
})

test('beacon: GPTBot trong dải → good-bot; GPTBot từ VPS → bot', async (t) => {
  fakeNet(t)
  const store = memoryStore()
  const bot = createBotServer({ store, resolveSite: async () => ({ origins: [] }), lists: { tor: 'https://example.invalid/tor' } })
  await bot.ready
  const send = async (sid, ip) => {
    const body = JSON.stringify({ v: '1.0.0', siteId: 'demo', type: 'load', visitorId: sid, sessionId: sid, pageviewId: sid })
    await bot.collect({ body, headers: { 'user-agent': GPTBOT }, ip })
    for (let i = 0; i < 20; i++) await tick()
    return store.getSession('demo', sid)
  }
  const good = await send('11111111-1111-4111-8111-111111111111', '132.196.86.7')
  assert.deepEqual([good.type, good.verifiedBot], ['good-bot', 'gptbot'])
  const fake = await send('22222222-2222-4222-8222-222222222222', '3.0.0.1')
  assert.deepEqual([fake.type, Object.keys(fake.signals)], ['bot', ['ua.fake-good-bot']])
})
