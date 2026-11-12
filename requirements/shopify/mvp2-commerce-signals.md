# MVP2 (Shopify) — Tín hiệu giỏ hàng / checkout / thanh toán (E2) & siết cờ đơn hàng

> Phần riêng của app Shopify, dùng `bot-server` qua hook / `getVerdict()` — xem [00-integration.md](00-integration.md).

## Mục đích

Hai loại bot gây thiệt hại tiền trực tiếp cho merchant đều phải đi qua giỏ hàng / checkout:

- **Bot gom hàng** (scalper): thêm giỏ và checkout nhanh hơn người, nhiều lần.
- **Bot thử thẻ** (card testing): gửi thông tin thanh toán liên tục với nhiều thẻ.

App embed không chạy trong checkout, còn web pixel thì có. Phần này mở rộng pixel của MVP1 ([07 §B](mvp1-merchant-output.md#phần-b--cờ-rủi-ro-trên-đơn-hàng)).

## 1. Pixel thu thêm sự kiện

| Sự kiện chuẩn | Gửi `type` | Trường thêm |
|---|---|---|
| `product_added_to_cart` | `atc` | `qty` |
| `checkout_started` | `checkout_started` | — |
| `payment_info_submitted` | `payment_submitted` | — |
| `checkout_completed` | Giữ nguyên `POST /v1/order` của MVP1 | — |

- Không gửi `page_viewed` từ pixel: app embed đã thấy page view, gửi thêm thì lưu lượng tăng gấp đôi.
- Endpoint mới `POST /v1/pixel`: `{ v, shop, type, visitorId, sessionId, clientId, ts, qty? }`. Đi qua cùng các bước của `/v1/collect` (CORS, ≤ 8 KB, rate limit theo IP, ajv, kiểm tra shop, luôn trả `204`). Không kiểm tra token: pixel không đọc được Liquid.
- **Nối với session:** dùng kết quả spike MVP1 07 §B.2.
  - Pixel đọc được `sessionId` / `visitorId` của app embed → cộng vào đúng session.
  - Không đọc được → gom theo `clientId` của pixel thành session riêng (`sessionId = "px:" + clientId`), và chỉ dùng được các tín hiệu đếm theo IP / theo session pixel. Ghi kết quả vào tài liệu này.
- Khai báo quyền riêng tư của pixel (`[customer_privacy]` trong `shopify.extension.toml`) theo quyết định consent của MVP1. Nếu pháp lý cho phép xếp vào mục đích chống gian lận, khai báo không cần quyền analytics / marketing để pixel nạp cả khi khách chưa đồng ý. **Kiểm tra lại cấu hình này khi code.**

## 2. Tín hiệu

| id | Điều kiện | Trọng số |
|---|---|---|
| `commerce.atc-fast` | `atc` đầu tiên < 3 giây sau beacon `load` đầu tiên của session | 40 |
| `commerce.atc-burst` | > 20 `atc` / phút trong một session | 60 |
| `commerce.checkout-fast` | `checkout_completed` < 15 giây sau beacon `load` đầu tiên của session | 30 |
| `commerce.checkouts-per-ip` | > 5 `checkout_started` / IP / 10 phút / shop | 40 |
| `commerce.payment-attempts` | > 4 `payment_submitted` trong 10 phút, đếm theo session **hoặc** theo IP + shop | 60 |
| `commerce.no-storefront` | Có `checkout_completed` nhưng không có beacon storefront nào của `visitorId` / `sessionId` trong 24 giờ | 20 |

- Đếm bằng `rate-limiter-flexible` bản Redis ([07](../mvp2/07-infra-scale.md)), cửa sổ cố định, chỉ để **đếm**.
- `checkout-fast` đặt 30 (dưới 40) vì người mua bằng Shop Pay có thể đặt xong trong vài giây; tín hiệu này chỉ có tác dụng khi cộng với tín hiệu khác.
- `no-storefront` chỉ xét khi shop đã bật app embed (checklist của MVP1 đã xong) **và** chế độ consent cho phép lưu ID. Cart permalink, Buy Button, link trong email đều hợp lệ nên trọng số thấp.
- Các tín hiệu này cộng vào session như mọi tín hiệu khác, nên cờ đơn hàng tự động hưởng lợi.

**Thứ tự xử lý ở `/v1/order`:** chạy tín hiệu commerce và chấm lại điểm **trước**, rồi mới quyết định mức rủi ro.

## 3. Job đơn hàng bền + đối chiếu IP

### Job

MVP1 gọi Admin API ngay trong lúc xử lý; lỗi hoặc bị throttle là mất. MVP2 lưu trạng thái trong `orderRisks`:

| Trường | Ý nghĩa |
|---|---|
| `status` | `pending` → `done` / `skipped` / `failed` |
| `attempts`, `nextAttemptAt` | Retry sau 1 phút, 5 phút, 30 phút, 2 giờ; tối đa 5 lần |
| `lockedUntil` | Khoá job: `findOneAndUpdate({status:'pending', nextAttemptAt ≤ now, lockedUntil ≤ now}, {$set:{lockedUntil: now+60s}})`. Nhiều instance chạy poller cùng lúc vẫn an toàn |
| `skipped` | Lý do bỏ: `old-order`, `already-assessed`, `ip-mismatch`, `not-found` |
| `flowFiredAt` | Đã bắn Flow trigger ([mvp2-flow-and-api](mvp2-flow-and-api.md)) |

- Poller chạy 30 giây / lần trong tiến trình `admin`.
- Lỗi `THROTTLED` của GraphQL → retry theo `nextAttemptAt`, không tính là thất bại vĩnh viễn.
- Bỏ điều kiện "đơn tạo trong vòng 1 giờ" khi **retry**: tuổi đơn tính theo lúc nhận `/v1/order`, không theo lúc retry.

### Đối chiếu IP

Rủi ro còn lại của MVP1: ai biết `orderId` thì có thể gắn cờ oan cho đơn đó. MVP2 thêm bước:

1. Đọc IP của khách trên đơn qua Admin API (`Order.clientIp` hoặc trường tương đương: **kiểm tra tên field khi code**).
2. IP của request `/v1/order` khác IP của đơn **và** khác ASN → không gắn cờ, `skipped = 'ip-mismatch'`.
3. Đơn không có IP (tạo bằng API, POS) → giữ cách xử lý của MVP1.

### Facts trên đánh giá rủi ro

Thêm câu mô tả cho reason `commerce.*` (ví dụ "Thêm vào giỏ 35 lần trong một phút", "Gửi thông tin thanh toán 7 lần trong 10 phút"), dùng chung bảng dịch với dashboard.

## 4. Dashboard

Khối mới **"Hoạt động mua hàng bất thường"**: số session có `commerce.*` theo từng loại; top IP bị `payment-attempts` (dấu hiệu thử thẻ, gợi ý merchant bật bảo vệ của cổng thanh toán).

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Người thật xem sản phẩm 20 giây rồi thêm giỏ | Không tín hiệu |
| Script Playwright mở trang và thêm giỏ ngay | `commerce.atc-fast` |
| Thêm giỏ 30 lần trong 1 phút | `commerce.atc-burst` |
| Khách vào trang sản phẩm từ quảng cáo, mua bằng Shop Pay trong 12 giây | `commerce.checkout-fast` (30) → `human` |
| 6 `checkout_started` từ một IP trong 10 phút | `commerce.checkouts-per-ip` |
| 5 lần `payment_info_submitted` trong một checkout | `commerce.payment-attempts` |
| Đặt hàng qua cart permalink, không có beacon storefront | `commerce.no-storefront` (20) → `human` |
| Admin API trả `THROTTLED` | Job retry, cuối cùng `done` |
| 2 instance chạy poller cùng lúc | Mỗi đơn chỉ có một đánh giá |
| `/v1/order` từ IP khác ASN với `clientIp` của đơn | `skipped = 'ip-mismatch'`, không có đánh giá |
| Pixel không đọc được storage (theo kết quả spike) | Tín hiệu theo IP vẫn chạy; session `px:<clientId>` được tạo |
