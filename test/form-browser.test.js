import { describe, test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import express from 'express'
import { build, stop } from 'esbuild'

// mvp2/04 test case — protectForms() trong Chrome headless thật (sự kiện trusted / untrusted, Tab, cây accessibility).
// Không có Chrome → bỏ qua. Đường dẫn khác: CHROME=/path/to/chrome npm test
const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => existsSync(p))

const page = (form, mode = 'detect') => `<!doctype html><meta charset="utf-8">
<script src="/c.js" data-endpoint="/bd/e" data-site="demo"></script>
<script>__bd.protectForms('form', { mode: '${mode}' })</script>
${form}`
const CONTACT = `<form name="contact" method="post" action="/submit">
  <input name="name"><input name="email" type="email"><textarea name="message"></textarea>
  <input type="hidden" name="csrf" value="x"><button>Gửi</button></form>`
const LOGIN = `<form data-bot-form="login" method="post" action="/submit">
  <input name="email" autocomplete="username"><input name="password" type="password" autocomplete="current-password"><button>Đăng nhập</button></form>`
// Checkout kiểu React: giá trị server điền sẵn, nút gửi ở sticky footer ngoài <form> gọi requestSubmit()
const OUTSIDE = `<form name="checkout" method="post" action="/submit">
  <input name="name" value="An"><input name="email" value="an@x.vn"><input name="address" value="1 Lê Lợi"></form>
  <button id="pay" onclick="document.forms[0].requestSubmit()">Thanh toán</button>`
// Form sản phẩm Shopify: <input name="id"> che thuộc tính form.id (LegacyOverrideBuiltIns)
const PRODUCT = `<form method="post" action="/submit"><input type="hidden" name="id" value="123"><input name="quantity" value="1"><button>Thêm vào giỏ</button></form>`
// Form login Shopify: không khai data-bot-form, chỉ có id
const SHOP_LOGIN = `<form id="customer_login" method="post" action="/submit">
  <input name="email"><input name="password" type="password"><button>Đăng nhập</button></form>`
const PAGES = {
  contact: page(CONTACT), block: page(CONTACT, 'block'), login: page(LOGIN), outside: page(OUTSIDE), empty: page('<p>Không có form</p>'),
  product: page(PRODUCT + CONTACT), 'shop-login': page(SHOP_LOGIN),
}

// Client CDP tối thiểu qua WebSocket có sẵn của Node 22
async function launch() {
  const dir = mkdtempSync(join(tmpdir(), 'bd-chrome-'))
  // --no-sandbox: chạy được trong container / CI; chỉ mở trang local của test
  const proc = spawn(CHROME, ['--headless=new', '--no-sandbox', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], detached: true })
  const port = await new Promise((res, rej) => {
    let buf = ''
    proc.stderr.on('data', (d) => { buf += d; const m = /DevTools listening on ws:\/\/[^:]+:(\d+)\//.exec(buf); if (m) res(m[1]) })
    proc.on('exit', () => rej(new Error('chrome thoát: ' + buf)))
    setTimeout(() => { proc.kill(); rej(new Error('chrome không mở được DevTools sau 15 giây')) }, 15_000).unref()
  })
  const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r) => { ws.onopen = r })
  let id = 0
  const pending = new Map(), errors = [], waiters = []
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data)
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails)
    for (const w of waiters.splice(0)) (w.method === d.method ? w.res() : waiters.push(w))
    const p = d.id && pending.get(d.id)
    if (p) { pending.delete(d.id); d.error ? p.rej(new Error(d.error.message)) : p.res(d.result) }
  }
  const send = (method, params = {}) => new Promise((res, rej) => { pending.set(++id, { res, rej }); ws.send(JSON.stringify({ id, method, params })) })
  await send('Runtime.enable')
  await send('Page.enable')
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value
  const waitFor = async (expr, ms = 3000) => {
    for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(30)) if (await evaluate(expr).catch(() => false)) return
    throw new Error('hết giờ chờ: ' + expr)
  }
  const click = async (sel) => {
    const { x, y } = await evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
  }
  const key = async (k) => {
    const codes = { Tab: 9, Enter: 13 }
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: codes[k], ...(k === 'Enter' && { text: '\r' }) })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: codes[k] })
  }
  return {
    send, evaluate, waitFor, click, key, errors,
    type: (text) => send('Input.insertText', { text }),
    // Mở trang và chờ ô bẫy được cài (lúc rảnh)
    goto: async (url, trap = true) => {
      errors.length = 0
      const loaded = new Promise((res) => waiters.push({ method: 'Page.loadEventFired', res }))
      await send('Page.navigate', { url })
      await loaded
      if (trap) await waitFor(`!!document.querySelector('input[name^="bd_"]')`)
    },
    // Chrome có tiến trình con giữ stderr → giết cả nhóm, chờ thoát rồi mới xoá profile
    close: async () => {
      ws.close()
      const exited = new Promise((r) => proc.once('exit', r))
      try { process.kill(-proc.pid, 'SIGKILL') } catch {}
      await exited
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    },
  }
}

describe('protectForms() trong Chrome thật', { skip: !CHROME && 'không tìm thấy Chrome' }, () => {
  let server, base, b
  const beacons = [], posts = []
  const forms = () => beacons.filter((x) => x.type === 'form').map((x) => x.signals)
  const reset = () => { beacons.length = 0; posts.length = 0 }
  const waitBeacon = async () => { for (let i = 0; i < 100 && !forms().length; i++) await sleep(20); return forms()[0] }
  // Form gửi thật → chờ POST tới nơi, không để nó rơi vào test sau
  const waitPost = async () => { for (let i = 0; i < 100 && !posts.length; i++) await sleep(20); assert.equal(posts.length, 1) }

  before(async () => {
    const out = await build({ entryPoints: [new URL('../packages/bot-client/src/iife.js', import.meta.url).pathname], bundle: true, format: 'iife', write: false })
    const js = out.outputFiles[0].text
    const app = express()
    app.get('/c.js', (req, res) => res.type('js').send(js))
    app.post('/bd/e', express.text({ type: () => true }), (req, res) => { beacons.push(JSON.parse(req.body)); res.sendStatus(204) })
    app.post('/submit', express.urlencoded({ extended: false }), (req, res) => { posts.push(req.body); res.type('html').send('ok') })
    app.get('/:p', (req, res) => res.type('html').send(PAGES[req.params.p]))
    server = app.listen(0)
    await new Promise((r) => server.once('listening', r))
    base = `http://127.0.0.1:${server.address().port}`
    b = await launch()
  })
  after(async () => { await b?.close(); server?.closeAllConnections(); server?.close(); stop() })

  test('người thật gõ form liên hệ (có IME tiếng Việt) → hp false, trusted > 0, fillMs ≥ 1500; backend nhận bd_* rỗng', async () => {
    reset()
    await b.goto(base + '/contact')
    await b.click('[name=name]')
    await b.send('Input.imeSetComposition', { text: 'tie', selectionStart: 3, selectionEnd: 3 })
    await b.type('Tiến')
    await b.key('Tab'); await b.type('tien@example.vn')
    await b.key('Tab'); await b.type('Xin chào')
    await sleep(1600)
    await b.click('button')
    const f = await waitBeacon()
    assert.equal(f.formType, 'contact')
    assert.equal(f.hp, false)
    assert.equal(f.filled, 3)
    assert.ok(f.trusted > 0)
    assert.ok(f.fillMs >= 1500, `fillMs ${f.fillMs}`)
    for (let i = 0; i < 50 && !posts.length; i++) await sleep(20)
    const trap = Object.keys(posts[0]).find((k) => /^bd_[0-9a-f]{6}$/.test(k))
    assert.ok(trap, 'backend nhận field bd_*')
    assert.equal(posts[0][trap], '')
    assert.equal(posts[0].name, 'Tiến')
    assert.deepEqual(b.errors, [])
  })

  test('Tab đi hết form không bao giờ focus ô bẫy; screen reader không thấy ô bẫy', async () => {
    await b.goto(base + '/contact')
    await b.click('[name=name]')
    for (let i = 0; i < 8; i++) {
      await b.key('Tab')
      assert.ok(!(await b.evaluate('document.activeElement?.name ?? ""')).startsWith('bd_'))
    }
    const { root } = await b.send('DOM.getDocument')
    const { nodeId } = await b.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[name^="bd_"]' })
    const { nodes } = await b.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false })
    assert.equal(nodes[0].ignored, true)
  })

  test('Puppeteer điền mọi input (kể cả ô bẫy) rồi submit → hp true', async () => {
    reset()
    await b.goto(base + '/contact')
    await b.evaluate(`document.querySelectorAll('input:not([type=hidden]), textarea').forEach((e) => { e.value = 'spam@x.vn' }); document.forms[0].requestSubmit()`)
    const f = await waitBeacon()
    assert.equal(f.hp, true)
    assert.equal(f.trusted, 0)
    await waitPost()
  })

  test('bot gán input.value rồi bấm submit bằng JS → trusted 0, filled 3 (form.untrusted-fill)', async () => {
    reset()
    await b.goto(base + '/contact')
    await b.evaluate(`for (const n of ['name', 'email', 'message']) document.querySelector('[name=' + n + ']').value = 'x@y.vn'; document.querySelector('button').click()`)
    const f = await waitBeacon()
    assert.deepEqual([f.hp, f.trusted, f.filled], [false, 0, 3])
    await waitPost()
  })

  test('bot điền 3 ô và gửi trong 300 ms → fillMs < 1500 (form.fast-submit)', async () => {
    reset()
    await b.goto(base + '/contact')
    await b.click('[name=name]'); await b.type('a')
    await b.key('Tab'); await b.type('a@b.vn')
    await b.key('Tab'); await b.type('hi')
    await b.click('button')
    const f = await waitBeacon()
    assert.ok(f.fillMs < 1500, `fillMs ${f.fillMs}`)
    assert.ok(f.trusted > 0)
    await waitPost()
  })

  test('trình quản lý mật khẩu điền (sự kiện untrusted) rồi Enter → formType login, trusted > 0, hp false', async () => {
    reset()
    await b.goto(base + '/login')
    // Extension gán value + phát sự kiện tổng hợp (isTrusted = false), người dùng chỉ bấm Enter
    await b.evaluate(`for (const [n, v] of [['email', 'an@x.vn'], ['password', 'p@ss']]) { const e = document.querySelector('[name=' + n + ']'); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })) }; document.querySelector('[name=password]').focus()`)
    await b.key('Enter')
    const f = await waitBeacon()
    assert.equal(f.formType, 'login')
    assert.equal(f.hp, false)
    assert.ok(f.trusted > 0)
    await waitPost()
  })

  test('form điền sẵn, người dùng bấm nút ngoài form (requestSubmit) → trusted > 0, không form.untrusted-fill', async () => {
    reset()
    await b.goto(base + '/outside')
    await b.click('#pay')
    const f = await waitBeacon()
    assert.equal(f.filled, 3)
    assert.ok(f.trusted > 0)
    await waitPost()
  })

  test('mode block + ô bẫy có giá trị → form không gửi, beacon form vẫn gửi (blocked)', async () => {
    reset()
    await b.goto(base + '/block')
    await b.evaluate(`document.querySelectorAll('input:not([type=hidden])').forEach((e) => { e.value = 'spam@x.vn' }); document.querySelector('button').click()`)
    const f = await waitBeacon()
    assert.equal(f.hp, true)
    assert.equal(f.blocked, true)
    await sleep(300)
    assert.equal(posts.length, 0)
    assert.equal(await b.evaluate('location.pathname'), '/block')
  })

  // mvp2.1/03 §1: click dịch chuyển trên form login — sự kiện trusted thật của Chrome qua CDP Input.dispatchMouseEvent
  const center = (sel) => b.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
  const press = async ({ x, y }) => {
    await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
    await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
  }
  // last / run nằm trong sessionStorage của tab theo origin (pagehide của trang cũ còn ghi lại) → mỗi ca một origin loopback mới
  let n = 10
  const fresh = async () => { reset(); await b.goto(base.replace('127.0.0.1', `127.0.0.${n++}`) + '/login') }
  const FIELDS = ['[name=email]', '[name=password]', 'button']

  test('form login: page.click() email → mật khẩu → nút gửi (1 move thẳng tới đích) → beacon form ck 3, tp 3, tr 1', async () => {
    await fresh()
    for (const sel of FIELDS) await b.click(sel)
    const f = await waitBeacon()
    assert.deepEqual([f.formType, f.ck, f.tp, f.tr], ['login', 3, 3, 1])
    await waitPost()
  })

  test('form login: mousePressed không kèm move → tp mỗi lần bấm', async () => {
    await fresh()
    for (const sel of FIELDS) await press(await center(sel))
    const f = await waitBeacon()
    assert.deepEqual([f.ck, f.tp, f.tr], [3, 3, 1])
    await waitPost()
  })

  test('form login: di chuột nhiều bước tới từng ô rồi bấm → tp 0', async () => {
    await fresh()
    let at = { x: 5, y: 5 }
    for (const sel of FIELDS) {
      const to = await center(sel)
      for (let i = 1; i <= 15; i++) await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x + ((to.x - at.x) * i) / 15, y: at.y + ((to.y - at.y) * i) / 15 })
      await press(to)
      at = to
    }
    const f = await waitBeacon()
    assert.deepEqual([f.ck, f.tp, f.tr], [3, 0, 0])
    await waitPost()
  })

  test('trang không có form → không lỗi', async () => {
    await b.goto(base + '/empty', false)
    await sleep(300)
    assert.deepEqual(b.errors, [])
    assert.equal(await b.evaluate('typeof __bd.protectForms'), 'function')
  })

  test('form có <input name="id"> (form sản phẩm Shopify) không làm dừng: form phía sau vẫn có ô bẫy', async () => {
    await b.goto(base + '/product')
    await b.waitFor(`document.querySelectorAll('input[name^="bd_"]').length == 2`)
    assert.deepEqual(b.errors, [])
  })

  test('trình quản lý mật khẩu tự đăng nhập trên form có ô mật khẩu, không khai data-bot-form → formType login', async () => {
    reset()
    await b.goto(base + '/shop-login')
    await b.evaluate(`document.querySelector('[name=email]').value = 'an@x.vn'; document.querySelector('[name=password]').value = 'p@ss'; document.querySelector('button').click()`)
    const f = await waitBeacon()
    await waitPost()
    assert.equal(f.formType, 'login')
  })
})
