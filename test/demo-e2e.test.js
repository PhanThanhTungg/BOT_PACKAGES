import { describe, test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

// mvp2/00 §8 — các ca trên express-demo chạy thật (process riêng), gọi bằng HTTP thô: header gửi đi đúng như client mô phỏng.
const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
// Header của fetch() / sendBeacon cùng origin từ Chrome — cũng là thứ curl_cffi impersonate="chrome" giả được
const CHROME = {
  'user-agent': CHROME_UA, accept: '*/*', 'accept-language': 'vi-VN,vi;q=0.9', 'accept-encoding': 'gzip, deflate, br, zstd',
  'sec-ch-ua': '"Chromium";v="130", "Google Chrome";v="130", "Not?A_Brand";v="99"', 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"',
  'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty',
}
const FORM = { 'content-type': 'application/x-www-form-urlencoded' }
const LOGIN = 'email=a%40b.vn&password=sai'

describe('express-demo e2e', () => {
  let proc, port, out = ''
  const req = (method, path, { headers = {}, body } = {}) => new Promise((res, rej) => {
    const r = http.request({ host: '127.0.0.1', port, method, path, headers }, (resp) => {
      let d = ''
      resp.on('data', (c) => { d += c })
      resp.on('end', () => res({ status: resp.statusCode, headers: resp.headers, body: d }))
    })
    r.on('error', rej)
    if (body) r.write(body)
    r.end()
  })
  const beacon = (sid, type, signals, headers) => req('POST', '/bd/e', {
    headers: { ...headers, 'content-type': 'text/plain;charset=UTF-8', 'sec-fetch-mode': 'no-cors', origin: `http://localhost:${port}` },
    body: JSON.stringify({ v: '1.0.0', siteId: 'demo', type, visitorId: sid, sessionId: sid, pageviewId: randomUUID(), path: '/login.html', signals }),
  })

  before(async () => {
    port = 3900 + Math.floor(Math.random() * 90)
    proc = spawn(process.execPath, ['examples/express-demo/server.js'], { env: { ...process.env, PORT: String(port), ORIGINS: `http://localhost:${port}` }, stdio: ['ignore', 'pipe', 'pipe'] })
    proc.stdout.on('data', (d) => { out += d })
    proc.stderr.on('data', () => {}) // lỗi tải danh sách IP khi không có mạng: không ảnh hưởng các ca dưới
    for (let i = 0; i < 100 && !out.includes('express-demo:'); i++) await sleep(50)
    assert.ok(out.includes('express-demo:'), 'demo không khởi động')
  })
  after(() => proc?.kill())

  test('python-requests (UA Chrome) và Puppeteer headless, không session, gọi /api/login → 403', async () => {
    const py = await req('POST', '/api/login', { headers: { 'user-agent': CHROME_UA, 'accept-encoding': 'gzip, deflate', accept: '*/*', connection: 'keep-alive', ...FORM }, body: LOGIN })
    assert.equal(py.status, 403)
    const pup = await req('POST', '/api/login', { headers: { ...CHROME, 'user-agent': CHROME_UA.replace('Chrome/', 'HeadlessChrome/'), ...FORM }, body: LOGIN })
    assert.equal(pup.status, 403)
  })

  test('curl_cffi giả đủ header Chrome, không session → 401 { challenge }; giải PoW (solver native) → qua cổng', async () => {
    const r = await req('POST', '/api/login', { headers: { ...CHROME, ...FORM }, body: LOGIN })
    assert.equal(r.status, 401)
    assert.deepEqual(JSON.parse(r.body), { challenge: true })
    // Solver ngoài trình duyệt (node:crypto ~ native): bài không session, độ khó suspicious
    const ch = JSON.parse((await req('GET', '/bd/c?site=demo', { headers: CHROME })).body)
    const t0 = performance.now()
    let n = 0
    while (createHash('sha256').update(ch.salt + n).digest('hex') !== ch.challenge) n++
    const ms = performance.now() - t0
    console.log(`# solver node:crypto: ${n} / ${ch.maxNumber} lần băm, ${ms.toFixed(0)} ms`)
    const red = await req('POST', '/bd/c', { headers: { ...CHROME, 'content-type': 'application/json' }, body: JSON.stringify({ siteId: 'demo', salt: ch.salt, number: n, signature: ch.signature, exp: ch.exp }) })
    assert.equal(red.status, 200)
    const { token } = JSON.parse(red.body)
    const again = await req('POST', '/api/login', { headers: { ...CHROME, ...FORM, 'x-bot-clearance': token }, body: LOGIN })
    assert.equal(again.status, 401) // sai mật khẩu, không còn { challenge }
    assert.doesNotMatch(again.body, /challenge/)
  })

  test('curl_cffi tạo session giả bằng beacon rồi gọi /api/login → phải giải PoW mỗi session', async () => {
    const sid = randomUUID()
    await beacon(sid, 'load', {}, CHROME)
    await sleep(300)
    const r = await req('POST', '/api/login', { headers: { ...CHROME, ...FORM, 'x-bot-session': sid }, body: LOGIN })
    assert.equal(r.status, 401)
    assert.match(r.body, /challenge/)
    // Giải bài của session (session < 10 giây → độ khó suspicious) → qua cổng; ghi lại chi phí bot phải trả mỗi session
    const ch = JSON.parse((await req('GET', `/bd/c?site=demo&s=${sid}`, { headers: CHROME })).body)
    const t0 = performance.now()
    let n = 0
    while (createHash('sha256').update(ch.salt + n).digest('hex') !== ch.challenge) n++
    console.log(`# session giả: ${n} / ${ch.maxNumber} lần băm, ${(performance.now() - t0).toFixed(0)} ms`)
    const red = await req('POST', '/bd/c', { headers: { ...CHROME, 'content-type': 'application/json' }, body: JSON.stringify({ siteId: 'demo', sessionId: sid, salt: ch.salt, number: n, signature: ch.signature, exp: ch.exp }) })
    const { token } = JSON.parse(red.body)
    const again = await req('POST', '/api/login', { headers: { ...CHROME, ...FORM, 'x-bot-session': sid, 'x-bot-clearance': token }, body: LOGIN })
    assert.equal(again.status, 401)
    assert.doesNotMatch(again.body, /challenge/) // qua cổng, chỉ sai mật khẩu
  })

  test('mvp2.1/01 §3: login thành công qua /api/login → session có demo.login-ok (trọng số 0, không đổi nhãn)', async () => {
    const sid = randomUUID()
    await beacon(sid, 'load', {}, CHROME)
    await sleep(300)
    const ch = JSON.parse((await req('GET', `/bd/c?site=demo&s=${sid}`, { headers: CHROME })).body)
    let n = 0
    while (createHash('sha256').update(ch.salt + n).digest('hex') !== ch.challenge) n++
    const red = await req('POST', '/bd/c', { headers: { ...CHROME, 'content-type': 'application/json' }, body: JSON.stringify({ siteId: 'demo', sessionId: sid, salt: ch.salt, number: n, signature: ch.signature, exp: ch.exp }) })
    const { token } = JSON.parse(red.body)
    const ok = await req('POST', '/api/login', { headers: { ...CHROME, ...FORM, 'x-bot-session': sid, 'x-bot-clearance': token }, body: 'email=a%40b.vn&password=demo' })
    assert.equal(ok.status, 200)
    await sleep(200)
    const v = JSON.parse((await req('GET', `/api/verdict?sid=${sid}`)).body)
    assert.ok(v.reasons.some((r) => r.id === 'demo.login-ok'))
    assert.equal(v.type, 'human')
  })

  test('session + clearance gọi /api/login quá 10 lượt / phút → 429 (api.burst-session một mình chỉ là suspicious)', async () => {
    const sid = randomUUID()
    await beacon(sid, 'load', {}, CHROME)
    await sleep(300)
    const ch = JSON.parse((await req('GET', `/bd/c?site=demo&s=${sid}`, { headers: CHROME })).body)
    let n = 0
    while (createHash('sha256').update(ch.salt + n).digest('hex') !== ch.challenge) n++
    const red = await req('POST', '/bd/c', { headers: { ...CHROME, 'content-type': 'application/json' }, body: JSON.stringify({ siteId: 'demo', sessionId: sid, salt: ch.salt, number: n, signature: ch.signature, exp: ch.exp }) })
    const { token } = JSON.parse(red.body)
    const login = () => req('POST', '/api/login', { headers: { ...CHROME, ...FORM, 'x-bot-session': sid, 'x-bot-clearance': token }, body: LOGIN })
    for (let i = 0; i < 10; i++) assert.equal((await login()).status, 401, `lượt ${i + 1}`) // sai mật khẩu, qua cổng
    assert.equal((await login()).status, 429)
  })

  // mvp4/00 T4.7 (a): giá sau middleware({ anonymousClearance: false })
  const solve = async (sid) => {
    const ch = JSON.parse((await req('GET', `/bd/c?site=demo${sid ? `&s=${sid}` : ''}`, { headers: CHROME })).body)
    let n = 0
    while (createHash('sha256').update(ch.salt + n).digest('hex') !== ch.challenge) n++
    const body = JSON.stringify({ siteId: 'demo', ...(sid && { sessionId: sid }), salt: ch.salt, number: n, signature: ch.signature, exp: ch.exp })
    return JSON.parse((await req('POST', '/bd/c', { headers: { ...CHROME, 'content-type': 'application/json' }, body })).body).token
  }

  test('T4.7 (a): client HTTP không session, kể cả đã giải bài không session → /api/price 403', async () => {
    assert.equal((await req('GET', '/api/price?n=1', { headers: CHROME })).status, 403)
    const token = await solve()
    assert.ok(token)
    assert.equal((await req('GET', '/api/price?n=1', { headers: { ...CHROME, 'x-bot-clearance': token } })).status, 403)
    // Cùng token vẫn qua /api/login (route mặc định anonymousClearance: true)
    const login = await req('POST', '/api/login', { headers: { ...CHROME, ...FORM, 'x-bot-clearance': token }, body: LOGIN })
    assert.doesNotMatch(login.body, /challenge/)
  })

  test('T4.7 (a) giới hạn đã biết: beacon giả + tự giải PoW theo session → lấy được giá', async () => {
    const sid = randomUUID()
    await beacon(sid, 'load', {}, CHROME)
    await sleep(300)
    const r = await req('GET', '/api/price?n=2', { headers: { ...CHROME, 'x-bot-session': sid, 'x-bot-clearance': await solve(sid) } })
    assert.equal(r.status, 200)
    assert.deepEqual(JSON.parse(r.body), { price: 110_000 })
  })

  test('T4.7 (b): client HTTP không tải CSS mồi → từ trang 20 nhận trang xác minh; tải CSS mồi một lần → qua', async () => {
    const headers = { ...CHROME, 'user-agent': CHROME_UA.replace('130.0', '130.1'), accept: 'text/html', 'sec-fetch-dest': 'document', 'sec-fetch-mode': 'navigate' }
    const pages = []
    for (let i = 1; i <= 20; i++) pages.push(await req('GET', `/p/${i}`, { headers }))
    assert.deepEqual(pages.slice(0, 19).map((p) => p.status), Array(19).fill(200))
    assert.equal(pages[19].status, 403)
    assert.match(pages[19].body, /<link rel="stylesheet" href="\/_s\/site\.css\?r=[\w-]{8}">/)
    assert.match(pages[19].body, /http-equiv="refresh"/)
    const css = await req('GET', '/_s/site.css?r=AbCd-_12', { headers: { ...headers, accept: 'text/css,*/*;q=0.1', 'sec-fetch-dest': 'style' } })
    assert.equal(css.status, 200)
    assert.equal(css.headers['cache-control'], 'no-store')
    assert.equal((await req('GET', '/p/1', { headers })).status, 200)
  })

  test('form POST có ô bẫy bd_* mang giá trị (bot gọi form.submit() / điền mọi ô) → 204, không xử lý; ô bẫy rỗng → 200', async () => {
    const signup = (trap) => req('POST', '/signup', { headers: FORM, body: `name=A&email=a%40b.vn&password=x&bd_a1b2c3=${trap}` })
    assert.equal((await signup('')).status, 200)
    assert.equal((await signup('spam')).status, 204)
  })

  test('beacon giả bằng curl (đúng schema, UA Chrome) → session bot', async () => {
    const sid = randomUUID()
    const raw = { 'user-agent': CHROME_UA, accept: '*/*' } // curl -A … --data
    assert.equal((await beacon(sid, 'load', { ua: CHROME_UA }, raw)).status, 204)
    await sleep(300)
    const v = JSON.parse((await req('GET', `/api/verdict?sid=${sid}`)).body)
    assert.equal(v.type, 'bot')
  })

  test('dùng lại X-Bot-Session của trình duyệt thật từ UA khác → không nhận nhãn session (unknown → challenge)', async () => {
    const sid = randomUUID()
    await beacon(sid, 'load', {}, CHROME)
    await sleep(300)
    const own = await req('GET', '/api/search?q=a', { headers: { ...CHROME, 'x-bot-session': sid } })
    assert.equal(JSON.parse(own.body).bot, 'human')
    const other = await req('GET', '/api/search?q=a', { headers: { ...CHROME, 'user-agent': CHROME_UA.replace('130', '131'), 'x-bot-session': sid } })
    assert.notEqual(JSON.parse(other.body).bot, 'human')
  })

  test('webhook giả lập (UA Stripe/1.0) và client mobile (okhttp) trên route trong skip → skipped', async () => {
    for (const ua of ['Stripe/1.0 (+https://stripe.com/docs/webhooks)', 'okhttp/4.12.0']) {
      const r = await req('POST', '/api/webhook/payment', { headers: { 'user-agent': ua, 'content-type': 'application/json' }, body: '{}' })
      assert.equal(r.status, 200)
      assert.deepEqual(JSON.parse(r.body), { bot: 'skipped' }, ua)
    }
  })

  test('trình duyệt thật gõ autocomplete 40 request / phút vào /api/search → không api.burst-*', async () => {
    const sid = randomUUID()
    const from = out.length // chỉ xét log của ca này (ca 429 ở trên cố ý sinh api.burst-session)
    await beacon(sid, 'load', {}, CHROME)
    await sleep(300)
    for (let i = 0; i < 40; i++) {
      const r = JSON.parse((await req('GET', `/api/search?q=${i}`, { headers: { ...CHROME, 'x-bot-session': sid } })).body)
      assert.equal(r.bot, 'human', `request ${i}`)
    }
    assert.doesNotMatch(out.slice(from), /api\.burst/)
  })

  test('wget -r 30 trang HTML → onNoScriptTraffic, không request nào bị chặn', { skip: !existsSync('/usr/bin/wget') && 'không có wget' }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bd-wget-'))
    try {
      const from = out.length
      // wget đồng bộ chặn event loop của test, không chặn process demo
      execFileSync('wget', ['-r', '-l', '2', '-q', '-P', dir, `http://127.0.0.1:${port}/p/1`])
      const pages = execFileSync('find', [dir, '-name', '[0-9]*', '-type', 'f']).toString().trim().split('\n').length
      assert.ok(pages >= 30, `chỉ tải được ${pages} trang`)
      await sleep(100)
      const log = out.slice(from)
      assert.equal((log.match(/^noscript /gm) ?? []).length, 1)
      assert.match(log, /Wget\//)
      assert.doesNotMatch(log, /^api /m) // không request nào đi qua guard / bị chặn
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})
