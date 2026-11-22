import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { Resolver } from 'node:dns/promises'
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'
import { ipReputation } from '../packages/bot-server/src/ip-reputation.js'
import { serverSignals } from '../packages/bot-server/src/server-signals.js'

// draft-ietf-webbotauth-httpsig-protocol-01 Appendix E.2 (khoá Ed25519 của RFC 9421 B.1.4)
const AGENT = 'https://signature-agent.test'
const DIR = AGENT + '/.well-known/http-message-signatures-directory'
const JWKS = JSON.stringify({ keys: [{ kty: 'OKP', crv: 'Ed25519', x: 'JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs' }] })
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

function fakeNet(t) {
  const f = mock.method(globalThis, 'fetch', async (url) => (url === DIR ? new Response(JWKS) : new Response('nope', { status: 404 })))
  const dns = { reverse: 0 }
  const r = mock.method(Resolver.prototype, 'reverse', async () => { dns.reverse++; throw Object.assign(new Error('no ptr'), { code: 'ENOTFOUND' }) })
  t.after(() => { f.mock.restore(); r.mock.restore() })
  return { fetch: f, dns }
}
const verifier = async () => {
  const rep = ipReputation({ lists, report: () => {} })
  await rep.ready
  return serverSignals({ ranges: rep.ranges, agentKeys: rep.agentKeys })
}

test('chữ ký Web Bot Auth hợp lệ (vector E.2.1) → verified theo agent, UA Chrome, không DNS', async (t) => {
  const net = fakeNet(t)
  const check = await verifier()
  assert.deepEqual(await check({ ip: '3.0.0.1', ua: CHROME, headers: E21 }), { ids: [], verifiedBot: 'signature-agent.test' })
  assert.equal(net.dns.reverse, 0)
})

test('chữ ký sai / hết hạn → ua.fake-good-bot', async (t) => {
  fakeNet(t)
  const check = await verifier()
  const bad = { ...E21, signature: E21.signature.replace('CGok', 'CGol') }
  assert.deepEqual(await check({ ip: '3.0.0.1', ua: CHROME, headers: bad }), { ids: ['ua.fake-good-bot'] })
  assert.deepEqual(await check({ ip: '3.0.0.1', ua: CHROME, headers: { ...E21, host: 'evil.com' } }), { ids: ['ua.fake-good-bot'] })
  assert.deepEqual(await check({ ip: '3.0.0.1', ua: CHROME, headers: E22 }), { ids: ['ua.fake-good-bot'] })
})

test('Signature-Agent ngoài danh sách → không fetch, xét như không có chữ ký', async (t) => {
  const net = fakeNet(t)
  const check = await verifier()
  const other = { ...E21, 'signature-agent': 'sig2="https://evil.example"' }
  const r = await check({ ip: '3.0.0.1', ua: CHROME, headers: other })
  assert.equal(r.verifiedBot, undefined)
  assert.ok(!r.ids.includes('ua.fake-good-bot'))
  assert.ok(!net.fetch.mock.calls.some((c) => String(c.arguments[0]).includes('evil.example')))
})

test('checkRequest: chữ ký hợp lệ → good-bot', async (t) => {
  fakeNet(t)
  const bot = createBotServer({ store: memoryStore(), lists, resolveSite: async () => ({ origins: [] }) })
  await bot.ready
  const r = await bot.checkRequest({ ip: '3.0.0.1', headers: { ...E21, 'user-agent': CHROME } })
  assert.equal(r.type, 'good-bot')
})

test('header chữ ký dài / dạng xấu → không ReDoS (< 20 ms)', async () => {
  const { webBotAuth } = await import('../packages/bot-server/src/web-bot-auth.js')
  const big = 'a'.repeat(15_000), commas = 'a=(,'.repeat(4000)
  for (const h of [{ 'signature-input': big, signature: 'x' }, { 'signature-input': 'x', signature: big }, { 'signature-input': commas, signature: commas }]) {
    const t0 = performance.now()
    webBotAuth({ 'signature-agent': `sig1="${AGENT}"`, ...h }, () => undefined)
    const ms = performance.now() - t0
    assert.ok(ms < 20, `${Object.values(h)[0].slice(0, 8)}…: ${ms.toFixed(1)} ms`)
  }
})
