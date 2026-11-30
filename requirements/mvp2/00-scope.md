# MVP2 — Phạm vi, kiến trúc & kế hoạch triển khai

> Tài liệu mô tả cách triển khai, chưa có code. Các file 01–08 đi vào chi tiết từng phần của package; tích hợp Shopify triển khai sau, đặc tả riêng ở [../shopify/](../shopify/01-roadmap.md), không thuộc phạm vi và DoD của MVP này. Nền tảng: [../overview.md](../overview.md), [../packages.md](../packages.md), [../mvp1/00-scope.md](../mvp1/00-scope.md). Mọi quyết định MVP1 giữ nguyên trừ khi file này ghi rõ là đổi.

## 1. Mục tiêu

MVP1 giúp chủ website **thấy** bot. MVP2 giúp **thấy rõ hơn, khó bị lừa hơn và cho chủ website hành động**.

MVP2 coi là thành công khi:

- Bắt thêm được bot chạy trên cloud, qua Tor, dùng proxy ở nước khác hoặc xoay proxy dân cư theo request (A6, C3c). Người dùng VPN thật và VDI doanh nghiệp tối đa chỉ bị gắn `suspicious`, không bị gắn `bot`. Tách được AI crawler thật / giả theo dải IP công bố (A5).
- Session gắn với trình duyệt đã tạo nó: dùng lại `sessionId` từ UA / mạng khác không có tác dụng.
- **Site chặn được bot ở API của mình** (login, đăng ký, thêm giỏ) bằng `bot.middleware()`, **kể cả bot gọi HTTP thô không chạy JS** và login dạng form POST; không chặn nhầm webhook / app mobile của site ([§4](#botmiddleware)).
- Bot spam form (loại có chạy JS) được đếm, và chủ website có thể chặn việc gửi form (B2).
- `unknown` / `suspicious` ở route nhạy cảm được thử thách bằng proof-of-work tự host, không cần CAPTCHA bên thứ ba ([03](03-challenge.md)).
- Dò mật khẩu phân tán qua nhiều IP được phát hiện nhờ kết quả login do site báo lại ([05](05-account-signals.md)).
- `bot-server` chạy được nhiều instance mà chấm điểm vẫn đúng ([07](07-infra-scale.md)).
- **Đã thu đủ dữ liệu có nhãn để bắt đầu hiệu chỉnh trọng số (MVP10)** ([06](06-labels-and-data.md)) — từ `express-demo` và các site pilot.

## 2. Điều kiện bắt đầu

| Điều kiện | Vì sao |
|---|---|
| MVP1 đạt Definition of Done | Nền của mọi thứ dưới đây |
| MVP1 đã chạy thật ≥ 4 tuần trên vài site thật | Cần số liệu thật để hiệu chỉnh ngưỡng; overview ghi "cần dữ liệu IP và đánh giá từ người dùng thật" |
| Đã ghi kết quả các spike của MVP1: Client Hints có ổn định không ([04 §2](../mvp1/04-server-signals.md#2-header-thiếu--mâu-thuẫn-chỉ-loại-browser)) | 01 dựa vào dữ liệu header |
| Đã trả lời các mục "còn để ngỏ" ở [MVP1 §11](../mvp1/00-scope.md#11-còn-để-ngỏ), nhất là consent và ưu tiên của người dùng | Quyết định thứ tự các giai đoạn ở §7 |

## 3. Phạm vi

| Trong MVP2 | Kỹ thuật | Package | File |
|---|---|---|---|
| Uy tín IP (datacenter theo dải IP cloud + ASN, Tor, đổi ASN liên tục), lệch múi giờ, dải IP bot công bố (gồm AI crawler), Web Bot Auth | A6, C3c, A5 | server (+ client thu `tz`) | [01-ip-reputation.md](01-ip-reputation.md) |
| Gắn session với trình duyệt tạo ra nó; mã hoá chuỗi automation (ưu tiên thấp) | Chống giả payload | server + build client | [02-anti-forgery.md](02-anti-forgery.md) |
| Bẫy trong form | B2 | client | [04-form-honeypot.md](04-form-honeypot.md) |
| Thử thách proof-of-work + clearance tự host | B4 | server + client | [03-challenge.md](03-challenge.md) |
| Tín hiệu theo tài khoản ở login (`reportOutcome`) | M2 | server | [05-account-signals.md](05-account-signals.md) |
| `bot.middleware()` + `bot.headers()` + cookie `_bds`: chặn ở API của site | — | server + client | [§4](#botmiddleware), [packages §7](../packages.md#7-lộ-trình-package) |
| `bot.middleware({ html: true })`: thấy scraper không chạy JS trên site tự host (A8 / A9 rút gọn: không beacon, không giữ cookie; chỉ báo cáo) | A8, A9 | server | [§4](#middleware-trên-route-html) |
| Thu nhãn và dữ liệu đặc trưng cho MVP10–11 | Chuẩn bị D1 hiệu chỉnh trọng số (MVP10), D2 (MVP11), A4 | server (`toFeatures`) + bên dùng | [06-labels-and-data.md](06-labels-and-data.md) |
| Redis tuỳ chọn, ghi session nguyên tử | Hạ tầng | server | [07-infra-scale.md](07-infra-scale.md) |
| Bảng tín hiệu mới, quy tắc cộng điểm | D1 | server | [08-scoring.md](08-scoring.md) |

**Ngoài phạm vi:** tích hợp nền tảng cụ thể (Shopify triển khai sau: [../shopify/](../shopify/01-roadmap.md)); chặn tải trang; hành vi chi tiết (C5b) → MVP3; fingerprint (C4) → MVP10; ML (D2) → MVP11; thứ tự header (A4) — không làm ([MVP3 03](../mvp3/03-header-order.md)); adapter cho framework khác Express; billing; token có ký — không làm ([02 §2](02-anti-forgery.md#2-token-có-ký-không-làm)); keymap làm rối payload — không làm ([02 §3](02-anti-forgery.md#3-mã-hoá-chuỗi-automation)); CrowdSec / dịch vụ phát hiện proxy dân cư cố định IP → để ngỏ (§11; MVP10 thử WebRTC, [../mvp10/02](../mvp10/02-webrtc-proxy.md)).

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
```

- Package không quy định số tiến trình ([07 §4](07-infra-scale.md#4-triển-khai)).
- **Không thêm message queue.** Việc nào của bên dùng không được mất thì bên dùng lưu trạng thái trong DB của mình, có poller chạy ([07 §3](07-infra-scale.md#3-hàng-đợi)).

### `bot.middleware()`

Site thấy request API của chính mình nên chặn được trực tiếp ở đó.

Mối đe doạ chính ở API (dò mật khẩu, tạo tài khoản hàng loạt) thường là **HTTP thô, không chạy JS**: không có beacon, không có session. Vì vậy middleware không chỉ tra nhãn session mà còn tự xét chính request.

- `bot-client`:
  - `bot.headers()` trả `{ 'X-Bot-Session': sessionId }`, site gắn vào `fetch` tới API của mình. API khác origin: header này kích hoạt preflight CORS, server API phải trả `Access-Control-Allow-Headers: X-Bot-Session`.
  - Request không gắn được header (form `<form method="post">` của trang render từ server, điều hướng): `init({ cookie: true })` ghi `sessionId` vào cookie first-party `_bds` (cookie phiên, `Path=/`, `SameSite=Lax`, `Secure`, theo cùng chế độ consent với `localStorage`). Không có cookie thì login dạng form POST luôn ra `unknown` → luôn phải giải CAPTCHA. Chỉ có tác dụng khi request đi qua backend có mount `bot-server`.
- `bot-server`: `app.use('/api', bot.middleware({ skip }))`, với mỗi request:
  0. **Bỏ qua:** `skip(req)` trả `true` → `req.bot = { type: 'skipped', score: 0, reasons: [] }`, không xét gì thêm.
  1. **Luật trên request** (không trạng thái, cỡ micro-giây): `checkRequest()` ([packages §5](../packages.md#5-phanthanhtunggbot-server)) — luật UA ([MVP1 04 §1](../mvp1/04-server-signals.md#1-user-agent)), header ([MVP1 04 §2](../mvp1/04-server-signals.md#2-header-thiếu--mâu-thuẫn-chỉ-loại-browser)), uy tín IP ([01](01-ip-reputation.md)) chạy trên request API, cùng trọng số.
  2. **Tần suất theo route** (`rate-limiter-flexible`, Redis nếu có): `api.burst-session` (trực tiếp) khi một session gọi cùng route > 120 lần / phút, `api.burst-ip` (môi trường, như mọi bộ đếm theo IP) khi một IP > 600 lần / phút (option `apiRateLimit`). Mặc định cố ý cao: autocomplete tìm kiếm, cập nhật giỏ, polling đều vượt 30 / phút ở người thật. `apiRateLimit` nhận hàm theo `req` để đặt ngưỡng chặt cho `/api/login` (ví dụ 10 / phút / session) và `null` cho route gọi dồn dập. README bắt buộc nêu điều này ngay cạnh ví dụ mount.
  3. **Session:** đọc header `X-Bot-Session`, không có thì cookie `_bds`; `store.getSession`. Session chỉ được dùng khi **cùng UA** với request (và cùng ASN nếu có GeoIP, [02 §1](02-anti-forgery.md#1-gắn-session-với-trình-duyệt-tạo-ra-nó)). Lệch → coi như không có session, reason `api.session-mismatch`.
  4. Gắn `req.bot = { type, score, reasons, cleared }`: điểm = tín hiệu của session + tín hiệu của request (mỗi id tính một lần, gộp họ), phân loại như [MVP1 06](../mvp1/06-scoring.md#phân-loại-type). Không có session hợp lệ mà không thành `bot` → `type: 'unknown'`, reason `api.no-session`. **`req.bot` không bao giờ là `null`.**
  5. **Clearance** ([03](03-challenge.md)): cookie `_bdk` hoặc header `X-Bot-Clearance` hợp lệ (gắn đúng session ở bước 3, hoặc không session mà cùng UA / ASN) → `cleared = true`; không có / sai → `false`. Clearance không đổi `type` / `score`.
- Tín hiệu của request **chỉ nằm trong `req.bot`**, không ghi vào session: không đếm trùng với beacon, và một request lẻ không làm hỏng nhãn của session.
- **Chỉ mount lên route do trình duyệt gọi.** Webhook (Stripe, PayPal…) và app mobile của chính site không có session, UA là thư viện HTTP (`okhttp`…) → `unknown` hoặc `bot` → bị chặn / challenge. README ghi rõ; ngoại lệ nằm trong route đã mount (webhook, client có xác thực riêng, công cụ giám sát của chủ site) thì dùng `skip`.
- **Không tự chặn**: site tự quyết. README gợi ý cho route nhạy cảm:

| `req.bot.type` | Gợi ý |
|---|---|
| `bot` | `403` |
| Có reason `api.burst-session` | `429`. Một mình nó (40) chỉ ra `suspicious`, mà `suspicious` + `cleared` thì được qua → không chặn ở đây thì một clearance mở cửa không giới hạn tốc độ |
| `unknown`, `suspicious` mà `cleared = false` | `401` kèm `{ challenge: true }`; client gọi `bot.challenge()` rồi gửi lại ([03](03-challenge.md)). Site đã có CAPTCHA (Turnstile, hCaptcha…) thì dùng thay cũng được |
| Còn lại (gồm `cleared = true`, `skipped`) | Cho qua. Có reason `auth.key-targeted` / `auth.route-attack` thì đòi `cleared = true` cả với `human` ([05](05-account-signals.md)) |

`unknown` gồm cả người thật gọi API trong ~1–2 giây đầu sau khi tải trang (beacon chưa xử lý xong, [MVP1 00 §7](../mvp1/00-scope.md#7-yêu-cầu-phi-chức-năng)), nên chỉ challenge, không chặn.

**Giới hạn:** bot đủ công phu vẫn tạo được session "sạch" bằng beacon giả (giá trị client và bộ đếm hành vi đều do client tự khai) rồi gọi API cùng UA, cùng mạng. Middleware nâng chi phí (phải tải trang, giả đủ header, giữ tần suất thấp), không loại bỏ hoàn toàn; challenge ở route nhạy cảm vẫn là lớp cuối. PoW ([03](03-challenge.md)) bắt cách này trả CPU cho từng session nhưng không loại bỏ: solver native nhanh hơn JS nhiều lần.

### `middleware()` trên route HTML

Lấp lỗ lớn nhất của site tự host: scraper HTTP không chạy JS, không vào link bẫy, hiện vô hình nên "% traffic là bot" trên dashboard thiếu hẳn nhóm này. Rẻ vì đã có `middleware()` và cookie `_bds`.

- `app.use(bot.middleware({ html: true, skip }))` mount lên route trả HTML. Chỉ xét request có `Accept` chứa `text/html` và method `GET`; còn lại bỏ qua.
- Mỗi request tăng bộ đếm `html:<ip>:<uaHash>` (cửa sổ 10 phút, `rate-limiter-flexible`); mỗi beacon `load` của IP + UA đó tăng bộ đếm `beacon:<ip>:<uaHash>` (ingest làm, không tốn thêm store).
- IP + UA có ≥ 20 trang HTML trong cửa sổ mà bộ đếm beacon = 0 → gọi `onNoScriptTraffic({ siteId, ip, ua, pages })` tối đa 1 lần / IP + UA / 10 phút, và gắn `req.bot.reasons` thêm `html.no-beacon` (trọng số 0). **Không ghi session, không chặn**: người tắt JS, chặn script hay dùng ad-blocker chặn `<endpoint>` cũng dính. Bên dùng lưu lại để báo cáo "crawler không chạy JS" cùng khối link bẫy.
- Request có cookie `_bds` hợp lệ (session đang tồn tại, cùng UA) không tính vào bộ đếm HTML — đó là khách đã có beacon.
- **Kiểm tra giữ cookie (A8)**, bật bằng `html: { cookie: true }`: response chưa có cookie `_bdc` thì đặt `_bdc` (giá trị ngẫu nhiên, cookie phiên, `HttpOnly`, `SameSite=Lax`, `Path=/`); bộ đếm HTML đếm riêng số request **không** mang `_bdc`. Khi gọi `onNoScriptTraffic`, kèm `noCookie: true` nếu ≥ 90% request của IP + UA không mang cookie, và gắn reason `html.no-cookie` (trọng số 0). Tách được thư viện HTTP (không giữ cookie) khỏi người tắt JS / chặn script (vẫn giữ cookie). README: không bật trên route có cache công khai ở CDN — CDN cache response có `Set-Cookie` là phát cùng một cookie cho mọi người.
- Chỉ áp được khi request trang đi qua backend có mount `bot-server`.

## 5. Dữ liệu (thêm / đổi)

`Session` của package thêm `asn`, `asns`, `asnOrg`, `country`, `tz`, `headerSig`. Các collection dưới đây là của **bên dùng** (gợi ý):

| Collection | Thay đổi | Giữ trong |
|---|---|---|
| `sessions` | + các trường `Session` ở trên, `featuresLoggedAt`; bộ đếm riêng của bên dùng | 30 ngày |
| `features` ★ | Một bản ghi / session từ `toFeatures()`, không chứa PII ([06 §3](06-labels-and-data.md#3-nhật-ký-đặc-trưng-features)) | 13 tháng |
| `labels` ★ | Nhãn bot / human theo nguồn ([06 §1](06-labels-and-data.md#1-nguồn-nhãn)) | 13 tháng |

Redis (mới, tuỳ chọn) chỉ giữ trạng thái tạm có TTL. Mất Redis thì không mất dữ liệu bền ([07 §1](07-infra-scale.md#1-redis-cho-trạng-thái-chia-sẻ)).

## 6. Yêu cầu phi chức năng (bổ sung MVP1 §7)

| Yêu cầu | Chi tiết |
|---|---|
| `bot-client` | Vẫn ≤ 10 KB gzip **sau khi** thêm timezone, cookie, bẫy form, `headers()`, solver PoW ([03](03-challenge.md#2-bot-client-botchallenge)) và chuỗi mã hoá |
| `bot-server` | Vẫn p95 < 20 ms. `middleware()` thêm một lần đọc store, vài regex và một lượt đếm tần suất. Tra GeoIP / Tor / dải IP bot nằm trong RAM; **không gọi mạng trong đường xử lý nóng** |
| Fail open | Thiếu dữ liệu (GeoIP chưa tải, Redis down, danh sách IP chưa tải) thì **không sinh tín hiệu**, không lỗi, không chặn. Ngoại lệ có chủ đích: `middleware()` trả `type: 'unknown'` khi không có session — "không thấy" không có nghĩa là "sạch" |
| Phụ thuộc mới | `bot-server`: `@maxmind/geoip2-node`; `ioredis` là peer dependency tuỳ chọn. Không đóng file GeoLite2 vào package ([01](01-ip-reputation.md)). Không thêm gì khác (PoW, clearance, Web Bot Auth dùng `node:crypto`) |
| Bật dần | Mọi tín hiệu mới chạy **log-only** (trọng số 0 qua cấu hình) ít nhất 1 tuần trên site thật, rồi mới bật trọng số ([08 §3](08-scoring.md#3-bật-dần-tín-hiệu-mới)) |
| Quyền riêng tư | `toFeatures()` không trả IP, không `visitorId`. Bên dùng lưu `features` / `labels` thì cập nhật privacy policy: dữ liệu ẩn danh dùng để cải thiện phát hiện |

## 7. Kế hoạch triển khai

### Giai đoạn

| Giai đoạn | Nội dung | Vì sao xếp ở đây |
|---|---|---|
| **2.0 Nền** | Hạ tầng (07), nhật ký đặc trưng + nhãn (06) | Dữ liệu cho MVP10–11 cần thời gian tích luỹ → bắt đầu thu càng sớm càng tốt. Các phần sau đều cần Redis |
| **2.1 Phát hiện** | Uy tín IP + timezone (01), gắn session với UA / ASN (02) | Tăng độ phủ, ít phụ thuộc phần khác |
| **2.2 Hành động** | `bot.middleware()` (§4); PoW + clearance (03); tín hiệu theo tài khoản (05); `addSignals()` + `extraSignals` ([08 §2](08-scoring.md#2-quy-tắc-mới)) | Độc lập với phần khác |
| **2.3 Form** | Bẫy form (04) | Độc lập; có thể đôn lên nếu người dùng ưu tiên chống spam |
| **2.4 Chốt** | Bảng điểm (08), dashboard, ma trận test, DoD | — |

Giai đoạn 2.1–2.3 có thể đổi thứ tự theo ưu tiên của người dùng (MVP1 §11): **chống dò mật khẩu / tạo tài khoản hàng loạt / lạm dụng API → đôn 2.2 lên trước**; **chống spam → đôn 2.3**.

### Task

Ước lượng tính bằng ngày công của 1 dev, **ước lượng thô**, chưa tính review / QA.

| # | Task | File | Phụ thuộc | Ước lượng | Xong khi |
|---|---|---|---|---|---|
| T2.1 | Option `redis`: `RateLimiterRedis` có `insuranceLimiter` bản memory, cờ bẫy và cờ `rate.ip-flood` lưu trên Redis | [07 §1](07-infra-scale.md#1-redis-cho-trạng-thái-chia-sẻ) | — | 2 | Test tắt Redis giữa chừng: vẫn trả `204`; không truyền `redis` vẫn chạy |
| T2.2 | Store Mongo mẫu (`examples/mongo-store`) chạy nhiều instance: kiểm chứng toán tử nguyên tử (`$inc` / `$max`, `typeRank`), thống kê theo ngày qua `onSessionChange`. Interface nguyên tử đã có từ MVP1 | [07 §2](07-infra-scale.md#2-ghi-session-nguyên-tử) | T2.1 | 2 | Load test 2 instance: không mất tín hiệu, thống kê theo ngày khớp `sessions` |
| T2.3 | `bot.close()`: ngừng nhận beacon, xả hàng đợi | [07 §4](07-infra-scale.md#4-triển-khai) | — | 1 | SIGTERM khi đang có hàng đợi: xử lý hết rồi mới thoát |
| T2.4 | `headerSig` + `toFeatures()` trong package; job mẫu đóng session ghi `features` (trong `express-demo`) | [06 §3](06-labels-and-data.md#3-nhật-ký-đặc-trưng-features) | T2.2 | 3 | Session hết hoạt động 30 phút có đúng 1 bản ghi `features`, có lấy mẫu |
| T2.5 | Nhãn: ma trận bot chạy theo lịch trên `express-demo` qua nhiều mạng (`synthetic`); QA khai `visitorId` (`internal-human`); nhãn `honeypot` tự động | [06 §1](06-labels-and-data.md#1-nguồn-nhãn) | T2.4 | 2 | `labels` có bản ghi từ cả 3 nguồn trên `express-demo` |
| T2.6 | GeoLite2 + danh sách ASN hosting + Tor → `ip.datacenter`, `ip.tor`; tập `asns` trong session → `ip.asn-hopping` | [01 §1–3](01-ip-reputation.md#1-nguồn-dữ-liệu) | — | 4 | Test case 01 đạt |
| T2.7 | Script thu timezone; bảng quốc gia → offset; `client.tz-mismatch`, `client.tz-utc` | [01 §4](01-ip-reputation.md#4-timezone-lệch-quốc-gia-của-ip-c3c) | T2.6 | 2 | Test case 01 đạt, có ca Windows VN dùng `Asia/Bangkok` |
| T2.8 | Gắn session với UA / ASN (beacon + `middleware()`) | [02 §1](02-anti-forgery.md#1-gắn-session-với-trình-duyệt-tạo-ra-nó) | T2.2 | 1 | Beacon dùng `sessionId` với UA khác bị bỏ; `middleware()` không nhận session lệch UA / ASN |
| T2.9 | Mã hoá chuỗi automation lúc build — **ưu tiên thấp**, làm cuối nếu còn thời gian | [02 §3](02-anti-forgery.md#3-mã-hoá-chuỗi-automation) | — | 1 | Bundle không còn chuỗi `webdriver`, `cdc_`, `__playwright` |
| T2.10 | `bot.addSignals()` + option `extraSignals`: tín hiệu của bên dùng có trọng số, nhóm, họ; áp cùng luật chấm điểm | [08 §2](08-scoring.md#2-quy-tắc-mới) | T2.2 | 1 | Tín hiệu nạp vào session được chấm lại và có thể nâng nhãn; id chưa khai bị bỏ qua, báo `onError` |
| T2.14 | `protectForms()` + beacon `form` + tuỳ chọn chặn gửi | [04](04-form-honeypot.md) | — | 3 | Test case 04 đạt trên `express-demo`, kể cả autofill của trình quản lý mật khẩu |
| T2.15 | Bảng điểm; script số liệu hằng tuần mẫu | [08](08-scoring.md), [06 §4](06-labels-and-data.md#4-số-liệu-nội-bộ) | Tất cả | 1 | Bảng ví dụ 08 thành test và đều pass |
| T2.16 | Mở rộng ma trận test, chạy DoD | §8 | Tất cả | 3 | DoD §8 đạt |
| T2.17 | `bot.middleware()` + `bot.headers()` + option `cookie`: `checkRequest()`, `api.burst-session` / `api.burst-ip`, đọc header hoặc cookie, dùng session chỉ khi cùng UA / ASN, `type: 'unknown'`, `skip` | [§4](#botmiddleware) | T2.2, T2.8 | 5 | `express-demo`: `/api/login` trả `403` cho Puppeteer và `python-requests`, challenge khi không có session, `200` cho trình duyệt thật cả khi login bằng form POST; webhook giả lập trong `skip` không bị xét |
| T2.18 | Dải IP bot công bố (Google, Bing, Apple, OpenAI, Perplexity): xác thực không cần DNS, AI crawler | [01 §5](01-ip-reputation.md#5-dải-ip-bot-công-bố-mở-rộng-a5) | — | 2 | Test case 01 §5 đạt |
| T2.19 | `middleware({ html: true })` + `onNoScriptTraffic`: bộ đếm HTML / beacon theo IP + UA | [§4](#middleware-trên-route-html) | T2.17 | 2 | `express-demo`: `wget -r` 30 trang → hook gọi 1 lần; trình duyệt thật 30 trang → không gọi; người tắt JS → gọi nhưng không bị chặn |
| T2.20 | PoW + clearance: adapter `h.challenge`, `bot.challenge()`, `clearanceSecret` xoay khoá, `req.bot.cleared`, chống dùng lại lời giải, bài không session | [03](03-challenge.md) | T2.17 | 4 | Test case 03 đạt; Android tầm trung giải ≤ 2 giây |
| T2.21 | `reportOutcome()` + bộ đếm theo key / session / IP / route + `onAuthAttack` | [05](05-account-signals.md) | T2.17 | 3 | Test case 05 đạt |
| T2.22 | Dải IP cloud công bố, DB-IP Lite mặc định, Web Bot Auth | [01 §1, §6](01-ip-reputation.md) | T2.6, T2.18 | 3 | Test case 01 đạt |
| T2.23 | `html: { cookie: true }`: cookie `_bdc` + `html.no-cookie` | [§4](#middleware-trên-route-html) | T2.19 | 1 | `wget -r` 30 trang → hook có `noCookie: true`; trình duyệt tắt JS → `noCookie: false` |
| | **Tổng** | | | **~46** | |

## 8. Kiểm thử & Definition of Done

- **Unit test** (`node:test`): mọi tín hiệu mới, xác thực token, bảng offset timezone, chuyển trạng thái `typeRank`, `middleware()`, `toFeatures()`, `addSignals()` / `extraSignals`.
- **Ma trận người thật (bổ sung MVP1 §9).** Kỳ vọng `human`, trừ các ca có ghi chú: người Việt Nam dùng Chrome Windows; người dùng iCloud Private Relay; người dùng VPN thương mại (NordVPN / Proton) server nước khác (**tối đa `suspicious`**); Tor Browser (**tối đa `suspicious`**); VDI / cloud desktop doanh nghiệp (Azure Virtual Desktop, Windows 365, Citrix, AWS WorkSpaces) (**tối đa `suspicious`**); dev mở DevTools trên VPN (**tối đa `suspicious`**); người dùng extension đổi UA (**tối đa `suspicious`**); điền form bằng autofill / 1Password / Bitwarden; gõ tiếng Việt bằng Unikey / EVKey; (`express-demo`) login bằng form POST có cookie `_bds` → nhận nhãn session, không bị challenge; trình duyệt thật bị đòi challenge → giải xong không thấy UI, ≤ 2 giây trên Android tầm trung; người gõ sai mật khẩu của mình 3 lần → không `auth.multi-key-session`.
- **Ma trận bot (bổ sung).** Kỳ vọng `bot`: Puppeteer trên AWS / GCP; bot điền form chạy JS; beacon giả bằng `curl` có payload đúng schema; (`express-demo`) Puppeteer và `python-requests` (không có session) gọi `/api/login` bị `403`; `curl_cffi` giả đủ header Chrome, không có session → `unknown` → challenge; dùng lại `X-Bot-Session` của trình duyệt thật từ UA khác → không nhận nhãn của session đó; UA `GPTBot` từ IP ngoài dải OpenAI → `ua.fake-good-bot`; bot xoay proxy dân cư theo request → có `ip.asn-hopping`; tín hiệu bên dùng nạp bằng `addSignals()` (đã khai trong `extraSignals`) làm session nâng nhãn; `checkRequest()` trên IP cloud không có session → có `ip.datacenter`; (`express-demo`) `curl_cffi` + solver Python tạo session giả rồi gọi `/api/login` → phải giải PoW mỗi session, ghi lại thời gian giải; dò 200 tài khoản từ 200 IP → `auth.route-attack` + `onAuthAttack`; một session thử 10 tài khoản → `auth.multi-key-session` → `bot`.
- **Không chặn nhầm:** (`express-demo`) webhook giả lập (UA `Stripe/1.0`) và client mobile (UA `okhttp`) trên route nằm trong `skip` → `type: 'skipped'`; trình duyệt thật gõ autocomplete 40 request / phút vào `/api/search` → không `api.burst-*` với ngưỡng mặc định.
- **Scraper không chạy JS** (`express-demo`): `wget -r` / `python-requests` tải 30 trang HTML → `onNoScriptTraffic` được gọi, không request nào bị chặn.
- **Load test:** 2 instance `bot-server` sau load balancer, có `redis`, 1000 beacon/giây: p95 < 20 ms, không mất tín hiệu, thống kê theo ngày khớp.

**Definition of Done**

- [ ] Các ma trận trên đạt trên `express-demo`.
- [ ] `express-demo` dùng `bot.middleware()` chặn được bot ở `/api/login`, kể cả HTTP thô không có session; trình duyệt thật không bị chặn, kể cả login bằng form POST; route trong `skip` không bị xét.
- [ ] `/api/login` trên `express-demo` dùng `bot.challenge()` cho `unknown` / `suspicious`, không cần CAPTCHA bên thứ ba; dò mật khẩu phân tán gọi được `onAuthAttack`.
- [ ] Mọi tín hiệu mới đã chạy log-only ≥ 1 tuần trên site thật trước khi bật trọng số.
- [ ] `bot-server` chạy 2 instance ổn định với `redis`; tắt Redis không làm sập; không truyền `redis` vẫn chạy như MVP1.
- [ ] `bot-client` ≤ 10 KB gzip; hai package phát hành lên registry private cùng số phiên bản.
- [ ] `features` và `labels` đang được ghi trên `express-demo` / site pilot, có nhãn từ ≥ 3 nguồn.

## 9. Quyết định đã chốt trong tài liệu này

- Redis là tuỳ chọn, do bên dùng truyền vào. Package không quy định số tiến trình.
- `bot.middleware()` chỉ gắn nhãn, không tự chặn; site tự quyết. `req.bot` luôn có giá trị: không có session hợp lệ → `unknown`; request trong `skip` → `skipped`. Tín hiệu của request không ghi vào session.
- Middleware đọc session từ header `X-Bot-Session` hoặc cookie first-party `_bds` (site tự host). Cookie tắt mặc định, bật bằng `init({ cookie: true })`.
- Session chỉ dùng được với đúng UA đã tạo nó ([02 §1](02-anti-forgery.md#1-gắn-session-với-trình-duyệt-tạo-ra-nó)).
- Không làm token có ký và keymap làm rối payload ([02](02-anti-forgery.md)).
- Có PoW + clearance tự host, cấp **sau** khi client làm việc và gắn session / UA / ASN ([03](03-challenge.md)); clearance không đổi `type`, chỉ là cổng cho `unknown` / `suspicious`.
- Package không biết login đúng / sai: site báo bằng `reportOutcome()`; tín hiệu về mục tiêu (key, route) trọng số 0, chỉ dùng để đòi clearance ([05](05-account-signals.md)).
- `checkRequest()` dùng chung cho bước 1 của `middleware()` và cho đơn không có session.
- Package không sở hữu `features` / `labels`: chỉ cung cấp `toFeatures()`.
- Không thêm message queue.
- Tín hiệu của bên dùng nạp qua `addSignals()` phải khai trong `extraSignals`; package không chứa tín hiệu riêng của nền tảng nào ([08 §2](08-scoring.md#2-quy-tắc-mới)).
- Không cộng điểm hai lần cho cùng một sự việc (ví dụ timezone `UTC` không đồng thời bị tính là lệch quốc gia) ([08 §2](08-scoring.md#2-quy-tắc-mới)).
- Mọi bộ đếm theo IP (kể cả bộ đếm bên dùng tự nạp) là nhóm môi trường; chỉ bộ đếm theo session mới là trực tiếp ([08 §2](08-scoring.md#2-quy-tắc-mới)).
- `api.burst-session` (trực tiếp) / `api.burst-ip` (môi trường) mặc định cao (120 / 600 mỗi phút mỗi route) và cấu hình được theo route; site tự siết ở login ([§4](#botmiddleware)).
- `middleware({ html: true })` chỉ báo cáo scraper không chạy JS qua hook, không bao giờ chặn ([§4](#middleware-trên-route-html)).
- Thu dữ liệu cho MVP10–11 ngay từ giai đoạn 2.0, kể cả chữ ký thứ tự header (chỉ làm dữ liệu; A4 không làm luật).

## 10. Rủi ro

| Rủi ro | Giảm thiểu |
|---|---|
| Người dùng VPN / Tor / VDI bị gắn `bot` | `ip.*`, `tz-*` thuộc nhóm môi trường: tổng tín hiệu trực tiếp < 40 thì tối đa `suspicious` ([MVP1 06](../mvp1/06-scoring.md#nhóm-tín-hiệu)); có trong ma trận người thật |
| Site chặn bằng `middleware()` gắn nhầm người thật | README chỉ chặn khi `type === 'bot'`; `suspicious` / `unknown` chỉ challenge; khuyến nghị chạy log-only trước |
| Site mount `middleware()` lên webhook / API của app mobile → chặn nhầm | README: chỉ mount trên route trình duyệt gọi; option `skip` cho ngoại lệ |
| Ad-blocker chặn beacon → người thật thành `unknown` | Đặt tên endpoint trung tính ([MVP1 03](../mvp1/03-ingest-api.md#endpoint)); `unknown` chỉ challenge, không chặn |

## 11. Còn để ngỏ

- CrowdSec CTI / dịch vụ phát hiện residential proxy (trả phí): proxy dân cư giữ cố định IP (sticky) vẫn vượt qua được A6; loại xoay IP theo request đã có `ip.asn-hopping`. Đánh giá chi phí sau khi có số liệu `ip.*` thật. MVP10 thử phát hiện qua WebRTC ([../mvp10/02](../mvp10/02-webrtc-proxy.md)).
- Chỉnh độ nhạy theo site: package đã có option `thresholds`; cần số liệu FP thật để gợi ý giá trị.
- **AI agent mua hộ người** (trình duyệt agent, agent mua hàng): hiện hoặc thành `bot` (đơn khách trả tiền thật bị bên dùng gắn cờ), hoặc `good-bot` khi xác thực được (không cờ). Cần quyết định sản phẩm: tách loại riêng hay không, có gắn cờ đơn không. Xác thực bằng chữ ký Web Bot Auth đã đưa vào phạm vi ([01 §6](01-ip-reputation.md#6-web-bot-auth-chữ-ký-http-của-bot--agent)); quyết định loại `type` riêng cho agent vẫn để ngỏ.
- ~~(Tự host) Trang HTML tải mà không có beacon~~ — đã đưa vào phạm vi: [§4 `middleware()` trên route HTML](#middleware-trên-route-html), task T2.19.
