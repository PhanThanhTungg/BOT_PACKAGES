# 08 — Chấm điểm: tín hiệu mới của MVP2

Bổ sung [MVP1 06](../mvp1/06-scoring.md). Bảng trọng số và quy tắc nằm trong `bot-server`; bên dùng ghi đè qua option `weights`. Cách tổng hợp điểm, ngưỡng 70 / 40 và bảng phân loại `type` giữ nguyên. **Bảng của MVP1 06 cộng với bảng dưới đây là nguồn chính**; file khác lệch thì theo hai bảng này.

## 1. Tín hiệu mới

| id | Trọng số | Nhóm | Nguồn |
|---|---|---|---|
| `ip.datacenter` | 40 | môi trường | [01](01-ip-reputation.md) |
| `ip.tor` | 40 | môi trường | [01](01-ip-reputation.md) |
| `ip.asn-hopping` | 40 | môi trường | [01](01-ip-reputation.md) |
| `client.tz-mismatch` | 20 | môi trường | [01](01-ip-reputation.md) |
| `client.tz-utc` | 20 | môi trường | [01](01-ip-reputation.md) |
| `commerce.atc-fast` (Shopify) | 40 | trực tiếp | [shopify/mvp2-commerce-signals](../shopify/mvp2-commerce-signals.md) |
| `commerce.atc-burst` (Shopify) | 60 | trực tiếp | [shopify/mvp2-commerce-signals](../shopify/mvp2-commerce-signals.md) |
| `commerce.checkout-fast` (Shopify) | 30 | trực tiếp | [shopify/mvp2-commerce-signals](../shopify/mvp2-commerce-signals.md) |
| `commerce.checkouts-per-ip` (Shopify) | 40 | môi trường (IP dùng chung) | [shopify/mvp2-commerce-signals](../shopify/mvp2-commerce-signals.md) |
| `commerce.payment-attempts` (Shopify, theo session) | 60 | trực tiếp | [shopify/mvp2-commerce-signals](../shopify/mvp2-commerce-signals.md) |
| `commerce.payment-attempts-high` (Shopify, theo session, thay cho dòng trên) | 80 | trực tiếp | [shopify/mvp2-commerce-signals](../shopify/mvp2-commerce-signals.md) |
| `commerce.payment-attempts-ip` (Shopify, theo IP) | 40 | môi trường (IP dùng chung) | [shopify/mvp2-commerce-signals](../shopify/mvp2-commerce-signals.md) |
| `commerce.no-storefront` (Shopify) | 20 | môi trường | [shopify/mvp2-commerce-signals](../shopify/mvp2-commerce-signals.md) |
| `form.honeypot` | 100 | trực tiếp | [04](04-form-honeypot.md) |
| `form.fast-submit` | 40 | môi trường | [04](04-form-honeypot.md) |
| `form.untrusted-fill` | 50 | trực tiếp | [04](04-form-honeypot.md) |
| `api.burst` | 40 | trực tiếp | [00 §4](00-scope.md#botmiddleware) — chỉ trong `req.bot`, không ghi vào session |
| `api.no-session` | 0 | — | [00 §4](00-scope.md#botmiddleware) — chỉ trong `req.bot` |
| `api.session-mismatch` | 0 | — | [02 §1](02-anti-forgery.md#1-gắn-session-với-trình-duyệt-tạo-ra-nó) — chỉ trong `req.bot` |

## 2. Quy tắc mới

- **Không cộng điểm hai lần cho cùng một sự việc** ([MVP1 06 §Họ tín hiệu](../mvp1/06-scoring.md#họ-tín-hiệu)):
  - Họ `tz`: `client.tz-utc`, `client.tz-mismatch` — chỉ tính một.
  - Họ `buy-speed`: `commerce.atc-fast`, `commerce.checkout-fast` — khách mua nhanh không bị cộng hai lần.
  - Có `ip.tor` thì không xét `client.tz-*`.
- **Tín hiệu mạng và mọi bộ đếm theo IP thuộc nhóm môi trường** ([MVP1 06](../mvp1/06-scoring.md#nhóm-tín-hiệu)): `ip.*`, `client.tz-*`, `commerce.no-storefront`, `commerce.checkouts-per-ip`, `commerce.payment-attempts-ip` cộng với `client.headless-renderer`, `client.cdp`… không bao giờ đủ thành `bot`. Người dùng VPN / Tor / VDI vì vậy tối đa `suspicious`, kể cả khi mua nhanh (`checkout-fast` 30). Flash sale với khách mobile sau CGNAT cũng vậy: `checkouts-per-ip` + `checkout-fast` = 70 nhưng chỉ một họ trực tiếp. Giữ thành test bắt buộc.
- Họ `payment`: `commerce.payment-attempts` 60 (> 4 lần) và `commerce.payment-attempts-high` 80 (> 10 lần) thay nhau, không cộng. Một session gửi thanh toán > 10 lần trong 10 phút là thử thẻ gần như chắc chắn → 80 một mình đủ `bot`; > 4 lần vẫn có thể là khách thẻ bị từ chối → cần họ trực tiếp thứ hai.
- Tín hiệu `commerce.*` chỉ có ở app Shopify: app tính rồi đưa vào `bot-server` như tín hiệu từ bên dùng (nạp bằng `bot.addSignals()`: [../shopify/00-integration.md §8](../shopify/00-integration.md#8-bổ-sung-ở-mvp2)). Chúng đến sau beacon storefront → session có thể nâng nhãn ở thời điểm checkout. Thứ tự xử lý đơn xem [shopify/mvp2-commerce-signals §2](../shopify/mvp2-commerce-signals.md#2-tín-hiệu).

## 3. Bật dần tín hiệu mới

1. Triển khai với trọng số 0 qua cấu hình (tín hiệu vẫn nằm trong `reasons`, như MVP1 cho phép).
2. Chạy ≥ 1 tuần trên site thật (chủ yếu các shop của app Shopify). Đo bằng `scripts/weekly-metrics.js` ([06 §4](06-labels-and-data.md#4-số-liệu-nội-bộ)): tần suất của tín hiệu trên session `human` có tương tác thật và trên nhãn `synthetic`.
3. Bật trọng số theo bảng §1. Tín hiệu nào xuất hiện > 1% trên session `human` có tương tác thật thì giảm trọng số hoặc sửa luật trước khi bật.

## 4. Câu mô tả cho chủ website

Package chỉ trả `reasons` dạng id. Câu mô tả do bên dùng giữ; app Shopify thêm vào bảng dịch duy nhất ở frontend ([shopify/mvp1-merchant-output](../shopify/mvp1-merchant-output.md)), ví dụ:

| id | Câu mô tả |
|---|---|
| `ip.datacenter` | Truy cập từ máy chủ thuê (cloud / VPS) |
| `ip.tor` | Truy cập qua mạng Tor |
| `client.tz-mismatch` | Giờ của thiết bị không khớp quốc gia của địa chỉ IP |
| `client.tz-utc` | Thiết bị để múi giờ UTC (thường gặp ở máy chủ) |
| `ip.asn-hopping` | Đổi mạng liên tục trong một lượt truy cập (dấu hiệu proxy xoay vòng) |
| `commerce.atc-burst` | Thêm vào giỏ hàng liên tục với tốc độ bất thường |
| `commerce.payment-attempts` | Gửi thông tin thanh toán nhiều lần (dấu hiệu thử thẻ) |
| `form.honeypot` | Điền vào ô ẩn mà người thật không nhìn thấy |

## 5. Ví dụ (thành test case)

| Client | Tín hiệu | Điểm | `type` |
|---|---|---|---|
| Người thật dùng NordVPN server nước khác | `ip.datacenter`, `client.tz-mismatch` | 60 | `suspicious` |
| Người thật dùng Tor Browser | `ip.tor` | 40 | `suspicious` |
| Người đi du lịch, máy để giờ nhà | `client.tz-mismatch` | 20 | `human` |
| Puppeteer headless trên AWS | `client.webdriver`, `client.headless-renderer`, `ip.datacenter`, `client.tz-utc` | 100 | `bot` |
| `patchright` trên AWS, chỉ xem trang | `ip.datacenter`, `client.tz-utc` | 60 | `suspicious` |
| (Shopify) `patchright` trên AWS, thêm giỏ hàng loạt | `ip.datacenter`, `client.tz-utc`, `commerce.atc-burst` | 100 (một họ trực tiếp) | `suspicious` |
| (Shopify) `patchright` trên AWS, thêm giỏ hàng loạt rồi thêm giỏ < 3 giây sau `load` | `ip.datacenter`, `client.tz-utc`, `commerce.atc-burst`, `commerce.atc-fast` | 100 (hai họ trực tiếp) | `bot` |
| (Shopify) Bot thử thẻ: 12 lần `payment_submitted` trong một session | `commerce.payment-attempts-high`, `commerce.payment-attempts-ip`, `commerce.checkouts-per-ip` | 100 (một tín hiệu trực tiếp 80) | `bot` |
| (Shopify) Khách thẻ bị từ chối, thử lại 5 lần | `commerce.payment-attempts` | 60 | `suspicious` |
| (Shopify) Flash sale, 8 khách mobile sau CGNAT trả bằng Shop Pay trong 10 phút | `commerce.checkouts-per-ip`, `commerce.checkout-fast` | 70 (một họ trực tiếp) | `suspicious` |
| (Shopify) Khách mua bằng Shop Pay trong 12 giây | `commerce.checkout-fast` (Shopify) | 30 | `human` |
| (Shopify) Khách dùng NordVPN, mua nhanh bằng Shop Pay | `ip.datacenter`, `client.tz-mismatch`, `commerce.checkout-fast` | 90 (trực tiếp 30) | `suspicious` |
| (Shopify) Khách thêm giỏ < 3 giây rồi đặt hàng < 15 giây | `commerce.atc-fast`, `commerce.checkout-fast` | 40 (họ `buy-speed`) | `suspicious` |
| Bot điền mọi ô của form liên hệ | `form.honeypot` | 100 | `bot` |
| `curl` gửi beacon đúng schema, UA Chrome | `header.no-accept-language`, `header.no-sec-fetch`, `header.no-client-hints` | 100 | `bot` |
| Nhân viên dùng VDI trên Azure | `ip.datacenter`, `client.headless-renderer` | 80 | `suspicious` (chỉ có tín hiệu môi trường) |
| `middleware()`: `python-requests` gọi `/api/login`, UA Chrome, không có session | `header.no-accept-language`, `header.no-sec-fetch`, `header.no-client-hints`, `api.no-session` | 100 | `bot` |
| `middleware()`: `curl_cffi` giả đủ header Chrome, không có session | `api.no-session` | 0 | `unknown` |
| `middleware()`: một session gọi `/api/login` 50 lần / phút | `api.burst` | 40 | `suspicious` |
