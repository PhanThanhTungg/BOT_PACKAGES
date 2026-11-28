import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { Resolver } from 'node:dns/promises'
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'
import { ipReputation } from '../packages/bot-server/src/signals/ip-reputation.js'
import { serverSignals } from '../packages/bot-server/src/signals/server.js'

// draft-ietf-webbotauth-httpsig-protocol-01 Appendix E.2 (khoá Ed25519 của RFC 9421 B.1.4)
const AGENT = 'https://signature-agent.test'
const DIR = AGENT + '/.well-known/http-message-signatures-directory'
const KEYID = 'poqkLGiymh_W0uP6PZFw-dvez3QJT5SolqXBCW38r0U'
const E21 = {
  host: 'example.com',
  'signature-agent': `sig2="${AGENT}"`,
  'signature-input': `sig2=("@authority" "signature-agent";key="sig2");created=1735689600;keyid="${KEYID}";alg="ed25519";expires=4889289600;nonce="n9p433xm+NJ3ph3upfBIGmsuwHw387YV7Q/F+6BSpGCVjYCqQw6rznNA8PVVLySrAWsv0hQtFioQb6E1YsauiA==";tag="web-bot-auth"`,
  signature: 'sig2=:CGokAoY/FrPpyuzTe1Fb2kLTAH9Idw6qSFd1+D77r1firsMRCxeuLu5e6O+ek3zQgDMAzjiXtLVfqE00xnABCQ==:',
}
// E.2.2: dạng cũ (chuỗi trần), expires = created + 1 giờ (2025) → đã hết hạn
const E22 = {
  host: 'example.com',
  'signature-agent': `"${AGENT}"`,
  'signature-input': `sig2=("@authority" "signature-agent");created=1735689600;keyid="${KEYID}";alg="ed25519";expires=1735693200;nonce="e8N7S2MFd/qrd6T2R3tdfAuuANngKI7LFtKYI/vowzk4lAZYadIX6wW25MwG7DCT9RUKAJ0qVkU0mEeLElW1qg==";tag="web-bot-auth"`,
  signature: 'sig2=:jdq0SqOwHdyHr9+r5jw3iYZH6aNGKijYp/EstF4RQTQdi5N5YYKrD+mCT1HA1nZDsi6nJKuHxUi/5Syp3rLWBA==:',
}
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
const lists = { signatureAgents: { [AGENT]: DIR } }

// Khoá riêng của test: ký @authority có port / @target-uri http (vector E.2 chỉ có example.com)
const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const MY_X = publicKey.export({ format: 'jwk' }).x
const MY_KID = createHash('sha256').update(JSON.stringify({ crv: 'Ed25519', kty: 'OKP', x: MY_X })).digest('base64url')
const JWKS = JSON.stringify({ keys: [{ kty: 'OKP', crv: 'Ed25519', x: 'JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs' }, { kty: 'OKP', crv: 'Ed25519', x: MY_X }] })
function signed({ authority, targetUri }) {
  const now = Math.floor(Date.now() / 1000)
  const vals = { '"@authority"': authority, ...(targetUri && { '"@target-uri"': targetUri }), '"signature-agent";key="sig1"': `"${AGENT}"` }
  const comps = Object.keys(vals)
  const params = `(${comps.join(' ')});created=${now};keyid="${MY_KID}";alg="ed25519";expires=${now + 300};tag="web-bot-auth"`
  const base = comps.map((c) => `${c}: ${vals[c]}`).concat(`"@signature-params": ${params}`).join('\n')
  return { 'signature-agent': `sig1="${AGENT}"`, 'signature-input': `sig1=${params}`, signature: `sig1=:${sign(null, Buffer.from(base), privateKey).toString('base64')}:` }
}

function fakeNet(t) {
  const f = mock.method(globalThis, 'fetch', async (url) => (url === DIR ? new Response(JWKS) : new Response('nope', { status: 404 })))
  const dns = { reverse: 0 }
  const r = mock.method(Resolver.prototype, 'reverse', async () => { dns.reverse++; throw Object.assign(new Error('no ptr'), { code: 'ENOTFOUND' }) })
  t.after(() => { f.mock.restore(); r.mock.restore() })
  return { fetch: f, dns }
}
const verifier = async (errors = []) => {
  const rep = ipReputation({ lists, report: () => {} })
  await rep.ready
  const check = serverSignals({ ranges: rep.ranges, agentKeys: rep.agentKeys, report: (e) => errors.push(e.message) })
  // Mặc định như request tới site (checkRequest / middleware), site khai origins example.com
  return (o) => check({ ip: '3.0.0.1', ua: CHROME, beacon: false, origins: ['https://example.com'], siteId: 'demo', ...o })
}
const BAD = { ...E21, signature: E21.signature.replace('CGok', 'CGol') }

test('chữ ký Web Bot Auth hợp lệ (vector E.2.1) → verified theo agent, UA Chrome, không DNS', async (t) => {
  const net = fakeNet(t)
  const check = await verifier()
  assert.deepEqual(await check({ headers: E21 }), { ids: [], verifiedBot: 'signature-agent.test' })
  assert.equal(net.dns.reverse, 0)
})

test('mvp2.1/03 §2: proxy đổi Host → vẫn khớp host trong origins; phát lại qua Host / X-Forwarded-Host → agent.signature-invalid', async (t) => {
  fakeNet(t)
  const check = await verifier()
  assert.equal((await check({ headers: { ...E21, host: 'app:3000' } })).verifiedBot, 'signature-agent.test')
  const shop = { origins: ['https://shop.example'] }
  for (const headers of [E21, { ...E21, host: 'shop.example', 'x-forwarded-host': 'example.com' }]) {
    const r = await check({ ...shop, headers })
    assert.equal(r.verifiedBot, undefined)
    assert.ok(r.ids.includes('agent.signature-invalid'))
    assert.ok(!r.ids.includes('ua.fake-good-bot'))
  }
  // Agent vào www.shop.example mà origins chỉ có shop.example: không good-bot, onError nhắc khai host
  const errors = []
  const c2 = await verifier(errors)
  assert.ok((await c2({ origins: ['https://www.example.com'], headers: E21 })).ids.includes('agent.signature-invalid'))
  assert.match(errors[0], /Chữ ký Web Bot Auth sai/)
})

test('mvp2.1/03 §2: chữ ký sai / hết hạn → agent.signature-invalid rồi xét tiếp (không ua.fake-good-bot)', async (t) => {
  fakeNet(t)
  const check = await verifier()
  for (const headers of [BAD, E22]) {
    const r = await check({ headers })
    assert.equal(r.ids[0], 'agent.signature-invalid')
    assert.ok(!r.ids.includes('ua.fake-good-bot'))
  }
  assert.deepEqual((await check({ ua: 'python-requests/2.32', headers: BAD })).ids, ['agent.signature-invalid', 'ua.http-library'])
  const bot = createBotServer({ store: memoryStore(), lists, resolveSite: async () => ({ origins: ['https://example.com'] }) })
  await bot.ready
  const h = { 'accept-language': 'vi', 'accept-encoding': 'gzip', 'sec-fetch-site': 'none', 'sec-fetch-mode': 'navigate', 'sec-ch-ua': '"Chromium";v="130"', 'user-agent': CHROME }
  assert.equal((await bot.checkRequest({ siteId: 'demo', ip: '3.0.0.1', headers: { ...BAD, ...h } })).type, 'human')
  assert.equal((await bot.checkRequest({ siteId: 'demo', ip: '3.0.0.1', headers: { ...BAD, ...h, 'user-agent': 'python-requests/2.32' } })).type, 'bot')
})

test('mvp2.1/03 §2: onError — chữ ký sai 100 lần → 1 lần; thiếu Signature / khoá lạ → không gọi', async (t) => {
  fakeNet(t)
  const errors = []
  const check = await verifier(errors)
  for (let i = 0; i < 100; i++) await check({ headers: BAD })
  assert.equal(errors.length, 1)
  errors.length = 0
  const c2 = await verifier(errors)
  const bare = await c2({ headers: { host: 'example.com', 'signature-agent': `"${AGENT}"` } })
  assert.ok(bare.ids.includes('agent.signature-invalid'))
  const unknownKey = await c2({ headers: { ...E21, 'signature-input': E21['signature-input'].replace(KEYID, 'x'.repeat(43)) } })
  assert.ok(!unknownKey.ids.includes('agent.signature-invalid'))
  assert.equal(unknownKey.verifiedBot, undefined)
  // Signature-Agent trần của agent lạ → như không ký
  assert.ok(!(await c2({ headers: { 'signature-agent': '"https://evil.example"' } })).ids.includes('agent.signature-invalid'))
  assert.deepEqual(errors, [])
})

test('mvp2.1/03 §2: site không khai origins → không xét chữ ký, onError 1 lần / site', async (t) => {
  fakeNet(t)
  const errors = []
  const check = await verifier(errors)
  for (const origins of [undefined, []]) {
    for (const headers of [E21, BAD, { ...E21, host: 'a.example' }]) {
      const r = await check({ origins, headers })
      assert.equal(r.verifiedBot, undefined)
      assert.ok(!r.ids.includes('agent.signature-invalid'))
    }
  }
  assert.equal(errors.length, 1)
  assert.match(errors[0], /chưa khai `origins`/)
})

test('mvp2.1/03 §2: @authority giữ port, @target-uri lấy scheme từ origins', async (t) => {
  fakeNet(t)
  const check = await verifier()
  const port = signed({ authority: 'shop.example:8443' })
  assert.equal((await check({ origins: ['https://shop.example:8443'], headers: port })).verifiedBot, 'signature-agent.test')
  assert.ok((await check({ origins: ['https://shop.example'], headers: port })).ids.includes('agent.signature-invalid'))
  const http = signed({ authority: 'intranet.example', targetUri: 'http://intranet.example/x' })
  assert.equal((await check({ origins: ['http://intranet.example'], headers: http, url: '/x' })).verifiedBot, 'signature-agent.test')
  assert.ok((await check({ origins: ['https://intranet.example'], headers: http, url: '/x' })).ids.includes('agent.signature-invalid'))
})

test('mvp2.1/03 §2: beacon — cùng domain đúng chữ ký → verifiedBot; endpoint khác domain chữ ký sai → như không ký', async (t) => {
  fakeNet(t)
  const errors = []
  const check = await verifier(errors)
  const beacon = { beacon: true }
  assert.equal((await check({ ...beacon, headers: BAD })).ids[0], 'agent.signature-invalid')
  const other = signed({ authority: 'bd.collector.example' })
  const r = await check({ ...beacon, headers: { ...other, host: 'bd.collector.example' } })
  assert.equal(r.verifiedBot, undefined)
  assert.ok(!r.ids.includes('agent.signature-invalid'))
  assert.equal(errors.length, 1) // chỉ lượt BAD cùng domain

  const store = memoryStore()
  const bot = createBotServer({ store, lists, resolveSite: async () => ({ origins: ['https://example.com'] }) })
  await bot.ready
  const sid = randomUUID()
  const body = JSON.stringify({ v: '1.0.0', siteId: 'demo', type: 'load', visitorId: randomUUID(), sessionId: sid, pageviewId: randomUUID(), signals: {} })
  await bot.collect({ body, headers: { ...E21, 'user-agent': CHROME }, ip: '3.0.0.1', url: '/bd/e' })
  await bot.close()
  assert.equal((await store.getSession('demo', sid)).verifiedBot, 'signature-agent.test')
})

test('mvp2.1/03 §2: beacon đã ký cho site A phát lại tới endpoint dùng chung kèm siteId B + sessionId của kẻ tấn công → không verifiedBot, middleware không good-bot', async (t) => {
  fakeNet(t)
  const store = memoryStore()
  // E21 ký cho example.com (site A). Site B chỉ khai shop.example; endpoint dùng chung nên Host vẫn là example.com
  const origins = { A: ['https://example.com'], B: ['https://shop.example'] }
  const bot = createBotServer({ store, lists, resolveSite: async (id) => (origins[id] ? { origins: origins[id] } : null) })
  await bot.ready
  const sid = randomUUID()
  const body = JSON.stringify({ v: '1.0.0', siteId: 'B', type: 'load', visitorId: randomUUID(), sessionId: sid, pageviewId: randomUUID(), signals: {} })
  await bot.collect({ body, headers: { ...E21, 'user-agent': CHROME }, ip: '3.0.0.1', url: '/bd/e' })
  await bot.close()
  assert.equal((await store.getSession('B', sid)).verifiedBot, undefined)
  const req = { headers: { 'user-agent': CHROME, 'x-bot-session': sid }, ip: '3.0.0.1', method: 'GET', url: '/api/x' }
  await bot.middleware({ siteId: 'B' })(req, {}, () => {})
  assert.notEqual(req.bot.type, 'good-bot')
})

test('Signature-Agent ngoài danh sách → không fetch, xét như không có chữ ký', async (t) => {
  const net = fakeNet(t)
  const check = await verifier()
  const other = { ...E21, 'signature-agent': 'sig2="https://evil.example"' }
  const r = await check({ headers: other })
  assert.equal(r.verifiedBot, undefined)
  assert.ok(!r.ids.includes('ua.fake-good-bot') && !r.ids.includes('agent.signature-invalid'))
  assert.ok(!net.fetch.mock.calls.some((c) => String(c.arguments[0]).includes('evil.example')))
})

test('checkRequest / middleware: chữ ký hợp lệ → good-bot, agent: true (mvp2.1/03 §3)', async (t) => {
  fakeNet(t)
  const store = memoryStore()
  const bot = createBotServer({ store, lists, resolveSite: async () => ({ origins: ['https://example.com'] }) })
  await bot.ready
  const r = await bot.checkRequest({ siteId: 'demo', ip: '3.0.0.1', headers: { ...E21, 'user-agent': CHROME } })
  assert.equal(r.type, 'good-bot')
  assert.equal(r.agent, true)
  assert.equal((await bot.checkRequest({ siteId: 'demo', ip: '3.0.0.1', headers: { 'user-agent': CHROME } })).agent, undefined)
  // Session tạo từ beacon tới endpoint khác domain (không verifiedBot), rồi /api/x có chữ ký hợp lệ trên chính request
  const sid = randomUUID()
  const body = JSON.stringify({ v: '1.0.0', siteId: 'demo', type: 'load', visitorId: randomUUID(), sessionId: sid, pageviewId: randomUUID(), signals: {} })
  await bot.collect({ body, headers: { 'user-agent': CHROME, host: 'bd.collector.example' }, ip: '3.0.0.1' })
  await bot.close()
  assert.equal((await store.getSession('demo', sid)).verifiedBot, undefined)
  const req = { headers: { ...E21, 'user-agent': CHROME, 'x-bot-session': sid }, ip: '3.0.0.1', method: 'GET', url: '/api/x' }
  await bot.middleware({ siteId: 'demo' })(req, {}, () => {})
  assert.equal(req.bot.type, 'good-bot')
  assert.equal(req.bot.agent, true)
  const plain = { headers: { 'user-agent': CHROME, 'x-bot-session': sid }, ip: '3.0.0.1', method: 'GET', url: '/api/x' }
  await bot.middleware({ siteId: 'demo' })(plain, {}, () => {})
  assert.notEqual(plain.bot.type, 'good-bot')
  assert.equal(plain.bot.agent, undefined)
})

test('header chữ ký dài / dạng xấu → không ReDoS (< 20 ms)', async () => {
  const { webBotAuth } = await import('../packages/bot-server/src/signals/web-bot-auth.js')
  const big = 'a'.repeat(15_000), commas = 'a=(,'.repeat(4000)
  for (const h of [{ 'signature-input': big, signature: 'x' }, { 'signature-input': 'x', signature: big }, { 'signature-input': commas, signature: commas }]) {
    const t0 = performance.now()
    webBotAuth({ 'signature-agent': `sig1="${AGENT}"`, ...h }, () => undefined, {}, undefined, [{ host: 'example.com', scheme: 'https' }])
    const ms = performance.now() - t0
    assert.ok(ms < 20, `${Object.values(h)[0].slice(0, 8)}…: ${ms.toFixed(1)} ms`)
  }
})
