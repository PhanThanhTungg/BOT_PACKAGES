# 04 — Hiệu chỉnh trọng số luật từ nhãn (D1)

> Thống kê đơn giản, không cần ML, nhưng cần ≥ 8 tuần nhãn ([§1](#1-điều-kiện-chạy)) nên chuyển từ MVP3 sang MVP10. Mô hình ML (D2) và phát hiện bất thường không nhãn ở [MVP11](../mvp11/01-ml-model.md).

Khi đủ nhãn (§1), đo từng tín hiệu của luật trên dữ liệu có nhãn: tỷ lệ dính trên nhãn `human` mạnh (`internal-human`, `merchant` human) và trên nhãn `bot` không phải từ luật (`synthetic`, `merchant` bot). Tín hiệu dính nhiều trên người thật → hạ trọng số / sửa luật; tín hiệu gần như chỉ có ở bot → nâng.

## 1. Điều kiện chạy

- ≥ 8 tuần `features` + `labels` ([MVP2 06](../mvp2/06-labels-and-data.md)).
- ≥ 1.000 session nhãn `human` mạnh và ≥ 300 session nhãn `bot` không từ luật, **sau** khi áp trần nhãn `merchant` (§2).
- Lý do của 1.000: tín hiệu không dính ca nào trên 1.000 người thật thì cận trên 95% của tỷ lệ dính là ~0,3% (quy tắc "3 / n"), dưới mức 0,5% dùng ở mọi file khác. Ít hơn thì không phân biệt được 0% với 0,5%.

## 2. Dữ liệu đầu vào

- Đọc `features.signals` + `labels`. Nhân `1 / sampleRate` để bù việc lấy mẫu session `human` ở MVP2 — **chỉ khi tính tỷ lệ** `h` / `b`. Mọi ngưỡng đếm (≥ 1.000, ≥ 300 ở §1; 5 session ở §3; trần 200 ở dưới) dùng số session **thô**: nhân trọng số không thêm thông tin, 100 session lấy mẫu 0,1 vẫn chỉ là 100 quan sát.
- **Nhóm giữ riêng:** nhãn `synthetic` của các kịch bản bot chỉ có trong ma trận DoD ([MVP3 00 §8](../mvp3/00-scope.md#8-kiểm-thử--definition-of-done)) không dùng để hiệu chỉnh. Ma trận DoD phải có ≥ 3 kịch bản như vậy (ví dụ cloud browser, AI agent) và báo cáo tỷ lệ phát hiện riêng trên nhóm này, để thấy bảng trọng số mới có chỉ khớp với ma trận hằng ngày hay không.
- **Trần nhãn `merchant`:** mỗi site đóng góp tối đa **200** session nhãn `merchant` (bot và human tính riêng, mỗi loại 200). Site có nhiều hơn thì lấy 200 session có `sha256(sessionId)` nhỏ nhất, để mỗi lần chạy ra cùng một tập. Dùng trần tuyệt đối thay cho phần trăm: với ít site pilot, trần phần trăm không xác định được (3 site × 5% không đủ 100%) và bỏ gần hết nhãn.
- Không dùng nhãn `honeypot` làm nhãn `bot` khi đo tín hiệu `honeypot.*` (nhãn sinh ra từ chính luật đó).
- Không đo tín hiệu dẫn xuất (`xshop.fingerprint-bot`, `xshop.ip-bot`) bằng nhãn sinh ra từ chính kết luận của hệ thống ([04 §2](04-scoring.md#2-tín-hiệu-gốc-và-tín-hiệu-dẫn-xuất)).

## 3. Quy tắc đề xuất

Với mỗi tín hiệu: `h` = tỷ lệ dính trên `human` mạnh, `b` = tỷ lệ dính trên `bot` không từ luật. Xét theo thứ tự, dừng ở dòng đầu tiên khớp:

| # | Điều kiện | Đề xuất |
|---|---|---|
| 1 | Tổng số session dính của hai tập cộng lại < 5 | Giữ nguyên, ghi "chưa đủ dữ liệu" |
| 2 | `h > 1%` **và** dính ≥ 5 session `human` | Ghi "**sửa luật**", đề xuất hạ 10 |
| 3 | `h > 0,5%` (gồm cả `h > 1%` nhưng dính < 5 session `human` thô, xảy ra khi nhân `1 / sampleRate`) | Hạ 10 |
| 4 | `b < 1%` | Ghi "không bắt được gì trên nhãn hiện có, xem lại" (không đề xuất bỏ: tín hiệu hẹp như `form.honeypot`, `ua.fake-good-bot` có thể không được ma trận chạm tới) |
| 5 | `h ≤ 0,5%` **và** `b ≥ 20%` | Nâng 10, tối đa 60 |
| 6 | Còn lại | Giữ nguyên |

- Script **chỉ đề xuất**. Người duyệt chốt từng dòng trước khi sửa `TABLE`.
- Không tự đổi nhóm (trực tiếp / môi trường) hay họ: đổi nhóm là sửa luật, quyết định tay.
- Không tự đưa tín hiệu nào lên ≥ 70 (một mình thành `bot`): việc này luôn quyết định tay.
- Script đề xuất mỗi tín hiệu đổi tối đa ±10 mỗi lần chạy, để thay đổi đi qua shadow từng bước. Ngoại lệ duy nhất: với dòng "sửa luật", người duyệt có thể hạ sâu hơn bằng tay (tối thiểu 30) trong lúc chờ sửa luật; ghi lý do vào file kết quả.
- Báo cáo chỉ gồm tín hiệu có trong `features.signals`. Tín hiệu chỉ nằm trong `req.bot` (`api.*`, `auth.*` trừ `auth.multi-key-session`, `challenge.*`, `html.*`) không có dữ liệu ở đây, bỏ qua.

## 4. Script & đầu ra

- `scripts/calibrate-weights.js` (nội bộ, không phát hành), đọc bản export `features` + `labels` của `express-demo` và các site pilot.
- Xuất Markdown `calibration-<yyyymmdd>.md`, một dòng mỗi tín hiệu, sắp theo id: id, nhóm, họ, số session dính / tổng trên `human` mạnh, `h`, số session dính / tổng trên `bot`, `b`, trọng số hiện tại, trọng số đề xuất, dòng quy tắc (§3).
- Ghi kèm phần đầu: số nhãn theo nguồn trước và sau trần, khoảng thời gian dữ liệu, `featureVersion`.

## 5. Phát hành

Trước khi phát hành, **chấm lại offline** thay cho chạy song song trong package: `score()` của `bot-server` là hàm thuần và `features.signals` ghi mọi tín hiệu kể cả khi trọng số 0, nên script gọi `score({ signals }, { weights })` trên 2 tuần dữ liệu gần nhất với bảng cũ và bảng mới, rồi so:

- tỷ lệ `bot` và `suspicious` trên `human` mạnh (trọng số `1 / sampleRate`): không được tăng;
- tỷ lệ `bot` + `suspicious` trên `bot` không từ luật, tách riêng nhóm giữ riêng (§2).

Ghi hai bảng so sánh vào cuối `calibration-<yyyymmdd>.md`. Đạt thì phát hành bảng mới trong bản minor kế tiếp của `bot-server`. Package không cần chế độ chấm hai bảng.

Việc này rẻ, giải thích được, và thường lấy được phần lớn lợi ích. Kết quả (còn bao nhiêu bot `synthetic` stealth bị luật bỏ sót) là đầu vào để quyết định có làm [MVP11](../mvp11/00-scope.md) hay không.

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Script chạy hai lần trên cùng dữ liệu | File đầu ra giống hệt nhau |
| Một site có 1.000 nhãn `merchant` bot | Chỉ dùng 200, cùng một tập ở mọi lần chạy |
| Tín hiệu `honeypot.*` | Tỷ lệ dính trên `bot` không tính nhãn `honeypot` |
| Tín hiệu dính 12 / 1.000 `human` mạnh, trọng số 60 | Dòng 2: "sửa luật", đề xuất 50 |
| Tín hiệu dính 0 / 1.000 `human`, 40% `bot`, trọng số 50 | Đề xuất 60 |
| Tín hiệu dính 0 / 1.000 `human`, 40% `bot`, trọng số 60 | Giữ 60 (trần 60) |
| Tín hiệu dính 3 session tổng | Dòng 1: "chưa đủ dữ liệu" |
| `human` mạnh: 997 session `sampleRate = 1` không dính + 3 session `sampleRate = 0.1` dính (`h` = 30 / 1.027 ≈ 2,9%, chỉ 3 session thô); dính 10 session `bot` | Không khớp dòng 2 (< 5 session thô) → dòng 3: hạ 10, không rơi xuống "giữ nguyên" |
| Session `human` có `sampleRate = 0.1` | Tính trọng số 10 trong tỷ lệ; tính 1 khi đếm ngưỡng |
| 900 session `human` mạnh thô, `sampleRate = 0.1` (trọng số 9.000) | Script dừng: chưa đủ 1.000 (thiếu 100) |
| Chưa đủ 1.000 `human` mạnh sau trần | Script dừng, báo thiếu bao nhiêu |
| Nhãn `synthetic` của kịch bản thuộc nhóm giữ riêng | Không vào `b`; chỉ có trong bảng so sánh §5 |
| Chấm lại offline với bảng mới | Có bảng so sánh cũ / mới; tỷ lệ trên `human` mạnh không tăng thì mới phát hành |
