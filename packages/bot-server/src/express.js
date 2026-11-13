import express from 'express'

/** Adapter Express 5. Dùng req.ip → bên dùng tự cấu hình `trust proxy`. */
export function expressHandlers(bot) {
  return {
    // Body text ≤ maxBodyBytes, quá thì express trả 413. ponytail: CORS theo resolveSite → 03
    collect: [
      express.text({ type: () => true, limit: bot.maxBodyBytes }),
      async (req, res) => {
        await bot.collect({ body: typeof req.body === 'string' ? req.body : '', headers: req.headers, ip: req.ip })
        res.sendStatus(204)
      },
      // Body lỗi / quá cỡ: trả mã ngắn gọn, không để Express in stack trace mỗi request
      (err, req, res, next) => res.sendStatus(err.status === 413 ? 413 : 204),
    ],

    // ponytail: bỏ qua prefetch / cross-site → 05
    async trap(req, res) {
      try {
        await bot.trapHit({ siteId: req.params.siteId, ip: req.ip, ua: req.get('user-agent') ?? '', token: req.params.token })
      } catch {}
      res.set('Cache-Control', 'no-store').status(404).end()
    },
  }
}
