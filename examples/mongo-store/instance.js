// Một instance bot-server + mongoStore + Redis cho loadtest.js. PORT, MONGO_URL, DB, REDIS_URL.
import express from 'express'
import Redis from 'ioredis'
import { MongoClient } from 'mongodb'
import { createBotServer } from '@phanthanhtungg/bot-server'
import { expressHandlers } from '@phanthanhtungg/bot-server/express'
import { dailyStats, mongoStore } from './index.js'

const { PORT, MONGO_URL, DB = 'bd_load', REDIS_URL } = process.env
const client = await new MongoClient(MONGO_URL).connect()
const db = client.db(DB)
const store = mongoStore({ db })
await store.ensureIndexes()
const redis = REDIS_URL ? new Redis(REDIS_URL, { commandTimeout: 50, enableOfflineQueue: false }) : undefined
let errors = 0
const bot = createBotServer({
  store,
  redis,
  lists: false,
  concurrency: 5000,
  maxQueue: 50_000,
  resolveSite: async (id) => (id === 'load' ? { origins: [] } : null),
  onSessionChange: dailyStats(db),
  onError: (e) => {
    if (errors++ < 5) console.error(`[${PORT}]`, e.message)
  },
})

const app = express()
app.set('trust proxy', true) // loadtest.js giả IP người dùng bằng X-Forwarded-For
const lat = [] // thời gian xử lý ở server, từ lúc nhận request tới lúc gửi xong 204
const timed = (req, res, next) => {
  const t0 = performance.now()
  res.on('finish', () => lat.push(performance.now() - t0))
  next()
}
app.post('/bd/e', timed, expressHandlers(bot).collect)
const server = app.listen(PORT, () => process.send?.('ready'))

// mvp2/07 §4: ngừng nhận, xả hàng đợi của bot-server, ghi nốt lô của store, rồi mới thoát
process.on('SIGTERM', async () => {
  server.close()
  await bot.close()
  await store.close()
  await new Promise((r) => process.send({ port: PORT, stats: bot.stats, errors, lat }, r)) // chờ gửi xong rồi mới exit
  await client.close()
  redis?.disconnect()
  process.exit(0)
})
