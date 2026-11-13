# 06 — Chấm điểm: tín hiệu mới của MVP3

Bổ sung [MVP1 06](../mvp1/06-scoring.md) và [MVP2 08](../mvp2/08-scoring.md). Cách tổng hợp, ngưỡng và bảng `type` giữ nguyên. **Ba bảng (MVP1 06, MVP2 08 §1, bảng dưới) là nguồn chính.** Tất cả nằm trong `bot-server`; `xshop.*` chỉ xuất hiện khi bật `crossSite` ([01](01-cross-shop.md)). Cột "Nhóm" theo [MVP1 06](../mvp1/06-scoring.md#nhóm-tín-hiệu).

## 1. Tín hiệu mới

| id | Trọng số | Loại | Nhóm | Nguồn |
|---|---|---|---|---|
| `xshop.fingerprint-bot` | 60 | dẫn xuất | trực tiếp | [01](01-cross-shop.md) |
| `xshop.ip-bot` | 40 | dẫn xuất | môi trường (IP dùng chung) | [01](01-cross-shop.md) |
| `xshop.shop-hopping` | 40 | gốc | trực tiếp | [01](01-cross-shop.md) |
| `behavior.robotic-mouse` | 50 | gốc | trực tiếp | [02](02-behavior-detail.md) |
| `behavior.teleport-click` | 40 | gốc | trực tiếp | [02](02-behavior-detail.md) |
| `behavior.robotic-typing` | 60 | gốc | trực tiếp | [02](02-behavior-detail.md) |
| `behavior.uniform-scroll` | 40 | gốc | trực tiếp | [02](02-behavior-detail.md) |
| `behavior.synthetic-input` | 50 | gốc | trực tiếp | [02](02-behavior-detail.md) |
| `ip.proxy-leak` | 40 | gốc | môi trường | [05](05-webrtc-proxy.md) |
| `ml.high` | 40 | dẫn xuất | trực tiếp | [04](04-ml-model.md) |
| `ml.very-high` | 70 (thay cho `ml.high`) | dẫn xuất | trực tiếp | [04](04-ml-model.md) |

Mọi tín hiệu trên chạy shadow (trọng số 0) trước khi bật, theo quy trình [MVP2 08 §3](../mvp2/08-scoring.md#3-bật-dần-tín-hiệu-mới) và tiêu chí riêng của từng file.

## 2. Tín hiệu gốc và tín hiệu dẫn xuất

- **Dẫn xuất** là tín hiệu suy ra từ kết luận của chính hệ thống ở chỗ khác: `xshop.fingerprint-bot`, `xshop.ip-bot` (dựa trên "bot ở site khác") và `ml.*` (mô hình học từ nhãn). `xshop.shop-hopping` chỉ đếm số site nên là tín hiệu **gốc**.
- **Điểm gốc** = `min(100, tổng trọng số các tín hiệu gốc)`. **Bot gốc** = điểm gốc ≥ 70 **và** các tín hiệu gốc thuộc nhóm trực tiếp thoả cùng luật với `bot`: tổng ≥ 40, từ ≥ 2 họ hoặc một tín hiệu ≥ 70, đã gộp họ ([MVP1 06](../mvp1/06-scoring.md#nhóm-tín-hiệu)).
- Quy tắc:
  - Chỉ **bot gốc** mới được ghi vào bộ đếm xuyên site ([01 §2](01-cross-shop.md#2-bộ-đếm-xuyên-site)).
  - Tín hiệu dẫn xuất không bao giờ là đầu vào của mô hình ([04 §1](04-ml-model.md#1-dữ-liệu)).
  - Session chỉ thành `bot` nhờ tín hiệu dẫn xuất thì **không** tạo nhãn `honeypot` / tự động nào.
- Mục đích: một lần gắn nhầm không lan sang site khác rồi quay về khuếch đại chính nó.
- Lưu `baseScore` trong session cạnh `score` để debug và để tính bot gốc.

## 3. Câu mô tả cho chủ website

Package chỉ trả id. Câu mô tả do bên dùng giữ, ví dụ:

| id | Câu mô tả |
|---|---|
| `xshop.fingerprint-bot` | Thiết bị này đã bị phát hiện là bot ở các website khác |
| `xshop.ip-bot` | Địa chỉ IP này đã bị phát hiện là bot ở các website khác |
| `xshop.shop-hopping` | Cùng thiết bị truy cập rất nhiều website trong thời gian ngắn |
| `behavior.robotic-mouse` | Chuột di chuyển theo đường thẳng, tốc độ đều như máy |
| `behavior.teleport-click` | Click vào vị trí mà chuột không di chuyển tới |
| `behavior.robotic-typing` | Nhịp gõ phím đều bất thường |
| `behavior.uniform-scroll` | Cuộn trang đều tăm tắp như máy |
| `behavior.synthetic-input` | Sự kiện chuột có dấu vết do phần mềm điều khiển tạo ra |
| `ip.proxy-leak` | Thiết bị đi qua proxy: IP thật khác IP truy cập |
| `ml.high`, `ml.very-high` | Mô hình đánh giá tổng thể hành vi bất thường |

Không nêu tên site khác trong câu mô tả hiển thị cho chủ site.

## 4. Ví dụ (thành test case)

| Client | Tín hiệu | Điểm gốc | Điểm | `type` |
|---|---|---|---|---|
| `patchright` trên proxy dân cư, chỉ xem trang | — | 0 | 0 | `human` (giới hạn; mục tiêu của `ml.*`) |
| `patchright` + `page.type()` không delay | `behavior.robotic-typing` | 60 | 60 | `suspicious` |
| `patchright` + `mouse.move` steps + `type()` | `behavior.robotic-mouse`, `behavior.robotic-typing` | 100 | 100 | `bot` |
| `patchright` + `ghost-cursor`, gõ form bằng `type()` không delay | `behavior.synthetic-input`, `behavior.robotic-typing` | 100 | 100 | `bot` |
| `patchright` trên proxy dân cư sticky, WebRTC rò | `ip.proxy-leak` | 40 | 40 | `suspicious` |
| Bot stealth cùng fp với bot đã bị bắt ở 3 site | `xshop.fingerprint-bot` | 0 | 60 | `suspicious` |
| Như trên + `ip.datacenter` | `xshop.fingerprint-bot`, `ip.datacenter` | 40 | 100 (một họ trực tiếp) | `suspicious` |
| Như trên + `behavior.teleport-click` | `xshop.fingerprint-bot`, `ip.datacenter`, `behavior.teleport-click` | 80 | 100 (hai họ trực tiếp) | `bot` (không ghi vào bộ đếm xuyên site: điểm gốc 80 nhưng gốc trực tiếp chỉ 40 một họ) |
| Bot stealth, mô hình cho `p` rất cao | `ml.very-high` | 0 | 70 | `bot` (không ghi vào bộ đếm xuyên site) |
| Người gõ Telex bằng Unikey | — | 0 | 0 | `human` |
| Người dùng giọng nói / switch access | `behavior.teleport-click` | 40 | 40 | `suspicious` (chấp nhận; theo dõi tỷ lệ) |
| iPhone thật, fp trùng với một bot giả lập iPhone | — (tỷ lệ bot của fp < 0,8) | 0 | 0 | `human` |
