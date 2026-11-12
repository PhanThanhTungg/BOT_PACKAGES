# MVP2 — Phạm vi, kiến trúc & kế hoạch triển khai

> Tài liệu mô tả cách triển khai, chưa có code. Các file 01–08 đi vào chi tiết từng phần của package; phần riêng Shopify (03, 05 cũ) đã chuyển sang [../shopify/](../shopify/00-integration.md). Nền tảng: [../overview.md](../overview.md), [../packages.md](../packages.md), [../mvp1/00-scope.md](../mvp1/00-scope.md). Mọi quyết định MVP1 giữ nguyên trừ khi file này ghi rõ là đổi.

## 1. Mục tiêu

MVP1 giúp chủ website **thấy** bot. MVP2 giúp **thấy rõ hơn, khó bị lừa hơn và cho chủ website hành động**.

MVP2 coi là thành công khi:

- Bắt thêm được bot chạy trên cloud, qua Tor hoặc dùng proxy ở nước khác (A6, C3c). Người dùng VPN thật tối đa chỉ bị gắn `suspicious`, không bị gắn `bot`.
- Beacon giả không mang token hợp lệ bị nhận ra. Muốn giả beacon thì phải tải trang thật của site.
- **Site tự host chặn được bot ở API của mình** (login, đăng ký, thêm giỏ) bằng `bot.middleware()` ([§4](#botmiddleware)).
- Bot spam form (loại có chạy JS) được đếm, và chủ website có thể chặn việc gửi form (B2).
- `bot-server` chạy được nhiều instance mà chấm điểm vẫn đúng ([07](07-infra-scale.md)).
- **(Shopify)** Phát hiện bot gom hàng và bot thử thẻ qua tốc độ thêm giỏ / checkout / thanh toán (E2); chủ shop tự động tag / giữ đơn bot bằng Shopify Flow (E3); hệ thống khác đọc được nhãn bot qua API.
- **Đã thu đủ dữ liệu có nhãn để bắt đầu MVP3** ([06](06-labels-and-data.md)) — chủ yếu từ app Shopify.

## 2. Điều kiện bắt đầu

| Điều kiện | Vì sao |
|---|---|
| MVP1 đạt Definition of Done (cả dev store lẫn `express-demo`) | Nền của mọi thứ dưới đây |
| MVP1 đã chạy thật ≥ 4 tuần trên vài site thật (shop của app Shopify là nguồn chính) | Cần số liệu thật để hiệu chỉnh ngưỡng; overview ghi "cần dữ liệu IP và đánh giá từ người dùng thật" |
| Đã ghi kết quả các spike của MVP1: Client Hints có ổn định không ([04 §2](../mvp1/04-server-signals.md#2-header-thiếu--mâu-thuẫn-chỉ-loại-browser)); (Shopify) pixel đọc được storage của app embed không ([shopify/mvp1-merchant-output §B.2](../shopify/mvp1-merchant-output.md#luồng)), header nào app proxy chuyển tiếp ([../shopify/00-integration.md](../shopify/00-integration.md)) | 01 dựa vào dữ liệu header; phần commerce của Shopify dựa vào spike pixel |
| Đã trả lời các mục "còn để ngỏ" ở [MVP1 §11](../mvp1/00-scope.md#11-còn-để-ngỏ), nhất là consent và ưu tiên của người dùng | Quyết định thứ tự các giai đoạn ở §7 |

## 3. Phạm vi

| Trong MVP2 | Kỹ thuật | Package | File |
|---|---|---|---|
| Uy tín IP (datacenter, Tor) và lệch múi giờ | A6, C3c | server (+ client thu `tz`) | [01-ip-reputation.md](01-ip-reputation.md) |
| Token có ký, làm rối script | Chống giả payload | server + build client | [02-anti-forgery.md](02-anti-forgery.md) |
| Bẫy trong form | B2 | client | [04-form-honeypot.md](04-form-honeypot.md) |
| `bot.middleware()` + `bot.headers()`: chặn ở API của site | — | server + client | [§4](#botmiddleware), [packages §7](../packages.md#7-lộ-trình-package) |
| Thu nhãn và dữ liệu đặc trưng cho MVP3 | Chuẩn bị D2, A4 | server (`toFeatures`) + bên dùng | [06-labels-and-data.md](06-labels-and-data.md) |
| Redis tuỳ chọn, ghi session nguyên tử | Hạ tầng | server | [07-infra-scale.md](07-infra-scale.md) |
| Bảng tín hiệu mới, quy tắc cộng điểm | D1 | server | [08-scoring.md](08-scoring.md) |
| **(Shopify)** Tín hiệu giỏ hàng / checkout / thanh toán qua pixel; siết cờ đơn hàng | E2 (+ hoàn thiện E1) | app Shopify | [shopify/mvp2-commerce-signals](../shopify/mvp2-commerce-signals.md) |
| **(Shopify)** Flow trigger, API đọc nhãn bot | E3, API | app Shopify | [shopify/mvp2-flow-and-api](../shopify/mvp2-flow-and-api.md) |

**Ngoài phạm vi:** chặn tải trang; (Shopify) chặn checkout (E4 → MVP3); fingerprint (C4), hành vi chi tiết (C5b), thứ tự header (A4), ML (D2) → MVP3; adapter cho framework khác Express; billing; **(Shopify) hệ thống webhook riêng của app**: Flow đã có action "Send HTTP request", khi nào chủ shop không dùng được Flow mà vẫn cần thì mới làm ([shopify/mvp2-flow-and-api](../shopify/mvp2-flow-and-api.md)); CrowdSec / proxy dân cư (residential proxy) → để ngỏ (§11).

## 4. Kiến trúc (thay đổi so với MVP1 được đánh dấu ★)

```
Trình duyệt
 └─ bot-client ─ beacon load/leave/form★ (+ token★) ─────► <endpoint>  ┐
    ├─ link bẫy ─────────────────────────────────────────► <trapPath>  │ Backend bất kỳ (Node)
    └─ fetch API của site + X-Bot-Session★ ──────────────► /api/*      │  └─ bot-server
                                                                        │     ├─ middleware()★ → req.bot
   GeoLite2 ASN/Country★ (file bên dùng truyền vào) + Tor list★ (RAM) ─┤     ├─ signals → score
   Redis★ tuỳ chọn: bộ đếm tần suất, cờ bẫy ───────────────────────────┤     └─ store (+ ghi nguyên tử★)
                                                                        ┘          │ hook / toFeatures★
                                                                                   ▼
                                                                  DB của bên dùng: sessions, features★, labels★

┌ (Shopify) app Shopify — một bên dùng ───────────────────────────────────────────────────────┐
│ App embed nạp bot-client · app proxy → trapHit() · Web pixel atc/checkout/payment★ → /v1/pixel★ │
│ Job đơn hàng★ → orderRiskAssessmentCreate → flowTriggerReceive★ · dashboard + API key★          │
│ Chi tiết: ../shopify/                                                                            │
└──────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- Package không quy định số tiến trình. **(Shopify)** App tách `ingest` / `admin` từ một codebase, scale `ingest` riêng ([07 §4](07-infra-scale.md#4-triển-khai)).
- **Không thêm message queue.** (Shopify) Việc nào không được mất (ghi lên Shopify) thì lưu trạng thái trong Mongo, có poller chạy ([shopify/mvp2-commerce-signals §3](../shopify/mvp2-commerce-signals.md#3-job-đơn-hàng-bền--đối-chiếu-ip)).

### `bot.middleware()`

Thay thế chung cho E2 / E4 trên site tự host: site thấy request API của chính mình nên chặn được trực tiếp, không cần pixel hay Shopify Function.

- `bot-client`: `bot.headers()` trả `{ 'X-Bot-Session': sessionId }`, site gắn vào `fetch` tới API của mình.
- `bot-server`: `app.use('/api', bot.middleware())` đọc `X-Bot-Session`, tra session qua store, gắn `req.bot = { type, score, reasons }`. Không có header / không có session → `req.bot = null`. **Không tự chặn**: site tự quyết `if (req.bot?.type === 'bot') return res.status(403).end()`.
- Middleware chỉ đọc, không cộng tín hiệu từ request API ở MVP2 (tránh tính tần suất hai lần với beacon). Chạy tín hiệu server trên request API là việc để sau.

## 5. Dữ liệu (thêm / đổi)

`Session` của package thêm `asn`, `asnOrg`, `country`, `tz`, `typeRank`, `headerSig`, `signals` dạng map `{id: count}` ([07 §2](07-infra-scale.md#2-ghi-session-nguyên-tử)). Các collection dưới đây là của **bên dùng** (bản của app Shopify):

| Collection | Thay đổi | Giữ trong |
|---|---|---|
| `shops` (Shopify) | + `tokenSecrets[]`, `settings` (`formProtection`, `networkSharing` dành cho MVP3), `flowEnabled` | Như MVP1 |
| `sessions` | + các trường `Session` ở trên, `featuresLoggedAt`; (Shopify) bộ đếm commerce | 30 ngày |
| `orderRisks` (Shopify) | + `status`, `attempts`, `nextAttemptAt`, `lockedUntil`, `skipped`, `flowFiredAt`, `feedback` | 90 ngày |
| `features` ★ | Một bản ghi / session từ `toFeatures()`, không chứa PII ([06 §3](06-labels-and-data.md#3-nhật-ký-đặc-trưng-features)) | 13 tháng |
| `labels` ★ | Nhãn bot / human theo nguồn ([06 §1](06-labels-and-data.md#1-nguồn-nhãn)) | 13 tháng |
| `apiKeys` ★ (Shopify) | `shop`, `name`, `hash`, `createdAt`, `lastUsedAt`, `revokedAt` | Tới khi thu hồi + `shop/redact` |

Redis (mới, tuỳ chọn) chỉ giữ trạng thái tạm có TTL. Mất Redis thì không mất dữ liệu bền ([07 §1](07-infra-scale.md#1-redis-cho-trạng-thái-chia-sẻ)).

## 6. Yêu cầu phi chức năng (bổ sung MVP1 §7)

| Yêu cầu | Chi tiết |
|---|---|
| `bot-client` | Vẫn ≤ 10 KB gzip **sau khi** thêm timezone, token, bẫy form, `headers()` và keymap |
| `bot-server` | Vẫn p95 < 20 ms. `middleware()` chỉ thêm một lần đọc store.  Tra GeoIP / Tor nằm trong RAM; **không gọi mạng trong đường xử lý nóng** |
| Fail open | Thiếu dữ liệu (GeoIP chưa tải, Redis down, keymap lạ) thì **không sinh tín hiệu**, không lỗi, không chặn. Riêng keymap lạ thì bỏ beacon ([02](02-anti-forgery.md)) |
| Phụ thuộc mới | `bot-server`: `@maxmind/geoip2-node`; `ioredis` là peer dependency tuỳ chọn. Không đóng file GeoLite2 vào package ([01](01-ip-reputation.md)). Không thêm gì khác |
| Bật dần | Mọi tín hiệu mới chạy **log-only** (trọng số 0 qua cấu hình) ít nhất 1 tuần trên site thật, rồi mới bật trọng số ([08 §3](08-scoring.md#3-bật-dần-tín-hiệu-mới)) |
| Quyền riêng tư | `toFeatures()` không trả IP, không `visitorId`. (Shopify) Cập nhật privacy policy + DPA: dữ liệu ẩn danh dùng để cải thiện phát hiện |

## 7. Kế hoạch triển khai

### Giai đoạn

| Giai đoạn | Nội dung | Vì sao xếp ở đây |
|---|---|---|
| **2.0 Nền** | Hạ tầng (07), nhật ký đặc trưng + nhãn (06) | Dữ liệu cho MVP3 cần thời gian tích luỹ → bắt đầu thu càng sớm càng tốt. Các phần sau đều cần Redis |
| **2.1 Phát hiện** | Uy tín IP + timezone (01), token + làm rối script (02) | Tăng độ phủ, ít phụ thuộc phần khác |
| **2.2 Hành động** | `bot.middleware()` (§4); (Shopify) tín hiệu commerce + job đơn hàng, Flow + API | Middleware độc lập; Flow cần job đơn hàng |
| **2.3 Form** | Bẫy form (04) | Độc lập; có thể đôn lên nếu người dùng ưu tiên chống spam |
| **2.4 Chốt** | Bảng điểm (08), dashboard, ma trận test, DoD | — |

Giai đoạn 2.1–2.3 có thể đổi thứ tự theo ưu tiên của người dùng (MVP1 §11): **chống bot gom hàng / thử thẻ / dò mật khẩu → đôn 2.2 lên trước**; **chống spam → đôn 2.3**.

### Task

Ước lượng tính bằng ngày công của 1 dev, **ước lượng thô**, chưa tính review / QA.

| # | Task | File | Phụ thuộc | Ước lượng | Xong khi |
|---|---|---|---|---|---|
| T2.1 | Option `redis`: `RateLimiterRedis` có `insuranceLimiter` bản memory, cờ bẫy lưu trên Redis | [07 §1](07-infra-scale.md#1-redis-cho-trạng-thái-chia-sẻ) | — | 2 | Test tắt Redis giữa chừng: vẫn trả `204`; không truyền `redis` vẫn chạy |
| T2.2 | Store nguyên tử: `mergeSession` / `raiseType` trong package; (Shopify) bản Mongo (`$inc` / `$max`, `typeRank`), `dailyStats` qua `onSessionChange` | [07 §2](07-infra-scale.md#2-ghi-session-nguyên-tử) | T2.1 | 3 | Load test 2 instance: không mất tín hiệu, `dailyStats` khớp `sessions` |
| T2.3 | `bot.close()`; (Shopify) tách entrypoint `ingest` / `admin`, `/healthz`, tắt êm | [07 §4](07-infra-scale.md#4-triển-khai) | — | 1 | Deploy lại không mất lô đang chờ |
| T2.4 | `headerSig` + `toFeatures()` trong package; (Shopify) job đóng session ghi `features` | [06 §3](06-labels-and-data.md#3-nhật-ký-đặc-trưng-features) | T2.2 | 3 | Session hết hoạt động 30 phút có đúng 1 bản ghi `features`, có lấy mẫu |
| T2.5 | Nhãn: ma trận bot chạy theo lịch (dev store + `express-demo`); (Shopify) phản hồi chủ shop trên đơn, webhook `orders/cancelled` | [06 §1–2](06-labels-and-data.md#1-nguồn-nhãn) | T2.4 | 4 | `labels` có bản ghi từ cả 3 nguồn trên dev store |
| T2.6 | GeoLite2 + danh sách ASN hosting + Tor → `ip.datacenter`, `ip.tor` | [01 §1–3](01-ip-reputation.md#1-nguồn-dữ-liệu) | — | 3 | Test case 01 đạt |
| T2.7 | Script thu timezone; bảng quốc gia → offset; `client.tz-mismatch`, `client.tz-utc` | [01 §4](01-ip-reputation.md#4-timezone-lệch-quốc-gia-của-ip-c3c) | T2.6 | 2 | Test case 01 đạt, có ca Windows VN dùng `Asia/Bangkok` |
| T2.8 | Token: `issueToken()`, `getTokenSecrets`, verify, log-only; (Shopify) app-data metafield, Liquid, job xoay khoá | [02 §1](02-anti-forgery.md#1-token-có-ký) | — | 3 | Đo xong tuổi token trên site thật, đã chốt cửa sổ chấp nhận; `express-demo` phát token được |
| T2.9 | Keymap theo phiên bản script, mã hoá chuỗi nhạy cảm | [02 §2](02-anti-forgery.md#2-làm-rối-script) | T2.8 | 2 | Bundle không còn chuỗi `webdriver`, `cdc_`; server đọc được 2 phiên bản |
| T2.10 | (Shopify) Pixel gửi `atc` / `checkout_started` / `payment_submitted` → `/v1/pixel` → tín hiệu `commerce.*` | [shopify/mvp2-commerce-signals §1–2](../shopify/mvp2-commerce-signals.md#1-pixel-thu-thêm-sự-kiện) | T2.1, T2.2 | 4 | Test case 03 đạt |
| T2.11 | (Shopify) Job đơn hàng bền (trạng thái, retry, khoá), đối chiếu IP với `clientIp` của đơn | [shopify/mvp2-commerce-signals §3](../shopify/mvp2-commerce-signals.md#3-job-đơn-hàng-bền--đối-chiếu-ip) | T2.10 | 3 | Admin API trả `THROTTLED` → retry thành công; IP lệch → bỏ qua |
| T2.12 | (Shopify) Flow trigger extension + gọi `flowTriggerReceive` | [shopify/mvp2-flow-and-api A](../shopify/mvp2-flow-and-api.md#phần-a--shopify-flow-trigger) | T2.11 | 2 | Workflow mẫu trên dev store tag được đơn bot |
| T2.13 | (Shopify) API key + 3 endpoint + tài liệu API | [shopify/mvp2-flow-and-api B](../shopify/mvp2-flow-and-api.md#phần-b--api-đọc-nhãn-bot) | T2.2 | 3 | Test case 05 B đạt |
| T2.14 | `protectForms()` + beacon `form` + tuỳ chọn chặn gửi | [04](04-form-honeypot.md) | — | 3 | Test case 04 đạt trên dev store và `express-demo`, kể cả autofill của trình quản lý mật khẩu |
| T2.15 | Bảng điểm; (Shopify) câu mô tả reason mới, khối dashboard mới, script số liệu hằng tuần | [08](08-scoring.md), [06 §4](06-labels-and-data.md#4-số-liệu-nội-bộ) | Tất cả | 2 | Bảng ví dụ 08 thành test và đều pass |
| T2.16 | Mở rộng ma trận test, chạy DoD | §8 | Tất cả | 3 | DoD §8 đạt |
| T2.17 | `bot.middleware()` + `bot.headers()` | [§4](#botmiddleware) | T2.2 | 3 | `express-demo`: `/api/login` trả `403` cho Puppeteer, `200` cho trình duyệt thật; thiếu header → `req.bot = null` |
| | **Tổng** | | | **~46** | |

## 8. Kiểm thử & Definition of Done

- **Unit test** (`node:test`): mọi tín hiệu mới, xác thực token, bảng offset timezone, chuyển trạng thái `typeRank`, `middleware()`, `toFeatures()`; (Shopify) API auth.
- **Ma trận người thật (bổ sung MVP1 §9).** Kỳ vọng `human`, trừ các ca có ghi chú: người Việt Nam dùng Chrome Windows; người dùng iCloud Private Relay; người dùng VPN thương mại (NordVPN / Proton) server nước khác (**tối đa `suspicious`**); Tor Browser (**tối đa `suspicious`**); (Shopify) khách mua nhanh bằng Shop Pay; điền form bằng autofill / 1Password / Bitwarden; gõ tiếng Việt bằng Unikey / EVKey.
- **Ma trận bot (bổ sung).** Kỳ vọng `bot`: Puppeteer trên AWS / GCP; bot điền form chạy JS; beacon giả bằng `curl` có payload đúng schema nhưng không có token; (`express-demo`) Puppeteer gọi `/api/login` bị `403`; (Shopify) bot thêm giỏ hàng loạt, bot thử thẻ (nhiều `payment_info_submitted`).
- **Load test:** 2 instance `bot-server` (app Shopify: `ingest`) sau load balancer, có `redis`, 1000 beacon/giây: p95 < 20 ms, không mất tín hiệu, `dailyStats` khớp.

**Definition of Done**

- [ ] Các ma trận trên đạt trên dev store và `express-demo`.
- [ ] `express-demo` dùng `bot.middleware()` chặn được bot ở `/api/login`; trình duyệt thật không bị chặn.
- [ ] Mọi tín hiệu mới đã chạy log-only ≥ 1 tuần trên site thật trước khi bật trọng số.
- [ ] `bot-server` chạy 2 instance ổn định với `redis`; tắt Redis không làm sập; không truyền `redis` vẫn chạy như MVP1.
- [ ] `bot-client` ≤ 10 KB gzip; hai package phát hành lên registry private cùng số phiên bản.
- [ ] (Shopify) Tỷ lệ "không phải bot" do chủ shop đánh dấu trên đơn bị gắn cờ được đo và báo cáo.
- [ ] (Shopify) Workflow Flow mẫu tag được đơn bot trên dev store.
- [ ] (Shopify) API trả đúng nhãn cho đơn / visitor; key bị thu hồi thì trả `401`.
- [ ] (Shopify) `features` và `labels` đang được ghi, có nhãn từ ≥ 3 nguồn.
- [ ] (Shopify) Privacy policy / DPA đã cập nhật.

## 9. Quyết định đã chốt trong tài liệu này

- Redis là tuỳ chọn, do bên dùng truyền vào. Package không quy định số tiến trình.
- `bot.middleware()` chỉ gắn nhãn, không tự chặn; site tự quyết.
- Package không sở hữu `features` / `labels`: chỉ cung cấp `toFeatures()`.
- (Shopify) Tách hai tiến trình `ingest` / `admin` từ một codebase.
- Không thêm message queue. (Shopify) Job đơn hàng dùng trạng thái lưu trong Mongo.
- (Shopify) Không xây webhook riêng. Chủ shop cần đẩy dữ liệu ra ngoài thì dùng Flow "Send HTTP request".
- Không cộng điểm hai lần cho cùng một sự việc (ví dụ timezone `UTC` không đồng thời bị tính là lệch quốc gia) ([08 §2](08-scoring.md#2-quy-tắc-mới)).
- Thu dữ liệu cho MVP3 ngay từ giai đoạn 2.0, kể cả chữ ký thứ tự header (A4).

## 10. Rủi ro

| Rủi ro | Giảm thiểu |
|---|---|
| Người dùng VPN / Tor bị gắn `bot` | Trọng số được chọn sao cho chỉ dựa vào IP + timezone thì không vượt 69 ([08](08-scoring.md)); có trong ma trận người thật |
| Cache trang (Shopify, CDN của site) làm token "cũ" hàng loạt | Đo tuổi token ở chế độ log-only trước khi chốt cửa sổ ([02](02-anti-forgery.md)) |
| Site chặn bằng `middleware()` gắn nhầm người thật | Ví dụ trong README chỉ chặn khi `type === 'bot'`, không chặn `suspicious`; khuyến nghị chạy log-only trước |
| (Shopify) Chủ shop tạo workflow Flow huỷ đơn tự động, gây huỷ nhầm | Workflow mẫu chỉ **tag + giữ fulfillment**, không huỷ. Ghi cảnh báo trong tài liệu |
| (Shopify) Shopify đổi API pixel / Flow | Mọi tên field / mutation đều ghi "kiểm tra khi code"; pin phiên bản API |

## 11. Còn để ngỏ

- CrowdSec CTI / dịch vụ phát hiện residential proxy (trả phí): bot dùng proxy dân cư hiện vượt qua được A6. Đánh giá chi phí sau khi có số liệu `ip.*` thật.
- Danh sách cho phép (allowlist) IP / UA do chủ website tự khai, cho công cụ giám sát của chính họ: làm khi có người yêu cầu.
- Chỉnh độ nhạy theo site: package đã có option `thresholds`; (Shopify) giao diện cho chủ shop tự chỉnh — chờ số liệu FP thật.
