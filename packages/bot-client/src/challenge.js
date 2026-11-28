// mvp2/03 §2: PoW kiểu ALTCHA — tìm n ∈ [0, max] để sha256(salt + n) = challenge, chạy trong Web Worker bằng crypto.subtle.
// Không phụ thuộc biến ngoài: chuỗi hoá để chạy trong Worker. Băm theo lô 500 lời hứa song song: nhanh hơn nhiều so với
// await từng cái.
function pow() {
  onmessage = async (e) => {
    const [salt, challenge, max] = e.data
    const enc = new TextEncoder()
    const target = challenge.match(/../g).map((b) => parseInt(b, 16))
    const hit = (digest) => new Uint8Array(digest).every((b, k) => b === target[k])

    for (let n = 0; n <= max; n += 500) {
      const batch = []
      for (let i = n; i <= Math.min(n + 499, max); i++) batch.push(crypto.subtle.digest('SHA-256', enc.encode(salt + i)))
      const j = (await Promise.all(batch)).findIndex(hit)
      if (j >= 0) return postMessage(n + j)
    }
    postMessage(-1)
  }
}
const WORKER = `(${pow})()`

const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000))

async function work(c) {
  const url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }))
  let w
  try {
    w = new Worker(url)
    return await new Promise((res, rej) => {
      w.onmessage = (e) => res(e.data)
      w.onerror = rej
      w.postMessage([c.salt, c.challenge, c.maxNumber])
    })
  } finally {
    w?.terminate()
    URL.revokeObjectURL(url)
  }
}

// Giải một bài và nộp. Trả token; null = không giải được; false = server từ chối lời giải.
async function solve(path, siteId, sid, c) {
  if (!c?.challenge) return null
  const number = await work(c)
  if (number < 0) return null

  const r = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ siteId, sessionId: sid, salt: c.salt, number, signature: c.signature, exp: c.exp }),
  })
  return r.ok ? (await r.json()).token : false
}

/** Trả token clearance, hoặc null (không hỗ trợ / bị từ chối). Không bao giờ throw, không hiện UI. */
export async function solveChallenge(path, siteId, sessionId) {
  try {
    if (!path || !self.crypto?.subtle || !self.Worker) return null
    const get = (q) => fetch(`${path}?site=${encodeURIComponent(siteId)}${q}`).then((r) => (r.ok ? r.json() : null))

    // Session chưa được ghi (beacon load chưa xử lý xong) → thử lại tối đa 2 lần,
    // rồi xin bài không session (ad-blocker chặn endpoint)
    let c
    let sid = sessionId
    for (let i = 0; i < 3; i++) {
      c = await get('&s=' + sid)
      if (c?.retryAfter == null) break
      if (i < 2) await sleep(c.retryAfter)
    }
    if (c?.retryAfter != null) {
      sid = undefined
      c = await get('')
    }

    let token = await solve(path, siteId, sid, c)
    // Session lệch ASN / UA (đổi Wi-Fi ↔ 4G, "trang cho máy tính"): không được cấp theo session
    // → bài không session (mvp2/02 §1)
    if (token === false && sid) token = await solve(path, siteId, undefined, await get(''))
    return token || null
  } catch {
    return null
  }
}
