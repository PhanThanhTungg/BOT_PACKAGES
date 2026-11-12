# MVP2 — Phạm vi, kiến trúc & kế hoạch triển khai

> Tài liệu mô tả cách triển khai, chưa có code. Các file 01–08 đi vào chi tiết từng phần của package; phần riêng Shopify (03, 05 cũ) đã chuyển sang [../shopify/](../shopify/00-integration.md). Nền tảng: [../overview.md](../overview.md), [../packages.md](../packages.md), [../mvp1/00-scope.md](../mvp1/00-scope.md). Mọi quyết định MVP1 giữ nguyên trừ khi file này ghi rõ là đổi.

## 1. Mục tiêu

MVP1 giúp chủ website **thấy** bot. MVP2 giúp **thấy rõ hơn, khó bị lừa hơn và cho chủ website hành động**.

MVP2 coi là thành công khi:

- Bắt thêm được bot chạy trên cloud, qua Tor, dùng proxy ở nước khác hoặc xoay proxy dân cư theo request (A6, C3c). Người dùng VPN thật và VDI doanh nghiệp tối đa chỉ bị gắn `suspicious`, không bị gắn `bot`. Tách được AI crawler thật / giả theo dải IP công bố (A5).
- Session gắn với trình duyệt đã tạo nó: dùng lại `sessionId` từ UA / mạng khác không có tác dụng.
- **Site tự host chặn được bot ở API của mình** (login, đăng ký, thêm giỏ) bằng `bot.middleware()`, **kể cả bot gọi HTTP thô không chạy JS** và login dạng form POST; không chặn nhầm webhook / app mobile của site ([§4](#botmiddleware)).
- Bot spam form (loại có chạy JS) được đếm, và chủ website có thể chặn việc gửi form (B2).
- `bot-server` chạy được nhiều instance mà chấm điểm vẫn đúng ([07](07-infra-scale.md)).
- **(Shopify)** Phát hiện bot gom hàng và bot thử thẻ qua tốc độ thêm giỏ / checkout / thanh toán (E2); chủ shop tự động tag / giữ đơn bot bằng Shopify Flow (E3); đơn không gắn được session vẫn được chấm theo IP / UA của đơn. App khác đọc nhãn qua `Order.risk.assessments` (đã có từ MVP1).
- **Đã thu đủ dữ liệu có nhãn để bắt đầu MVP3** ([06](06-labels-and-data.md)) — chủ yếu từ app Shopify.

## 2. Điều kiện bắt đầu

| Điều kiện | Vì sao |
|---|---|
| MVP1 đạt Definition of Done (cả dev store lẫn `express-demo`) | Nền của mọi thứ dưới đây |
| MVP1 đã chạy thật ≥ 4 tuần trên vài site thật (shop của app Shopify là nguồn chính) | Cần số liệu thật để hiệu chỉnh ngưỡng; overview ghi "cần dữ liệu IP và đánh giá từ người dùng thật" |
| Đã ghi kết quả các spike của MVP1: Client Hints có ổn định không ([04 §2](../mvp1/04-server-signals.md#2-header-thiếu--mâu-thuẫn-chỉ-loại-browser)); (Shopify) header nào app proxy chuyển tiếp, cấu trúc `X-Forwarded-For` ([../shopify/00-integration.md](../shopify/00-integration.md#4-link-bẫy-qua-app-proxy)) | 01 dựa vào dữ liệu header |
| Đã trả lời các mục "còn để ngỏ" ở [MVP1 §11](../mvp1/00-scope.md#11-còn-để-ngỏ), nhất là consent và ưu tiên của người dùng | Quyết định thứ tự các giai đoạn ở §7 |

## 3. Phạm vi

| Trong MVP2 | Kỹ thuật | Package | File |
|---|---|---|---|
| Uy tín IP (datacenter, Tor, đổi ASN liên tục), lệch múi giờ, dải IP bot công bố (gồm AI crawler) | A6, C3c, A5 | server (+ client thu `tz`) | [01-ip-reputation.md](01-ip-reputation.md) |
| Gắn session với trình duyệt tạo ra nó; mã hoá chuỗi automation (ưu tiên thấp) | Chống giả payload | server + build client | [02-anti-forgery.md](02-anti-forgery.md) |
| Bẫy trong form | B2 | client | [04-form-honeypot.md](04-form-honeypot.md) |
| `bot.middleware()` + `bot.headers()` + cookie `_bds`: chặn ở API của site | — | server + client | [§4](#botmiddleware), [packages §7](../packages.md#7-lộ-trình-package) |
| `bot.middleware({ html: true })`: thấy scraper không chạy JS trên site tự host (A8 / A9 rút gọn, chỉ báo cáo) | A8, A9 | server | [§4](#middleware-trên-route-html) |
| Thu nhãn và dữ liệu đặc trưng cho MVP3 | Chuẩn bị D2, A4 | server (`toFeatures`) + bên dùng | [06-labels-and-data.md](06-labels-and-data.md) |
| Redis tuỳ chọn, ghi session nguyên tử | Hạ tầng | server | [07-infra-scale.md](07-infra-scale.md) |
| Bảng tín hiệu mới, quy tắc cộng điểm | D1 | server | [08-scoring.md](08-scoring.md) |
| **(Shopify)** Web pixel (mới) + tín hiệu giỏ hàng / checkout / thanh toán; bật `MEDIUM` cho `suspicious` | E2 (+ hoàn thiện E1) | app Shopify | [shopify/mvp2-commerce-signals](../shopify/mvp2-commerce-signals.md) |
| **(Shopify)** Flow trigger | E3 | app Shopify | [shopify/mvp2-flow-and-api](../shopify/mvp2-flow-and-api.md) |

**Ngoài phạm vi:** chặn tải trang; (Shopify) chặn checkout (E4 → MVP3); fingerprint (C4), hành vi chi tiết (C5b), ML (D2) → MVP3; thứ tự header (A4) — không làm ([MVP3 03](../mvp3/03-header-order.md)); adapter cho framework khác Express; billing; **(Shopify) hệ thống webhook riêng của app**: Flow đã có action "Send HTTP request", khi nào chủ shop không dùng được Flow mà vẫn cần thì mới làm ([shopify/mvp2-flow-and-api](../shopify/mvp2-flow-and-api.md)); token có ký (cả tự host lẫn Shopify) — không làm ([02 §2](02-anti-forgery.md#2-token-có-ký-không-làm)); keymap làm rối payload — không làm ([02 §3](02-anti-forgery.md#3-mã-hoá-chuỗi-automation)); **(Shopify) REST API đọc nhãn** — hoãn tới khi có merchant hỏi ([shopify/mvp2-flow-and-api B](../shopify/mvp2-flow-and-api.md#phần-b--api-đọc-nhãn-bot-hoãn)); CrowdSec / dịch vụ phát hiện proxy dân cư cố định IP → để ngỏ (§11).

## 4. Kiến trúc (thay đổi so với MVP1 được đánh dấu ★)

```
Trình duyệt
 └─ bot-client ─ beacon load/leave/form★ ────────────────► <endpoint>  ┐
    ├─ link bẫy ─────────────────────────────────────────► <trapPath>  │ Backend bất kỳ (Node)
    └─ API + X-Bot-Session hoặc cookie★ ─────────────────► /api/*      │  └─ bot-server
                                                                        │     ├─ middleware()★ → req.bot
   GeoLite2★ (file bên dùng truyền vào) + Tor list, dải IP bot★ (RAM) ─┤     ├─ signals → score
   Redis★ tuỳ chọn: bộ đếm tần suất, cờ bẫy ───────────────────────────┤     └─ store (+ ghi nguyên tử★)
                                                                        ┘          │ hook / toFeatures★
                                                                                   ▼
                                                                  DB của bên dùng: sessions, features★, labels★

┌ (Shopify) app Shopify — một bên dùng ───────────────────────────────────────────────────────┐
│ App embed nạp bot-client · app proxy → trapHit() · Web pixel atc/checkout/payment★ → /v1/ce★    │
│ Job đơn hàng★ → orderRiskAssessmentCreate → flowTriggerReceive★ · dashboard                     │
│ Chi tiết: ../shopify/                                                                            │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- Package không quy định số tiến trình. **(Shopify)** App tách `ingest` / `admin` từ một codebase, scale `ingest` riêng ([07 §4](07-infra-scale.md#4-triển-khai)).
- **Không thêm message queue.** (Shopify) Việc nào không được mất (ghi lên Shopify) thì lưu trạng thái trong Mongo, có poller chạy ([shopify/mvp2-commerce-signals §3](../shopify/mvp2-commerce-signals.md#3-job-đơn-hàng-bền)).

### `bot.middleware()`

Thay thế chung cho E2 / E4 trên site tự host: site thấy request API của chính mình nên chặn được trực tiếp, không cần pixel hay Shopify Function.

Mối đe doạ chính ở API (dò mật khẩu, tạo tài khoản hàng loạt) thường là **HTTP thô, không chạy JS**: không có beacon, không có session. Vì vậy middleware không chỉ tra nhãn session mà còn tự xét chính request.

- `bot-client`:
  - `bot.headers()` trả `{ 'X-Bot-Session': sessionId }`, site gắn vào `fetch` tới API của mình. API khác origin: header này kích hoạt preflight CORS, server API phải trả `Access-Control-Allow-Headers: X-Bot-Session`.
  - Request không gắn được header (form `<form method="post">` của trang render từ server, điều hướng): `init({ cookie: true })` ghi `sessionId` vào cookie first-party `_bds` (cookie phiên, `Path=/`, `SameSite=Lax`, `Secure`, theo cùng chế độ consent với `localStorage`). Không có cookie thì login dạng form POST luôn ra `unknown` → luôn phải giải CAPTCHA. Chỉ cho site tự host; trên Shopify request không qua server app.
- `bot-server`: `app.use('/api', bot.middleware({ skip }))`, với mỗi request:
  0. **Bỏ qua:** `skip(req)` trả `true` → `req.bot = { type: 'skipped', score: 0, reasons: [] }`, không xét gì thêm.
  1. **Luật trên request** (không trạng thái, cỡ micro-giây): `checkRequest()` ([packages §5](../packages.md#5-tungbot-server)) — luật UA ([MVP1 04 §1](../mvp1/04-server-signals.md#1-user-agent)), header ([MVP1 04 §2](../mvp1/04-server-signals.md#2-header-thiếu--mâu-thuẫn-chỉ-loại-browser)), uy tín IP ([01](01-ip-reputation.md)) chạy trên request API, cùng trọng số.
  2. **Tần suất theo route** (`rate-limiter-flexible`, Redis nếu có): `api.burst` khi một session gọi cùng route > 120 lần / phút hoặc một IP > 600 lần / phút (option `apiRateLimit`). Mặc định cố ý cao: autocomplete tìm kiếm, cập nhật giỏ, polling đều vượt 30 / phút ở người thật. `apiRateLimit` nhận hàm theo `req` để đặt ngưỡng chặt cho `/api/login` (ví dụ 10 / phút / session) và `null` cho route gọi dồn dập. README bắt buộc nêu điều này ngay cạnh ví dụ mount.
  3. **Session:** đọc header `X-Bot-Session`, không có thì cookie `_bds`; `store.getSession`. Session chỉ được dùng khi **cùng UA** với request (và cùng ASN nếu có GeoIP, [02 §1](02-anti-forgery.md#1-gắn-session-với-trình-duyệt-tạo-ra-nó)). Lệch → coi như không có session, reason `api.session-mismatch`.
  4. Gắn `req.bot = { type, score, reasons }`: điểm = tín hiệu của session + tín hiệu của request (mỗi id tính một lần, gộp họ), phân loại như [MVP1 06](../mvp1/06-scoring.md#phân-loại-type). Không có session hợp lệ mà không thành `bot` → `type: 'unknown'`, reason `api.no-session`. **`req.bot` không bao giờ là `null`.**
- Tín hiệu của request **chỉ nằm trong `req.bot`**, không ghi vào session: không đếm trùng với beacon, và một request lẻ không làm hỏng nhãn của session.
- **Chỉ mount lên route do trình duyệt gọi.** Webhook (Stripe, PayPal…) và app mobile của chính site không có session, UA là thư viện HTTP (`okhttp`…) → `unknown` hoặc `bot` → bị chặn / challenge. README ghi rõ; ngoại lệ nằm trong route đã mount (webhook, client có xác thực riêng, công cụ giám sát của chủ site) thì dùng `skip`.
- **Không tự chặn**: site tự quyết. README gợi ý cho route nhạy cảm:

| `req.bot.type` | Gợi ý |
|---|---|
| `bot` | `403` |
| `unknown`, `suspicious` | Challenge bằng CAPTCHA site đang dùng (Turnstile, hCaptcha…); không có thì cho qua và ghi log |
| Còn lại (gồm `skipped`) | Cho qua |

`unknown` gồm cả người thật gọi API trong ~1–2 giây đầu sau khi tải trang (beacon chưa xử lý xong, [MVP1 00 §7](../mvp1/00-scope.md#7-yêu-cầu-phi-chức-năng)), nên chỉ challenge, không chặn.

**Giới hạn:** bot đủ công phu vẫn tạo được session "sạch" bằng beacon giả (giá trị client và bộ đếm hành vi đều do client tự khai) rồi gọi API cùng UA, cùng mạng. Middleware nâng chi phí (phải tải trang, giả đủ header, giữ tần suất thấp), không loại bỏ hoàn toàn; challenge ở route nhạy cảm vẫn là lớp cuối.

### `middleware()` trên route HTML

Lấp lỗ lớn nhất của site tự host: scraper HTTP không chạy JS, không vào link bẫy, hiện vô hình nên "% traffic là bot" trên dashboard thiếu hẳn nhóm này. Rẻ vì đã có `middleware()` và cookie `_bds`.

- `app.use(bot.middleware({ html: true, skip }))` mount lên route trả HTML. Chỉ xét request có `Accept` chứa `text/html` và method `GET`; còn lại bỏ qua.
- Mỗi request tăng bộ đếm `html:<ip>:<uaHash>` (cửa sổ 10 phút, `rate-limiter-flexible`); mỗi beacon `load` của IP + UA đó tăng bộ đếm `beacon:<ip>:<uaHash>` (ingest làm, không tốn thêm store).
- IP + UA có ≥ 20 trang HTML trong cửa sổ mà bộ đếm beacon = 0 → gọi `onNoScriptTraffic({ siteId, ip, ua, pages })` tối đa 1 lần / IP + UA / 10 phút, và gắn `req.bot.reasons` thêm `html.no-beacon` (trọng số 0). **Không ghi session, không chặn**: người tắt JS, chặn script hay dùng ad-blocker chặn `<endpoint>` cũng dính. Bên dùng lưu lại để báo cáo "crawler không chạy JS" cùng khối link bẫy.
- Request có cookie `_bds` hợp lệ (session đang tồn tại, cùng UA) không tính vào bộ đếm HTML — đó là khách đã có beacon.
- Không áp cho Shopify (request trang không qua server app).

## 5. Dữ liệu (thêm / đổi)

`Session` của package thêm `asn`, `asns`, `asnOrg`, `country`, `tz`, `headerSig`. Các collection dưới đây là của **bên dùng** (bản của app Shopify):

| Collection | Thay đổi | Giữ trong |
|---|---|---|
| `shops` (Shopify) | + `settings` (`formProtection`, `networkSharing` dành cho MVP3), `flowEnabled` | Như MVP1 |
| `sessions` | + các trường `Session` ở trên, `featuresLoggedAt`; (Shopify) bộ đếm commerce | 30 ngày |
| `orderRisks` (Shopify) | + `status`, `attempts`, `nextAttemptAt`, `lockedUntil`, `skipped`, `flowFiredAt`, `feedback` | 90 ngày |
| `features` ★ | Một bản ghi / session từ `toFeatures()`, không chứa PII ([06 §3](06-labels-and-data.md#3-nhật-ký-đặc-trưng-features)) | 13 tháng |
| `labels` ★ | Nhãn bot / human theo nguồn ([06 §1](06-labels-and-data.md#1-nguồn-nhãn)) | 13 tháng |

Redis (mới, tuỳ chọn) chỉ giữ trạng thái tạm có TTL. Mất Redis thì không mất dữ liệu bền ([07 §1](07-infra-scale.md#1-redis-cho-trạng-thái-chia-sẻ)).

## 6. Yêu cầu phi chức năng (bổ sung MVP1 §7)

| Yêu cầu | Chi tiết |
|---|---|
| `bot-client` | Vẫn ≤ 10 KB gzip **sau khi** thêm timezone, cookie, bẫy form, `headers()` và chuỗi mã hoá |
| `bot-server` | Vẫn p95 < 20 ms. `middleware()` thêm một lần đọc store, vài regex và một lượt đếm tần suất. Tra GeoIP / Tor / dải IP bot nằm trong RAM; **không gọi mạng trong đường xử lý nóng** |
| Fail open | Thiếu dữ liệu (GeoIP chưa tải, Redis down, danh sách IP chưa tải) thì **không sinh tín hiệu**, không lỗi, không chặn. Ngoại lệ có chủ đích: `middleware()` trả `type: 'unknown'` khi không có session — "không thấy" không có nghĩa là "sạch" |
| Phụ thuộc mới | `bot-server`: `@maxmind/geoip2-node`; `ioredis` là peer dependency tuỳ chọn. Không đóng file GeoLite2 vào package ([01](01-ip-reputation.md)). Không thêm gì khác |
| Bật dần | Mọi tín hiệu mới chạy **log-only** (trọng số 0 qua cấu hình) ít nhất 1 tuần trên site thật, rồi mới bật trọng số ([08 §3](08-scoring.md#3-bật-dần-tín-hiệu-mới)) |
| Quyền riêng tư | `toFeatures()` không trả IP, không `visitorId`. (Shopify) Cập nhật privacy policy + DPA: dữ liệu ẩn danh dùng để cải thiện phát hiện |

## 7. Kế hoạch triển khai

### Giai đoạn

| Giai đoạn | Nội dung | Vì sao xếp ở đây |
|---|---|---|
| **2.0 Nền** | Hạ tầng (07), nhật ký đặc trưng + nhãn (06) | Dữ liệu cho MVP3 cần thời gian tích luỹ → bắt đầu thu càng sớm càng tốt. Các phần sau đều cần Redis |
| **2.1 Phát hiện** | Uy tín IP + timezone (01), gắn session với UA / ASN (02) | Tăng độ phủ, ít phụ thuộc phần khác |
| **2.2 Hành động** | `bot.middleware()` (§4); (Shopify) tín hiệu commerce + job đơn hàng, Flow + API | Middleware độc lập; Flow cần job đơn hàng |
| **2.3 Form** | Bẫy form (04) | Độc lập; có thể đôn lên nếu người dùng ưu tiên chống spam |
| **2.4 Chốt** | Bảng điểm (08), dashboard, ma trận test, DoD | — |

Giai đoạn 2.1–2.3 có thể đổi thứ tự theo ưu tiên của người dùng (MVP1 §11): **chống bot gom hàng / thử thẻ / dò mật khẩu → đôn 2.2 lên trước**; **chống spam → đôn 2.3**.

### Task

Ước lượng tính bằng ngày công của 1 dev, **ước lượng thô**, chưa tính review / QA.

| # | Task | File | Phụ thuộc | Ước lượng | Xong khi |
|---|---|---|---|---|---|
| T2.1 | Option `redis`: `RateLimiterRedis` có `insuranceLimiter` bản memory, cờ bẫy và cờ `rate.ip-flood` lưu trên Redis | [07 §1](07-infra-scale.md#1-redis-cho-trạng-thái-chia-sẻ) | — | 2 | Test tắt Redis giữa chừng: vẫn trả `204`; không truyền `redis` vẫn chạy |
| T2.2 | (Shopify) Store Mongo chạy nhiều instance: kiểm chứng toán tử nguyên tử (`$inc` / `$max`, `typeRank`), `dailyStats` qua `onSessionChange`. Interface nguyên tử đã có từ MVP1 | [07 §2](07-infra-scale.md#2-ghi-session-nguyên-tử) | T2.1 | 2 | Load test 2 instance: không mất tín hiệu, `dailyStats` khớp `sessions` |
| T2.3 | `bot.close()`; (Shopify) tách entrypoint `ingest` / `admin`, `/healthz`, tắt êm | [07 §4](07-infra-scale.md#4-triển-khai) | — | 1 | Deploy lại không mất lô đang chờ |
| T2.4 | `headerSig` + `toFeatures()` trong package; (Shopify) job đóng session ghi `features` | [06 §3](06-labels-and-data.md#3-nhật-ký-đặc-trưng-features) | T2.2 | 3 | Session hết hoạt động 30 phút có đúng 1 bản ghi `features`, có lấy mẫu |
| T2.5 | Nhãn: ma trận bot chạy theo lịch (dev store + `express-demo`); (Shopify) phản hồi chủ shop trên đơn, webhook `orders/cancelled` | [06 §1–2](06-labels-and-data.md#1-nguồn-nhãn) | T2.4 | 4 | `labels` có bản ghi từ cả 3 nguồn trên dev store |
| T2.6 | GeoLite2 + danh sách ASN hosting + Tor → `ip.datacenter`, `ip.tor`; tập `asns` trong session → `ip.asn-hopping` | [01 §1–3](01-ip-reputation.md#1-nguồn-dữ-liệu) | — | 4 | Test case 01 đạt |
| T2.7 | Script thu timezone; bảng quốc gia → offset; `client.tz-mismatch`, `client.tz-utc` | [01 §4](01-ip-reputation.md#4-timezone-lệch-quốc-gia-của-ip-c3c) | T2.6 | 2 | Test case 01 đạt, có ca Windows VN dùng `Asia/Bangkok` |
| T2.8 | Gắn session với UA / ASN (beacon + `middleware()`) | [02 §1](02-anti-forgery.md#1-gắn-session-với-trình-duyệt-tạo-ra-nó) | T2.2 | 1 | Beacon dùng `sessionId` với UA khác bị bỏ; `middleware()` không nhận session lệch UA / ASN |
| T2.9 | Mã hoá chuỗi automation lúc build — **ưu tiên thấp**, làm cuối nếu còn thời gian | [02 §3](02-anti-forgery.md#3-mã-hoá-chuỗi-automation) | — | 1 | Bundle không còn chuỗi `webdriver`, `cdc_`, `__playwright` |
| T2.10 | (Shopify) Web pixel (mới): spike đọc storage của app embed; gửi `atc` / `checkout_started` / `payment_submitted` → `/v1/ce` → tín hiệu `commerce.*` | [shopify/mvp2-commerce-signals §1–2](../shopify/mvp2-commerce-signals.md#1-pixel-thu-sự-kiện) | T2.1, T2.2 | 5 | Test case 03 đạt; kết quả spike ghi vào tài liệu |
| T2.11 | (Shopify) Job đơn hàng bền (trạng thái, retry, khoá) cho webhook `orders/create`; đơn không có `_bds`: `checkRequest()` với `browser_ip` + `commerce.no-storefront` | [shopify/mvp2-commerce-signals §3](../shopify/mvp2-commerce-signals.md#3-job-đơn-hàng-bền) | T2.10 | 3 | Admin API trả `THROTTLED` → retry thành công; đơn không có `_bds` từ IP AWS có tín hiệu `ip.datacenter` |
| T2.12 | (Shopify) Flow trigger extension + gọi `flowTriggerReceive` | [shopify/mvp2-flow-and-api A](../shopify/mvp2-flow-and-api.md#phần-a--shopify-flow-trigger) | T2.11 | 2 | Workflow mẫu trên dev store tag được đơn bot |
| T2.14 | `protectForms()` + beacon `form` + tuỳ chọn chặn gửi | [04](04-form-honeypot.md) | — | 3 | Test case 04 đạt trên dev store và `express-demo`, kể cả autofill của trình quản lý mật khẩu |
| T2.15 | Bảng điểm; (Shopify) câu mô tả reason mới, khối dashboard mới, script số liệu hằng tuần | [08](08-scoring.md), [06 §4](06-labels-and-data.md#4-số-liệu-nội-bộ) | Tất cả | 2 | Bảng ví dụ 08 thành test và đều pass |
| T2.16 | Mở rộng ma trận test, chạy DoD | §8 | Tất cả | 3 | DoD §8 đạt |
| T2.17 | `bot.middleware()` + `bot.headers()` + option `cookie`: `checkRequest()`, `api.burst`, đọc header hoặc cookie, dùng session chỉ khi cùng UA / ASN, `type: 'unknown'`, `skip` | [§4](#botmiddleware) | T2.2, T2.8 | 5 | `express-demo`: `/api/login` trả `403` cho Puppeteer và `python-requests`, challenge khi không có session, `200` cho trình duyệt thật cả khi login bằng form POST; webhook giả lập trong `skip` không bị xét |
| T2.18 | Dải IP bot công bố (Google, Bing, Apple, OpenAI, Perplexity): xác thực không cần DNS, AI crawler | [01 §5](01-ip-reputation.md#5-dải-ip-bot-công-bố-mở-rộng-a5) | — | 2 | Test case 01 §5 đạt |
| T2.19 | `middleware({ html: true })` + `onNoScriptTraffic`: bộ đếm HTML / beacon theo IP + UA | [§4](#middleware-trên-route-html) | T2.17 | 2 | `express-demo`: `wget -r` 30 trang → hook gọi 1 lần; trình duyệt thật 30 trang → không gọi; người tắt JS → gọi nhưng không bị chặn |
| | **Tổng** | | | **~47** | |

## 8. Kiểm thử & Definition of Done

- **Unit test** (`node:test`): mọi tín hiệu mới, xác thực token, bảng offset timezone, chuyển trạng thái `typeRank`, `middleware()`, `toFeatures()`; (Shopify) API auth.
- **Ma trận người thật (bổ sung MVP1 §9).** Kỳ vọng `human`, trừ các ca có ghi chú: người Việt Nam dùng Chrome Windows; người dùng iCloud Private Relay; người dùng VPN thương mại (NordVPN / Proton) server nước khác (**tối đa `suspicious`**); Tor Browser (**tối đa `suspicious`**); VDI / cloud desktop doanh nghiệp (Azure Virtual Desktop, Windows 365, Citrix, AWS WorkSpaces) (**tối đa `suspicious`**); dev mở DevTools trên VPN (**tối đa `suspicious`**); người dùng extension đổi UA (**tối đa `suspicious`**); (Shopify) khách mua nhanh bằng Shop Pay, kể cả khi dùng VPN (**tối đa `suspicious`**); điền form bằng autofill / 1Password / Bitwarden; gõ tiếng Việt bằng Unikey / EVKey; (`express-demo`) login bằng form POST có cookie `_bds` → nhận nhãn session, không bị challenge.
- **Ma trận bot (bổ sung).** Kỳ vọng `bot`: Puppeteer trên AWS / GCP; bot điền form chạy JS; beacon giả bằng `curl` có payload đúng schema; (`express-demo`) Puppeteer và `python-requests` (không có session) gọi `/api/login` bị `403`; `curl_cffi` giả đủ header Chrome, không có session → `unknown` → challenge; dùng lại `X-Bot-Session` của trình duyệt thật từ UA khác → không nhận nhãn của session đó; UA `GPTBot` từ IP ngoài dải OpenAI → `ua.fake-good-bot`; bot xoay proxy dân cư theo request → có `ip.asn-hopping`; (Shopify) bot thêm giỏ hàng loạt, bot thử thẻ (nhiều `payment_info_submitted`), bot checkout qua cart permalink từ IP cloud (không có `_bds`) → đơn có tín hiệu từ `checkRequest()`.
- **Không chặn nhầm:** (`express-demo`) webhook giả lập (UA `Stripe/1.0`) và client mobile (UA `okhttp`) trên route nằm trong `skip` → `type: 'skipped'`; trình duyệt thật gõ autocomplete 40 request / phút vào `/api/search` → không `api.burst` với ngưỡng mặc định.
- **Scraper không chạy JS** (`express-demo`): `wget -r` / `python-requests` tải 30 trang HTML → `onNoScriptTraffic` được gọi, không request nào bị chặn.
- **Load test:** 2 instance `bot-server` (app Shopify: `ingest`) sau load balancer, có `redis`, 1000 beacon/giây: p95 < 20 ms, không mất tín hiệu, `dailyStats` khớp.

**Definition of Done**

- [ ] Các ma trận trên đạt trên dev store và `express-demo`.
- [ ] `express-demo` dùng `bot.middleware()` chặn được bot ở `/api/login`, kể cả HTTP thô không có session; trình duyệt thật không bị chặn, kể cả login bằng form POST; route trong `skip` không bị xét.
- [ ] Mọi tín hiệu mới đã chạy log-only ≥ 1 tuần trên site thật trước khi bật trọng số.
- [ ] `bot-server` chạy 2 instance ổn định với `redis`; tắt Redis không làm sập; không truyền `redis` vẫn chạy như MVP1.
- [ ] `bot-client` ≤ 10 KB gzip; hai package phát hành lên registry private cùng số phiên bản.
- [ ] (Shopify) Tỷ lệ "không phải bot" do chủ shop đánh dấu trên đơn bị gắn cờ được đo và báo cáo.
- [ ] (Shopify) Workflow Flow mẫu tag được đơn bot trên dev store.
- [ ] (Shopify) `features` và `labels` đang được ghi, có nhãn từ ≥ 3 nguồn.
- [ ] (Shopify) Privacy policy / DPA đã cập nhật.

## 9. Quyết định đã chốt trong tài liệu này

- Redis là tuỳ chọn, do bên dùng truyền vào. Package không quy định số tiến trình.
- `bot.middleware()` chỉ gắn nhãn, không tự chặn; site tự quyết. `req.bot` luôn có giá trị: không có session hợp lệ → `unknown`; request trong `skip` → `skipped`. Tín hiệu của request không ghi vào session.
- Middleware đọc session từ header `X-Bot-Session` hoặc cookie first-party `_bds` (site tự host). Cookie tắt mặc định, bật bằng `init({ cookie: true })`.
- Session chỉ dùng được với đúng UA đã tạo nó ([02 §1](02-anti-forgery.md#1-gắn-session-với-trình-duyệt-tạo-ra-nó)).
- Không làm token có ký (cả tự host lẫn Shopify) và keymap làm rối payload ([02](02-anti-forgery.md)).
- (Shopify) REST API đọc nhãn hoãn: app khác đã đọc được `Order.risk.assessments`; storefront headless không có app embed nên không có session để trả.
- `checkRequest()` dùng chung cho bước 1 của `middleware()` và cho đơn không có session.
- (Shopify) Đơn hàng nối với session qua cart attribute + webhook `orders/create` từ MVP1; web pixel chỉ dùng cho tín hiệu commerce.
- Package không sở hữu `features` / `labels`: chỉ cung cấp `toFeatures()`.
- (Shopify) Tách hai tiến trình `ingest` / `admin` từ một codebase.
- Không thêm message queue. (Shopify) Job đơn hàng dùng trạng thái lưu trong Mongo.
- (Shopify) Không xây webhook riêng. Chủ shop cần đẩy dữ liệu ra ngoài thì dùng Flow "Send HTTP request".
- Không cộng điểm hai lần cho cùng một sự việc (ví dụ timezone `UTC` không đồng thời bị tính là lệch quốc gia) ([08 §2](08-scoring.md#2-quy-tắc-mới)).
- Mọi bộ đếm theo IP (`checkouts-per-ip`, `payment-attempts-ip`) là nhóm môi trường; chỉ bộ đếm theo session mới là trực tiếp ([08 §2](08-scoring.md#2-quy-tắc-mới)).
- `api.burst` mặc định cao (120 / 600 mỗi phút mỗi route) và cấu hình được theo route; site tự siết ở login ([§4](#botmiddleware)).
- `middleware({ html: true })` chỉ báo cáo scraper không chạy JS qua hook, không bao giờ chặn ([§4](#middleware-trên-route-html)).
- Thu dữ liệu cho MVP3 ngay từ giai đoạn 2.0, kể cả chữ ký thứ tự header (chỉ làm dữ liệu; A4 không làm luật).

## 10. Rủi ro

| Rủi ro | Giảm thiểu |
|---|---|
| Người dùng VPN / Tor / VDI bị gắn `bot` | `ip.*`, `tz-*` thuộc nhóm môi trường: tổng tín hiệu trực tiếp < 40 thì tối đa `suspicious` ([MVP1 06](../mvp1/06-scoring.md#nhóm-tín-hiệu)); có trong ma trận người thật, kể cả ca VPN + mua nhanh |
| Site chặn bằng `middleware()` gắn nhầm người thật | README chỉ chặn khi `type === 'bot'`; `suspicious` / `unknown` chỉ challenge; khuyến nghị chạy log-only trước |
| Site mount `middleware()` lên webhook / API của app mobile → chặn nhầm | README: chỉ mount trên route trình duyệt gọi; option `skip` cho ngoại lệ |
| Ad-blocker chặn beacon → người thật thành `unknown` | Đặt tên endpoint trung tính ([MVP1 03](../mvp1/03-ingest-api.md#endpoint)); `unknown` chỉ challenge, không chặn |
| (Shopify) Chủ shop tạo workflow Flow huỷ đơn tự động, gây huỷ nhầm | Workflow mẫu chỉ **tag + giữ fulfillment**, không huỷ. Ghi cảnh báo trong tài liệu |
| (Shopify) Shopify đổi API pixel / Flow | Mọi tên field / mutation đều ghi "kiểm tra khi code"; pin phiên bản API |

## 11. Còn để ngỏ

- CrowdSec CTI / dịch vụ phát hiện residential proxy (trả phí): proxy dân cư giữ cố định IP (sticky) vẫn vượt qua được A6; loại xoay IP theo request đã có `ip.asn-hopping`. Đánh giá chi phí sau khi có số liệu `ip.*` thật.
- Chỉnh độ nhạy theo site: package đã có option `thresholds`; (Shopify) giao diện cho chủ shop tự chỉnh — chờ số liệu FP thật.
- **AI agent mua hộ người** (trình duyệt agent, agent mua hàng): hiện hoặc thành `bot` (đơn khách trả tiền thật bị cờ `HIGH`), hoặc `good-bot` khi xác thực được (không cờ). Cần quyết định sản phẩm: tách loại riêng hay không, có gắn cờ đơn không. Xem thêm xác thực bằng chữ ký HTTP (Web Bot Auth, header `Signature-Agent`) bên cạnh dải IP — kiểm tra hiện trạng chuẩn khi code.
- ~~(Tự host) Trang HTML tải mà không có beacon~~ — đã đưa vào phạm vi: [§4 `middleware()` trên route HTML](#middleware-trên-route-html), task T2.19.
