// mvp2/03 §2: PoW kiểu ALTCHA — tìm n ∈ [0, max] để sha256(salt + n) = challenge, chạy trong Web Worker bằng crypto.subtle.
// Băm theo lô 500 lời hứa song song: nhanh hơn nhiều so với await từng cái.
const W = `onmessage=async e=>{let[s,t,m]=e.data,x=new TextEncoder,h=t.match(/../g).map(b=>parseInt(b,16));for(let n=0;n<=m;n+=500){let a=[];for(let i=n;i<=Math.min(n+499,m);i++)a.push(crypto.subtle.digest('SHA-256',x.encode(s+i)));let r=await Promise.all(a);for(let j=0;j<r.length;j++){let d=new Uint8Array(r[j]),k=0;while(k<32&&d[k]==h[k])k++;if(k==32)return postMessage(n+j)}}postMessage(-1)}`

const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000))

// Giải một bài và nộp. Trả token; null = không giải được; false = server từ chối lời giải.
async function solve(path, siteId, sid, c) {
  if (!c?.challenge) return null
  const url = URL.createObjectURL(new Blob([W], { type: 'text/javascript' }))
  let w, number
  try {
    w = new Worker(url)
    number = await new Promise((res, rej) => { w.onmessage = (e) => res(e.data); w.onerror = rej; w.postMessage([c.salt, c.challenge, c.maxNumber]) })
  } finally {
    w?.terminate()
    URL.revokeObjectURL(url)
  }
  if (number < 0) return null
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ siteId, sessionId: sid, salt: c.salt, number, signature: c.signature, exp: c.exp }) })
  return r.ok ? (await r.json()).token : false
}

/** Trả token clearance, hoặc null (không hỗ trợ / bị từ chối). Không bao giờ throw, không hiện UI. */
export async function solveChallenge(path, siteId, sessionId) {
  try {
    if (!path || !self.crypto?.subtle || !self.Worker) return null
    const get = (q) => fetch(`${path}?site=${encodeURIComponent(siteId)}${q}`).then((r) => (r.ok ? r.json() : null))
    // Session chưa được ghi (beacon load chưa xử lý xong) → thử lại tối đa 2 lần, rồi xin bài không session (ad-blocker chặn endpoint)
    let c, sid = sessionId
    for (let i = 0; i < 3; i++) {
      c = await get('&s=' + sid)
      if (c?.retryAfter == null) break
      if (i < 2) await sleep(c.retryAfter)
    }
    if (c?.retryAfter != null) { sid = undefined; c = await get('') }
    let t = await solve(path, siteId, sid, c)
    // Session lệch ASN / UA (đổi Wi-Fi ↔ 4G, "trang cho máy tính"): không được cấp theo session → bài không session (mvp2/02 §1)
    if (t === false && sid) t = await solve(path, siteId, undefined, await get(''))
    return t || null
  } catch {
    return null
  }
}
