import express from 'express'

/** Adapter Express 5. Dùng req.ip → bên dùng tự cấu hình `trust proxy`. */
export function expressHandlers(bot) {
  // 03 bước 1: chỉ khi Origin khác domain endpoint. Không cookie → không Allow-Credentials.
  // ponytail: duyệt theo origin của mọi site đã tra (preflight không có body nên không biết siteId)
  const cors = (req, res) => {
    const o = req.get('origin')
    const ok = !!o && o !== `${req.protocol}://${req.get('host')}` && bot.corsAllowed(o)
    if (ok) res.set('Access-Control-Allow-Origin', o)
    return ok
  }

  return {
    // Mount cả POST lẫn OPTIONS (preflight). Body text ≤ maxBodyBytes, quá thì express trả 413.
    collect: [
      (req, res, next) => {
        if (req.method !== 'OPTIONS') return next()
        if (cors(req, res)) res.set({ 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' })
        res.sendStatus(204)
      },
      express.text({ type: () => true, limit: bot.maxBodyBytes }),
      async (req, res) => {
        await bot.collect({ body: typeof req.body === 'string' ? req.body : '', headers: req.headers, ip: req.ip, url: req.originalUrl })
        cors(req, res) // sau collect: site đã được tra nên origin đã có trong cache
        res.sendStatus(204)
      },
      // Body lỗi / quá cỡ: trả mã ngắn gọn, không để Express in stack trace mỗi request
      (err, req, res, next) => res.sendStatus(err.status === 413 ? 413 : 204),
    ],

    // 05 bước 2: prefetch / prerender / preview của trình duyệt và request từ site khác (URL bẫy bị nhúng) → không tính
    async trap(req, res) {
      const h = (n) => req.get(n) ?? ''
      const skip = /prefetch/i.test(h('sec-purpose') + h('purpose') + h('x-moz')) || /preview/i.test(h('x-purpose')) || h('sec-fetch-site') === 'cross-site'
      if (!skip) try {
        await bot.trapHit({ siteId: req.params.siteId, ip: req.ip, ua: req.get('user-agent') ?? '', token: req.params.token })
      } catch {}
      res.set('Cache-Control', 'no-store').status(404).end()
    },
  }
}
