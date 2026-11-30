import express from 'express'

const PREFLIGHT_HEADERS = {
  'Access-Control-Allow-Methods': 'POST',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
}

// 05 bước 2: prefetch / prerender / preview của trình duyệt, request từ site khác
// và tài nguyên nhúng (<img src=bẫy> trong nội dung khách đăng, cùng site) → không tính.
// fetch / XHR (`empty`) cũng bỏ: Quicklink trên Safari prefetch link trong màn hình bằng XHR, không có Sec-Purpose
function isTrapNoise(req) {
  const h = (name) => req.get(name) ?? ''
  if (/prefetch/i.test(h('sec-purpose') + h('purpose') + h('x-moz'))) return true
  if (/preview/i.test(h('x-purpose'))) return true
  if (h('sec-fetch-site') === 'cross-site') return true
  return !['', 'document'].includes(h('sec-fetch-dest'))
}

/** Adapter Express 5. Dùng req.ip → bên dùng tự cấu hình `trust proxy`. */
export function expressHandlers(bot) {
  // 03 bước 1: chỉ khi Origin khác domain endpoint. Không cookie → không Allow-Credentials.
  // ponytail: duyệt theo origin của mọi site đã tra (preflight không có body nên không biết siteId)
  const cors = (req, res) => {
    const origin = req.get('origin')
    const ok = !!origin && origin !== `${req.protocol}://${req.get('host')}` && bot.corsAllowed(origin)
    if (ok) res.set('Access-Control-Allow-Origin', origin)
    return ok
  }

  return {
    // Mount cả POST lẫn OPTIONS (preflight). Body text ≤ maxBodyBytes, quá thì express trả 413.
    collect: [
      (req, res, next) => {
        if (req.method !== 'OPTIONS') return next()
        if (cors(req, res)) res.set(PREFLIGHT_HEADERS)
        res.sendStatus(204)
      },

      express.text({ type: () => true, limit: bot.maxBodyBytes }),

      async (req, res) => {
        await bot.collect({
          body: typeof req.body === 'string' ? req.body : '',
          headers: req.headers,
          rawHeaders: req.rawHeaders,
          ip: req.ip,
          url: req.originalUrl,
        })
        cors(req, res) // sau collect: site đã được tra nên origin đã có trong cache
        res.sendStatus(204)
      },

      // Body lỗi / quá cỡ: trả mã ngắn gọn, không để Express in stack trace mỗi request
      (err, req, res, next) => res.sendStatus(err.status === 413 ? 413 : 204),
    ],

    // mvp2/03: GET → bài PoW, POST → lời giải → cookie _bdk + token.
    // Mount: app.get('/bd/c', h.challenge); app.post('/bd/c', h.challenge)
    challenge: [
      express.json({ limit: 1024 }),

      async (req, res) => {
        res.set('Cache-Control', 'no-store')
        const ua = req.get('user-agent') ?? ''
        const isRedeem = req.method === 'POST'
        const r = isRedeem
          ? await bot.redeemChallenge({ ...req.body, ua, ip: req.ip })
          : await bot.issueChallenge({ siteId: req.query.site, sessionId: req.query.s, ua, ip: req.ip })

        if (r === null) return res.sendStatus(404)
        if (!r) return res.status(403).end()
        if (!isRedeem) return res.json(r)

        res.cookie('_bdk', r.token, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: r.maxAge })
        res.json({ token: r.token })
      },

      (err, req, res, next) => res.status(err.status === 413 ? 413 : 403).end(),
    ],

    // mvp4/01 §1: CSS mồi. Mount: app.get(assetPath, h.asset) (mặc định '/_s/site.css')
    async asset(req, res) {
      await bot.assetHit({ ip: req.ip, ua: req.get('user-agent') })
      res.set('Cache-Control', 'no-store').type('text/css').send('/**/')
    },

    async trap(req, res) {
      if (!isTrapNoise(req)) {
        try {
          await bot.trapHit({
            siteId: req.params.siteId,
            ip: req.ip,
            ua: req.get('user-agent') ?? '',
            token: req.params.token,
          })
        } catch {}
      }
      res.set('Cache-Control', 'no-store').status(404).end()
    },
  }
}
