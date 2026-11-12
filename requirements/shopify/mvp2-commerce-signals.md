# MVP2 (Shopify) — Tín hiệu giỏ hàng / checkout / thanh toán (E2) & siết cờ đơn hàng

> Phần riêng của app Shopify, dùng `bot-server` qua hook / `getVerdict()` — xem [00-integration.md](00-integration.md). Triển khai ở giai đoạn S2 ([01-roadmap.md](01-roadmap.md)), sau khi package MVP2 đạt DoD.

## Mục đích

Hai loại bot gây thiệt hại tiền trực tiếp cho merchant đều phải đi qua giỏ hàng / checkout:

- **Bot gom hàng** (scalper): thêm giỏ và checkout nhanh hơn người, nhiều lần.
- **Bot thử thẻ** (card testing): gửi thông tin thanh toán liên tục với nhiều thẻ.

App embed không chạy trong checkout, còn web pixel thì có. Web pixel **thêm mới ở MVP2**, chỉ để thu sự kiện commerce; việc nối đơn với session đã làm bằng cart attribute + webhook từ MVP1 ([mvp1-merchant-output §B](mvp1-merchant-output.md#phần-b--cờ-rủi-ro-trên-đơn-hàng)).

## 1. Pixel thu sự kiện

| Sự kiện chuẩn | Gửi `type` | Trường thêm |
|---|---|---|
| `product_added_to_cart` | `atc` | `qty` |
| `checkout_started` | `checkout_started` | `checkoutToken` |
| `payment_info_submitted` | `payment_submitted` | `checkoutToken` |

- Không gửi `page_viewed` (app embed đã thấy page view) và `checkout_completed` (đơn đến qua webhook `orders/create`).
- Endpoint `POST /v1/ce`: `{ v, shop, type, visitorId, sessionId, clientId, checkoutToken?, ts, qty? }`. Đi qua cùng các bước của `/v1/e` (CORS, ≤ 8 KB, rate limit theo IP, ajv, kiểm tra shop, luôn trả `204`). Tên đường dẫn trung tính, tránh `pixel` / `collect` ([../mvp1/03](../mvp1/03-ingest-api.md#endpoint)).
- Access scope thêm: `write_pixels`, `read_customer_events` (kiểm tra tên khi code).
- **Spike đầu MVP2: pixel có đọc được `sessionId` / `visitorId` mà app embed đã ghi không** (API `browser.localStorage` / `browser.sessionStorage` của pixel; checkout có thể khác origin với storefront tuỳ cấu hình domain).
  - Đọc được → cộng vào đúng session.
  - Không đọc được → gom theo `clientId` của pixel thành session riêng (`sessionId = "px:" + clientId`), chỉ dùng được các tín hiệu đếm theo IP / theo session pixel. Job đơn hàng (§3) xét thêm session `px:` có cùng `checkoutToken` với đơn (kiểm tra field khi code), lấy nhãn nặng hơn. Ghi kết quả spike vào tài liệu này.
- Khai báo quyền riêng tư của pixel (`[customer_privacy]` trong `shopify.extension.toml`) theo quyết định consent của MVP1. Nếu pháp lý cho phép xếp vào mục đích chống gian lận, khai báo không cần quyền analytics / marketing để pixel nạp cả khi khách chưa đồng ý. **Kiểm tra lại cấu hình này khi code.**

## 2. Tín hiệu

| id | Điều kiện | Trọng số |
|---|---|---|
| `commerce.atc-fast` | `atc` đầu tiên < 3 giây sau beacon `load` đầu tiên của session | 40 |
| `commerce.atc-burst` | > 20 `atc` / phút trong một session | 60 |
| `commerce.checkout-fast` | Đơn tạo (`created_at` của webhook) < 15 giây sau beacon `load` đầu tiên của session | 30 |
| `commerce.checkouts-per-ip` | > 5 `checkout_started` / IP / 10 phút / shop | 40, **môi trường** |
| `commerce.payment-attempts` | > 4 `payment_submitted` trong 10 phút **theo session** | 60 |
| `commerce.payment-attempts-high` | > 10 `payment_submitted` trong 10 phút theo session (thay cho dòng trên, họ `payment`) | 80 |
| `commerce.payment-attempts-ip` | > 15 `payment_submitted` / IP / 10 phút / shop | 40, **môi trường** |
| `commerce.no-storefront` | Session pixel có `checkout_started` nhưng không có beacon storefront nào của `visitorId` / `sessionId` trong 24 giờ | 20 |

- Đếm bằng `rate-limiter-flexible` bản Redis ([07](../mvp2/07-infra-scale.md)), cửa sổ cố định, chỉ để **đếm**.
- **Mọi bộ đếm theo IP là nhóm môi trường**, cùng lý do với `rate.sessions-per-ip`: flash sale với khách mobile sau CGNAT là hàng trăm người chung một IP, vượt 5 checkout / 10 phút là chuyện thường. Xếp trực tiếp thì `checkouts-per-ip` 40 + `checkout-fast` 30 của khách Shop Pay thành `bot`, Flow giữ fulfillment đúng đơn của khách tốt nhất. Thử thẻ thật đi theo session (hàng chục lần từ một checkout) nên bộ đếm theo session mới là trực tiếp; bộ đếm theo IP chỉ là bằng chứng phụ với ngưỡng cao.
- `checkout-fast` đặt 30 (dưới 40) vì người mua bằng Shop Pay có thể đặt xong trong vài giây; tín hiệu này chỉ có tác dụng khi cộng với tín hiệu khác, và một mình không đủ mở khoá `bot` kể cả khi khách dùng VPN ([../mvp1/06](../mvp1/06-scoring.md#nhóm-tín-hiệu)).
- `atc-fast` và `checkout-fast` cùng **họ `buy-speed`** ([§5](#5-chấm-điểm-extrasignals)): cả hai đo một sự việc là "khách mua nhanh", chỉ tính tín hiệu nặng nhất. Không gộp thì khách vào từ quảng cáo, thêm giỏ ngay rồi trả bằng Shop Pay có 40 + 30 = 70 → `bot`.
- `no-storefront` chỉ xét khi shop đã bật app embed (checklist của MVP1 đã xong) **và** chế độ consent cho phép lưu ID. Cart permalink, Buy Button, link trong email đều hợp lệ nên trọng số thấp và thuộc nhóm môi trường ([../mvp1/06](../mvp1/06-scoring.md#nhóm-tín-hiệu)).
- App khai các tín hiệu này trong `extraSignals` (§5) và nạp vào session bằng `bot.addSignals()`, nên cờ đơn hàng tự động hưởng lợi.
- **Đơn không có `_bds`** (không có session để nạp): job đơn hàng gọi `bot.checkRequest({ siteId: shop, ip: browser_ip, ua, signals })` với `signals` gồm `commerce.no-storefront` khi đủ điều kiện ở trên. Có GeoIP thì `checkRequest` tự thêm `ip.datacenter` / `ip.tor`.

**Thứ tự xử lý đơn:** job đơn hàng (§3) chạy lần đầu 30 giây sau khi nhận webhook để sự kiện pixel kịp về, tính `commerce.checkout-fast`, chấm lại điểm **trước**, rồi mới quyết định mức rủi ro.

## 3. Job đơn hàng bền

MVP1 gọi Admin API ngay khi nhận webhook; lỗi hoặc bị throttle là mất. MVP2 lưu trạng thái trong `orderRisks`:

| Trường | Ý nghĩa |
|---|---|
| `status` | `pending` → `done` / `skipped` / `failed` |
| `attempts`, `nextAttemptAt` | Lần đầu: lúc nhận webhook + 30 giây. Retry sau 1 phút, 5 phút, 30 phút, 2 giờ; tối đa 5 lần |
| `lockedUntil` | Khoá job: `findOneAndUpdate({status:'pending', nextAttemptAt ≤ now, lockedUntil ≤ now}, {$set:{lockedUntil: now+60s}})`. Nhiều instance chạy poller cùng lúc vẫn an toàn |
| `skipped` | Lý do bỏ: `no-session`, `already-assessed`, `not-found` |
| `flowFiredAt` | Đã bắn Flow trigger ([mvp2-flow-and-api](mvp2-flow-and-api.md)) |

- Webhook chỉ ghi bản ghi `pending` rồi trả `200` ngay; phần còn lại do poller.
- Poller chạy 30 giây / lần trong tiến trình `admin`.
- Lỗi `THROTTLED` của GraphQL → retry theo `nextAttemptAt`, không tính là thất bại vĩnh viễn.
- Không cần đối chiếu IP của đơn như thiết kế cũ: webhook có chữ ký của Shopify, không ai gửi `orderId` giả được.

### Facts trên đánh giá rủi ro

Thêm câu mô tả cho reason `commerce.*` (ví dụ "Thêm vào giỏ 35 lần trong một phút", "Gửi thông tin thanh toán 7 lần trong 10 phút"), dùng chung bảng dịch với dashboard.

### Bật `MEDIUM` cho `suspicious`

MVP1 chỉ ghi `HIGH` cho `bot`; đơn từ session `suspicious` chỉ hiện ở dashboard. Nút phản hồi "Đúng là bot" / "Không phải bot" ([01-roadmap §3](01-roadmap.md#nhãn)) có ở cả khối "Đơn từ session đáng ngờ". Bật `MEDIUM` khi tỷ lệ "Không phải bot" trên các đơn đó ≤ 5%, đo ≥ 4 tuần.

## 4. Dashboard

Khối mới **"Hoạt động mua hàng bất thường"**: số session có `commerce.*` theo từng loại; top IP bị `payment-attempts` (dấu hiệu thử thẻ, gợi ý merchant bật bảo vệ của cổng thanh toán).

## 5. Chấm điểm (`extraSignals`)

Package không chứa tín hiệu `commerce.*`. App khai chúng trong option `extraSignals` của `createBotServer()` rồi nạp bằng `bot.addSignals()` / `checkRequest({ signals })` ([../mvp2/08 §2](../mvp2/08-scoring.md#2-quy-tắc-mới)); `bot-server` áp cùng luật gộp họ / nhóm / ngưỡng của [../mvp1/06](../mvp1/06-scoring.md#nhóm-tín-hiệu). Bảng dưới là nguồn chính cho `commerce.*`.

| id | Trọng số | Nhóm | Họ |
|---|---|---|---|
| `commerce.atc-fast` | 40 | trực tiếp | `buy-speed` |
| `commerce.checkout-fast` | 30 | trực tiếp | `buy-speed` |
| `commerce.atc-burst` | 60 | trực tiếp | — |
| `commerce.payment-attempts` (theo session) | 60 | trực tiếp | `payment` |
| `commerce.payment-attempts-high` (theo session, thay cho dòng trên) | 80 | trực tiếp | `payment` |
| `commerce.checkouts-per-ip` | 40 | môi trường (IP dùng chung) | — |
| `commerce.payment-attempts-ip` | 40 | môi trường (IP dùng chung) | — |
| `commerce.no-storefront` | 20 | môi trường | — |

- Họ `buy-speed`: khách mua nhanh không bị cộng hai lần.
- Họ `payment`: `payment-attempts` 60 (> 4 lần) và `payment-attempts-high` 80 (> 10 lần) thay nhau, không cộng. Một session gửi thanh toán > 10 lần trong 10 phút là thử thẻ gần như chắc chắn → 80 một mình đủ `bot`; > 4 lần vẫn có thể là khách thẻ bị từ chối → cần họ trực tiếp thứ hai.
- Bộ đếm theo IP là môi trường: flash sale với khách mobile sau CGNAT có `checkouts-per-ip` + `checkout-fast` = 70 nhưng chỉ một họ trực tiếp → `suspicious`. Người dùng VPN / Tor / VDI mua nhanh (`checkout-fast` 30) cũng tối đa `suspicious`. Giữ thành test bắt buộc.
- Tín hiệu đến sau beacon storefront → session có thể nâng nhãn ở thời điểm checkout.
- Bật dần như mọi tín hiệu MVP2: trọng số 0 ≥ 1 tuần trên shop thật ([../mvp2/08 §3](../mvp2/08-scoring.md#3-bật-dần-tín-hiệu-mới)).

Câu mô tả cho merchant (thêm vào bảng dịch ở frontend): `commerce.atc-burst` — "Thêm vào giỏ hàng liên tục với tốc độ bất thường"; `commerce.payment-attempts` — "Gửi thông tin thanh toán nhiều lần (dấu hiệu thử thẻ)".

Ví dụ (thành test case):

| Client | Tín hiệu | Điểm | `type` |
|---|---|---|---|
| `patchright` trên AWS, thêm giỏ hàng loạt | `ip.datacenter`, `client.tz-utc`, `commerce.atc-burst` | 100 (một họ trực tiếp) | `suspicious` |
| `patchright` trên AWS, thêm giỏ hàng loạt rồi thêm giỏ < 3 giây sau `load` | `ip.datacenter`, `client.tz-utc`, `commerce.atc-burst`, `commerce.atc-fast` | 100 (hai họ trực tiếp) | `bot` |
| Bot thử thẻ: 12 lần `payment_submitted` trong một session | `commerce.payment-attempts-high`, `commerce.payment-attempts-ip`, `commerce.checkouts-per-ip` | 100 (một tín hiệu trực tiếp 80) | `bot` |
| Khách thẻ bị từ chối, thử lại 5 lần | `commerce.payment-attempts` | 60 | `suspicious` |
| Flash sale, 8 khách mobile sau CGNAT trả bằng Shop Pay trong 10 phút | `commerce.checkouts-per-ip`, `commerce.checkout-fast` | 70 (một họ trực tiếp) | `suspicious` |
| Khách mua bằng Shop Pay trong 12 giây | `commerce.checkout-fast` | 30 | `human` |
| Khách dùng NordVPN, mua nhanh bằng Shop Pay | `ip.datacenter`, `client.tz-mismatch`, `commerce.checkout-fast` | 90 (trực tiếp 30) | `suspicious` |
| Khách thêm giỏ < 3 giây rồi đặt hàng < 15 giây | `commerce.atc-fast`, `commerce.checkout-fast` | 40 (họ `buy-speed`) | `suspicious` |

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Người thật xem sản phẩm 20 giây rồi thêm giỏ | Không tín hiệu |
| Script Playwright mở trang và thêm giỏ ngay | `commerce.atc-fast` |
| Thêm giỏ 30 lần trong 1 phút | `commerce.atc-burst` |
| Khách vào trang sản phẩm từ quảng cáo, mua bằng Shop Pay trong 12 giây | `commerce.checkout-fast` (30) → `human` |
| Như trên, khách dùng VPN thương mại (`ip.datacenter`, `client.tz-mismatch`) | 90 nhưng trực tiếp 30 → `suspicious`, không ghi `HIGH` |
| Khách thêm giỏ sau 2 giây, đặt hàng sau 14 giây | `atc-fast` + `checkout-fast` → 40 (họ `buy-speed`) → `suspicious` |
| Đơn không có `_bds` từ IP AWS, đã bật app embed | `checkRequest` → `ip.datacenter`, `commerce.no-storefront` → `suspicious` |
| 6 `checkout_started` từ một IP trong 10 phút | `commerce.checkouts-per-ip` (môi trường) → một mình `suspicious` |
| 8 khách mobile sau CGNAT trả bằng Shop Pay trong 10 phút | `checkouts-per-ip` + `checkout-fast` = 70 nhưng một họ trực tiếp → `suspicious`, không `HIGH` |
| 5 lần `payment_info_submitted` trong một checkout | `commerce.payment-attempts` (60) → `suspicious` |
| 12 lần `payment_info_submitted` trong một checkout | `commerce.payment-attempts-high` (80) → `bot` |
| 20 lần `payment_info_submitted` từ một IP, rải trên 10 session | `commerce.payment-attempts-ip` (môi trường) cho các session đó |
| Checkout qua cart permalink, không có beacon storefront | `commerce.no-storefront` (20) → `human` |
| Sự kiện `payment_submitted` về sau webhook vài giây | Vẫn được tính trước khi quyết định mức rủi ro |
| Admin API trả `THROTTLED` | Job retry, cuối cùng `done` |
| 2 instance chạy poller cùng lúc | Mỗi đơn chỉ có một đánh giá |
| Pixel không đọc được storage (theo kết quả spike) | Tín hiệu theo IP vẫn chạy; session `px:<clientId>` được tạo và được xét cùng đơn qua `checkoutToken` |
| Đơn `suspicious` sau khi bật `MEDIUM` | Có đánh giá `MEDIUM` |
