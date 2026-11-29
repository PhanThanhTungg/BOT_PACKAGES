// mvp2/07 §2 — store Mongo tham chiếu cho nhiều instance bot-server. Mọi lần ghi là toán tử nguyên tử của Mongo;
// logic chấm điểm ở package.
// Gom trong mỗi instance theo lô `batchMs` (mặc định 1 giây):
//   bước 1: một bulkWrite({ ordered: false }) các updateOne upsert (update pipeline) + một find đọc lại
//   bước 2: một bulkWrite $max điểm cho session không đổi nhãn; findOneAndUpdate { typeRank: { $lt } } riêng cho
//   session cần nâng nhãn
// Đặt `concurrency` của createBotServer ≥ beacon/giây × batchMs (README bot-server).

const DAY = 864e5
// Khoá signals / counters có dấu chấm (`client.webdriver`) — Mongo hiểu dấu chấm là lồng → thay bằng dấu chấm
// full-width khi lưu
const enc = (k) => k.replace(/\./g, '．').replace(/^\$/, '＄')
const dec = (k) => k.replace(/．/g, '.').replace(/^＄/, '$')
const decMap = (o) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [dec(k), v]))
// Giá trị từ beacon (UA, IP…) vào update pipeline phải bọc $literal: chuỗi bắt đầu bằng `$` sẽ bị hiểu là đường dẫn field
const lit = (v) => ({ $literal: v ?? null })
const keep = (f, v) => ({ $ifNull: ['$' + f, lit(v)] }) // như $setOnInsert
const add = (path, n) => ({ $add: [{ $ifNull: ['$' + path, 0] }, n] }) // như $inc
const idOf = (siteId, sessionId) => `${siteId}:${sessionId}`
const DUP = 11000

function toSession(doc) {
  if (!doc) return null
  const { _id, lastSeenAt, ...s } = doc
  return { ...s, signals: decMap(s.signals), counters: decMap(s.counters) }
}

// Bước 1 cho một delta của mergeSession (packages.md §5)
function pipeline(d) {
  const set = {
    siteId: keep('siteId', d.siteId),
    sessionId: keep('sessionId', d.sessionId),
    visitorId: keep('visitorId', d.visitorId),
    ip: keep('ip', d.ip),
    ua: keep('ua', d.ua),
    v: keep('v', d.v),
    asn: keep('asn', d.asn),
    asnOrg: keep('asnOrg', d.asnOrg),
    country: keep('country', d.country),
    type: keep('type', null),
    typeRank: keep('typeRank', -1),
    score: keep('score', 0),
    pageviews: add('pageviews', d.pageviews ?? 0),
    leaves: add('leaves', d.leaves ?? 0),
    // mvp4/02 §2
    navLoads: add('navLoads', d.navLoads ?? 0),
    directLoads: add('directLoads', d.directLoads ?? 0),
    firstSeen: { $min: [{ $ifNull: ['$firstSeen', d.firstSeen] }, d.firstSeen] },
    lastSeen: { $max: [{ $ifNull: ['$lastSeen', d.lastSeen] }, d.lastSeen] },
    // mvp2/01 §2: thêm ASN, tối đa 5 phần tử — $addToSet không giới hạn được kích thước
    asns: d.asn == null ? { $ifNull: ['$asns', []] } : {
      $let: {
        vars: { a: { $ifNull: ['$asns', []] } },
        in: {
          $cond: [
            { $or: [{ $in: [lit(d.asn), '$$a'] }, { $gte: [{ $size: '$$a' }, 5] }] },
            '$$a',
            { $concatArrays: ['$$a', [lit(d.asn)]] },
          ],
        },
      },
    },
  }

  // mvp2/06: của beacon load đầu tiên
  for (const f of ['headerSig', 'client', 'tz']) {
    if (d[f] !== undefined) set[f] = keep(f, d[f])
  }
  if (d.verifiedBot) set.verifiedBot = lit(d.verifiedBot)
  // mvp3/02 §1: nối bx của page view, giữ 10 phần tử đầu (server đã bỏ bx rỗng)
  if (d.bx) set.bx = { $slice: [{ $concatArrays: [{ $ifNull: ['$bx', []] }, [lit(d.bx)]] }, 10] }
  for (const [k, n] of Object.entries(d.signals ?? {})) set['signals.' + enc(k)] = add('signals.' + enc(k), n)
  for (const [k, n] of Object.entries(d.counters ?? {})) set['counters.' + enc(k)] = add('counters.' + enc(k), n)

  return [
    { $set: set },
    // lastSeenAt: Date cho TTL index
    { $set: { lastSeenAt: { $toDate: { $toLong: '$lastSeen' } } } },
  ]
}

// Gom các lệnh trong `ms`, chạy run(datas) một lần, trả kết quả theo thứ tự
function batcher(ms, run) {
  let items = []
  let timer = null
  const inflight = new Set()
  const flush = () => {
    clearTimeout(timer)
    timer = null
    const batch = items
    items = []
    if (!batch.length) return Promise.resolve()

    const p = run(batch.map((x) => x.data)).then(
      (out) => batch.forEach((x, i) => x.res(out[i])),
      (e) => batch.forEach((x) => x.rej(e)),
    ).finally(() => inflight.delete(p))
    inflight.add(p)
    return p
  }
  return {
    push: (data) => new Promise((res, rej) => {
      items.push({ data, res, rej })
      timer ??= setTimeout(flush, ms)
    }),
    drain: async () => {
      await flush()
      await Promise.all(inflight)
    },
  }
}

/**
 * db: Db của driver `mongodb`. Trả store (packages.md §5) + close() (ghi nốt lô, gọi sau bot.close()) + ensureIndexes()
 * + idle() / markLogged() cho job features (examples/express-demo/features.js).
 */
export function mongoStore({ db, collection = 'sessions', batchMs = 1000 }) {
  const sessions = db.collection(collection)

  // Index của `writeErrors` trùng khoá: sessionId đã có với UA khác (filter { _id, ua } không khớp → upsert trùng _id)
  async function bulk(ops) {
    if (!ops.length) return new Set()
    try {
      await sessions.bulkWrite(ops, { ordered: false })
      return new Set()
    } catch (e) {
      const errs = [e.writeErrors ?? []].flat()
      if (!errs.length || errs.some((w) => w.code !== DUP)) throw e
      return new Set(errs.map((w) => w.index))
    }
  }

  const merges = batcher(batchMs, async (deltas) => {
    const ops = deltas.map((d) => ({
      updateOne: { filter: { _id: idOf(d.siteId, d.sessionId), ua: d.ua }, update: pipeline(d), upsert: true },
    }))
    const failed = await bulk(ops)

    // Trùng khoá cũng xảy ra khi instance khác vừa tạo đúng session này (cùng UA) → thử lại một lần; vẫn trùng = lệch UA
    for (const i of failed) {
      try {
        await sessions.updateOne(ops[i].updateOne.filter, ops[i].updateOne.update, { upsert: true })
        failed.delete(i)
      } catch (e) {
        if (e.code !== DUP) throw e
      }
    }

    const ids = [...new Set(ops.map((o) => o.updateOne.filter._id))]
    const found = await sessions.find({ _id: { $in: ids } }).toArray()
    const docs = new Map(found.map((d) => [d._id, d]))
    // shortcut: mọi beacon của cùng session trong một lô nhận cùng bản ghi sau lô (2 beacon load trong 1 giây đều
    // thấy pageviews = 2, nên bộ đếm "session mới" của package bỏ sót session đó) — tách lô theo session nếu số liệu
    // rate.sessions-per-ip lệch
    return ops.map((o, i) => (failed.has(i) ? null : toSession(docs.get(o.updateOne.filter._id))))
  })

  const scores = batcher(batchMs, async (items) => {
    const max = new Map()
    for (const { _id, score } of items) max.set(_id, Math.max(max.get(_id) ?? 0, score))
    const ops = [...max].map(([_id, score]) => ({ updateOne: { filter: { _id }, update: { $max: { score } } } }))
    await sessions.bulkWrite(ops, { ordered: false })
    return []
  })

  return {
    async getSession(siteId, sessionId) {
      return toSession(await sessions.findOne({ _id: idOf(siteId, sessionId) }))
    },

    mergeSession: (d) => merges.push(d),

    async raiseType(session, newType, newRank, newScore) {
      const _id = idOf(session.siteId, session.sessionId)
      if (newRank <= session.typeRank) {
        await scores.push({ _id, score: newScore })
        return null
      }

      // Chỉ một lần ghi thắng được điều kiện $lt → onSessionChange không bị gọi trùng giữa các instance
      const before = await sessions.findOneAndUpdate(
        { _id, typeRank: { $lt: newRank } },
        { $set: { type: newType, typeRank: newRank }, $max: { score: newScore } },
        { returnDocument: 'before' },
      )
      if (before) return { prevType: before.typeRank === -1 ? null : before.type }

      // instance khác đã nâng trước
      await sessions.updateOne({ _id }, { $max: { score: newScore } })
      return null
    },

    async findLatestByVisitor(siteId, visitorId, sinceMs) {
      const filter = { siteId, visitorId, lastSeen: { $gte: sinceMs } }
      return toSession(await sessions.findOne(filter, { sort: { lastSeen: -1 } }))
    },

    /** Ghi nốt các lô đang chờ. Gọi sau `await bot.close()`. */
    async close() {
      await merges.drain()
      await scores.drain()
    },

    async ensureIndexes() {
      await sessions.createIndexes([
        { key: { siteId: 1, visitorId: 1, lastSeen: -1 } },
        { key: { featuresLoggedAt: 1, lastSeen: 1 } }, // mvp2/06 §3
        { key: { lastSeenAt: 1 }, expireAfterSeconds: (30 * DAY) / 1000 }, // 00 §5: giữ 30 ngày
      ])
    },

    /** mvp2/06 §3: session có lastSeen < before và chưa có featuresLoggedAt. */
    async idle(before, limit = 1000) {
      const docs = await sessions.find({ featuresLoggedAt: null, lastSeen: { $lt: before } }).limit(limit).toArray()
      return docs.map(toSession)
    },

    async markLogged(s, at) {
      await sessions.updateOne({ _id: idOf(s.siteId, s.sessionId) }, { $set: { featuresLoggedAt: new Date(at) } })
    },
  }
}

/**
 * mvp2/07 §2: onSessionChange → dailyStats theo ngày firstSeen (UTC) của session. Lần đầu chỉ +1 loại mới;
 * về sau −1 loại cũ, +1 loại mới.
 * raiseType chỉ thắng một lần mỗi lần đổi nhãn nên không đếm trùng giữa các instance.
 */
export function dailyStats(db, { collection = 'dailyStats' } = {}) {
  const stats = db.collection(collection)
  return async (session, prevType) => {
    const day = new Date(session.firstSeen).toISOString().slice(0, 10)
    const $inc = { [session.type]: 1, ...(prevType && { [prevType]: -1 }) }
    const _id = `${session.siteId}:${day}`
    await stats.updateOne({ _id }, { $inc, $setOnInsert: { siteId: session.siteId, day } }, { upsert: true })
  }
}
