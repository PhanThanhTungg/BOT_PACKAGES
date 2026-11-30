# Shopify — Lộ trình & phần tách khỏi MVP1–3

> MVP1–3, MVP10–11 ([../mvp1/](../mvp1/00-scope.md) … [../mvp11/](../mvp11/00-scope.md)) chỉ đặc tả hai package dùng chung cho mọi website, kiểm thử trên `express-demo`. App Shopify **triển khai sau**, là một bên dùng hai package. File này gom mục tiêu, task, dữ liệu, DoD, quyết định và rủi ro riêng của Shopify — trước đây nằm rải trong các file scope của từng MVP.

## 1. Thứ tự triển khai

| Giai đoạn | Cần package đạt DoD | Nội dung | Đặc tả |
|---|---|---|---|
| **S1** | MVP1 | App embed nạp `bot-client`, ingest cross-origin, link bẫy qua app proxy, dashboard, cờ rủi ro đơn hàng (E1), GDPR | [00-integration](00-integration.md), [mvp1-merchant-output](mvp1-merchant-output.md) |
| **S2** | MVP2 | Web pixel + tín hiệu `commerce.*` (E2), job đơn hàng bền, uy tín IP cho đơn không có session, Flow trigger (E3), bẫy form trên form của theme, nhãn từ merchant, tách `ingest` / `admin` | [mvp2-commerce-signals](mvp2-commerce-signals.md), [mvp2-flow-and-api](mvp2-flow-and-api.md), §3 |
| **S3** | MVP3; riêng S3.1 cần phần C4 của MVP10 | C4 xuyên shop (`crossSite`, `networkSharing`), chặn ở checkout (E4, cần đánh giá) | [../mvp10/01](../mvp10/01-cross-shop.md), [mvp3-checkout-function](mvp3-checkout-function.md), §4 |

Hai chiều tách bạch:

- Không giai đoạn nào của Shopify nằm trong DoD của MVP package.
- Package không chứa gì riêng của Shopify: không import `@shopify/*`, không có id tín hiệu `commerce.*`. App khai tín hiệu của mình qua `extraSignals` ([../mvp2/08 §2](../mvp2/08-scoring.md#2-quy-tắc-mới)).

## 2. S1 — trên nền MVP1

**Mục tiêu:** merchant cài app, thấy dashboard; đơn hàng từ session `bot` có cờ rủi ro `HIGH`; `suspicious` chỉ hiện ở dashboard ([mvp1-merchant-output](mvp1-merchant-output.md)).

- **Kiểm thử trên dev store:** chạy lại ma trận người thật / bot của [../mvp1/00 §9](../mvp1/00-scope.md#9-kiểm-thử--definition-of-done) trên dev store — theme Dawn và ≥ 2 theme phổ biến khác (theme hay tự bắn event giả), 1–2 app phổ biến tự `dispatchEvent` (app "trì hoãn JS tới khi có tương tác", accessibility overlay).
- **Fixture header:** thu lại từ beacon cross-origin của dev store trước khi bật luật header ([../mvp1/04 §2](../mvp1/04-server-signals.md#2-header-thiếu--mâu-thuẫn-chỉ-loại-browser)).
- **Spike:** header nào app proxy chuyển tiếp, cấu trúc `X-Forwarded-For` ([00 §4](00-integration.md#4-link-bẫy-qua-app-proxy)).
- **Chạy thử:** ≥ 2 tuần trên shop pilot, không ghi cờ lên đơn ([mvp1-merchant-output §B](mvp1-merchant-output.md#phần-b--cờ-rủi-ro-trên-đơn-hàng)).
- **Lưu lượng:** app nhận beacon của mọi shop → store Mongo ghi lô, index đúng, TTL ([00 §5](00-integration.md#5-dữ-liệu-lưu-mongodb)).
- **DoD:** [00 §7](00-integration.md#7-test--definition-of-done-shopify).

## 3. S2 — trên nền MVP2

**Mục tiêu:** phát hiện bot gom hàng và bot thử thẻ qua tốc độ thêm giỏ / checkout / thanh toán (E2); chủ shop tự động tag / giữ đơn bot bằng Shopify Flow (E3); đơn không gắn được session vẫn được chấm theo IP / UA của đơn. App khác đọc nhãn qua `Order.risk.assessments` (đã có từ S1).

### Task

Ước lượng thô, ngày công của 1 dev.

| # | Task | File | Ước lượng | Xong khi |
|---|---|---|---|---|
| S2.1 | Store Mongo của app chạy nhiều instance, `dailyStats` qua `onSessionChange` | [../mvp2/07 §2](../mvp2/07-infra-scale.md#2-ghi-session-nguyên-tử) | 2 | Load test 2 instance: không mất tín hiệu, `dailyStats` khớp `sessions` |
| S2.2 | Tách entrypoint `ingest` / `admin`, `/healthz`, tắt êm | §Triển khai | 1 | Deploy lại không mất lô đang chờ |
| S2.3 | Job đóng session ghi `features` (tiến trình `admin`) | [../mvp2/06 §3](../mvp2/06-labels-and-data.md#3-nhật-ký-đặc-trưng-features) | 1 | Session hết hoạt động 30 phút có đúng 1 bản ghi |
| S2.4 | Nhãn: phản hồi chủ shop trên đơn, webhook `orders/cancelled`, `completed-order` | §Nhãn | 2 | `labels` có bản ghi `merchant`, `cancel-fraud` trên dev store |
| S2.5 | Web pixel: spike đọc storage của app embed; gửi `atc` / `checkout_started` / `payment_submitted` → `/v1/ce` → tín hiệu `commerce.*` qua `addSignals()` | [mvp2-commerce-signals §1–2](mvp2-commerce-signals.md#1-pixel-thu-sự-kiện) | 5 | Test case của file đạt; kết quả spike ghi vào tài liệu |
| S2.6 | Job đơn hàng bền (trạng thái, retry, khoá) cho webhook `orders/create`; đơn không có `_bds`: `checkRequest()` với `browser_ip` + `commerce.no-storefront` | [mvp2-commerce-signals §3](mvp2-commerce-signals.md#3-job-đơn-hàng-bền) | 3 | Admin API trả `THROTTLED` → retry thành công; đơn không có `_bds` từ IP AWS có `ip.datacenter` |
| S2.7 | Flow trigger extension + gọi `flowTriggerReceive` | [mvp2-flow-and-api A](mvp2-flow-and-api.md#phần-a--shopify-flow-trigger) | 2 | Workflow mẫu trên dev store tag được đơn bot |
| S2.8 | Bẫy form trên form của theme (`form_type`, spike tham số lạ, cài đặt `formProtection`) | [00 §8](00-integration.md#8-bổ-sung-ở-mvp2) | 1 | Test case form đạt trên dev store; email gửi chủ shop không có field bẫy |
| S2.9 | Câu mô tả reason mới, khối dashboard mới, `scripts/weekly-metrics.js` | [../mvp2/06 §4](../mvp2/06-labels-and-data.md#4-số-liệu-nội-bộ) | 1 | Dashboard hiện đúng |
| | **Tổng** | | **~18** | |

### Triển khai

- Hai entrypoint: `web/ingest.js` (`/v1/e`, `/v1/ce`) và `web/admin.js` (OAuth, trang admin, `/proxy`, webhook kể cả `orders/create`, các job). Dùng chung mã nguồn và cấu hình; scale `ingest` riêng.
- Ingest có domain riêng. Script và pixel lấy URL ingest từ cấu hình app.
- `GET /healthz` ở cả hai tiến trình: trả `200` khi kết nối được Mongo. Redis lỗi **không** làm health check fail.
- Nhận SIGTERM → ngừng nhận request, `bot.close()`, flush lô đang chờ, rồi thoát (timeout 10 giây).
- Các job (`features`, poller đơn hàng) chạy trong `admin`. Nhiều instance `admin` vẫn an toàn vì job nào cũng có khoá (`lockedUntil` / điều kiện trong update).
- Bộ đếm commerce do app tự đếm trên cùng Redis truyền cho `bot-server`.
- Không thêm message queue: việc không được mất (ghi đánh giá rủi ro, bắn Flow trigger) lưu trạng thái trong `orderRisks` + poller.

### Dữ liệu (thêm so với S1)

| Collection | Thay đổi | Giữ trong |
|---|---|---|
| `shops` | + `settings` (`formProtection`, `networkSharing` dành cho S3), `flowEnabled` | Như S1 |
| `sessions` | + trường `Session` của MVP2, `featuresLoggedAt`, bộ đếm commerce | 30 ngày |
| `orderRisks` | + `status`, `attempts`, `nextAttemptAt`, `lockedUntil`, `skipped`, `flowFiredAt`, `feedback` | 90 ngày |
| `features`, `labels` | Theo [../mvp2/06](../mvp2/06-labels-and-data.md); `features` thêm bộ đếm `atc`, `checkout_started`, `payment_submitted`, có đơn hay không | 13 tháng |

GDPR: `shop/redact` → xoá theo shop. `customers/redact` → xoá `features` và `labels` của các session nối với đơn trong payload. Cập nhật privacy policy + DPA: dữ liệu ẩn danh dùng để cải thiện phát hiện.

### Nhãn

Cách app cài các nguồn nhãn của [../mvp2/06 §1–2](../mvp2/06-labels-and-data.md#1-nguồn-nhãn):

- `merchant`: trong danh sách "Đơn hàng bị gắn cờ" và "Đơn từ session đáng ngờ" của dashboard, mỗi đơn có hai nút **"Đúng là bot"** / **"Không phải bot"**. "Không phải bot" ghi `labels` (`human`, `merchant`) và `orderRisks.feedback`, đồng thời tạo đánh giá rủi ro mới mức `NONE` với fact "Merchant xác nhận khách thật" để trang đơn không còn hiện cảnh báo. **Kiểm tra cách Shopify hiển thị nhiều đánh giá của cùng một app khi code.**
- `cancel-fraud`: webhook `orders/cancelled` với `cancel_reason = "fraud"` (thêm topic này).
- `completed-order`: đơn sau 30 ngày không bị huỷ / hoàn tiền / tranh chấp, `weight = 0.3`, loại các shop có dấu hiệu bị gom hàng.
- `synthetic` / `internal-human`: chạy thêm ma trận trên dev store.

### Kiểm thử & DoD

- Ma trận người thật (bổ sung): khách mua nhanh bằng Shop Pay, kể cả khi dùng VPN → tối đa `suspicious`.
- Ma trận bot (bổ sung): bot thêm giỏ hàng loạt; bot thử thẻ (nhiều `payment_info_submitted`); bot checkout qua cart permalink từ IP cloud (không có `_bds`) → đơn có tín hiệu từ `checkRequest()`.
- Load test 2 instance `ingest` sau load balancer, có Redis, 1000 beacon/giây: p95 < 20 ms, `dailyStats` khớp.

- [ ] Các ma trận của MVP2 và phần bổ sung trên đạt trên dev store.
- [ ] Tỷ lệ "Không phải bot" do chủ shop đánh dấu trên đơn bị gắn cờ được đo và báo cáo.
- [ ] Workflow Flow mẫu tag được đơn bot trên dev store.
- [ ] `features` và `labels` đang được ghi, có nhãn từ ≥ 3 nguồn.
- [ ] Privacy policy / DPA đã cập nhật.

## 4. S3 — trên nền MVP3

**Mục tiêu:** dùng dữ liệu xuyên shop (C4); E4 được **đánh giá** xong, có kết luận go / no-go, nếu go thì chủ shop bật được chế độ chặn.

| # | Task | File | Phụ thuộc | Ước lượng | Xong khi |
|---|---|---|---|---|---|
| S3.1 | Bật `crossSite` cho app: `fpPepper`, cài đặt `networkSharing` (`shops.settings.networkSharing` → `resolveSite()`), có giải thích cho chủ shop | [../mvp10/01](../mvp10/01-cross-shop.md) | Phần C4 của MVP10 đạt DoD; pháp lý duyệt; ≥ 200 shop đang hoạt động | 1 | Shop tắt `networkSharing` không ghi / không nhận `xshop.*` |
| S3.2 | Spike đánh giá E4 | [mvp3-checkout-function §1](mvp3-checkout-function.md#1-spike-đánh-giá-go--no-go) | — | 3 | Kết luận go / no-go có số liệu |
| S3.3 | E4: `/v1/verdict`, script ghi cart attribute, Function Rust (crate `hmac`, `sha2`), cài đặt, ước tính "sẽ chặn" | [mvp3-checkout-function §2–4](mvp3-checkout-function.md#2-thiết-kế) | S3.2 go | 8 | Test case của file đạt trên dev store |
| S3.4 | Câu mô tả reason `xshop.*` / `behavior.*`, dashboard (`ml.*` thêm khi có MVP11, [../mvp11/01 §7](../mvp11/01-ml-model.md#7-tín-hiệu)) | [../mvp3/06 §2](../mvp3/06-scoring.md#2-câu-mô-tả-cho-chủ-website), [../mvp10/04 §3](../mvp10/04-scoring.md#3-câu-mô-tả-cho-chủ-website) | — | 1 | Không nêu tên shop khác trong câu mô tả hay `facts` của đơn hàng |

- **Dữ liệu:** `shops.settings` thêm `networkSharing` (mặc định theo quyết định pháp lý), `checkoutProtection` (`off` / `block-flagged` / `require-human`), `fnSecrets[]`.
- **Mô hình ML (sau MVP11):** mô hình mặc định kèm package train từ `express-demo` và site pilot. Khi app có đủ `features` + `labels` thì train bản riêng từ traffic Shopify (thêm bộ đếm commerce làm đặc trưng) và truyền qua option `mlModel`.
- **Kiểm thử:** cùng một bot đi qua ≥ 5 shop test; xác thực verdict token ở cả Node lẫn Rust, dùng chung vector test.

- [ ] Tỷ lệ "Không phải bot" của chủ shop không tăng so với cuối S2 (so 4 tuần với 4 tuần).
- [ ] Pháp lý đã duyệt C4; chủ shop tắt được `networkSharing`.
- [ ] E4 có kết luận go / no-go; nếu go thì chạy được trên dev store, chế độ mặc định là `off`.

## 5. Quyết định riêng của Shopify

- Cờ đơn hàng ở S1 chỉ cho `bot` (`HIGH`); `suspicious` chỉ hiện ở dashboard. `MEDIUM` bật ở S2 khi đo được tỷ lệ gắn nhầm ([mvp2-commerce-signals §3](mvp2-commerce-signals.md#bật-medium-cho-suspicious)).
- Đơn hàng nối với session qua cart attribute + webhook `orders/create` từ S1; web pixel chỉ dùng cho tín hiệu commerce.
- Tách hai tiến trình `ingest` / `admin` từ một codebase. Job đơn hàng dùng trạng thái lưu trong Mongo, không thêm message queue.
- Không xây webhook riêng. Chủ shop cần đẩy dữ liệu ra ngoài thì dùng Flow "Send HTTP request".
- REST API đọc nhãn hoãn: app khác đã đọc được `Order.risk.assessments`; storefront headless không có app embed nên không có session để trả ([mvp2-flow-and-api B](mvp2-flow-and-api.md#phần-b--api-đọc-nhãn-bot-hoãn)).
- Không làm token có ký: trên Shopify còn phải tính token trong Liquid với secret ở metafield ([../mvp2/02 §2](../mvp2/02-anti-forgery.md#2-token-có-ký-không-làm)).
- Mọi bộ đếm theo IP (`checkouts-per-ip`, `payment-attempts-ip`) khai là nhóm môi trường.
- E4 mặc định `off`; Function lỗi thì checkout vẫn đi tiếp (fail open).

## 6. Rủi ro riêng của Shopify

| Rủi ro | Giảm thiểu |
|---|---|
| Chủ shop tạo workflow Flow huỷ đơn tự động, gây huỷ nhầm | Workflow mẫu chỉ **tag + giữ fulfillment**, không huỷ. Ghi cảnh báo trong tài liệu |
| Shopify đổi API pixel / Flow | Mọi tên field / mutation đều ghi "kiểm tra khi code"; pin phiên bản API |
| Khách VPN mua nhanh bằng Shop Pay bị gắn `bot` | `ip.*`, `tz-*` là môi trường, `checkout-fast` chỉ 30; có trong ma trận người thật |
| E4 chặn nhầm khách thật → mất doanh thu | Mặc định `off`, có ước tính "sẽ chặn" trước khi bật, Function fail open |
| Chỉnh độ nhạy theo shop | Package đã có `thresholds`; giao diện cho chủ shop tự chỉnh chờ số liệu FP thật |
