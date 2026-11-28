# 06 — Chấm điểm: tín hiệu mới của MVP3

Bổ sung [MVP1 06](../mvp1/06-scoring.md) và [MVP2 08](../mvp2/08-scoring.md). Cách tổng hợp, ngưỡng và bảng `type` giữ nguyên. **Ba bảng (MVP1 06, MVP2 08 §1, bảng dưới) là nguồn chính.** Tất cả nằm trong `bot-server`. Cột "Nhóm" theo [MVP1 06](../mvp1/06-scoring.md#nhóm-tín-hiệu). Tín hiệu `xshop.*`, `ip.proxy-leak` ở [MVP10 04](../mvp10/04-scoring.md); `ml.*` ở [MVP11](../mvp11/01-ml-model.md#7-tín-hiệu).

## 1. Tín hiệu mới

| id | Trọng số | Nhóm | Họ | Nguồn |
|---|---|---|---|---|
| `behavior.robotic-mouse` | 50 | trực tiếp | `mouse` | [02](02-behavior-detail.md) |
| `behavior.synthetic-input` | 50 | trực tiếp | `mouse` | [02](02-behavior-detail.md) |
| `behavior.robotic-typing` | 60 | trực tiếp | riêng | [02](02-behavior-detail.md) |
| `behavior.uniform-scroll` | 40 | trực tiếp | riêng | [02](02-behavior-detail.md) |

- Họ `mouse`: `robotic-mouse` và `synthetic-input` cùng đo một luồng `pointermove` ([02 §2](02-behavior-detail.md#2-tín-hiệu)).
- Click không có chuột tiến tới đã có `behavior.click-teleport` ([MVP2.1](../mvp2.1/03-ai-agents.md#1-click-dịch-chuyển-tức-thời-behaviorclick-teleport)); MVP3 không thêm tín hiệu cho việc này.

Mọi tín hiệu trên chạy shadow (trọng số 0) trước khi bật, theo quy trình [MVP2 08 §3](../mvp2/08-scoring.md#3-bật-dần-tín-hiệu-mới) **với sửa đổi của MVP2.1** ([MVP2.1 00 §3](../mvp2.1/00-scope.md#3-tín-hiệu-mới)) và tiêu chí riêng của [02](02-behavior-detail.md).

### Cổng bật trọng số

Một tín hiệu MVP3 (và MVP10) chỉ được bật khi đạt **cả bốn**:

1. **Shadow ≥ 2 tuần**, cổng theo nhóm của MVP2.1: không nhóm nào có ≥ 200 session đối chứng mà tín hiệu dính > 1% **và** ≥ 5 session ([MVP2.1 01 §3](../mvp2.1/01-reduce-false-positives.md#3-đo-gắn-nhầm-theo-nhóm)). Không nhóm nào đủ 200 session đối chứng (thường gặp khi chỉ `express-demo` và site của bên vận hành bật `behaviorDetail`) thì điều 1 **không có dữ liệu**, không tính là đạt: người duyệt bật với ghi chú "điều 1 không đủ mẫu" khi điều 2, 3 và 4 đã đạt.
2. **`internal-human`:** tỷ lệ dính < 0,5%, tính trên **≥ 600 session xét được** luật đó, đến từ **≥ 10 máy QA khác nhau** (`visitorId` có nhãn `internal-human`), không máy nào chiếm quá 20% số session xét được (có dữ liệu cho luật: ví dụ có `kIntN ≥ 9` hoặc (`mN > 0` và `kHoldN ≥ 9`) với `robotic-typing`, `segN ≥ 5` với `robotic-mouse`, `sN ≥ 20` với `uniform-scroll`, `mN ≥ 50` với `synthetic-input`). Lý do của 600: theo quy tắc "3 / n", 0 ca dính trên n session cho cận trên 95% của tỷ lệ dính là ~3 / n; 600 session cho 0,5%, ít hơn thì con số "< 0,5%" không có ý nghĩa. Quy tắc này coi các session là độc lập, nhưng nhịp gõ / cách di chuột của một người khá ổn định giữa các session: 600 session của 3 người chỉ là bằng chứng về 3 người, nên mới cần điều kiện số máy. Chưa đủ 600 session hoặc chưa đủ số máy thì kéo dài shadow, hoặc người duyệt bật với ghi chú "chưa đủ mẫu `internal-human`" khi điều 1, 3 và 4 đã đạt. **Không** bật khi cả điều 1 lẫn điều 2 cùng thiếu mẫu: khi đó chỉ còn ma trận người thật và chấm thử, quá mỏng cho tín hiệu trực tiếp.
3. **Ma trận người thật** của [00 §8](00-scope.md#8-kiểm-thử--definition-of-done) không có ca nào thành `bot` vì tín hiệu đó. Đây là cổng duy nhất cho các nhóm không đủ mẫu trong số liệu tuần (nhóm hỗ trợ tiếp cận, Unikey / EVKey, auto-type).
4. **Chấm thử với trọng số dự kiến:** chấm lại các session shadow (nhóm đối chứng và `internal-human`) với trọng số định bật **của cả bản phát hành**, tức mọi tín hiệu định bật cùng lúc, không chấm từng tín hiệu riêng (`robotic-typing` 60 + `uniform-scroll` 40 = 100 → `bot` chỉ lộ ra khi chấm chung), không session `internal-human` nào đổi sang `bot`; mọi session đối chứng đổi sang `bot` đều đã được xem tay và ghi kết luận. Điều 1–2 chỉ đo tỷ lệ dính, còn rủi ro thật là tín hiệu mới cộng với một họ trực tiếp khác đã có (`behavior.click-teleport`, `header.*`, `form.untrusted-fill`…) đẩy người thật lên `bot`; ca ghép KeePass + Remote Desktop ([02 §3](02-behavior-detail.md#3-nhóm-người-dùng-dễ-bị-gắn-nhầm)) là một trường hợp. Khi MVP2.1 chưa bật trọng số ([00 §2](00-scope.md#2-điều-kiện-bắt-đầu)), trọng số chấm thử gồm cả ba tín hiệu MVP2.1 ở mức dự kiến: `behavior.click-teleport`, `client.touch-mismatch`, `client.state-changed` đều 50, trực tiếp (trường hợp xấu nhất của T21.9). Qua được mức này thì sau này T21.9 chọn nhóm nào cho `click-teleport` cũng không làm tín hiệu MVP3 đã bật đẩy người thật lên `bot`.

File [02](02-behavior-detail.md) và các file của [MVP10](../mvp10/00-scope.md) gọi chung bốn điều này là "cổng bật".

**Công cụ đo (T3.7):** số liệu tuần ([weekly-stats.js](../../examples/express-demo/weekly-stats.js)) in thêm, cho từng tín hiệu MVP3:

- Điều 1: các nhóm có ≥ 200 session đối chứng; không nhóm nào đủ thì in rõ "điều 1 không đủ mẫu".
- Điều 2: số session `internal-human` xét được luật đó (tính từ `features.bx` theo điều kiện "có dữ liệu" ở điều 2), số máy QA (`visitorId` lấy từ nhãn `internal-human`: `features` không có `visitorId`, nên `autoLabel` ghi thêm `visitorId` vào nhãn này và `labelStore.add` lưu trường đó; session có nhãn không kèm `visitorId` không tính vào điều 2) khác nhau và tỷ lệ session của máy nhiều nhất, số session dính, tỷ lệ dính và cận trên 3 / n khi 0 ca dính.
- Điều 4: nhận `W` = trọng số dự kiến của **mọi** id MVP3 định bật trong bản phát hành (một lần chạy cho cả bộ, không chạy từng id), cộng ba id MVP2.1 ở mức 50 khi MVP2.1 chưa bật (điều 4 ở trên). Với mỗi bản ghi `features` của nhóm đối chứng và `internal-human`: bỏ các id MVP3 khỏi `f.signals` (bản shadow dính theo ngưỡng xuất phát), được `base`; xét lại từng luật định bật trên các phần tử của `features.bx` với **ngưỡng đang cân nhắc** (ngưỡng có thể đã khác ngưỡng xuất phát), bằng chính hàm luật export từ `bot-server` (T3.2b), không viết lại luật trong script, được tập `hit` (`{ [id]: 1 }`, mỗi id tối đa một lần); `hit` khác rỗng thì so `score({ signals: base })` với `score({ signals: { ...base, ...hit } }, { weights: W })` ([scoring.js](../../packages/bot-server/src/scoring.js)). In số session đổi sang `bot` theo nhóm, và với từng session: `sessionId` cùng tổ hợp id đã đẩy nó lên `bot`, để xem tay.
- **Giới hạn đã biết** (điều 2 và 4): `features.bx` chỉ giữ 10 `bx` đầu ([02 §1](02-behavior-detail.md#1-script-thu-đặc-trưng-beacon-leave)), còn server xét mọi page view, nên session > 10 page view có `bx` bị xét thiếu (chấm thử lạc quan). In số session có đủ 10 phần tử để biết mức ảnh hưởng.

Điều 1 dùng lại bảng theo nhóm của MVP2.1, chỉ thêm dòng "không đủ mẫu" ở trên.

### Thêm id mới vào code

Mỗi id ở §1 kèm các việc theo quy ước [MVP2.1 00 §3](../mvp2.1/00-scope.md#3-tín-hiệu-mới): thêm vào `TABLE` (trọng số 0 ở các bản patch) và thêm họ `mouse` vào `FAMILY` cho `behavior.robotic-mouse`, `behavior.synthetic-input` trong [scoring.js](../../packages/bot-server/src/scoring.js); câu mô tả ở §2 vào [reasons.js](../../examples/express-demo/reasons.js). Bảng §1 của file này là bảng điểm nguồn chính cho các id này.

## 2. Câu mô tả cho chủ website

Package chỉ trả id. Câu mô tả do bên dùng giữ, ví dụ:

| id | Câu mô tả |
|---|---|
| `behavior.robotic-mouse` | Chuột di chuyển theo đường thẳng, từng bước đều nhau như máy |
| `behavior.robotic-typing` | Nhịp gõ phím đều bất thường |
| `behavior.uniform-scroll` | Cuộn trang đều tăm tắp như máy |
| `behavior.synthetic-input` | Sự kiện chuột có dấu vết do phần mềm điều khiển tạo ra |

## 3. Ví dụ (thành test case)

| Client | Tín hiệu | Điểm | `type` |
|---|---|---|---|
| `patchright` trên proxy dân cư, chỉ xem trang | — | 0 | `human` (giới hạn; mục tiêu của `ml.*` ở [MVP11](../mvp11/01-ml-model.md)) |
| `patchright` + `page.type()` không delay | `behavior.robotic-typing` | 60 | `suspicious` |
| `patchright` + 5 lần `mouse.move` steps kèm click (≥ 5 đoạn, [02 §1](02-behavior-detail.md#chuột-chỉ-pointertype--mouse)) + `type()` | `behavior.robotic-mouse`, `behavior.robotic-typing` | 100 | `bot` |
| `patchright` + `ghost-cursor`, gõ form bằng `type()` không delay — **chỉ khi spike T3.3 đạt** trên Chromium | `behavior.synthetic-input`, `behavior.robotic-typing` | 100 | `bot`. Spike không đạt: chỉ `behavior.robotic-typing`, 60, `suspicious` |
| `patchright` + 5 lần `mouse.move` steps kèm click, không gõ phím (Puppeteer mặc định đã dính `client.webdriver` 100 từ MVP1 nên không dùng ở đây) | `behavior.robotic-mouse`, `behavior.synthetic-input` | 50 (cùng họ `mouse`) | `suspicious` |
| Bot cuộn đều + `page.type()` không delay | `behavior.uniform-scroll`, `behavior.robotic-typing` | 100 | `bot` |
| Người gõ Telex bằng Unikey | — | 0 | `human` |
| Người gõ form trên iPhone (bàn phím ảo) | — (`mN = 0`, không xét `kHoldStd`) | 0 | `human` |
| Người dùng giọng nói / switch access | Chỉ `behavior.click-teleport` của MVP2.1, không thêm tín hiệu MVP3 | như trước MVP3 | Tối đa `suspicious` (không đổi so với MVP2.1) |
| Client không bật `behaviorDetail` | — (không có `bx`) | như trước MVP3 | như trước MVP3 |
