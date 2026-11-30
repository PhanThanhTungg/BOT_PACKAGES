# 08 — Chấm điểm: tín hiệu mới của MVP2

Bổ sung [MVP1 06](../mvp1/06-scoring.md). Bảng trọng số và quy tắc nằm trong `bot-server`; bên dùng ghi đè qua option `weights`. Cách tổng hợp điểm, ngưỡng 70 / 40 và bảng phân loại `type` giữ nguyên. **Bảng của MVP1 06 cộng với bảng dưới đây là nguồn chính**; file khác lệch thì theo hai bảng này.

## 1. Tín hiệu mới

| id | Trọng số | Nhóm | Nguồn |
|---|---|---|---|
| `ip.datacenter` | 40 | môi trường | [01](01-ip-reputation.md) |
| `ip.tor` | 40 | môi trường | [01](01-ip-reputation.md) |
| `ip.asn-hopping` | 40 | môi trường | [01](01-ip-reputation.md) |
| `ip.private-relay` | 0 | môi trường | [MVP2.1 01 §1](../mvp2.1/01-reduce-false-positives.md#1-icloud-private-relay) — chỉ báo cáo / tách nhóm |
| `client.tz-mismatch` | 20 | môi trường | [01](01-ip-reputation.md) |
| `client.tz-utc` | 20 | môi trường | [01](01-ip-reputation.md) |
| `form.honeypot` | 100 | trực tiếp | [04](04-form-honeypot.md) |
| `form.fast-submit` | 40 | môi trường | [04](04-form-honeypot.md) |
| `form.untrusted-fill` | 50 | trực tiếp | [04](04-form-honeypot.md) |
| `api.burst-session` | 40 | trực tiếp | [00 §4](00-scope.md#botmiddleware) — chỉ trong `req.bot`, không ghi vào session |
| `api.burst-ip` | 40 | môi trường (bộ đếm theo IP) | [00 §4](00-scope.md#botmiddleware) — chỉ trong `req.bot` |
| `api.no-session` | 0 | — | [00 §4](00-scope.md#botmiddleware) — chỉ trong `req.bot` |
| `api.session-mismatch` | 0 | — | [02 §1](02-anti-forgery.md#1-gắn-session-với-trình-duyệt-tạo-ra-nó) — chỉ trong `req.bot` |
| `auth.multi-key-session` | 70 | trực tiếp | [05](05-account-signals.md) — ghi vào session |
| `auth.multi-key-ip` | 40 | môi trường (bộ đếm theo IP) | [05](05-account-signals.md) — chỉ trong `req.bot` |
| `auth.key-targeted` | 0 | — | [05](05-account-signals.md) — chỉ trong `req.bot` |
| `auth.route-attack` | 0 | — | [05](05-account-signals.md) — chỉ trong `req.bot` |
| `challenge.passed`, `challenge.invalid` | 0 | — | [03](03-challenge.md) — chỉ trong `req.bot` |
| `html.no-beacon`, `html.no-cookie` | 0 | — | [00 §4](00-scope.md#middleware-trên-route-html) — chỉ trong `req.bot` của route HTML |

## 2. Quy tắc mới

- **Không cộng điểm hai lần cho cùng một sự việc** ([MVP1 06 §Họ tín hiệu](../mvp1/06-scoring.md#họ-tín-hiệu)):
  - Họ `tz`: `client.tz-utc`, `client.tz-mismatch` — chỉ tính một.
  - Có `ip.tor` thì không xét `client.tz-*`.
- **Tín hiệu mạng và mọi bộ đếm theo IP thuộc nhóm môi trường** ([MVP1 06](../mvp1/06-scoring.md#nhóm-tín-hiệu)): `ip.*`, `client.tz-*` cộng với `client.headless-renderer`, `client.cdp`… không bao giờ đủ thành `bot`. Người dùng VPN / Tor / VDI vì vậy tối đa `suspicious`, kể cả khi có thêm một tín hiệu trực tiếp 30. Bộ đếm theo IP do bên dùng tự nạp cũng phải khai là môi trường. Giữ thành test bắt buộc.
- Theo quy tắc trên, tần suất API tách hai tín hiệu: `api.burst-session` (trực tiếp) và `api.burst-ip` (môi trường).
- **Tín hiệu của bên dùng (`extraSignals`):** bên dùng tự tính tín hiệu từ nguồn ngoài package (sự kiện giỏ hàng / thanh toán, điểm bot của CDN / WAF…) rồi nạp bằng `bot.addSignals({ siteId, sessionId, signals })` hoặc `checkRequest({ signals })`. Mỗi id phải khai trước trong option `extraSignals: { [id]: { weight, group: 'direct' | 'env', family? } }` và không trùng id của package; id chưa khai thì bỏ qua và báo `onError`. Package áp cùng luật gộp họ / nhóm / ngưỡng như tín hiệu có sẵn; `weights` ghi đè được như mọi id khác. Tín hiệu nạp sau beacon → session có thể nâng nhãn ở thời điểm đó. Package không chứa tín hiệu riêng của nền tảng nào.

## 3. Bật dần tín hiệu mới

1. Triển khai với trọng số 0 qua cấu hình (tín hiệu vẫn nằm trong `reasons`, như MVP1 cho phép).
2. Chạy ≥ 1 tuần trên site thật. Đo theo [06 §4](06-labels-and-data.md#4-số-liệu-nội-bộ): tần suất của tín hiệu trên session `human` có tương tác thật và trên nhãn `synthetic`.
3. Bật trọng số theo bảng §1. Tín hiệu nào xuất hiện > 1% trên session `human` có tương tác thật thì giảm trọng số hoặc sửa luật trước khi bật.

## 4. Câu mô tả cho chủ website

Package chỉ trả `reasons` dạng id. Câu mô tả do bên dùng giữ, ví dụ:

| id | Câu mô tả |
|---|---|
| `ip.datacenter` | Truy cập từ máy chủ thuê (cloud / VPS) |
| `ip.tor` | Truy cập qua mạng Tor |
| `client.tz-mismatch` | Giờ của thiết bị không khớp quốc gia của địa chỉ IP |
| `client.tz-utc` | Thiết bị để múi giờ UTC (thường gặp ở máy chủ) |
| `ip.asn-hopping` | Đổi mạng liên tục trong một lượt truy cập (dấu hiệu proxy xoay vòng) |
| `form.honeypot` | Điền vào ô ẩn mà người thật không nhìn thấy |
| `auth.multi-key-session` | Thử đăng nhập vào nhiều tài khoản khác nhau trong một lượt truy cập |
| `auth.route-attack` | Trang đăng nhập đang bị dò mật khẩu hàng loạt |

## 5. Ví dụ (thành test case)

| Client | Tín hiệu | Điểm | `type` |
|---|---|---|---|
| Người thật dùng NordVPN server nước khác | `ip.datacenter`, `client.tz-mismatch` | 60 | `suspicious` |
| Người thật dùng Tor Browser | `ip.tor` | 40 | `suspicious` |
| Người đi du lịch, máy để giờ nhà | `client.tz-mismatch` | 20 | `human` |
| Puppeteer headless trên AWS | `client.webdriver`, `client.headless-renderer`, `ip.datacenter`, `client.tz-utc` | 100 | `bot` |
| `patchright` trên AWS, chỉ xem trang | `ip.datacenter`, `client.tz-utc` | 60 | `suspicious` |
| Bot điền mọi ô của form liên hệ | `form.honeypot` | 100 | `bot` |
| `curl` gửi beacon đúng schema, UA Chrome | `header.no-accept-language`, `header.no-sec-fetch`, `header.no-client-hints` | 70 (MVP2.1: họ `hdr`) | `bot` |
| Nhân viên dùng VDI trên Azure | `ip.datacenter`, `client.headless-renderer` | 80 | `suspicious` (chỉ có tín hiệu môi trường) |
| `middleware()`: `python-requests` gọi `/api/login`, UA Chrome, không có session | `header.no-accept-language`, `header.no-sec-fetch`, `header.no-client-hints`, `api.no-session` | 70 (MVP2.1: họ `hdr`) | `bot` |
| `middleware()`: `curl_cffi` giả đủ header Chrome, không có session | `api.no-session` | 0 | `unknown` |
| `middleware()`: một session gọi `/api/login` 50 lần / phút | `api.burst-session` | 40 | `suspicious` |
| `middleware()`: IP văn phòng gọi một route 700 lần / phút, có session `human` | `api.burst-ip` | 40 | `suspicious` (chỉ có tín hiệu môi trường) |
| `middleware()`: một session thử 10 tài khoản ở `/api/login` | `auth.multi-key-session` | 70 | `bot` |
| `middleware()`: bot xoay IP dân cư, mỗi IP 1 request, không session | `api.no-session`, `auth.route-attack` (khi đủ lượt) | 0 | `unknown` → challenge PoW |
