# 06 — Chấm điểm: tín hiệu mới của MVP3

Bổ sung [MVP1 06](../mvp1/06-scoring.md) và [MVP2 08](../mvp2/08-scoring.md). Cách tổng hợp, ngưỡng và bảng `type` giữ nguyên. **Ba bảng (MVP1 06, MVP2 08 §1, bảng dưới) là nguồn chính.** Tất cả nằm trong `bot-server`; `xshop.*` chỉ xuất hiện khi bật `crossSite` ([01](01-cross-shop.md)). Cột "Nhóm" theo [MVP1 06](../mvp1/06-scoring.md#nhóm-tín-hiệu).

## 1. Tín hiệu mới

| id | Trọng số | Loại | Nhóm | Họ | Nguồn |
|---|---|---|---|---|---|
| `xshop.fingerprint-bot` | 60 | dẫn xuất | trực tiếp | `xshop` | [01](01-cross-shop.md) |
| `xshop.ip-bot` | 40 | dẫn xuất | môi trường (IP dùng chung) | `xshop` | [01](01-cross-shop.md) |
| `xshop.shop-hopping` | 40 | gốc | môi trường (khoá có `ipPrefix`) | riêng | [01](01-cross-shop.md) |
| `behavior.robotic-mouse` | 50 | gốc | trực tiếp | `mouse` | [02](02-behavior-detail.md) |
| `behavior.synthetic-input` | 50 | gốc | trực tiếp | `mouse` | [02](02-behavior-detail.md) |
| `behavior.robotic-typing` | 60 | gốc | trực tiếp | riêng | [02](02-behavior-detail.md) |
| `behavior.uniform-scroll` | 40 | gốc | trực tiếp | riêng | [02](02-behavior-detail.md) |
| `ip.proxy-leak` | 40 | gốc | môi trường | riêng | [05](05-webrtc-proxy.md) |

- Họ `xshop`: `fingerprint-bot` và `ip-bot` cùng là "bị bắt ở site khác"; bot bị bắt thường mang cả fp lẫn IP, tính hai lần là đếm một sự việc hai lần.
- Họ `mouse`: `robotic-mouse` và `synthetic-input` cùng đo một luồng `pointermove` ([02 §2](02-behavior-detail.md#2-tín-hiệu)).
- Click không có chuột tiến tới đã có `behavior.click-teleport` ([MVP2.1](../mvp2.1/03-ai-agents.md#1-click-dịch-chuyển-tức-thời-behaviorclick-teleport)); MVP3 không thêm tín hiệu cho việc này.

Tín hiệu `ml.*` (mô hình ML) chuyển sang [MVP4](../mvp4/01-ml-model.md#7-tín-hiệu).

Mọi tín hiệu trên chạy shadow (trọng số 0) trước khi bật, theo quy trình [MVP2 08 §3](../mvp2/08-scoring.md#3-bật-dần-tín-hiệu-mới) **với sửa đổi của MVP2.1** ([MVP2.1 00 §3](../mvp2.1/00-scope.md#3-tín-hiệu-mới)) và tiêu chí riêng của từng file.

### Cổng bật trọng số

Một tín hiệu MVP3 chỉ được bật khi đạt **cả ba**:

1. **Shadow ≥ 2 tuần**, cổng theo nhóm của MVP2.1: không nhóm nào có ≥ 200 session đối chứng mà tín hiệu dính > 1% **và** ≥ 5 session ([MVP2.1 01 §3](../mvp2.1/01-reduce-false-positives.md#3-đo-gắn-nhầm-theo-nhóm)).
2. **`internal-human`:** tỷ lệ dính < 0,5%, tính trên **≥ 600 session xét được** luật đó (có dữ liệu cho luật: ví dụ có `kN ≥ 10` với `robotic-typing`, `segN ≥ 5` với `robotic-mouse`, `sN ≥ 20` với `uniform-scroll`, có `fpc` với `xshop.fingerprint-bot`). Lý do của 600: theo quy tắc "3 / n" ([04 §1](04-weight-calibration.md#1-điều-kiện-chạy)), 0 ca dính trên 600 session cho cận trên 95% là 0,5%; ít hơn thì con số "< 0,5%" không có ý nghĩa. Chưa đủ 600 thì kéo dài shadow, hoặc người duyệt bật với ghi chú "chưa đủ mẫu `internal-human`" khi điều 1 và 3 đã đạt.
3. **Ma trận người thật** của [00 §8](00-scope.md#8-kiểm-thử--definition-of-done) không có ca nào thành `bot` vì tín hiệu đó. Đây là cổng duy nhất cho các nhóm không đủ mẫu trong số liệu tuần (nhóm hỗ trợ tiếp cận, Unikey / EVKey, auto-type).

Các file 01, 02 và 05 gọi chung ba điều này là "cổng bật".

## 2. Tín hiệu gốc và tín hiệu dẫn xuất

- **Dẫn xuất** là tín hiệu suy ra từ kết luận của chính hệ thống ở chỗ khác: `xshop.fingerprint-bot`, `xshop.ip-bot` (dựa trên "bot ở site khác") và `ml.*` của [MVP4](../mvp4/01-ml-model.md) (mô hình học từ nhãn). `xshop.shop-hopping` chỉ đếm số site nên là tín hiệu **gốc**.
- **Tín hiệu của bên dùng (`extraSignals`)** mặc định là **gốc**, ví dụ `commerce.*` của app Shopify là sự kiện quan sát được. Id nào lấy từ kết luận của một hệ thống phát hiện khác (điểm bot của CDN / WAF, danh sách đen bên thứ ba) thì bên dùng khai thêm `derived: true` trong `extraSignals: { [id]: { weight, group, family?, derived? } }`. Id đó được tính như dẫn xuất ở mọi quy tắc dưới đây.
- **Điểm gốc** = `min(100, tổng trọng số các tín hiệu gốc)`. **Bot gốc** = điểm gốc ≥ 70 **và** các tín hiệu gốc thuộc nhóm trực tiếp thoả cùng luật với `bot`: tổng ≥ 40, từ ≥ 2 họ hoặc một tín hiệu ≥ 70, đã gộp họ ([MVP1 06](../mvp1/06-scoring.md#nhóm-tín-hiệu)).
- Quy tắc:
  - Chỉ **bot gốc** mới được ghi vào bộ đếm xuyên site ([01 §2](01-cross-shop.md#2-bộ-đếm-xuyên-site)).
  - Tín hiệu dẫn xuất không bao giờ là đầu vào của mô hình ([MVP4 01 §1](../mvp4/01-ml-model.md#1-dữ-liệu)).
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
| `behavior.robotic-mouse` | Chuột di chuyển theo đường thẳng, từng bước đều nhau như máy |
| `behavior.robotic-typing` | Nhịp gõ phím đều bất thường |
| `behavior.uniform-scroll` | Cuộn trang đều tăm tắp như máy |
| `behavior.synthetic-input` | Sự kiện chuột có dấu vết do phần mềm điều khiển tạo ra |
| `ip.proxy-leak` | Thiết bị đi qua proxy: IP thật khác IP truy cập |

Không nêu tên site khác trong câu mô tả hiển thị cho chủ site.

## 4. Ví dụ (thành test case)

| Client | Tín hiệu | Điểm gốc | Điểm | `type` |
|---|---|---|---|---|
| `patchright` trên proxy dân cư, chỉ xem trang | — | 0 | 0 | `human` (giới hạn; mục tiêu của `ml.*` ở [MVP4](../mvp4/01-ml-model.md)) |
| `patchright` + `page.type()` không delay | `behavior.robotic-typing` | 60 | 60 | `suspicious` |
| `patchright` + `mouse.move` steps + `type()` | `behavior.robotic-mouse`, `behavior.robotic-typing` | 100 | 100 | `bot` |
| `patchright` + `ghost-cursor`, gõ form bằng `type()` không delay | `behavior.synthetic-input`, `behavior.robotic-typing` | 100 | 100 | `bot` |
| Puppeteer `mouse.move` có `steps`, không gõ phím | `behavior.robotic-mouse`, `behavior.synthetic-input` | 50 | 50 (cùng họ `mouse`) | `suspicious` |
| `patchright` trên proxy dân cư sticky, WebRTC rò | `ip.proxy-leak` | 40 | 40 | `suspicious` |
| Bot stealth cùng fp với bot đã bị bắt ở 3 site | `xshop.fingerprint-bot` | 0 | 60 | `suspicious` |
| Bot stealth cùng fp **và** IP với bot đã bị bắt ở 3 site | `xshop.fingerprint-bot`, `xshop.ip-bot` | 0 | 60 (cùng họ `xshop`) | `suspicious` |
| Như trên + `ip.datacenter` | `xshop.fingerprint-bot`, `xshop.ip-bot`, `ip.datacenter` | 40 | 100 (một họ trực tiếp) | `suspicious` |
| Như trên + `behavior.uniform-scroll` | `xshop.fingerprint-bot`, `xshop.ip-bot`, `ip.datacenter`, `behavior.uniform-scroll` | 80 | 100 (hai họ trực tiếp) | `bot` (không ghi vào bộ đếm xuyên site: điểm gốc 80 nhưng gốc trực tiếp chỉ 40 một họ) |
| Bot (fp hiếm) mở 10 site trong 1 giờ từ cùng /24, không tín hiệu khác | `xshop.shop-hopping` | 40 | 40 | `suspicious` (môi trường, không mở khoá `bot`) |
| Người gõ Telex bằng Unikey | — | 0 | 0 | `human` |
| Người gõ form trên iPhone (bàn phím ảo) | — (`mN = 0`, không xét `kHoldStd`) | 0 | 0 | `human` |
| Người dùng giọng nói / switch access | Chỉ `behavior.click-teleport` của MVP2.1, không thêm tín hiệu MVP3 | như cuối MVP2.1 | như cuối MVP2.1 | Tối đa `suspicious` (không đổi so với MVP2.1) |
| iPhone thật, fp trùng với một bot giả lập iPhone | — (tỷ lệ bot của fp < 0,8) | 0 | 0 | `human` |
