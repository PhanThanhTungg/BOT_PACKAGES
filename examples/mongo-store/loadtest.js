// mvp2/07 §Test case — 2 instance bot-server sau "load balancer" (chia vòng tròn từng beacon), chung Mongo + Redis.
//   MONGO_URL=mongodb://127.0.0.1:27017 REDIS_URL=redis://127.0.0.1:6379 RATE=1000 SECONDS=600 node loadtest.js
// MID_CMD: lệnh shell chạy giữa chừng, vd. MID_CMD="docker pause bd-redis" (tắt Redis giữa load test).
// Kiểm: p95 thời gian trả 204 < 20 ms; Σ pageviews = số beacon load;
// Σ signals['client.webdriver'] = số beacon mang webdriver; dailyStats khớp số session theo (ngày firstSeen, type);
// SIGTERM xả hết hàng đợi (dropped = 0).
import { fork, execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { MongoClient } from 'mongodb'

const { MONGO_URL, REDIS_URL, MID_CMD } = process.env
const RATE = Number(process.env.RATE ?? 1000)
const SECONDS = Number(process.env.SECONDS ?? 600)
const DB = 'bd_load'
const PORTS = [4101, 4102]
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const HDR = {
  'user-agent': UA,
  'content-type': 'text/plain;charset=UTF-8',
  'accept-language': 'vi-VN,vi;q=0.9',
  'accept-encoding': 'gzip',
  'sec-fetch-site': 'same-origin',
  'sec-fetch-mode': 'no-cors',
  'sec-fetch-dest': 'empty',
  'sec-ch-ua': '"Chromium";v="124"',
  'sec-ch-ua-mobile': '?0',
  'sec-ch-ua-platform': '"Windows"',
}

const client = await new MongoClient(MONGO_URL).connect()
const db = client.db(DB)
await db.dropDatabase()

const procs = await Promise.all(PORTS.map((port) => new Promise((res, rej) => {
  const p = fork(new URL('instance.js', import.meta.url), { env: { ...process.env, PORT: String(port), DB } })
  p.once('message', (m) => (m === 'ready' ? res(p) : rej(new Error(String(m)))))
  p.once('exit', (c) => rej(new Error(`instance ${port} thoát ${c}`)))
})))

const ip = () => [
  1 + Math.floor(Math.random() * 99),
  Math.floor(Math.random() * 256),
  Math.floor(Math.random() * 256),
  1 + Math.floor(Math.random() * 254),
].join('.')
const active = [] // vòng các session đang hoạt động
let rr = 0
let sent = 0
let loads = 0
let webdrivers = 0
let non204 = 0
let failed = 0
const lat = []

async function one() {
  let s
  const fresh = active.length < 50 || Math.random() < 0.3
  if (fresh) {
    s = { sid: randomUUID(), ip: ip() }
    active.push(s)
    if (active.length > 5000) active.shift()
  } else {
    s = active[Math.floor(Math.random() * active.length)]
  }

  const type = !s.loaded || Math.random() < 0.5 ? 'load' : 'leave'
  s.loaded = true
  const wd = type === 'load' && Math.random() < 0.05 // một phần session human → bot giữa chừng, ở instance bất kỳ
  let signals = {}
  if (type === 'leave') signals = { trusted: { click: 1 }, untrusted: {}, visibleMs: 3000 }
  else if (wd) signals = { webdriver: true }
  const body = JSON.stringify({
    v: '0.1.0',
    siteId: 'load',
    type,
    visitorId: s.sid,
    sessionId: s.sid,
    pageviewId: randomUUID(),
    signals,
  })

  const port = PORTS[rr++ % PORTS.length]
  sent++
  if (type === 'load') loads++
  if (wd) webdrivers++

  const t0 = performance.now()
  try {
    const r = await fetch(`http://127.0.0.1:${port}/bd/e`, {
      method: 'POST',
      headers: { ...HDR, 'x-forwarded-for': s.ip },
      body,
    })
    lat.push(performance.now() - t0)
    if (r.status !== 204) non204++
  } catch {
    failed++
  }
}

const inflight = new Set()
const t0 = Date.now()
let midDone = !MID_CMD
console.log(`load test: ${RATE} beacon/s × ${SECONDS}s, 2 instance, redis ${REDIS_URL ? 'có' : 'không'}`)
while (Date.now() - t0 < SECONDS * 1000) {
  const tick = Date.now()
  const due = Math.floor(((tick - t0) / 1000) * RATE) - sent
  for (let i = 0; i < due; i++) {
    const p = one().finally(() => inflight.delete(p))
    inflight.add(p)
  }

  const halfway = tick - t0 > (SECONDS * 1000) / 2
  if (!midDone && halfway) {
    midDone = true
    console.log('MID_CMD:', MID_CMD)
    try {
      execSync(MID_CMD)
    } catch (e) {
      console.error(e.message)
    }
  }

  if ((tick - t0) % 60_000 < 10) {
    console.log(`${Math.round((tick - t0) / 1000)}s: ${sent} beacon, ${inflight.size} đang gửi`)
  }
  await new Promise((r) => setTimeout(r, 10))
}
await Promise.all(inflight)
const elapsed = (Date.now() - t0) / 1000

// SIGTERM cả hai: mỗi instance xả hàng đợi + lô rồi mới báo stats và thoát
const stats = await Promise.all(procs.map((p) => new Promise((res) => {
  p.once('message', res)
  p.kill('SIGTERM')
})))

lat.sort((a, b) => a - b)
const srv = stats.flatMap((s) => s.lat).sort((a, b) => a - b)
const pq = (arr, q) => arr[Math.floor(arr.length * q)]?.toFixed(1)
const p = (q) => pq(srv, q)
const [agg] = await db.collection('sessions').aggregate([
  {
    $group: {
      _id: null,
      sessions: { $sum: 1 },
      pageviews: { $sum: '$pageviews' },
      wd: { $sum: { $ifNull: ['$signals.client．webdriver', 0] } },
    },
  },
]).toArray()
const firstSeenDay = { $dateToString: { format: '%Y-%m-%d', date: { $toDate: { $toLong: '$firstSeen' } } } }
const byDay = await db.collection('sessions').aggregate([
  { $match: { typeRank: { $gte: 0 } } },
  { $group: { _id: { day: firstSeenDay, type: '$type' }, n: { $sum: 1 } } },
]).toArray()
const daily = await db.collection('dailyStats').find().toArray()
const want = Object.fromEntries(byDay.map((r) => [`${r._id.day}/${r._id.type}`, r.n]))
const got = Object.fromEntries(daily.flatMap((d) =>
  Object.entries(d)
    .filter(([k, v]) => typeof v == 'number' && v !== 0)
    .map(([k, v]) => [`${d.day}/${k}`, v])))
const dropped = stats.reduce((a, s) => a + s.stats.dropped, 0)
const mismatch = stats.reduce((a, s) => a + s.stats.sessionMismatch, 0)

const checks = [
  [
    `p95 ở server < 20 ms (p50 ${p(0.5)}, p95 ${p(0.95)}, p99 ${p(0.99)} ms; ` +
      `phía generator, gồm cả trễ của chính nó: p95 ${pq(lat, 0.95)} ms)`,
    Number(p(0.95)) < 20,
  ],
  [`mọi request 204 (khác 204: ${non204}, lỗi mạng: ${failed})`, non204 === 0 && failed === 0],
  [`không beacon bị bỏ (dropped ${dropped}, sessionMismatch ${mismatch})`, dropped === 0 && mismatch === 0],
  [`Σ pageviews = beacon load (${agg?.pageviews} / ${loads})`, agg?.pageviews === loads],
  [`Σ client.webdriver = beacon webdriver (${agg?.wd} / ${webdrivers})`, agg?.wd === webdrivers],
  [
    `dailyStats khớp sessions (${JSON.stringify(got)} vs ${JSON.stringify(want)})`,
    JSON.stringify(Object.entries(got).sort()) === JSON.stringify(Object.entries(want).sort()),
  ],
]
const perSec = (sent / elapsed).toFixed(0)
const errors = stats.map((s) => s.errors).join(' + ')
console.log(
  `\n${sent} beacon trong ${elapsed.toFixed(0)}s (${perSec}/s), ${agg?.sessions} session; lỗi onError: ${errors}`,
)
for (const [name, ok] of checks) console.log(ok ? 'ĐẠT ' : 'TRƯỢT', name)
await client.close()
process.exit(checks.every(([, ok]) => ok) ? 0 : 1)
