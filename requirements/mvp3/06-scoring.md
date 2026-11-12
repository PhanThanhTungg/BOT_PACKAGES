# 06 — Chấm điểm: tín hiệu mới của MVP3

Bổ sung [MVP1 06](../mvp1/06-scoring.md) và [MVP2 08](../mvp2/08-scoring.md). Cách tổng hợp, ngưỡng và bảng `type` giữ nguyên. **Ba bảng (MVP1 06, MVP2 08 §1, bảng dưới) là nguồn chính.** Tất cả nằm trong `bot-server`; `xshop.*` chỉ xuất hiện khi bật `crossSite` ([01](01-cross-shop.md)), `header.order-mismatch` khi bật `headerOrder` ([03](03-header-order.md)).

## 1. Tín hiệu mới

| id | Trọng số | Loại | Nguồn |
|---|---|---|---|
| `xshop.fingerprint-bot` | 60 | dẫn xuất | [01](01-cross-shop.md) |
| `xshop.ip-bot` | 40 | dẫn xuất | [01](01-cross-shop.md) |
| `xshop.shop-hopping` | 40 | gốc | [01](01-cross-shop.md) |
| `behavior.robotic-mouse` | 50 | gốc | [02](02-behavior-detail.md) |
| `behavior.teleport-click` | 40 | gốc | [02](02-behavior-detail.md) |
| `behavior.robotic-typing` | 60 | gốc | [02](02-behavior-detail.md) |
| `behavior.uniform-scroll` | 40 | gốc | [02](02-behavior-detail.md) |
| `header.order-mismatch` | 40 | gốc | [03](03-header-order.md) |
| `ml.high` | 40 | dẫn xuất | [04](04-ml-model.md) |
| `ml.very-high` | 70 (thay cho `ml.high`) | dẫn xuất | [04](04-ml-model.md) |

Mọi tín hiệu trên chạy shadow (trọng số 0) trước khi bật, theo quy trình [MVP2 08 §3](../mvp2/08-scoring.md#3-bật-dần-tín-hiệu-mới) và tiêu chí riêng của từng file.

## 2. Tín hiệu gốc và tín hiệu dẫn xuất

- **Dẫn xuất** là tín hiệu suy ra từ kết luận của chính hệ thống ở chỗ khác: `xshop.fingerprint-bot`, `xshop.ip-bot` (dựa trên "bot ở site khác") và `ml.*` (mô hình học từ nhãn). `xshop.shop-hopping` chỉ đếm số site nên là tín hiệu **gốc**.
- **Điểm gốc** = `min(100, tổng trọng số các tín hiệu gốc)`. **Bot gốc** = điểm gốc ≥ 70.
- Quy tắc:
  - Chỉ **bot gốc** mới được ghi vào bộ đếm xuyên site ([01 §2](01-cross-shop.md#2-bộ-đếm-xuyên-site)).
  - Tín hiệu dẫn xuất không bao giờ là đầu vào của mô hình ([04 §1](04-ml-model.md#1-dữ-liệu)).
  - Session chỉ thành `bot` nhờ tín hiệu dẫn xuất thì **không** tạo nhãn `honeypot` / tự động nào.
- Mục đích: một lần gắn nhầm không lan sang site khác rồi quay về khuếch đại chính nó.
- Lưu `baseScore` trong session cạnh `score` để debug và để tính bot gốc.

## 3. Câu mô tả cho chủ website

Package chỉ trả id. Câu mô tả do bên dùng giữ; bản của app Shopify ([shopify/mvp1-merchant-output](../shopify/mvp1-merchant-output.md)):

| id | Câu mô tả |
|---|---|
| `xshop.fingerprint-bot` | Thiết bị này đã bị phát hiện là bot ở các cửa hàng khác |
| `xshop.ip-bot` | Địa chỉ IP này đã bị phát hiện là bot ở các cửa hàng khác |
| `xshop.shop-hopping` | Cùng thiết bị truy cập rất nhiều cửa hàng trong thời gian ngắn |
| `behavior.robotic-mouse` | Chuột di chuyển theo đường thẳng, tốc độ đều như máy |
| `behavior.teleport-click` | Click vào vị trí mà chuột không di chuyển tới |
| `behavior.robotic-typing` | Nhịp gõ phím đều bất thường |
| `behavior.uniform-scroll` | Cuộn trang đều tăm tắp như máy |
| `header.order-mismatch` | Dữ liệu gửi về không khớp với trình duyệt tự khai |
| `ml.high`, `ml.very-high` | Mô hình đánh giá tổng thể hành vi bất thường |

Không nêu tên site / shop khác trong câu mô tả hay (Shopify) `facts` của đơn hàng.

## 4. Ví dụ (thành test case)

| Client | Tín hiệu | Điểm gốc | Điểm | `type` |
|---|---|---|---|---|
| `patchright` trên proxy dân cư, chỉ xem trang | — | 0 | 0 | `human` (giới hạn; mục tiêu của `ml.*`) |
| `patchright` + `page.type()` không delay | `behavior.robotic-typing` | 60 | 60 | `suspicious` |
| `patchright` + `mouse.move` steps + `type()` | `behavior.robotic-mouse`, `behavior.robotic-typing` | 100 | 100 | `bot` |
| Bot stealth cùng fp với bot đã bị bắt ở 3 site | `xshop.fingerprint-bot` | 0 | 60 | `suspicious` |
| Như trên + `ip.datacenter` | `xshop.fingerprint-bot`, `ip.datacenter` | 40 | 100 | `bot` (không ghi vào bộ đếm xuyên site vì điểm gốc 40) |
| Bot stealth, mô hình cho `p` rất cao | `ml.very-high` | 0 | 70 | `bot` (không ghi vào bộ đếm xuyên site) |
| `python-requests` giả beacon, đủ header, sai thứ tự | `header.order-mismatch`, `server.no-token` | 70 | 70 | `bot` |
| Người gõ Telex bằng Unikey | — | 0 | 0 | `human` |
| Người dùng giọng nói / switch access | `behavior.teleport-click` | 40 | 40 | `suspicious` (chấp nhận; theo dõi tỷ lệ) |
| iPhone thật, fp trùng với một bot giả lập iPhone | — (tỷ lệ bot của fp < 0,8) | 0 | 0 | `human` |
