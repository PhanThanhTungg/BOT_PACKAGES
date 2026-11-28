# 04 — Chấm điểm: tín hiệu mới của MVP10

Bổ sung [MVP1 06](../mvp1/06-scoring.md), [MVP2 08](../mvp2/08-scoring.md) và [MVP3 06](../mvp3/06-scoring.md). Cách tổng hợp, ngưỡng và bảng `type` giữ nguyên. Tất cả nằm trong `bot-server`; `xshop.*` chỉ xuất hiện khi bật `crossSite` ([01](01-cross-shop.md)), `ip.proxy-leak` chỉ khi client bật `webrtc` ([02](02-webrtc-proxy.md)). Cột "Nhóm" theo [MVP1 06](../mvp1/06-scoring.md#nhóm-tín-hiệu).

## 1. Tín hiệu mới

| id | Trọng số | Loại | Nhóm | Họ | Nguồn |
|---|---|---|---|---|---|
| `xshop.fingerprint-bot` | 60 | dẫn xuất | trực tiếp | `xshop` | [01](01-cross-shop.md) |
| `xshop.ip-bot` | 40 | dẫn xuất | môi trường (IP dùng chung) | `xshop` | [01](01-cross-shop.md) |
| `xshop.shop-hopping` | 40 | gốc | môi trường (khoá có `ipPrefix`) | riêng | [01](01-cross-shop.md) |
| `ip.proxy-leak` | 40 | gốc | môi trường | riêng | [02](02-webrtc-proxy.md) |

- Họ `xshop`: `fingerprint-bot` và `ip-bot` cùng là "bị bắt ở site khác"; bot bị bắt thường mang cả fp lẫn IP, tính hai lần là đếm một sự việc hai lần.

Mọi tín hiệu trên chạy shadow (trọng số 0) trước khi bật và phải qua cổng bật của [MVP3 06 §1](../mvp3/06-scoring.md#cổng-bật-trọng-số). Với `xshop.fingerprint-bot`, session "xét được" ở điều 2 của cổng là session có `fpc`.

## 2. Tín hiệu gốc và tín hiệu dẫn xuất

- **Dẫn xuất** là tín hiệu suy ra từ kết luận của chính hệ thống ở chỗ khác: `xshop.fingerprint-bot`, `xshop.ip-bot` (dựa trên "bot ở site khác") và `ml.*` của [MVP11](../mvp11/01-ml-model.md) (mô hình học từ nhãn). `xshop.shop-hopping` chỉ đếm số site nên là tín hiệu **gốc**. Mọi tín hiệu của MVP1–3 là gốc.
- **Tín hiệu của bên dùng (`extraSignals`)** mặc định là **gốc**, ví dụ `commerce.*` của app Shopify là sự kiện quan sát được. Id nào lấy từ kết luận của một hệ thống phát hiện khác (điểm bot của CDN / WAF, danh sách đen bên thứ ba) thì bên dùng khai thêm `derived: true` trong `extraSignals: { [id]: { weight, group, family?, derived? } }`. Id đó được tính như dẫn xuất ở mọi quy tắc dưới đây.
- **Điểm gốc** = `min(100, tổng trọng số các tín hiệu gốc)`. **Bot gốc** = điểm gốc ≥ 70 **và** các tín hiệu gốc thuộc nhóm trực tiếp thoả cùng luật với `bot`: tổng ≥ 40, từ ≥ 2 họ hoặc một tín hiệu ≥ 70, đã gộp họ ([MVP1 06](../mvp1/06-scoring.md#nhóm-tín-hiệu)).
- Quy tắc:
  - Chỉ **bot gốc** mới được ghi vào bộ đếm xuyên site ([01 §2](01-cross-shop.md#2-bộ-đếm-xuyên-site)).
  - Tín hiệu dẫn xuất không bao giờ là đầu vào của mô hình ([MVP11 01 §1](../mvp11/01-ml-model.md#1-dữ-liệu)).
  - Session chỉ thành `bot` nhờ tín hiệu dẫn xuất thì **không** tạo nhãn `honeypot` / tự động nào.
- Mục đích: một lần gắn nhầm không lan sang site khác rồi quay về khuếch đại chính nó.
- Cách tính: gọi `score()` trên `signals` đã bỏ các id dẫn xuất. Bot gốc ⇔ kết quả có `type = 'bot'`. Hàm vẫn thuần, không cần thêm luật mới.
- Bot gốc được xét lại **mỗi lần session được chấm lại**: beacon, `addSignals()`, hoặc tín hiệu do middleware ghi vào session (`auth.multi-key-session`). Là bot gốc mà còn phần (IP / fp) chưa ghi theo `session.xsBot` thì chạy bước ghi bot của bộ đếm xuyên site ([01 §2](01-cross-shop.md#thứ-tự-xử-lý)).
- Lưu `baseScore` trong session cạnh `score` để debug.

## 3. Câu mô tả cho chủ website

Package chỉ trả id. Câu mô tả do bên dùng giữ, ví dụ:

| id | Câu mô tả |
|---|---|
| `xshop.fingerprint-bot` | Thiết bị này đã bị phát hiện là bot ở các website khác |
| `xshop.ip-bot` | Địa chỉ IP này đã bị phát hiện là bot ở các website khác |
| `xshop.shop-hopping` | Cùng thiết bị truy cập rất nhiều website trong thời gian ngắn |
| `ip.proxy-leak` | Thiết bị đi qua proxy: IP thật khác IP truy cập |

Không nêu tên site khác trong câu mô tả hiển thị cho chủ site.

## 4. Ví dụ (thành test case)

| Client | Tín hiệu | Điểm gốc | Điểm | `type` |
|---|---|---|---|---|
| `patchright` trên proxy dân cư sticky, WebRTC rò | `ip.proxy-leak` | 40 | 40 | `suspicious` |
| Bot stealth cùng fp với bot đã bị bắt ở 3 site | `xshop.fingerprint-bot` | 0 | 60 | `suspicious` |
| Bot stealth cùng fp **và** IP với bot đã bị bắt ở 3 site | `xshop.fingerprint-bot`, `xshop.ip-bot` | 0 | 60 (cùng họ `xshop`) | `suspicious` |
| Như trên + `ip.datacenter` | `xshop.fingerprint-bot`, `xshop.ip-bot`, `ip.datacenter` | 40 | 100 (một họ trực tiếp) | `suspicious` |
| Như trên + `behavior.uniform-scroll` | `xshop.fingerprint-bot`, `xshop.ip-bot`, `ip.datacenter`, `behavior.uniform-scroll` | 80 | 100 (hai họ trực tiếp) | `bot` (không ghi vào bộ đếm xuyên site: điểm gốc 80 nhưng gốc trực tiếp chỉ 40 một họ) |
| Bot (fp hiếm) mở 10 site trong 1 giờ từ cùng /24, không tín hiệu khác | `xshop.shop-hopping` | 40 | 40 | `suspicious` (môi trường, không mở khoá `bot`) |
| iPhone thật, fp trùng với một bot giả lập iPhone | — (tỷ lệ bot của fp < 0,8) | 0 | 0 | `human` |
