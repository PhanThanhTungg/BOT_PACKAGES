# MVP3 — Phạm vi, kiến trúc & kế hoạch triển khai

> Tài liệu mô tả cách triển khai, chưa có code. MVP3 chỉ gồm phần **làm được ngay** trên `express-demo` và site của chính bên vận hành: hành vi chi tiết (C5b) và dấu vết input do CDP (C5c), chi tiết ở [02](02-behavior-detail.md) và [06](06-scoring.md). Phần cần pháp lý duyệt, cần nhiều site hoặc cần tích luỹ nhãn (C4 xuyên site, A11 WebRTC, hiệu chỉnh trọng số từ nhãn) chuyển sang [MVP10](../mvp10/00-scope.md); ML chuyển sang [MVP11](../mvp11/00-scope.md). Tích hợp Shopify triển khai sau, đặc tả riêng ở [../shopify/](../shopify/01-roadmap.md), không thuộc phạm vi và DoD của MVP này. Nền tảng: [../overview.md](../overview.md), [../packages.md](../packages.md), [../mvp1/](../mvp1/00-scope.md), [../mvp2/](../mvp2/00-scope.md), [../mvp2.1/](../mvp2.1/00-scope.md). Quyết định của MVP1–2.1 giữ nguyên trừ khi ghi rõ là đổi.

## 1. Mục tiêu

MVP1–2 bắt tốt bot "lộ dấu vết". MVP3 nhắm vào **bot tinh vi**: bản stealth / `patchright` / `rebrowser-patches` đã qua được các kiểm tra môi trường. Cách làm là đo **cách** chuột, phím, cuộn được tạo ra: thứ mà bot stealth vẫn tốn công giả. Việc chặn đã có từ MVP2 bằng `bot.middleware()`.

MVP3 coi là thành công khi:

- Trên ma trận bot stealth (`patchright`, `rebrowser-patches`, Puppeteer stealth + `ghost-cursor`), tỷ lệ `bot` + `suspicious` tăng rõ rệt so với số liệu nền T3.1 (trước MVP3), trên `express-demo`. Đặt mục tiêu bằng số ngay sau khi đo nền ở T3.1, ghi vào bảng "Số liệu nền & mục tiêu" ở §8 trước khi bắt đầu T3.4.
- Tỷ lệ "Không phải bot" do chủ site đánh dấu trên các site pilot có thu phản hồi ([MVP2 06 §2](../mvp2/06-labels-and-data.md#2-phản-hồi-của-chủ-site)) **và đã bật `behaviorDetail`** **không tăng** so với trước khi bật tín hiệu MVP3. Site không bật option thì không có `bx`, tín hiệu MVP3 không bao giờ dính, nên chỉ số trên site đó luôn "đạt" và không được tính. Chưa có site pilot nào vừa thu phản hồi vừa bật option (thường do chờ pháp lý, §2) thì thay bằng: tỷ lệ `bot` trên nhóm đối chứng ([MVP2.1 01 §3](../mvp2.1/01-reduce-false-positives.md#3-đo-gắn-nhầm-theo-nhóm)) của các site **đã bật `behaviorDetail`** (`express-demo`, site của bên vận hành) không tăng. Cả hai thước đo đều so **4 tuần trước T3.5b** (tín hiệu MVP3 trọng số 0) với **4 tuần sau T3.5b**. Trong cả 8 tuần này, bản chạy trên site chỉ được khác nhau ở trọng số MVP3: không phát hành bản đổi trọng số khác (kể cả bản minor bật tín hiệu MVP2.1, §2). Site bắt đầu thu phản hồi hoặc lên bản hiện tại muộn hơn 4 tuần trước T3.5b thì khoảng trước tính từ ngày đó, tối thiểu 2 tuần, và khoảng sau dài bằng khoảng trước. Ghi rõ đã dùng thước đo nào, trên site nào, khoảng so bao lâu trong kết quả T3.6.
- Mọi phần mới chạy shadow / log-only trước rồi mới bật, có số liệu chứng minh.
- Phần mới mặc định tắt: client chỉ thu `bx` khi `init({ behaviorDetail: true })` **và** khách không từ chối consent ([02 §1](02-behavior-detail.md#1-script-thu-đặc-trưng-beacon-leave)).

## 2. Điều kiện bắt đầu

| Phần | Điều kiện |
|---|---|
| Tất cả | **Không chờ MVP2.1.** MVP2.1 hoãn phần đo / phát hành (T21.0, T21.11, T21.9), chỉ giữ T21.10 ([MVP2.1 00](../mvp2.1/00-scope.md), trạng thái ở đầu file). MVP3 làm trên code hiện tại của nhánh chính: code MVP2.1 (T21.1–T21.8) đã merge, ba tín hiệu `client.touch-mismatch`, `client.state-changed`, `behavior.click-teleport` vẫn trọng số 0. Nhóm của `behavior.click-teleport` (trực tiếp 50 hay môi trường 40) chưa chốt nên mọi chấm thử của MVP3 coi nó là **trực tiếp 50**, trường hợp xấu nhất ([06 §1](06-scoring.md#cổng-bật-trọng-số), điều 4) |
| Code T3.2 (T3.2a, T3.2b), T3.7, spike T3.3, các mục "kiểm tra khi làm T3.2" của [02](02-behavior-detail.md) | Merge vào nhánh chính khi xong. **Số phiên bản:** bản shadow là patch `1.0.x` (trọng số 0), bản bật trọng số MVP3 là minor kế tiếp, dự kiến `1.1.0`; minor bật trọng số MVP2.1 (T21.9) lấy số sau đó, dự kiến `1.2.0`. MVP2.1 xong trước thì nó lấy `1.1.0`, MVP3 lấy `1.2.0`. Chỉ tăng patch dù có option mới là **có chủ đích**, trái semver: `okVersion` chỉ nhận client có minor không lớn hơn server và không cũ quá 2 bản, nên mỗi lần tăng minor tốn một bản trong khoảng đó (cùng quy ước [MVP2.1 00 §3](../mvp2.1/00-scope.md#3-tín-hiệu-mới)). Ghi rõ trong CHANGELOG. Bản shadow đầu tiên của MVP3 cũng là bản npm đầu tiên chứa code MVP2.1, gồm thay đổi hành vi Web Bot Auth của T21.8: giữ mục "Thay đổi hành vi" trong CHANGELOG / README `bot-server` |
| Thu `bx` (T3.2), spike CDP (T3.3) | Không cần dữ liệu tích luỹ |
| Đo nền T3.1 | Không cần dữ liệu tích luỹ. Cần `express-demo` public ([MVP2.1 T21.10](../mvp2.1/00-scope.md)): cloud browser / AI agent không vào được `localhost`. Đo trên bản bất kỳ mà mọi tín hiệu MVP2.1 và MVP3 còn trọng số 0 (trước T3.5b), ghi commit / phiên bản vào bảng §8. Không đo lại khi MVP2.1 bật trọng số sau này |
| Bật luật C5b / C5c ([02 §2](02-behavior-detail.md#2-tín-hiệu)) | ≥ 2 tuần `bx` ở chế độ shadow; qua cổng bật ([06 §1](06-scoring.md#cổng-bật-trọng-số)) |
| Bật `behaviorDetail` trên site của bên khác | Pháp lý xác nhận việc thu `bx` (§7). Trước đó chỉ bật trên `express-demo` và site của chính bên vận hành. Không chặn DoD |

## 3. Phạm vi

| Trong MVP3 | Kỹ thuật | Package | File |
|---|---|---|---|
| Hành vi chi tiết: chuột, phím, cuộn | C5b | client (option `behaviorDetail`) + server | [02-behavior-detail.md](02-behavior-detail.md) |
| Dấu vết input do CDP tạo (cần spike) | C5c | client + server | [02 §1](02-behavior-detail.md#dấu-vết-input-do-cdp-c5c-cần-spike) |
| Tín hiệu mới | D1 | server | [06-scoring.md](06-scoring.md) |

**Ngoài phạm vi:**

- → [MVP10](../mvp10/00-scope.md): fingerprint và uy tín xuyên site (C4), lộ IP thật qua WebRTC (A11), hiệu chỉnh trọng số luật từ nhãn (D1). Cả ba đều chờ điều kiện ngoài tầm của dev: pháp lý, ≥ 200 site, ≥ 8 tuần nhãn.
- → [MVP11](../mvp11/00-scope.md): mô hình ML (D2), phát hiện bất thường không nhãn.
- Tích hợp nền tảng cụ thể, gồm chặn ở checkout của Shopify (E4): [../shopify/](../shopify/01-roadmap.md). Chặn tải trang (làm được khi request trang qua backend, chưa lên kế hoạch). Fingerprint TLS (overview A10). Luật thứ tự header (A4, [03](03-header-order.md)).

## 4. Kiến trúc (thay đổi so với MVP2.1 được đánh dấu ★)

```
bot-client
 └─ leave: + đặc trưng hành vi chi tiết★ (khi behaviorDetail) ──► <endpoint> ── bot-server
                                                                                  └─ chấm điểm (+ behavior.*★) ──► store của bên dùng
```

## 5. Dữ liệu (thêm / đổi)

| Nơi lưu | Thay đổi | Giữ trong |
|---|---|---|
| `Session` (package) / `sessions` (bên dùng) | + `bx` (mảng theo page view, [02 §1](02-behavior-detail.md#1-script-thu-đặc-trưng-beacon-leave)). **Đổi hợp đồng store:** `mergeSession` nối `bx` của delta vào mảng, giữ tối đa 10 phần tử đầu ([packages.md §5](../packages.md)); server đã bỏ `bx` rỗng trước khi gọi store; sửa `memoryStore` và store mẫu MongoDB. Store tự viết chưa sửa thì mất `bx`, không lỗi: ghi trong CHANGELOG | 30 ngày |
| `features` (bên dùng) | + `bx` (mảng như session); tăng `featureVersion` (2 → 3) **cùng bản thu `bx` đầu tiên** để dữ liệu shadow có trong `features` | 13 tháng |

## 6. Yêu cầu phi chức năng (bổ sung)

| Yêu cầu | Chi tiết |
|---|---|
| `bot-client` | Phần hành vi chi tiết ước tính ~1,5 KB gzip, **đo** khi làm T3.2 (bản hiện tại ~5 KB). Cả bản ≤ 10 KB gzip; fingerprint của MVP10 sau này cũng nằm trong ngân sách này. Không có `behaviorDetail` thì không gắn listener nào của phần này |
| Hành vi | Listener `passive`, bộ nhớ O(1) (cộng dồn online, không lưu từng sự kiện); không gửi toạ độ, không gửi phím |
| `bot-server` | Vẫn p95 < 20 ms; luật C5b chỉ tính trên `bx` của beacon, không thêm round-trip |
| Phụ thuộc mới | Không |
| Quyền riêng tư | `bx` chỉ là thống kê tổng hợp, tắt mặc định ở client; khách từ chối consent (`consent()` trả `false`) thì không thu, dù site bật option |

## 7. Kế hoạch triển khai

### Giai đoạn

| Giai đoạn | Nội dung | Vì sao |
|---|---|---|
| **3.0 Thu thêm & đo nền** | Đo nền ma trận stealth; phát hành thu `bx` ở chế độ **shadow** (trọng số 0), bật `behaviorDetail` trên `express-demo` và site của bên vận hành; spike CDP; gửi pháp lý xác nhận việc thu `bx` (thống kê nhịp gõ phím / chuột có thể bị coi là sinh trắc hành vi; không định danh, không gửi phím, không gửi toạ độ; hỏi cả thời hạn giữ 13 tháng trong `features`) | Luật cần ≥ 2 tuần dữ liệu, phải bắt đầu sớm |
| **3.1 Luật mới** | Luật C5b, C5c (nếu spike đạt) | |

### Task

Ước lượng tính bằng ngày công của 1 dev, **ước lượng thô**. "T3.2" trong các tài liệu MVP3 là T3.2a + T3.2b; "kiểm tra khi làm T3.2" của [02](02-behavior-detail.md) thuộc T3.2a.

| # | Task | File | Phụ thuộc | Ước lượng | Xong khi |
|---|---|---|---|---|---|
| T3.1 | Đo nền: chạy ma trận bot bổ sung (§8, gồm cloud browser và AI agent) trên bản có mọi tín hiệu MVP2.1 / MVP3 trọng số 0 (§2), trên `express-demo` public, ghi tỷ lệ theo `type`; đặt mục tiêu bằng số cho DoD, kèm tín hiệu MVP3 kỳ vọng bắt từng kịch bản | §1, §8 | MVP2.1 T21.10 (§2); nguồn lực (bảng dưới) | 2 | Có bảng số liệu nền và mục tiêu trong tài liệu này |
| T3.2a | **Client.** Thu đặc trưng hành vi chi tiết trong `bot-client` (shadow, option `behaviorDetail`): chuột, phím, cuộn, gồm cả trường C5c (`scrEq`, `movZero`, `coalMax`, [02 §1](02-behavior-detail.md#dấu-vết-input-do-cdp-c5c-cần-spike)), số mẫu `kIntN` / `kHoldN`, giá trị khi không đủ mẫu, xử lý đồng hồ thô; unit test đặc trưng; các mục "kiểm tra khi làm T3.2" của 02 trên thiết bị thật | [02 §1](02-behavior-detail.md#1-script-thu-đặc-trưng-beacon-leave), §6 | — | 5 | Unit test đặc trưng của 02 đạt (chuỗi sự kiện giả lập → giá trị kỳ vọng); không có option, hoặc `consent()` trả `false` / ném lỗi, thì không gắn listener, không gửi `bx`; payload không có `NaN` / `null`, không có toạ độ, không có ký tự; kích thước đạt §6; có kết quả kiểm tra `steps` của Puppeteer (số sự kiện, số điểm, `stepCv`), bàn phím ảo, mức làm tròn `event.timeStamp` trên Tor Browser / Firefox `resistFingerprinting`, và `mouse.wheel` có / không nghỉ ([02 §1](02-behavior-detail.md#cuộn)) |
| T3.2b | **Server.** Schema chính khai `bx: {}`; validator riêng cho `bx` ([02 §1](02-behavior-detail.md#1-script-thu-đặc-trưng-beacon-leave), kiểm tra ở server); bỏ `bx` rỗng; luật [02 §2](02-behavior-detail.md#2-tín-hiệu) với ngưỡng xuất phát, viết thành **một hàm thuần export từ `bot-server`** nhận `bx`, họ trình duyệt và bảng ngưỡng (mặc định = ngưỡng đang dùng), để T3.7 chấm thử bằng đúng hàm này với ngưỡng đang cân nhắc thay vì viết lại luật; trong shadow xét `synthetic-input` trên **mọi** họ trình duyệt (bộ lọc theo họ thêm ở T3.4, [02 §2](02-behavior-detail.md#2-tín-hiệu)); id vào `TABLE` với trọng số 0 và họ `mouse` vào `FAMILY` ([06 §1](06-scoring.md#thêm-id-mới-vào-code)), để shadow đo được tỷ lệ dính; `mergeSession` nối `bx` (§5, sửa [packages.md §5](../packages.md), `memoryStore`, store mẫu MongoDB); `toFeatures()` thêm `bx`, `featureVersion` 2 → 3 | [02 §1–2](02-behavior-detail.md#1-script-thu-đặc-trưng-beacon-leave), §5 | — (làm song song T3.2a với `bx` dạng fixture theo bảng của 02 §1; chạy đầu-cuối cần T3.2a) | 4 | Test case schema / store / luật của 02 đạt; hàm luật export được gọi với bảng ngưỡng khác cho kết quả khác; ghép với T3.2a: `sessions.bx` và `features.bx` có giá trị trên `express-demo` |
| T3.5a | Phát hành bản **shadow** `1.0.x` (§2): `bot-server` lên npm **trước** `bot-client` (quy tắc `okVersion` của [MVP2.1 00 §3](../mvp2.1/00-scope.md#3-tín-hiệu-mới)); id MVP3 có trong `TABLE` với trọng số 0; `express-demo` và site của bên vận hành bật `behaviorDetail` và lưu `bx`; README (option `behaviorDetail`), `Session` trong [packages.md](../packages.md) và CHANGELOG (gồm mục đổi hợp đồng `mergeSession` và mục "Thay đổi hành vi" của MVP2.1, §2) | §5, [06](06-scoring.md) | T3.2a, T3.2b; phần nhãn `visitorId` của T3.7; MVP2.1 T21.10; site của bên vận hành đã chốt (§7 "Nguồn lực cần chốt") | 1 | Bản `bot-server` cũ nhận beacon có `bx` không lỗi (trường lạ bị bỏ); `express-demo` và site của bên vận hành ghi `bx`. **Ngày phát hành là ngày bắt đầu đếm 2 tuần shadow** |
| T3.3 | Spike dấu vết input CDP → chọn trường và họ trình duyệt cho `behavior.synthetic-input` (chạy cục bộ với client của T3.2a; dùng thêm dữ liệu shadow từ T3.5a nếu đã có) | [02 §1](02-behavior-detail.md#dấu-vết-input-do-cdp-c5c-cần-spike) | T3.2a | 1,5 | Có bảng kết quả spike trên Puppeteer / `patchright` / `ghost-cursor` và các ca người thật của 02 §1 (DPR lẻ, thiết bị trỏ tuyệt đối, Firefox, Safari), gồm `outerHeight` / `innerHeight` của headless; ghi họ trình duyệt nào được áp luật và trường nào giữ làm luật |
| T3.7 | Công cụ đo cổng bật: số liệu tuần in tỷ lệ dính trên `internal-human` theo số session xét được của từng luật, và chấm thử với trọng số dự kiến ([06 §1](06-scoring.md#cổng-bật-trọng-số), công cụ đo); nhãn `internal-human` ghi thêm `visitorId` vì `features` không có `visitorId` mà điều 2 cần đếm số máy QA: sửa cả `autoLabel` (truyền `visitorId`) lẫn `labelStore.add` (hiện chỉ ghi các trường đã khai, trường khác bị bỏ) trong [labels.js](../../examples/express-demo/labels.js) | [06 §1](06-scoring.md#cổng-bật-trọng-số) | T3.2b | 1,5 | Chạy được trên dữ liệu shadow, in đủ bốn điều của cổng bật cho mỗi tín hiệu MVP3, kể cả số máy QA. Nhãn `internal-human` có `visitorId` **trước T3.5a** (nhãn ghi trước đó không có, không đếm được máy). Xong trước khi hết 2 tuần shadow |
| T3.4 | Chọn lại ngưỡng C5b theo dữ liệu shadow; giới hạn `synthetic-input` theo trường và họ trình duyệt đã qua spike T3.3; câu mô tả vào `reasons.js` ([06 §1](06-scoring.md#thêm-id-mới-vào-code)) | [02 §2](02-behavior-detail.md#2-tín-hiệu) | T3.3, T3.7 + 2 tuần shadow từ T3.5a | 2 | Test case 02 đạt; mọi tín hiệu định bật qua cổng bật ([06 §1](06-scoring.md#cổng-bật-trọng-số)), ghi lại ngưỡng đã chọn |
| T3.5b | Phát hành bản minor kế tiếp (dự kiến `1.1.0`, §2): trọng số thật cho tín hiệu đã qua cổng bật (tín hiệu chưa qua giữ 0); server trước client; README (họ `mouse`, câu mô tả) và CHANGELOG | [06](06-scoring.md) | T3.4 | 1 | `express-demo` chạy bản minor đó, tín hiệu đã bật có trọng số trong `TABLE` |
| T3.6 | Bảng điểm; mở rộng ma trận, chạy ma trận người thật trên thiết bị thật (Unikey / EVKey, OpenKey / GoTiếngViệt và bộ gõ có sẵn trên macOS, auto-type, ca ghép KeePass + Remote Desktop, trợ năng, iPhone / Android, chuột cuộn tự do, Tor Browser) và ma trận bot; DoD | [06](06-scoring.md), §8 | T3.1–T3.5b; mục "Không phải bot" của DoD cần thêm 4 tuần số liệu sau T3.5b (§1) | 5 | DoD đạt |
| | **Tổng** (chưa tính thời gian chờ dữ liệu) | | | **~23** | |

Thứ tự gợi ý: T3.2a và T3.2b song song ngay (2 dev). MVP2.1 T21.10 (1 ngày) làm song song. T3.1 ngay khi có T21.10. T3.5a ngay sau T3.2a + T3.2b (phần nhãn `visitorId` của T3.7 xong trước đó). T3.3 và T3.7 trong lúc chờ shadow. T3.4 khi đủ 2 tuần `bx` tính từ T3.5a, rồi T3.5b, T3.6. Phần ma trận của T3.6 chạy ngay sau T3.5b; mục "Không phải bot" của DoD đóng sau 4 tuần.

**Lịch thực tế:** ~23 ngày công, cộng ≥ 2 tuần shadow `bx` giữa T3.5a và T3.4 (chạy song song với T3.3, T3.7), cộng **4 tuần sau T3.5b** để so tỷ lệ "Không phải bot" (hoặc thước đo thay thế) 4 tuần với 4 tuần (§1). Nếu shadow chưa đủ 600 session `internal-human` từ 10 máy QA thì kéo dài theo cổng bật ([06 §1](06-scoring.md#cổng-bật-trọng-số)). T21.10 chậm thì T3.1 và T3.5a chậm theo. Nếu MVP2.1 được làm tiếp trong lúc MVP3 chạy, cho log-only 2 tuần của T21.9 trùng với shadow của MVP3 (chung `express-demo`, máy QA, số liệu tuần), nhưng bản minor của T21.9 không được phát hành trong khoảng so 8 tuần quanh T3.5b (§1).

### Nguồn lực cần chốt

Cột "Người phụ trách" phải có tên trước khi giao task ở cột "Cần trước".

| Mục | Cần trước | Người phụ trách | Thiếu thì |
|---|---|---|---|
| Domain + máy chủ cho `express-demo` public, người phụ trách deploy ([MVP2.1 T21.10](../mvp2.1/00-scope.md)) | T3.1 | **chưa chốt** | Không chạy được ca cloud browser / AI agent của T3.1 lẫn T3.6, và ma trận người thật trên điện thoại thật |
| Site của bên vận hành bật `behaviorDetail`: tên site, store đang dùng, người nâng package và sửa `mergeSession` của store đó (§5), cách chạy số liệu cổng bật trên site đó (công cụ T3.7 chỉ đọc JSONL của `express-demo`; site dùng DB phải viết lại cùng phép tính bằng aggregate, [weekly-stats.js](../../examples/express-demo/weekly-stats.js)) | T3.5a | **chưa chốt** | Bỏ site này khỏi T3.5a, §1 và DoD: shadow chỉ chạy trên `express-demo`, càng khó đủ mẫu cho điều 1 và điều 2 của cổng bật |
| Người phụ trách pháp lý xác nhận việc thu `bx` | Giai đoạn 3.0 | **chưa chốt** | `behaviorDetail` chỉ bật trên `express-demo` và site của chính bên vận hành; MVP3 vẫn đóng được |
| Tài khoản cloud browser có stealth + proxy dân cư (Browserbase, Steel) và AI agent (Stagehand, Browser Use); dùng lại tài khoản agent của MVP2.1 nếu còn | T3.1 | **chưa chốt** | Bỏ các ca đó khỏi mốc và DoD, ghi rõ lý do |
| iPhone và Android thật cho kiểm tra bàn phím ảo | T3.2a | **chưa chốt** | Giữ điều kiện `mN > 0` của `robotic-typing` |
| Lượng session `internal-human`: cổng bật cần ≥ 600 session **xét được** mỗi luật trong shadow ([06 §1](06-scoring.md#cổng-bật-trọng-số)), ví dụ ≥ 600 session có `kIntN ≥ 9` cho `robotic-typing`, tức ~43 session mỗi ngày trong 2 tuần, đến từ **≥ 10 máy QA khác nhau**, không máy nào quá 20%. Ước tính trước khả năng của QA; nếu thiếu, giao QA chạy kịch bản hằng ngày (gõ form, di chuột, cuộn) trên `express-demo` và site pilot | T3.5a (bắt đầu shadow) | **chưa chốt** | **MVP3 không đạt DoD.** Khi chỉ `express-demo` và site của bên vận hành bật option, gần như chắc chắn không nhóm nào đủ 200 session đối chứng, tức điều 1 của cổng bật thiếu mẫu. Cổng bật cấm bật khi thiếu mẫu cả điều 1 lẫn điều 2 ([06 §1](06-scoring.md#cổng-bật-trọng-số)), nên thiếu `internal-human` thì không tín hiệu C5b / C5c nào được bật, mà DoD (§8) cần ít nhất một tín hiệu được bật. Kéo dài shadow chỉ cứu được khi QA chạy đủ trong thời gian kéo dài |
| Máy Windows có Unikey / EVKey (Telex, VNI); máy Mac có OpenKey / GoTiếngViệt và bộ gõ tiếng Việt có sẵn | T3.4 | **chưa chốt** | Không được bật `robotic-typing` (nhóm này là rủi ro gắn nhầm lớn nhất với người dùng Việt Nam) |
| Máy Remote Desktop / VDI có KeePass (ca ghép, [02 §3](02-behavior-detail.md#3-nhóm-người-dùng-dễ-bị-gắn-nhầm)) | T3.4 | **chưa chốt** | Không được bật `robotic-typing` khi `behavior.click-teleport` còn ở nhóm trực tiếp |
| Thiết bị nhóm hỗ trợ tiếp cận (dùng lại danh sách của MVP2.1, gồm bút Wacom); máy Windows DPR 1,25 / 1,5 cho spike T3.3 | T3.3, T3.4 | **chưa chốt** | Như dự phòng của MVP2.1; `synthetic-input` chỉ dùng `scrEq` (không dùng `movZero`) |
| Chuột có bánh cuộn tự do (Logitech MX MagSpeed hoặc tương đương) | T3.4 | **chưa chốt** | Không được bật `uniform-scroll` |

## 8. Kiểm thử & Definition of Done

- **Unit test:** đặc trưng hành vi (chuỗi sự kiện giả lập → giá trị kỳ vọng); không có `behaviorDetail` thì không gắn listener, không có `bx`.
- **Ma trận người thật (bổ sung):** người gõ tiếng Việt bằng Unikey / EVKey (Telex, VNI), và trên macOS bằng OpenKey / GoTiếngViệt và bộ gõ có sẵn; người dùng trackpad / chuột / bàn phím thuần; chuột có bánh cuộn tự do (MX MagSpeed); password manager auto-type (KeePass) / text expander; ca ghép KeePass auto-type qua Remote Desktop / VDI ([02 §3](02-behavior-detail.md#3-nhóm-người-dùng-dễ-bị-gắn-nhầm)); điều khiển bằng giọng nói / switch access; remote desktop; gõ form trên iPhone / Android; gõ form bằng Tor Browser và Firefox bật `resistFingerprinting` (đồng hồ thô, [02 §3](02-behavior-detail.md#3-nhóm-người-dùng-dễ-bị-gắn-nhầm)). Không được thành `bot`.
- **Ma trận bot (bổ sung):** `patchright`, `rebrowser-patches`, Puppeteer stealth + `ghost-cursor`, Playwright `type` có delay ngẫu nhiên, `zendriver`, `botasaurus`, AI agent (Stagehand, Browser Use) chạy trên cloud browser có stealth + proxy dân cư (Browserbase, Steel). So với số liệu nền T3.1. Ít nhất 3 kịch bản trong đó **không** nằm trong ma trận `synthetic` hằng ngày (nhóm giữ riêng); tỷ lệ phát hiện trên nhóm này báo cáo riêng. Nhóm này được dùng lại khi hiệu chỉnh trọng số ở [MVP10 03 §2](../mvp10/03-weight-calibration.md#2-dữ-liệu-đầu-vào).

**Số liệu nền & mục tiêu** (điền ở T3.1, trước khi bắt đầu T3.4; tỷ lệ = `bot` + `suspicious`, trên `express-demo` chạy bản có mọi tín hiệu MVP2.1 / MVP3 trọng số 0; ghi commit / phiên bản đã đo). Cột "Mục tiêu" ghi kèm tín hiệu MVP3 kỳ vọng bắt kịch bản đó, để DoD biết kịch bản nào "không áp dụng" khi tín hiệu không được bật

| Kịch bản bot | Nền (T3.1, trước MVP3) | Mục tiêu | Kết quả (T3.6) |
|---|---|---|---|
| `patchright` | | | |
| `rebrowser-patches` | | | |
| Puppeteer stealth + `ghost-cursor` | | | |
| Playwright `type` có delay ngẫu nhiên | | | |
| `zendriver` | | | |
| `botasaurus` | | | |
| AI agent (Stagehand, Browser Use) trên cloud browser | | | |
| Nhóm giữ riêng (≥ 3 kịch bản, báo cáo riêng) | | | |

**Definition of Done**

- [ ] Tỷ lệ phát hiện trên ma trận stealth đạt mục tiêu đặt ở T3.1, trên `express-demo`, với các kịch bản có tín hiệu kỳ vọng (ghi ở T3.1) đã được bật. Tín hiệu không được bật (không qua cổng bật, hoặc thiếu thiết bị bắt buộc ở §7 "Nguồn lực cần chốt") thì kịch bản phụ thuộc vào nó ghi "không áp dụng" kèm lý do trong kết quả T3.6, không tính là chưa đạt. Không tín hiệu C5b / C5c nào được bật thì MVP3 **chưa** đạt DoD.
- [ ] `express-demo` cài bản `bot-server` mới, không cấu hình gì thêm: không lỗi; client không có `behaviorDetail` không gửi `bx`.
- [ ] Mỗi tín hiệu được bật có số liệu shadow lưu lại và đã qua cổng bật ([06 §1](06-scoring.md#cổng-bật-trọng-số)).
- [ ] C5c có bảng kết quả spike (T3.3). `behavior.synthetic-input` chỉ bật cho họ trình duyệt đã đạt spike; không họ nào đạt thì chỉ thu dữ liệu, ghi lý do vào kết quả T3.6.
- [ ] `bot-client` đạt ngân sách §6.
- [ ] Tỷ lệ "Không phải bot" của chủ site (site pilot **đã bật `behaviorDetail`**) không tăng so với trước T3.5b (4 tuần trước với 4 tuần sau T3.5b, hoặc khoảng ngắn hơn theo §1), hoặc thước đo thay thế ở §1 (cũng chỉ trên site đã bật option, cùng khoảng so).
- [ ] Ma trận người thật (§8) không có ca nào lên `bot`, kể cả khi chấm với `behavior.click-teleport` = 50 trực tiếp (§2); nhóm hỗ trợ tiếp cận không vượt mức kỳ vọng của ma trận người thật [MVP2.1 00 §6](../mvp2.1/00-scope.md) (tối đa `suspicious`).

## 9. Quyết định đã chốt trong tài liệu này

- (28/11/2026) Làm MVP3 trước, hoãn phần đo / phát hành của MVP2.1 (T21.0, T21.11, T21.9), giữ T21.10. Code MVP2.1 đã merge; phần còn lại chờ nguồn lực ngoài dev (tài khoản agent, thiết bị, site thật). Hệ quả: đánh số lại phiên bản (§2), nền T3.1 là "trước MVP3" thay cho "cuối MVP2.1", chấm thử coi `behavior.click-teleport` là trực tiếp 50.
- C4, A11 và hiệu chỉnh trọng số từ nhãn chuyển sang MVP10: cả ba chờ pháp lý, ≥ 200 site hoặc ≥ 8 tuần nhãn, nên không để MVP3 phải chờ.
- `behaviorDetail` tắt mặc định: `bx` có thống kê nhịp gõ phím, có thể bị coi là sinh trắc hành vi. Bên dùng bật khi pháp lý của mình đồng ý.
- Không thêm tín hiệu cho click không có chuột tiến tới: đã có `behavior.click-teleport` của MVP2.1 ([02 §1](02-behavior-detail.md#chuột-chỉ-pointertype--mouse)).
- `bx` gửi theo vòng đời beacon `leave` của MVP1: tương tác sau khi người dùng quay lại tab không được gửi. Chỉ giảm số session xét được, không gây gắn nhầm ([02 §1](02-behavior-detail.md#1-script-thu-đặc-trưng-beacon-leave)).
- Đoạn chuột cắt tại `pointerdown` / `pointerup`, không cắt theo góc đổi hướng; bot di chuyển liền nhau không click là giới hạn đã biết ([02 §1](02-behavior-detail.md#chuột-chỉ-pointertype--mouse)).
- `bx` có schema chặt ở server (khác `signals`) vì được lưu 13 tháng và dùng để chọn ngưỡng.
- Không làm luật thứ tự header (A4): client giả đã dùng `curl_cffi` / `curl-impersonate` sao chép đúng thứ tự; chỉ giữ `headerSig` làm dữ liệu ([03](03-header-order.md)).

## 10. Rủi ro

| Rủi ro | Giảm thiểu |
|---|---|
| Bot dùng `ghost-cursor` / delay ngẫu nhiên theo từng phím vượt C5b | Giới hạn đã biết. C5c (spike) nhắm vào `ghost-cursor`; phần còn lại là mục tiêu của ML ([MVP11](../mvp11/00-scope.md)) |
| Gắn nhầm người gõ tiếng Việt (Unikey / EVKey), auto-type, nhóm hỗ trợ tiếp cận | Ma trận người thật là cổng bắt buộc; điều kiện dự phòng ở [02 §3](02-behavior-detail.md#3-nhóm-người-dùng-dễ-bị-gắn-nhầm) |
| Pháp lý coi `bx` là sinh trắc hành vi | Tắt mặc định; không gửi phím, không gửi toạ độ; C5b bỏ được mà không ảnh hưởng luật MVP1–2.1 |
| Không đủ 600 session `internal-human` từ 10 máy QA trong 2 tuần; chỉ site của bên vận hành bật option nên không nhóm đối chứng nào đủ 200 session | Chốt người phụ trách QA trước T3.5a (§7 "Nguồn lực cần chốt"). Kéo dài shadow, hoặc bật kèm ghi chú (không được thiếu mẫu cả điều 1 lẫn điều 2) ([06 §1](06-scoring.md#cổng-bật-trọng-số)). Điều 1 gần như luôn thiếu mẫu, nên thiếu `internal-human` là không bật được tín hiệu nào, MVP3 không đạt DoD |
| Bot stealth chặn beacon và gỡ `bx` (một dòng `page.route`) là né cả C5b lẫn C5c | Giới hạn đã biết ([02 §1](02-behavior-detail.md#1-script-thu-đặc-trưng-beacon-leave)): server không biết site có bật option. Theo dõi tỷ lệ session có tương tác mà thiếu `bx` trên site đã bật; cao thì thêm option server theo site |
| MVP2.1 bật trọng số sau MVP3: `behavior.click-teleport` (hoặc `client.touch-mismatch`, `client.state-changed`) cộng với tín hiệu MVP3 đã bật đẩy người thật lên `bot` | Chấm thử của MVP3 dùng trọng số dự kiến của ba tín hiệu MVP2.1 (50, trực tiếp) ([06 §1](06-scoring.md#cổng-bật-trọng-số), điều 4); T21.9 chấm chung với mọi tín hiệu MVP3 đã bật ([MVP2.1 00 §5](../mvp2.1/00-scope.md#5-task)) |

## 11. Còn để ngỏ

- Ngưỡng `bot` riêng theo site / ngành hàng (site bán hàng số lượng giới hạn chịu được độ nhạy cao hơn) — package đã có `thresholds`, cần số liệu.
