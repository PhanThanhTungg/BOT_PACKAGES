# @phanthanhtungg/bot-server

> **`trust proxy`**: mọi thứ theo IP (hạn mức, cờ bẫy, uy tín IP, ràng buộc clearance) dùng `req.ip`. Đặt đúng **số hop** proxy của bạn (`app.set('trust proxy', 1)` sau một load balancer / CDN), **không** dùng `true`: khi đó `req.ip` lấy từ `X-Forwarded-For` do client tự gửi → né mọi hạn mức theo IP, gắn cờ bẫy cho IP người khác. Package tự kiểm trên 1.000 beacon hợp lệ đầu: > 50% IP private (`10.`, `172.16–31.`, `192.168.`, `127.`, `100.64/10`, `169.254/16`, `fc00::/7`…) → `onError` + tắt mọi thứ theo IP; > 50% IP datacenter, hoặc có `X-Forwarded-For` mà `req.ip` không phải mục đầu (Cloudflare / Fastly / Akamai không nằm trong danh sách datacenter) → `onError` (thường là CDN đứng trước mà thiếu `trust proxy`). Endpoint beacon nên đặt tên trung tính (vd. `/e`, không chứa `bot` / `track`) để ad-blocker không chặn.

## Thay đổi hành vi (MVP2.1)

Bản patch `1.0.x` đổi hành vi Web Bot Auth, đọc trước khi nâng cấp:

- **Chữ ký Web Bot Auth sai / hết hạn không còn là `bot`.** Trước: `ua.fake-good-bot` (100) → `bot`. Nay: `agent.signature-invalid` (0, môi trường), xét tiếp như request không ký (luật UA, header, IP). Proxy đổi `Host` hay cắt header `Signature*` từng làm ChatGPT agent thật bị gắn `bot`; còn kẻ giả mạo chỉ cần bỏ chữ ký là né được, nên phạt nặng không thêm bảo vệ.
- **Site không khai `origins` → không xét Web Bot Auth** (như không ký: không `good-bot`, không `agent.signature-invalid`), `onError` nhắc một lần / site. Trước: tính `@authority` từ header `Host`, nên request đã ký của agent phát lại sang site khác kèm `Host` giả vẫn ra `good-bot`. Muốn nhận diện agent có chữ ký: khai **đủ mọi host** trong `origins` (xem [Web Bot Auth](#uy-tín-ip-geoip-tor-dải-ip-cloud-web-bot-auth)).
- Tín hiệu mới `client.touch-mismatch`, `client.state-changed`, `behavior.click-teleport` có trọng số mặc định **0** (chỉ nằm trong `reasons`) cho tới bản minor bật trọng số của MVP2.1 (dự kiến `1.2.0`; `1.1.0` dự kiến là bản bật trọng số MVP3). Đo / thử với trọng số thật: `weights: { 'behavior.click-teleport': 50, … }`.

## Hành vi chi tiết (MVP3, shadow): `behaviorDetail`

- Client `init({ behaviorDetail: true })` (script tag: `data-behavior-detail`) thu thống kê chuột / phím / cuộn của từng page view, gửi trong `bx` của beacon `leave`. Không toạ độ, không phím đã gõ. **Tắt mặc định**: thống kê nhịp gõ phím có thể bị coi là sinh trắc hành vi, chỉ bật khi pháp lý của bạn đồng ý. `consent()` trả `false` thì không thu, dù đã bật option.
- Server không cần cấu hình: có `bx` thì chấm, không có thì bỏ qua. Tín hiệu `behavior.robotic-mouse` / `synthetic-input` / `robotic-typing` / `uniform-scroll` có trọng số **0** (chỉ nằm trong `reasons`) cho tới bản minor bật trọng số của MVP3.
- **Store tự viết:** `mergeSession` phải nối `delta.bx` vào `session.bx`, giữ 10 phần tử đầu (xem `examples/mongo-store`). Không làm thì mất `bx`, không lỗi.

## GPU lệch nền tảng (MVP4, shadow): `client.gpu-mismatch`

- Anti-detect browser (GoLogin, AdsPower…) giả UA / fingerprint nhất quán nhưng WebGL vẫn lộ GPU của máy thật: hồ sơ khai Windows chạy trên Mac báo `Apple M2`. Server so `renderer` (đã thu từ MVP1) với hệ điều hành của UA, chỉ bắt cặp chắc chắn mâu thuẫn. Trọng số **0** tới bản minor bật trọng số của MVP4; cùng họ `ua` với `client.platform-mismatch`.
- Không xét renderer phần mềm (`SwiftShader`, `llvmpipe`: đã có `client.headless-renderer`) và máy ảo / VDI (`Parallels`, `VMware`, `VirtualBox`, `Microsoft Basic Render`): Windows trong Parallels trên Mac là người thật.

## Mẫu điều hướng (MVP4, shadow): `nav.direct-entry`

- `bot-client` gửi `nav` (loại điều hướng theo Navigation Timing: `navigate` / `reload` / `back_forward` / `prerender`) trong beacon load đầu tiên của trang; load của SPA và bfcache không có `nav`. Không gửi URL.
- Server đếm `session.navLoads` (load có `nav`) và `session.directLoads` (load `navigate` mà `referrerHost` không thuộc `origins` của site, kể cả rỗng). Session có `navLoads ≥ 5` và gần như mọi trang đều vào thẳng → `nav.direct-entry` (trọng số **0** tới bản minor bật trọng số của MVP4). Bắt crawler trình duyệt đi theo danh sách URL bằng `page.goto` (Crawl4AI, Firecrawl, Browser Use mặc định); **né được** bằng `goto(url, { referer })` hoặc gán `location.href`, nên dữ liệu quý vẫn phải nằm sau [Chống cào nội dung](#chống-cào-nội-dung).
- Khai **đủ** `origins` (cả `www`): referrer từ host chưa khai bị coi là site ngoài. Site đặt `Referrer-Policy: no-referrer` (mặc định của `helmet`) thì mọi khách đều "vào thẳng": package tự tắt luật cho site đó (< 2% load có referrer cùng site trên ≥ 500 load / 24 giờ; mỗi session tính tối đa 5 load đầu, beacon lệch `Origin` không tính) và báo `onError`. Link nội bộ `rel=noreferrer` làm khách đi qua link đó bị tính vào thẳng.
- **Store tự viết:** `mergeSession` phải cộng dồn `delta.navLoads`, `delta.directLoads` như `pageviews`. Không làm thì luật không chạy, không lỗi.

## `resolveSite(siteId)` → `{ origins }`

- `origins`: các origin trang của site gắn script, ví dụ `['https://shop.example', 'https://www.shop.example']`. Beacon có `Origin` ngoài danh sách bị gắn `server.origin-mismatch` (40, trực tiếp) và không góp vào bộ đếm theo IP. `Origin: null` (sendBeacon trên trang `Referrer-Policy: no-referrer`, mặc định của helmet) không bị gắn tín hiệu nhưng cũng không góp vào bộ đếm theo IP.
- `https://<Host>` của chính request luôn được nhận, nên endpoint cùng domain với trang không cần khai gì thêm.
- Một `Origin` chưa khai gửi ≥ 20 beacon / 10 phút → `onError` một lần / site + origin (mỗi instance), nêu origin đó: thường là `www` / domain phụ quên khai khi endpoint khác domain.
- Web Bot Auth chỉ chạy khi có `origins`: `@authority` / `@target-uri` của chữ ký chỉ so với host (kèm port) và scheme của từng mục ở đây, không bao giờ với header `Host`.
- Trang **HTTP** (staging, `http://192.168.x.x`) phải khai rõ origin `http://…`. Không khai thì request từ trang đó bị xét như HTTPS: thiếu Sec-Fetch / Client Hints → `suspicious`. Beacon `Origin: http://<Host>` chưa khai không bị gắn `server.origin-mismatch` nhưng `onError` nhắc một lần / site; origin `http://` khác Host vẫn bị coi là lệch Origin. Request không có `Origin` / `Referer` (gõ URL, bookmark, từ trang HTTPS sang, beacon `Origin: null` của trang `Referrer-Policy: no-referrer` — mặc định của helmet) hoặc có `Referer` từ site HTTP khác chỉ được coi là HTTP khi `origins` có `http://<Host>` mà không có `https://<Host>`. Mục trong `origins` viết đúng dạng origin (không `/` cuối, không port mặc định); sau reverse proxy phải giữ header `Host` gốc (nginx: `proxy_set_header Host $host`), không thì trang HTTP bị xét như HTTPS.
- Bộ đếm theo IP gom IPv6 về /64.

## Chấm điểm

Mỗi session có một nhãn, chỉ nâng không hạ: `human` < `suspicious` < `declared-bot` < `bot` < `good-bot` (xác thực DNS luôn thắng). Đọc qua `getVerdict()` hoặc `onSessionChange(session, prevType)`; lần phân loại đầu có `prevType = null`. Beacon xử lý song song nên `onSessionChange` của cùng session có thể đến sai thứ tự: chỉ ghi đè nhãn đã lưu khi `session.typeRank` mới lớn hơn.

- `bot` cần `score ≥ 70`, tín hiệu **trực tiếp** ≥ 40 và đến từ ≥ 2 họ khác nhau, hoặc một tín hiệu trực tiếp ≥ 70. Tín hiệu môi trường (DevTools, máy ảo, IP dùng chung…) chỉ góp điểm, một mình không bao giờ ra `bot`.
- `weights: { [id]: số }` ghi đè trọng số (0 = tắt, vẫn nằm trong `reasons`). `thresholds` mặc định `{ bot: 70, suspicious: 40, direct: 40, directFamilies: 2 }`, ghi đè từng khoá.
- Tín hiệu MVP2.1 chưa bật (trọng số mặc định 0 tới bản minor bật trọng số của MVP2.1, dự kiến `1.2.0`, xem [Thay đổi hành vi](#thay-đổi-hành-vi-mvp21)): `client.touch-mismatch` (UA mobile mà không cảm ứng, họ `ua`), `client.state-changed` (phần cứng đổi giữa các lần tải trang trong một tab, họ `tamper`), `behavior.click-teleport` (click mà con trỏ nhảy thẳng tới đích, xem [`protectForms()`](#bẫy-trong-form-botprotectforms)). Trọng số thật khi bật: 50, trực tiếp.
- Bảng trọng số, nhóm, họ: [requirements/mvp1/06-scoring.md](../../requirements/mvp1/06-scoring.md) + [requirements/mvp2/08-scoring.md](../../requirements/mvp2/08-scoring.md) §1. Tín hiệu mạng (`ip.*`, `client.tz-*`) và mọi bộ đếm theo IP là môi trường: người dùng VPN / Tor / VDI tối đa `suspicious`.
- Session gắn với trình duyệt tạo ra nó: beacon mang `sessionId` đã có nhưng UA khác bị bỏ (`stats.sessionMismatch`). Khi hỏi nhãn cho một request, truyền `getVerdict({ siteId, sessionId, ua, ip })`: UA khác, hoặc ASN (khi có GeoIP) khác ASN lúc tạo session → `null`, như không có session (người đổi Wi-Fi ↔ 4G giữa chừng chỉ bị challenge).

### Tín hiệu của bạn: `extraSignals` + `addSignals()`

Nạp tín hiệu package cố ý không tự làm (sự kiện giỏ hàng / thanh toán, điểm bot của CDN / WAF, JA4…). Mỗi id phải khai trước:

```js
const bot = createBotServer({ …, extraSignals: {
  'shop.payment-attempts': { weight: 60, group: 'direct', family: 'payment' },
  'shop.payment-attempts-high': { weight: 80, group: 'direct', family: 'payment' },  // cùng họ → chỉ tính cái nặng nhất
  'cf.bot-score-low': { weight: 40, group: 'env' },  // bộ đếm theo IP / điểm từ bên ngoài: khai 'env'
} })

await bot.addSignals({ siteId, sessionId, signals: ['shop.payment-attempts-high'] })  // → { type, score, reasons } | null
// Không có session (đơn hàng, request lẻ): cf-bot-score của Cloudflare
await bot.checkRequest({ siteId, ip, headers, signals: Number(req.get('cf-bot-score')) < 30 ? ['cf.bot-score-low'] : [] })  // → { type, score, reasons, agent? }
```

- `signals`: mảng id hoặc `{ id: số }`. Id chưa khai, hoặc trùng id của package → bỏ qua, báo `onError`.
- Cùng luật như tín hiệu có sẵn: gộp họ, nhóm `direct` / `env` (môi trường một mình không bao giờ ra `bot`), ngưỡng; `weights` ghi đè được.
- `addSignals` ghi vào session rồi chấm lại ngay → có thể nâng nhãn, `onSessionChange` gọi khi nhãn đổi. Bộ đếm riêng của bạn tự đếm (có thể dùng chung Redis).

## Gắn nhãn request API: `bot.middleware()`

```js
app.use('/api', bot.middleware({
  siteId: 'demo',                                   // hoặc (req) => siteId
  skip: (req) => req.path.startsWith('/webhook/'),  // webhook, app mobile, công cụ giám sát của bạn → type 'skipped'
  // Mặc định 120 lượt / phút / route / session và 600 / phút / route / IP — cố ý cao cho autocomplete, giỏ hàng, polling.
  // Siết route nhạy cảm, tắt (null) route gọi dồn dập:
  apiRateLimit: (req) => (req.path === '/login' ? { session: 10, ip: 100 } : req.path === '/poll' ? null : undefined),
}))
app.post('/api/login', (req, res) => {
  const { type, cleared, reasons } = req.bot
  if (type === 'bot') return res.sendStatus(403)
  // api.burst-session (40) một mình chỉ là suspicious → phải tự chặn, không thì một clearance gọi không giới hạn tốc độ
  if (reasons.includes('api.burst-session')) return res.sendStatus(429)
  // Route nhạy cảm (login / signup / checkout): đòi clearance cả với human — session human tạo được bằng beacon giả
  // (giá trị client do client tự khai), không đòi PoW thì bot vào thẳng. Bài human giải ngầm < 0,3 s, 30 phút một lần.
  if (!cleared) return res.status(401).json({ challenge: true })
  // … đăng nhập
})
```

- **Chỉ mount lên route do trình duyệt của site gọi.** Webhook (Stripe, PayPal…) và app mobile không có session, UA là thư viện HTTP (`okhttp`…) → `unknown` / `bot`. Ngoại lệ nằm trong route đã mount thì đưa vào `skip`.
- **`apiRateLimit`** sinh `api.burst-session` (40, trực tiếp) khi một session vượt ngưỡng trên một route, `api.burst-ip` (40, môi trường) khi một IP vượt. Đặt ngưỡng chặt cho login; route autocomplete / polling để mặc định hoặc `null`. Một mình chúng không ra `bot` → route nhạy cảm trả `429` khi có `api.burst-session` (ví dụ trên).
- Luôn gắn `req.bot = { type, score, reasons, cleared, agent? }`, không bao giờ `null`, không tự chặn. `agent: true` khi `type = good-bot` nhờ chữ ký Web Bot Auth của một agent hành động thay người (ChatGPT agent…); bot tìm kiếm / crawler đã xác thực không có `agent`. `type` ∈ `human` · `suspicious` · `declared-bot` · `bot` · `good-bot` · `unknown` (không có session hợp lệ, reason `api.no-session`) · `skipped`.
- Mỗi request: luật UA + header + uy tín IP (như `checkRequest()`), tần suất theo route, rồi session từ header `X-Bot-Session` hoặc cookie `_bds` — chỉ dùng khi cùng UA (và cùng ASN lúc tạo nếu có GeoIP), lệch → `api.session-mismatch`. Tín hiệu của request chỉ nằm trong `req.bot`, không ghi vào session.
- Phía trình duyệt: `fetch('/api/…', { headers: bot.headers() })` (API khác origin phải cho phép `Access-Control-Allow-Headers: X-Bot-Session`); form POST thường thì bật cookie: `init({ cookie: true })` (script tag: `data-cookie`) ghi `_bds` (cookie phiên, `Path=/`, `SameSite=Lax`, `Secure`, theo consent như `localStorage`). Không có cookie thì login dạng form POST luôn ra `unknown`.
- Người thật gọi API trong ~1–2 giây đầu sau khi tải trang (beacon chưa xử lý xong) cũng là `unknown` → chỉ challenge, đừng chặn.
- **Ad-blocker chặn `<endpoint>`** (`/bd/e`): người thật không có session → `unknown`. Không bao giờ chặn `unknown`, chỉ challenge.
- **Automation hợp lệ của chính site** (uptime monitor, test E2E, công cụ marketing): đưa vào `skip` theo điều kiện **hẹp nhất có thể** — route + header bí mật, hoặc route + IP riêng của máy monitor. Không allowlist cả một ASN hay một IP dùng chung (CGNAT, VPN, iCloud Private Relay): bot đi qua cùng mạng đó cũng được miễn.
- **Tor / Mullvad Browser**: luôn lệch múi giờ hoặc để UTC, luôn có tín hiệu IP môi trường → tối đa `suspicious` → challenge, không chặn.
- **AI agent** — danh tính không phải ý định. Gợi ý ở route nhạy cảm:

| Điều kiện | Gợi ý |
|---|---|
| `type = good-bot`, `agent = true`, có `api.burst-session` hoặc `auth.multi-key-session` | `429` / `403`: danh tính đã rõ không có nghĩa là được dò mật khẩu |
| `type = good-bot`, `agent = true`, route login / thanh toán | Tự quyết theo chính sách: cho qua (người dùng nhờ agent mua hộ) hoặc đòi người dùng xác nhận |
| `type = good-bot`, không có `agent` | Bot tìm kiếm / crawler đã xác thực |
| Có `behavior.click-teleport`, không chữ ký | Agent không tự khai **hoặc** người dùng công nghệ hỗ trợ (Voice Control, Remote Desktop, bút Wacom) → **chỉ challenge**, không chặn |

## Dò mật khẩu: `bot.reportOutcome()`

Dò mật khẩu phân tán xoay hàng nghìn IP, mỗi IP / session vài request nên `api.burst-*` không thấy. Package không biết login đúng hay sai → site báo lại.

```js
createBotServer({ …, onAuthAttack: ({ siteId, route, attempts, failRatio }) => alert(…) })
app.use('/api', express.json(), bot.middleware({ siteId: 'demo', authKey: (req) => req.body?.email }))  // authKey tuỳ chọn, cần body đã parse
app.post('/api/login', async (req, res) => {
  const { type, cleared, reasons } = req.bot
  if (type === 'bot') return res.sendStatus(403)
  const targeted = reasons.includes('auth.key-targeted') || reasons.includes('auth.route-attack')
  // Đang bị dò: đòi clearance với mọi request vào route / tài khoản đó, kể cả human
  if ((targeted || type === 'unknown' || type === 'suspicious') && !cleared) return res.status(401).json({ challenge: true })
  const ok = await checkPassword(req.body.email, req.body.password)
  bot.reportOutcome(req, { ok, key: req.body.email })  // không throw, không chờ
  // …
})
```

| reason | Khi | Trọng số |
|---|---|---|
| `auth.multi-key-session` | Session sai trên ≥ 5 tài khoản / 10 phút (khoá bỏ dấu cách đầu / cuối, chuẩn NFC, chữ thường). Ghi vào session (chấm lại, thường thành `bot`) | 70, trực tiếp |
| `auth.multi-key-ip` | IP sai trên ≥ 20 tài khoản / 10 phút. Chỉ `req.bot` | 40, môi trường (tối đa `suspicious`) |
| `auth.key-targeted` | Tài khoản của request (cần `authKey`) bị sai từ ≥ 5 IP / 15 phút | 0 |
| `auth.route-attack` | Route ≥ 100 lượt / 15 phút, sai ≥ 60%. `onAuthAttack` tối đa 1 lần / route / 15 phút | 0 |

- `key-targeted` / `route-attack` trọng số 0 vì nói về **mục tiêu**: chủ tài khoản thật đăng nhập đúng lúc bị tấn công cũng dính → dùng để đòi `cleared`, đừng chặn.
- Có hiệu lực từ request **kế tiếp** (tính từ kết quả đã báo). Ngưỡng ghi đè bằng `authThresholds: { multiKeySession, multiKeyIp, keyTargeted, routeAttempts, routeFailRatio }`.
- Chỉ giữ `sha256(siteId + key viết thường)` trong bộ đếm có TTL ≤ 15 phút (RAM, hoặc `SADD` trên Redis); không ghi vào session / store.
- Gọi `reportOutcome` khi chưa mount `middleware()` → bỏ qua, `onError` một lần. Request bị `skip` → bỏ qua.
- Ngoài package: kiểm mật khẩu đã lộ bằng [HIBP Pwned Passwords](https://haveibeenpwned.com/API/v3#PwnedPasswords) (range API, k-anonymity, miễn phí).

## Thử thách proof-of-work + clearance

```js
createBotServer({ …, clearanceSecret: process.env.CLEARANCE_SECRET })  // chuỗi hoặc mảng (xoay khoá)
app.get('/bd/c', h.challenge); app.post('/bd/c', h.challenge)
```

```js
// Trình duyệt — init({ challengePath: '/bd/c' }) hoặc script tag data-challenge="/bd/c"
let res = await fetch('/api/login', { method: 'POST', headers: bot.headers(), body })
if (res.status === 401 && (await res.clone().json()).challenge && (await bot.challenge()))
  res = await fetch('/api/login', { method: 'POST', headers: bot.headers(), body })
```

- Không UI. `bot.challenge()` xin bài (kèm session; session chưa được ghi thì thử lại 2 lần rồi xin bài không session), giải trong Web Worker bằng `crypto.subtle`, nộp lời giải. Server cấp clearance gắn site + session (hoặc không session) + UA + ASN, thêm IP khi không session hoặc khi giải từ IP datacenter (ASN cloud quá rộng): cookie `_bdk` (`HttpOnly`, `Secure`, `SameSite=Lax`) và token trong body, `bot.headers()` gắn thêm `X-Bot-Clearance`. Trả `false` khi không có `crypto.subtle` / Worker (trang HTTP, CSP chặn `blob:` worker) — dùng CAPTCHA riêng nếu có.
- `middleware()` gắn `req.bot.cleared` và reason `challenge.passed` / `challenge.invalid` (trọng số 0). Clearance **không đổi `type` / `score`**: chỉ là cổng cho `unknown` / `suspicious`. Session bị nâng thành `bot` thì vẫn `bot`. Session `bot` / khác UA vẫn nhận bài nhưng không bao giờ được cấp.
- Độ khó `challengeDifficulty: { human: 50_000, suspicious: 500_000 }`. Bài `human` chỉ cho session `human` đã mở ≥ 10 giây (giờ server — một beacon giả là có session `human`); còn lại, kể cả không session, là `suspicious`. Độ khó theo IP trong 10 phút: × 2^(⌊a / 10⌋ + ⌊b / 50⌋), trần 1.000.000 (~1 s desktop; chưa đo trên Android tầm trung) — `a` = lời giải không session / session khác `human` / khác UA, `b` = lời giải của session `human` cùng UA (mọi tuổi: nhiều người login cùng lúc sau một IP CGNAT không làm khó nhau). IP iCloud Private Relay không đếm. Hạn `clearanceTtl: { session: 30 phút, anonymous: 10 phút }`. Bài hết hạn sau 5 phút; mỗi lời giải dùng một lần.
- `/bd/c` có hạn mức riêng / 10 phút, hai lớp: `challengeRateLimitPerIp` (mặc định 120; một `bot.challenge()` tốn 2–6) theo **IP + UA** cho lượt **không** phải session `human` cùng UA (bot proxy dân cư làm cạn hạn mức của một IP CGNAT thì chỉ UA của nó bị 403), và hạn mức chung `challengeRateLimitPerIp × 5` theo IP cho mọi lượt (xét trước khi đọc store). Người thật trên CGNAT tới ~300 lượt / IP / 10 phút mới bị 403. `resolveSite` / store lỗi → `onError` và 403, không ném. IP iCloud Private Relay: cả hai ×10.
- **Nhiều instance:** dùng chung `clearanceSecret`. Có `redis` thì lời giải đã dùng được ghi chung (`SET … NX`); không có `redis` thì lời giải gửi lại ở instance khác vẫn dùng được trong 5 phút.
- Không có `clearanceSecret` → route challenge `404`, `cleared` luôn `false`.
- `middleware({ anonymousClearance: false })`: clearance **không session** (bài giải khi chưa có session) không tính là `cleared` trên route đó, không thêm reason; chỉ clearance gắn với session đang dùng được nhận. Mặc định `true`. Dùng cho route dữ liệu quý, xem [Chống cào nội dung](#chống-cào-nội-dung).
- Thời gian giải đo trên Chrome 156 desktop (i5-14600KF), bài 500.000: trung bình 0,57 giây, chậm nhất 1,2 giây (8 lần). **Chưa đo trên Android tầm trung** (throttling CPU của DevTools không áp lên Worker); JS trên Android tầm trung thường chậm hơn 4–6 lần → 500.000 có thể vượt mục tiêu 2 giây: đo trên máy thật (`POW_HUMAN=500000 npm run demo`) rồi chỉnh `challengeDifficulty`.

## Scraper không chạy JS: `middleware({ html: true })`

```js
createBotServer({ …, onNoScriptTraffic: ({ siteId, ip, ua, pages, noAssets, noBeacon, noCookie }) => save(…) })
app.get('/_s/site.css', h.asset)  // CSS mồi — mount trước middleware HTML; đổi đường dẫn bằng option `assetPath`
app.use(bot.middleware({ siteId: 'demo', html: { cookie: true } }))  // mount trước route trả HTML; html: true nếu không cần cookie
// Layout: in req.bot.assetTag (`<link rel="stylesheet" href="/_s/site.css?r=…">`, r ngẫu nhiên mỗi lần render) vào <head>
```

- Chỉ xét `GET` có `Accept` chứa `text/html`, hoặc `Accept` trống / `*/*` mà không có `Sec-Fetch-Dest` (wget, curl, requests); còn lại → `type: 'skipped'`. Request prefetch (`Sec-Purpose` / `Purpose: prefetch`) không tính.
- IP + UA có ≥ 20 trang trong 10 phút mà không có beacon `load` nào → `req.bot.reasons` thêm `html.no-beacon` (trọng số 0). Request có `_bds` hợp lệ (khách đã có beacon) không tính vào luật này.
- **CSS mồi** (MVP4, shadow): mọi trình duyệt đồ hoạ, kể cả khi tắt JS, tải stylesheet trong `<head>`; client HTTP (`curl_cffi`, `got-scraping`, Scrapy) chỉ lấy HTML. IP + UA có ≥ 20 trang trong 10 phút mà không tải `assetPath` lần nào → `html.no-assets` (trọng số 0, luôn nhóm môi trường: không bao giờ một mình thành `bot`). Bot tự khai tên (`ua.known-bot` / `ua.ai-crawler`: coccocbot, bot xem trước link của Zalo / Facebook) không xét: đã có nhãn `declared-bot`. Xét **cả** request có `_bds` hợp lệ / IP + UA có beacon: beacon không ký nên một beacon giả không được miễn. `h.asset` trả `text/css`, `no-store`, không đọc store; IP không đáng tin / thiếu UA thì không đếm. Đường dẫn mặc định trung tính (không `bot` / `track` / `beacon`), đã dò với EasyList, EasyPrivacy và bộ lọc mặc định của uBlock (29/11/2026): không luật chung nào chặn. Khoá đếm là IP + UA, không có site: nhiều site chung một `bot-server` thì tải CSS ở một site miễn cả các site kia.
- `assetTag` mang `?r=` ngẫu nhiên mỗi lần render (không kiểm) để cache trình duyệt không trả lại CSS mồi thay server. **Loại `assetPath` khỏi cache của service worker** (Workbox `CacheFirst` cho `style` bỏ qua `no-store` và cả query nếu đặt `ignoreSearch`) **và CDN**: request không tới server thì khách thật dính `html.no-assets`.
- Có `html.no-beacon` hoặc `html.no-assets` → `onNoScriptTraffic` tối đa 1 lần / IP + UA / 10 phút, với `noAssets` / `noBeacon` (boolean) cho biết luật nào dính.
- **Chỉ báo cáo, không ghi session, không chặn**: người tắt JS, chặn script, ad-blocker chặn endpoint beacon cũng dính. Lưu lại để báo cáo "crawler không chạy JS" cùng link bẫy.
- `html: { cookie: true }` đặt cookie `_bdc` (ngẫu nhiên, cookie phiên, `HttpOnly`, `SameSite=Lax`, `Path=/`) và đếm request không mang nó: ≥ 90% không mang → hook có `noCookie: true` + reason `html.no-cookie` (chỉ xét cùng `html.no-beacon`). Tách thư viện HTTP (curl, requests, `wget --no-cookies`) khỏi người tắt JS (vẫn giữ cookie → `noCookie: false`). `wget -r` mặc định **giữ** cookie trong một lượt chạy → `noCookie: false`.
- **Không bật `cookie` trên route có cache công khai ở CDN**: CDN cache response có `Set-Cookie` là phát cùng một cookie cho mọi người.
- Chỉ thấy request trang đi qua backend có mount `bot-server`.

## Chống cào nội dung

`html.no-assets`, `nav.direct-entry`, `client.gpu-mismatch` bắt crawler để cấu hình mặc định, nhưng đều né được bằng cấu hình chung (tải mọi stylesheet, xoay IP / UA, `goto(url, { referer })`). Dữ liệu quý (giá, tồn kho) cần thêm công thức dưới. Ví dụ chạy được: `examples/express-demo` (`/api/price`, `/p/:n`).

**(a) Dữ liệu quý chỉ qua API, chỉ nhận clearance gắn session** — lớp bảo vệ chính:

```js
// Id trong query, không trong path: api.burst-session đếm theo route = path
app.get('/api/price', bot.middleware({ siteId: 'demo', anonymousClearance: false, apiRateLimit: { session: 60, ip: 300 } }), (req, res) => {
  const { type, cleared, reasons } = req.bot
  if (type === 'bot' || !cleared) return res.status(403).json({ challenge: true })
  if (reasons.includes('api.burst-session')) return res.sendStatus(429)
  res.json({ price: priceOf(req.query.id) })
})
```

```js
// Tab nền / prerender: bot-client chưa gửi beacon load (chưa có session) → chờ trang hiện rồi mới gọi API
const shown = () => document.visibilityState == 'visible' && !document.prerendering
await new Promise((r) => {
  if (shown()) return r()
  document.addEventListener('visibilitychange', () => shown() && r())
  document.addEventListener('prerenderingchange', () => shown() && r())
})
// Thử lại ĐÚNG MỘT lần — bot.challenge() có thể trả true nhờ bài không session (session chưa ghi xong) mà route không nhận
const get = () => fetch('/api/price?id=1', { headers: bot.headers() })
let r = await get()
if (r.status === 403 && (await bot.challenge())) r = await get()
if (!r.ok) showMessage('Không tải được giá. Tắt chặn script của trang này rồi tải lại.')
```

- `anonymousClearance: false`: bài không session ai cũng giải được, kể cả client HTTP không chạy JS, nên route này chỉ nhận clearance của session đang dùng (cùng UA, cùng ASN). Crawler không có session (client HTTP không giả beacon, trình duyệt chặn `bot-client`) không lấy được dữ liệu.
- **Không chặn được** crawler có session `human`: trình duyệt stealth / anti-detect chạy `bot-client` thật, hoặc client HTTP giả beacon `load` rồi tự giải PoW (SHA-256, dưới 1 giây). Chúng chỉ phải trả: giả beacon, một lời giải cho mỗi session × ASN, và `apiRateLimit` — đặt chặt cho route này. `challengeDifficulty` là option chung của `createBotServer`, tăng nó là tăng cho mọi route (đo trên điện thoại tầm thấp trước).
- Người thật bị chặn ở route này: chặn script `bot-client` (không có session), và đổi Wi-Fi ↔ 4G giữa session (session lệch ASN; tải lại trang vẫn giữ `sessionId`, mở tab mới mới hết). Chỉ đặt trên route dữ liệu quý, phần còn lại của trang vẫn hiển thị, và hiện thông báo rõ thay vì lặp.

**(b) Route HTML: client không tải CSS mồi nhận trang xác minh** (sau khi đã cài [CSS mồi](#scraper-không-chạy-js-middleware-html-true)):

```js
app.get('/p/:id', (req, res) => {
  if (req.bot.reasons.includes('html.no-assets')) {
    // Chỉ có thẻ CSS mồi + tự tải lại: trình duyệt (kể cả tắt JS) tải CSS nên lần sau qua. Không đặt PoW ở đây
    return res.status(403).set('Cache-Control', 'no-store').type('html')
      .send(`<!doctype html><meta http-equiv="refresh" content="1">${req.bot.assetTag}<p>Đang kiểm tra trình duyệt…</p>`)
  }
  res.send(render(req.params.id, req.bot.assetTag))
})
```

**(c) Fingerprint TLS (JA4)** — package không tự tính. Proxy TLS phía trước (nginx có module JA4, HAProxy + Lua) ghi JA4 vào một header do proxy đặt (luôn ghi đè header cùng tên client gửi lên), site tự so với danh sách của mình rồi nạp qua `extraSignals`:

```js
const bot = createBotServer({ …, extraSignals: { 'tls.ja4-library': { weight: 60, group: 'direct', family: 'tls' } } })
const LIBRARY_JA4 = new Set([/* JA4 của python-requests, Go net/http, curl… bạn tự thu */])

app.use('/api', bot.middleware({ siteId: 'demo' }), async (req, res, next) => {
  if (!LIBRARY_JA4.has(req.get('x-ja4'))) return next()
  // Chỉ ghi vào session middleware đã nhận (cùng UA / ASN); không session thì chấm riêng request này
  const sid = req.get('x-bot-session')
  const v = sid && !req.bot.reasons.includes('api.no-session')
    ? await bot.addSignals({ siteId: 'demo', sessionId: sid, signals: ['tls.ja4-library'] })
    : await bot.checkRequest({ siteId: 'demo', ip: req.ip, headers: req.headers, signals: ['tls.ja4-library'] })
  if (v) req.bot = { ...req.bot, type: v.type, score: v.score, reasons: v.reasons }
  next()
})
```

- `curl_cffi` / `got-scraping` giả được JA4 của Chrome: JA4 chỉ bắt thư viện không giả TLS.
- Tarpit / dữ liệu mồi trả cho bot là quyết định của site: đọc `req.bot` rồi tự xử lý, package không đụng vào nội dung.

## Bẫy trong form: `bot.protectForms()`

```js
// bot-client, sau init(). Script tag: addEventListener('DOMContentLoaded', () => self.__bd?.protectForms())
bot.protectForms('form', { mode: 'detect' })  // 'block': chặn gửi khi ô bẫy có giá trị (không thông báo)
```

```html
<form data-bot-form="login">…</form>  <!-- formType: data-bot-form; không có thì `login` nếu form có ô mật khẩu, rồi name / id -->
```

- Lúc rảnh, mỗi form được chèn một ô `<input name="bd_xxxxxx">` ẩn ngoài màn hình (`aria-hidden`, `tabindex="-1"`, `autocomplete="off"`, bỏ qua bởi 1Password / Bitwarden / LastPass). **Backend của bạn nhận thêm field `bd_*` khi form gửi đi: rỗng → bỏ qua; có giá trị → bot, trả như đã nhận nhưng đừng xử lý** — bắt được cả bot gửi bằng `form.submit()` (không có beacon):

```js
if (Object.entries(req.body ?? {}).some(([k, v]) => k.startsWith('bd_') && v)) return res.sendStatus(204)
```
- Khi gửi: beacon `form` với `{ formType, hp, fillMs, trusted, filled, ck, tp, tr }`, không gửi nội dung form. Server ghi vào session:

| reason | Khi | Trọng số |
|---|---|---|
| `form.honeypot` | Ô bẫy có giá trị | 100, trực tiếp |
| `form.untrusted-fill` | ≥ 2 ô có giá trị mà không có sự kiện trusted nào trong form | 50, trực tiếp |
| `form.fast-submit` | ≥ 2 ô có giá trị, gửi < 1,5 giây sau tương tác đầu tiên | 40, môi trường |

- Form `login` chỉ xét `form.honeypot` (trình quản lý mật khẩu điền và gửi ngay).
- `block`: ô bẫy có giá trị → `preventDefault()` + dừng lan sự kiện (handler AJAX của bạn trên form cũng không chạy); beacon vẫn gửi.
- Không bắt được ở phía client: bot POST thẳng không chạy JS (dùng `middleware()`), `form.submit()` (không có sự kiện `submit` → chỉ backend kiểm `bd_*` như trên mới thấy), form AJAX không dùng thẻ `<form>`.
- **Click dịch chuyển** (`behavior.click-teleport`, mvp2.1): `bot-client` đếm lần bấm chuột trái (`ck`), lần bấm mà con trỏ nhảy thẳng tới đích không có đường di chuột (`tp`) và chuỗi ≥ 3 lần như vậy liên tiếp (`tr`); chỉ gửi ba số, không gửi toạ độ. Bàn phím, trình đọc màn hình, cảm ứng, bút không bị đếm. Tín hiệu khi `ck ≥ 3` và `tp / ck ≥ 0,8`, hoặc `tr ≥ 1`. Không có `protectForms()` thì bộ đếm chỉ tới server cùng beacon `leave` (lúc rời trang / ẩn tab) — **muốn `middleware()` thấy tín hiệu ngay khi gửi form login / checkout thì gọi `protectForms()` cho form đó, kể cả khi không cần bẫy.** Request API **kế tiếp** sau submit chắc chắn thấy; request ngay lúc submit thì không chắc (beacon và request chạy đua). Nút gửi không nằm trong `<form>` (SPA `fetch` trong `onClick`) không có beacon `form`. Lọt: agent mô phỏng đường chuột (`mouse.move` nhiều bước, `ghost-cursor`), click bằng JS.
- Báo cáo "form bị spam": `session.counters['form:<formType>']` = số lượt gửi có tín hiệu `form.*`, `session.counters.formBlocked` = số lượt đã chặn (qua `onSessionChange` / store).

## Link bẫy

Bắt crawler đi theo mọi link (kể cả bot không chạy JS) và bot JS bấm link ẩn. Chi tiết: `requirements/mvp1/05-honeypot.md`.

**1. Mount route** (cùng `trust proxy` như endpoint beacon):

```js
app.get('/bd/t/:siteId/:token', expressHandlers(bot).trap) // luôn trả 404 rỗng, no-store
```

`trapPath` (ở đây `/bd/t`) **không nên** chứa chữ `bot`, `trap`, `honeypot`: scraper có thể lọc link theo tên. Client nhận cùng giá trị qua `trapPath` / `data-trap` và tự chèn link ẩn mang `sessionId`.

**2. Link tĩnh** cho bot không chạy JS — đặt trong template HTML của site (token cố định `s`):

```html
<a href="/bd/t/site_123/s" rel="nofollow" aria-hidden="true" tabindex="-1"
   style="position:absolute;top:-9999px;left:0">&#8203;</a>
```

**3. `robots.txt`** (không bắt buộc):

```
User-agent: *
Disallow: /bd/t/
Disallow: /bd/t/site_123/r
```

Dòng đầu để bot tốt tuân thủ không vào bẫy. Dòng thứ hai là bẫy robots.txt: không trang nào trỏ tới, ai vào là đã đọc `robots.txt` rồi cố tình vào đường bị cấm (`source = 'robots'`).

**4. Speculation Rules / prefetch:** loại `<trapPath>` khỏi rule prefetch của site. Adapter đã bỏ qua request có `Sec-Purpose` / `Purpose: prefetch`, `X-Purpose: preview`, `X-Moz: prefetch`, `Sec-Fetch-Site: cross-site` và `Sec-Fetch-Dest` khác `document` (fetch / XHR: Quicklink trên Safari prefetch link trong màn hình bằng XHR); tự gọi `bot.trapHit({ siteId, ip, ua, token })` thì phải tự lọc như vậy.

**5. Kết quả:** `onTrapHit({ siteId, ip, ua, source, verified, verifiedBot })`, `source` ∈ `js` · `static` · `robots`. Bot tốt đã xác thực DNS có `verified: true` và không bị gắn cờ. Lưu lại để báo cáo crawler (số lượt, IP / UA hàng đầu). Session bấm link JS của chính nó có `honeypot.link`; session khác cùng IP + UA có `honeypot.ip-ua`.

## Uy tín IP (GeoIP, Tor, dải IP cloud, Web Bot Auth)

```js
createBotServer({
  // bỏ trống → tự tải DB-IP Lite (xem dưới)
  geoip: { asnPath: '/var/lib/GeoIP/GeoLite2-ASN.mmdb', countryPath: '/var/lib/GeoIP/GeoLite2-Country.mmdb' },
  cacheDir: '/var/cache/bot-server', // lưu bản tốt gần nhất của mọi danh sách tải về, dùng khi khởi động lại
  // đổi sang mirror nội bộ; `false` = không gọi mạng, chỉ đọc cacheDir
  lists: {
    tor: 'https://check.torproject.org/torbulkexitlist',
    privateRelay: 'https://mask-api.icloud.com/egress-ip-ranges.csv',  // false = tắt
    botRanges: { gptbot: 'https://mirror.local/gptbot.json' },
    cloudRanges: { azure: 'https://mirror.local/ServiceTags_Public.json' },
    geo: { asn: 'https://mirror.local/asn.mmdb', country: 'https://mirror.local/country.mmdb' },
    signatureAgents: { 'https://agent.example': 'https://agent.example/.well-known/http-message-signatures-directory' },
  },
})
```

- **Không truyền `geoip`** → tự tải [DB-IP Lite](https://db-ip.com/db/lite.php) ASN + Country (mmdb, CC BY 4.0, ~10 MB gzip) mỗi tháng vào `cacheDir` (không có `cacheDir` thì chỉ giữ trong RAM, tải lại mỗi lần khởi động). Dòng ghi nguồn _"IP Geolocation by DB-IP"_ là trách nhiệm của bên dùng. `lists: false` mà `cacheDir` không có `geo-asn.mmdb` / `geo-country.mmdb` → không có tín hiệu `ip.*` theo ASN và `client.tz-mismatch`.
- **File `.mmdb` do bạn tự tải** (`geoipupdate` chạy cron với license key MaxMind của bạn); package không kèm file. Tài khoản MaxMind, cập nhật DB theo EULA và dòng ghi nguồn _"This product includes GeoLite2 data created by MaxMind, available from https://www.maxmind.com"_ là trách nhiệm của bên dùng. Cần chính xác hơn thì dùng GeoIP2 trả phí, cùng định dạng.
- Mỗi giờ kiểm `mtime`: thay file là có hiệu lực, không cần khởi động lại. Tor list tải lại mỗi 30 phút.
- Thiếu file / tải lỗi → `onError` cảnh báo, không có tín hiệu `ip.*`, mọi thứ khác vẫn chạy. `await bot.ready` nếu muốn chờ lượt nạp đầu.
- Tín hiệu (nhóm môi trường, một mình tối đa `suspicious`): `ip.datacenter` (IP thuộc dải cloud công bố — AWS, GCP, Oracle, DigitalOcean, Linode, tải mỗi ngày — hoặc ASN trong [`data/hosting-asn.json`](data/hosting-asn.json)). Azure Service Tags không có URL cố định: tự tải bản JSON hằng tuần về mirror và truyền `lists.cloudRanges.azure`; `ip.tor`, `ip.asn-hopping` (≥ 3 ASN trong một session). Session có thêm `asn`, `asnOrg`, `country`, `asns` (tối đa 5).
- **iCloud Private Relay** (mvp2.1): danh sách dải IP lối ra Apple công bố (~285 nghìn dải, ~12 MB), tải mỗi ngày, tra bằng tìm nhị phân (~1 µs / IP), nạp lại theo từng khối không chặn event loop. Tín hiệu `ip.private-relay` (trọng số 0, chỉ báo cáo / tách nhóm; không bao giờ kèm `ip.datacenter`). Một IP relay là nhiều người dùng Apple chung nhau, nên với IP relay: không đếm `rate.sessions-per-ip`, `rate.single-page-sessions`, `api.burst-ip`, `auth.multi-key-ip`, độ khó PoW theo IP; không ghi / gắn cờ `rate.ip-flood` và `honeypot.ip-ua` (`honeypot.link` theo session vẫn chạy); hạn mức beacon `rateLimitPerIp` và `/bd/c` nới ×10; session / clearance đã đi qua relay không bị so ASN khi đổi sang IP relay khác (lối ra thuộc 3 ASN; vẫn so UA). Chưa tải được danh sách → hành vi như cũ.
- **Dải IP bot công bố** (Google, Bing, Apple, OpenAI GPTBot / OAI-SearchBot / ChatGPT-User, Perplexity PerplexityBot / Perplexity-User) tải mỗi ngày, xét **trước** DNS: IP thuộc dải → `good-bot`, `verifiedBot` (vd. `gptbot`), không gọi DNS. AI crawler không có reverse DNS: ngoài dải → `ua.fake-good-bot`; chưa tải được dải → `verify.unknown`.
- **Web Bot Auth** (chữ ký HTTP Message Signatures, draft-ietf-webbotauth-httpsig-protocol, Ed25519): chỉ agent trong [`data/signature-agents.json`](data/signature-agents.json) (hiện có ChatGPT agent, `verifiedBot = chatgpt-agent`, `kind: "agent"`) hoặc khai thêm qua `lists.signatureAgents` (mặc định `kind: "agent"`); **không bao giờ** fetch URL lấy từ header `Signature-Agent`. Thư mục khoá tải mỗi ngày. Xét trước dải IP và DNS:
  - **Bắt buộc khai `origins`**, đủ mọi host agent có thể vào (cả `www` và apex, kèm port nếu có). `@authority` / `@target-uri` chỉ thử các host đó, không dùng header `Host` / `X-Forwarded-Host` (chặn phát lại chữ ký từ site khác). Proxy đổi `Host` (`proxy_pass http://app:3000`) vẫn khớp. Site không khai `origins` → không xét chữ ký, `onError` nhắc một lần.
  - Chữ ký đúng → `good-bot` (`req.bot.agent = true` với `kind: "agent"`). Sai / hết hạn (lệch đồng hồ > 5 phút) / host chưa khai, hoặc có `Signature-Agent` của agent đã biết mà thiếu `Signature` / `Signature-Input` → `agent.signature-invalid` (0) rồi xét tiếp như không ký. Đủ ba header mà chữ ký sai → `onError` tối đa 1 lần / giờ / site ("kiểm tra proxy có giữ các header `Signature*` không, và host của site đã khai trong `origins` chưa").
  - Agent lạ, chưa có khoá, `keyid` lạ (agent vừa xoay khoá) → như không có chữ ký, không `onError`.
  - **Browserbase / Anchor Browser** (hạ tầng trình duyệt cho thuê, có thư mục khoá công khai) chưa có trong danh sách: tài liệu của họ chưa ghi giá trị `Signature-Agent`. Tự khai qua `lists.signatureAgents` thì nhớ: chữ ký chỉ nói "chạy trên Browserbase / Anchor", **không** nói ai thuê. Mục khai qua `lists.signatureAgents` mặc định `kind: "agent"`, nên `req.bot.agent = true` sẽ bật cho mọi khách thuê của họ. Đừng coi họ ngang ChatGPT agent ở route login / thanh toán.
  - Endpoint beacon **khác domain** với site (`bd.collector.example`): chữ ký của agent ký cho host endpoint, không khớp `origins` → beacon xử lý như không ký, session không có `verifiedBot` (báo cáo theo session có thể thấy `suspicious` qua `behavior.click-teleport`). `req.bot` vẫn là `good-bot` nhờ chữ ký trên chính request tới site.
- Môi trường chặn egress: `lists: false` và tự đặt file vào `cacheDir`, mỗi dòng một mục: `tor-exit.txt` (IP), `bot-ranges-<bot>.txt` (CIDR; `<bot>` ∈ `googlebot`, `bingbot`, `applebot`, `gptbot`, `oai-searchbot`, `chatgpt-user`, `perplexitybot`, `perplexity-user`), `cloud-ranges-<tên>.txt` (CIDR; `aws`, `gcp`, `oracle`, `digitalocean`, `linode`), `signature-agent-<host>.txt` (mỗi dòng một JWK), `private-relay.csv` (nguyên văn CSV của Apple), `geo-asn.mmdb` / `geo-country.mmdb`.
- Múi giờ (beacon `load` của `bot-client` gửi `tz`, `tzo`): `client.tz-utc` (máy desktop để UTC) hoặc `client.tz-mismatch` (offset hiện tại không thuộc quốc gia của IP; so offset chứ không so tên zone). Chỉ tính một trong hai; có `ip.tor` thì không tính. [`data/country-zones.json`](data/country-zones.json) sinh lại bằng `node scripts/build-country-zones.js [zone.tab]` khi nâng Node / tzdata.

## Nhiều instance (Redis)

```js
import Redis from 'ioredis' // peer dependency tuỳ chọn, tự cài

const redis = new Redis(process.env.REDIS_URL, { commandTimeout: 50, enableOfflineQueue: false })
createBotServer({ store, resolveSite, redis })
```

- Có `redis` → rate limit theo IP, bộ đếm tần suất (`RateLimiterRedis`), cờ bẫy và cờ `rate.ip-flood` (`SET bd:… PX`) dùng chung giữa các instance; ngưỡng tính trên tổng mọi instance. Cache DNS, `resolveSite()`, GeoIP, Tor, dải IP vẫn ở RAM mỗi instance.
- Redis lỗi / chậm: mỗi lệnh tối đa 50 ms (package tự cắt, kể cả khi quên `commandTimeout`); lệnh lỗi / quá hạn → bỏ qua Redis 5 giây rồi thử lại, trong lúc đó bộ đếm dùng bản memory của từng instance, cờ coi như không có; beacon vẫn `204`. Ngắt khi ≥ 3 lệnh lỗi trong 1 giây (một lệnh chậm lẻ không ngắt). Load test 2 instance, 1000 beacon/giây, `docker pause` Redis giữa chừng: p95 6,4 ms, p99 52 ms (các request trùng lúc thử lại Redis). `onError` báo tối đa 1 lần / phút. Khuyến nghị `commandTimeout: 50`, `enableOfflineQueue: false` để không dồn lệnh khi mất kết nối.
- Store phải ghi nguyên tử thì mới chạy nhiều instance (`memoryStore()` chỉ một instance).
- Store tham chiếu cho nhiều instance: [`examples/mongo-store`](../../examples/mongo-store) (ghi nguyên tử, gom lô 1 giây, `dailyStats` qua `onSessionChange`). Store gom lô theo thời gian thì đặt `concurrency` (mặc định 16 beacon xử lý song song) ≥ beacon/giây × độ dài lô.

### Tắt process: `bot.close()`

```js
process.on('SIGTERM', async () => {
  server.close()        // ngừng nhận kết nối mới
  await bot.close()     // ngừng nhận beacon, xử lý hết hàng đợi trong RAM
  await store.close?.() // store gom lô của bạn: ghi nốt lô đang chờ
  process.exit(0)
})
```

- Hàng đợi beacon nằm trong RAM: process chết đột ngột (`SIGKILL`, OOM) thì mất các beacon đang chờ. Việc không được mất (cờ đơn hàng…) lưu trong DB của bạn + poller, đừng dựa vào hàng đợi của package.

## Dữ liệu đặc trưng: `toFeatures()`

```js
import { toFeatures } from '@phanthanhtungg/bot-server'  // hoặc bot.toFeatures
// Job của bạn, mỗi phút: session có lastSeen < now − 30 phút và chưa có featuresLoggedAt
await db.features.insertOne({ ...toFeatures(session), sampleRate, ...myCounters })
await db.sessions.updateOne({ _id }, { $set: { featuresLoggedAt: new Date() } })
```

- Hàm thuần, không ghi gì. **Không trả IP, `visitorId`, `path`, `referrer`.** Gồm: định danh (`siteId`, `sessionId`, `createdAt`, `scriptVersion`, `featureVersion`), UA đã tách (`browser` — `brave` khi `sec-ch-ua` khai Brave, chỉ có qua HTTPS; `major`, `os`, `mobile`, `inApp`), `asn` / `asnKind` / `country`, `privateRelay` (boolean), giá trị thô của client (chỉ số / boolean), `behavior` (bộ đếm C5a + `pageviews`, `leaves`, `visibleMs`), `headerBits` / `headerSig`, `signals`, `score`, `type`.
- `featureVersion` 2 (mvp2.1): thêm `ua.browser = 'brave'`, `privateRelay`, `client.brave`, `client.mtp` / `sw` / `sh` / `dpr`. `featureVersion` 3 (mvp3): thêm `bx` (mảng, tối đa 10 page view đầu có `bx`). `featureVersion` 4 (mvp4): thêm `behavior.navLoads`, `behavior.directLoads`.
- Đo gắn nhầm theo nhóm (mvp2.1): chọn một **tín hiệu đối chứng** — bằng chứng người thật của site (đăng nhập thành công, đã có đơn), khai trong `extraSignals` (trọng số 0, `env`) và gọi `addSignals()` khi sự việc xảy ra; ghi 100% bản ghi đặc trưng của session có tín hiệu đó. `examples/express-demo/weekly-stats.js --control <id>` in tần suất tín hiệu trên nhóm đối chứng theo trình duyệt / hệ điều hành / in-app / hosting / Private Relay / ASN, cảnh báo khi > 1% và ≥ 5 session trong một nhóm ≥ 200 bản ghi.
- Lấy mẫu, lưu, TTL (13 tháng), xoá theo yêu cầu GDPR là việc của bạn — xem `examples/express-demo/features.js`. Cập nhật privacy policy: dữ liệu ẩn danh dùng để cải thiện phát hiện.
- `session.headerSig`: thứ tự header của beacon `load` đầu tiên, chỉ header do trình duyệt sinh ra (bỏ `x-forwarded-*`, `via`, `cf-*`…). Adapter Express tự truyền `req.rawHeaders`; gọi `collect()` trực tiếp thì truyền `rawHeaders` (không có → theo thứ tự của object `headers`). Chỉ làm dữ liệu, không phải luật.

## Cấu trúc mã nguồn

```
src/
  index.js          API công khai (chỉ re-export)
  bot-server.js     createBotServer(): dựng các module core/ trên một ngữ cảnh chung
  adapters/
    express.js      subpath `@phanthanhtungg/bot-server/express`
  core/             mỗi file một nhóm phương thức của bot (có trạng thái, nhận ngữ cảnh từ bot-server.js)
    beacons.js      collect, trapHit, close, stats — hàng đợi beacon và bẫy
    requests.js     checkRequest, middleware, reportOutcome
    sessions.js     getVerdict, addSignals — đọc / ghi / chấm lại session
    challenge.js    issueChallenge, redeemChallenge — PoW + clearance
    auth-attack.js  bộ đếm dò mật khẩu (dùng trong requests.js)
    proxy-trust.js  tự kiểm `trust proxy`
    net.js          hàm thuần: chuẩn hoá IP / UA / cookie, khoá bộ đếm
    payload.js      schema Ajv + kiểm phiên bản beacon
  signals/          luật sinh tín hiệu (hàm thuần): client, server, uy tín IP, Web Bot Auth, bx
  scoring.js        score(): tín hiệu → điểm, nhãn
  features.js       toFeatures(): bản ghi đặc trưng không PII
  store/
    memory.js       memoryStore (store session mẫu)
    shared-state.js bộ đếm / cờ / limiter dùng chung (RAM hoặc Redis)
data/               danh sách sinh sẵn (scripts/): dải ASN hosting, múi giờ theo nước, AI crawler, agent ký
```
