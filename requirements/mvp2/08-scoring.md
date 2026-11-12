# 08 — Chấm điểm: tín hiệu mới của MVP2

Bổ sung [MVP1 06](../mvp1/06-scoring.md). Bảng trọng số và quy tắc nằm trong `bot-server`; bên dùng ghi đè qua option `weights`. Cách tổng hợp điểm, ngưỡng 70 / 40 và bảng phân loại `type` giữ nguyên. **Bảng của MVP1 06 cộng với bảng dưới đây là nguồn chính**; file khác lệch thì theo hai bảng này.

## 1. Tín hiệu mới

| id | Trọng số | Nhóm | Nguồn |
|---|---|---|---|
| `ip.datacenter` | 40 | môi trường | [01](01-ip-reputation.md) |
| `ip.tor` | 40 | môi trường | [01](01-ip-reputation.md) |
| `client.tz-mismatch` | 20 | môi trường | [01](01-ip-reputation.md) |
| `client.tz-utc` | 20 | môi trường | [01](01-ip-reputation.md) |
| `server.no-token` | 30 | trực tiếp | [02](02-anti-forgery.md) (chỉ khi bên dùng truyền `getTokenSecrets`) |
| `server.bad-token` | 60 | trực tiếp | [02](02-anti-forgery.md) |
| `server.token-expired` | 0 | — | [02](02-anti-forgery.md) |
| `commerce.atc-fast` (Shopify) | 40 | trực tiếp | [shopify/mvp2-commerce-signals](../shopify/mvp2-commerce-signals.md) |
| `commerce.atc-burst` (Shopify) | 60 | trực tiếp | [shopify/mvp2-commerce-signals](../shopify/mvp2-commerce-signals.md) |
| `commerce.checkout-fast` (Shopify) | 30 | trực tiếp | [shopify/mvp2-commerce-signals](../shopify/mvp2-commerce-signals.md) |
| `commerce.checkouts-per-ip` (Shopify) | 40 | trực tiếp | [shopify/mvp2-commerce-signals](../shopify/mvp2-commerce-signals.md) |
| `commerce.payment-attempts` (Shopify) | 60 | trực tiếp | [shopify/mvp2-commerce-signals](../shopify/mvp2-commerce-signals.md) |
| `commerce.no-storefront` (Shopify) | 20 | môi trường | [shopify/mvp2-commerce-signals](../shopify/mvp2-commerce-signals.md) |
| `form.honeypot` | 100 | trực tiếp | [04](04-form-honeypot.md) |
| `form.fast-submit` | 40 | trực tiếp | [04](04-form-honeypot.md) |
| `form.untrusted-fill` | 50 | trực tiếp | [04](04-form-honeypot.md) |
| `api.burst` | 40 | trực tiếp | [00 §4](00-scope.md#botmiddleware) — chỉ trong `req.bot`, không ghi vào session |
| `api.no-session` | 0 | — | [00 §4](00-scope.md#botmiddleware) — chỉ trong `req.bot` |
| `api.session-mismatch` | 0 | — | [02 §1](02-anti-forgery.md#1-gắn-session-với-trình-duyệt-tạo-ra-nó) — chỉ trong `req.bot` |

## 2. Quy tắc mới

- **Không cộng điểm hai lần cho cùng một sự việc:**
  - Có `client.tz-utc` thì không xét `client.tz-mismatch`.
  - Có `ip.tor` thì không xét `client.tz-*`.
- **Tín hiệu mạng thuộc nhóm môi trường** ([MVP1 06](../mvp1/06-scoring.md#nhóm-tín-hiệu)): `ip.*`, `client.tz-*`, `commerce.no-storefront` cộng với `client.headless-renderer`, `client.cdp`… không bao giờ đủ thành `bot` khi thiếu tín hiệu trực tiếp. Người dùng VPN / Tor / VDI vì vậy tối đa `suspicious`. Giữ thành test bắt buộc.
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
| `server.bad-token` | Dữ liệu gửi về bị giả mạo |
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
| (Shopify) `patchright` trên AWS, thêm giỏ hàng loạt | `ip.datacenter`, `client.tz-utc`, `commerce.atc-burst` | 100 | `bot` |
| (Shopify) Bot thử thẻ từ một IP | `commerce.payment-attempts`, `commerce.checkouts-per-ip` | 100 | `bot` |
| (Shopify) Khách mua bằng Shop Pay trong 12 giây | `commerce.checkout-fast` (Shopify) | 30 | `human` |
| Bot điền mọi ô của form liên hệ | `form.honeypot` | 100 | `bot` |
| `curl` gửi beacon đúng schema, không token, UA Chrome | `server.no-token`, `header.no-accept-language`, `header.no-sec-fetch`, `header.no-client-hints` | 100 | `bot` |
| Site mới xoay khoá, trang cache còn `kid` cũ | — | 0 | `human` |
| Nhân viên dùng VDI trên Azure | `ip.datacenter`, `client.headless-renderer` | 80 | `suspicious` (chỉ có tín hiệu môi trường) |
| `middleware()`: `python-requests` gọi `/api/login`, UA Chrome, không có session | `header.no-accept-language`, `header.no-sec-fetch`, `header.no-client-hints`, `api.no-session` | 100 | `bot` |
| `middleware()`: `curl_cffi` giả đủ header Chrome, không có session | `api.no-session` | 0 | `unknown` |
| `middleware()`: một session gọi `/api/login` 50 lần / phút | `api.burst` | 40 | `suspicious` |
