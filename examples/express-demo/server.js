import express from 'express'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createBotServer, memoryStore } from '@tung/bot-server'
import { expressHandlers } from '@tung/bot-server/express'

const PORT = Number(process.env.PORT ?? 3000)
const SITE = 'demo'
// ponytail: endpoint khác domain (CORS) thêm origin thứ hai khi làm 03
const ORIGINS = (process.env.ORIGINS ?? `http://localhost:${PORT}`).split(',')

const bot = createBotServer({
  store: memoryStore(),
  resolveSite: async (siteId) => (siteId === SITE ? { origins: ORIGINS } : null),
  onSessionChange: (s, prev) => console.log('session', s.sessionId, prev, '→', s.type),
  onTrapHit: (hit) => console.log('trap', hit),
  onError: (err) => console.error('bot', err),
})
const h = expressHandlers(bot)

const app = express()
app.post('/bd/e', h.collect)
app.get('/bd/t/:siteId/:token', h.trap)
app.get('/api/verdict', async (req, res) => {
  res.json(await bot.getVerdict({ siteId: SITE, sessionId: req.query.sid, visitorId: req.query.vid }))
})
app.use('/assets', express.static(dirname(fileURLToPath(import.meta.resolve('@tung/bot-client/iife')))))
app.use(express.static(fileURLToPath(new URL('public', import.meta.url))))

app.listen(PORT, () => console.log(`express-demo: http://localhost:${PORT}`))
