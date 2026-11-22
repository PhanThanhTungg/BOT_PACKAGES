# mongo-store — store Mongo tham chiếu cho nhiều instance

Bản tham chiếu của [mvp2/07 §2](../../requirements/mvp2/07-infra-scale.md#2-ghi-session-nguyên-tử). Copy vào dự án của bạn và sửa theo DB của mình, không phải package phát hành.

```js
import { MongoClient } from 'mongodb'
import Redis from 'ioredis'
import { createBotServer } from '@phanthanhtungg/bot-server'
import { mongoStore, dailyStats } from './mongo-store/index.js'

const db = (await new MongoClient(process.env.MONGO_URL).connect()).db('bot')
const store = mongoStore({ db })            // batchMs: 1000 mặc định
await store.ensureIndexes()
const bot = createBotServer({
  store, resolveSite,
  redis: new Redis(process.env.REDIS_URL, { commandTimeout: 50, enableOfflineQueue: false }),
  concurrency: 2000,                         // ≥ beacon/giây × batchMs của mỗi instance
  onSessionChange: dailyStats(db),
})
process.on('SIGTERM', async () => { server.close(); await bot.close(); await store.close(); process.exit(0) })
```

- **Ghi nguyên tử:** mỗi beacon là một `updateOne` upsert bằng update pipeline (cộng dồn như `$inc`, `firstSeen` / `lastSeen` như `$min` / `$max`, trường định danh chỉ ghi khi tạo mới, `asns` tối đa 5 phần tử), filter `{ _id, ua }`. Gom theo lô `batchMs` trong một `bulkWrite({ ordered: false })`, rồi một `find` đọc lại.
- **Lệch UA:** upsert trùng `_id` → lỗi của đúng lệnh đó → `mergeSession` trả `null`, `bot-server` bỏ beacon; các lệnh khác trong lô vẫn ghi. Trùng khoá do instance khác vừa tạo cùng session thì thử lại một lần.
- **Nâng nhãn:** `findOneAndUpdate({ _id, typeRank: { $lt: newRank } })` — chỉ một instance thắng, nên `onSessionChange` (và `dailyStats`) chỉ đổi một lần. Session không đổi nhãn: gom `$max` điểm vào một `bulkWrite`.
- **`dailyStats`:** theo ngày `firstSeen` (UTC) của session; lần đầu +1 loại mới, về sau −1 loại cũ / +1 loại mới.
- **Khoá `signals` / `counters`:** dấu `.` lưu thành `．` (U+FF0E), store tự đổi lại khi đọc. Truy vấn trực tiếp: `'signals.client．webdriver'`.
- **TTL:** `lastSeenAt` (Date) hết hạn sau 30 ngày. Job features dùng `store.idle(before)` / `store.markLogged(session, at)` (index `featuresLoggedAt, lastSeen`) — xem `examples/express-demo/features.js`.
- Giới hạn: các beacon của cùng session trong một lô nhận cùng bản ghi sau lô (xem `shortcut:` trong `index.js`).

## Load test

```sh
docker run -d -p 27018:27017 mongo:7 && docker run -d --name bd-redis -p 6390:6379 redis:7-alpine
MONGO_URL=mongodb://127.0.0.1:27018 REDIS_URL=redis://127.0.0.1:6390 RATE=1000 SECONDS=600 npm run load-test
# Tắt Redis giữa chừng:
MID_CMD="docker pause bd-redis" … npm run load-test   # nhớ docker unpause bd-redis
```

Hai instance (`instance.js`, mỗi instance một process) nhận beacon chia vòng tròn (cùng session rơi vào cả hai instance), chung Mongo + Redis. Cuối lượt gửi SIGTERM cho cả hai rồi kiểm: p95 ở server < 20 ms, mọi request `204`, không beacon bị bỏ, Σ `pageviews` = số beacon `load`, Σ `client.webdriver` = số beacon mang webdriver, `dailyStats` khớp số session theo (ngày, `type`).

Test chức năng (07 §Test case): `MONGO_URL=mongodb://127.0.0.1:27018 node --test test/mongo-store.test.js` ở thư mục gốc.
