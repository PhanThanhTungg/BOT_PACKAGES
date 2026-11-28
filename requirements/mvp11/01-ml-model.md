# 01 — Mô hình ML (D2)

## Mục đích

Luật bắt từng dấu hiệu rõ ràng. Mô hình bắt **tổ hợp nhiều dấu hiệu yếu** mà luật bỏ sót (bot stealth: không có tín hiệu nào vượt ngưỡng, nhưng mọi giá trị đều "hơi lạ"). Mô hình là **một tín hiệu** trong bảng điểm, không thay thế luật ([00 §7](00-scope.md#7-quyết-định-đã-chốt-trong-tài-liệu-này)).

**Phân chia:**

| Phần | Nằm ở |
|---|---|
| `toVector`, `FEATURE_NAMES`, `FEATURE_VERSION`, `predict` (§2, §4) | `bot-server` |
| Mô hình mặc định | Kèm trong `bot-server`, train từ dữ liệu `express-demo` và site pilot. Bên dùng ghi đè bằng option `mlModel` (object JSON của §3) |
| Export dataset, train Python, model card (§1, §3) | Nội bộ, chạy trên dữ liệu `features` + `labels` của `express-demo` và site pilot; không phát hành trong package |

## 0. Trước khi làm: hiệu chỉnh trọng số luật

Việc đầu tiên khi đủ nhãn **không** phải là train mô hình mà là hiệu chỉnh trọng số luật — đã làm ở [MVP10 03](../mvp10/03-weight-calibration.md). Mô hình GBDT (§1–6) chỉ làm khi sau bước đó vẫn còn nhiều bot `synthetic` stealth bị luật bỏ sót.

## 0b. Phát hiện bất thường không cần nhãn

Điều kiện bắt đầu D2 (≥ 2.000 nhãn `bot` không từ luật, [00 §2](00-scope.md#2-điều-kiện-bắt-đầu)) có thể mất nhiều tháng. Trong lúc chờ:

- Script nội bộ train Isolation Forest (scikit-learn, BSD-3) trên `features` của session `human` có tương tác thật — không cần nhãn. Dùng cùng `toVector` (§2) và cùng quy tắc loại đặc trưng mạng (§1).
- Mỗi tuần xuất các cụm session có điểm bất thường cao mà luật cho `human` / `suspicious`. Người review xem từng cụm: đúng là bot thì viết luật mới, hoặc dựng lại cấu hình bot đó trong ma trận `synthetic` để có nhãn.
- **Không** chạy trong `bot-server`, không thành tín hiệu: điểm bất thường cao ở người dùng hiếm (trình duyệt lạ, công cụ trợ năng) là chuyện bình thường.

## 1. Dữ liệu

### Nguồn

`features` ([MVP2 06 §3](../mvp2/06-labels-and-data.md#3-nhật-ký-đặc-trưng-features)) nối với `labels` ([MVP2 06 §1](../mvp2/06-labels-and-data.md#1-nguồn-nhãn)) theo `sessionId`. Session có nhiều nhãn thì dùng nhãn mới nhất của nguồn tin cậy nhất.

| Lớp | Nguồn | Trọng số mẫu |
|---|---|---|
| Bot (1) | `synthetic`, `merchant` (bot), `honeypot` | 1,0 |
| Người (0) | `internal-human`, `merchant` (human) | 1,0 |
| Người (0), yếu | `completed-order` | 0,3 |
| Không dùng | `fraud`, session không nhãn | — |

- Nhân thêm `1 / sampleRate` để bù cho việc lấy mẫu session `human` ở MVP2.
- **Chống đầu độc nhãn `merchant`:** mỗi site đóng góp tối đa 5% số nhãn `merchant` của tập train.

### Đầu vào: giá trị thô, không phải tín hiệu

Đầu vào là các **giá trị thô** (giá trị client, bộ đếm hành vi, `bx` của [MVP3 02](../mvp3/02-behavior-detail.md), bitmap header, chênh lệch timezone, họ trình duyệt / hệ điều hành / mobile), **không** phải id tín hiệu của luật.

- Lý do: nhãn `honeypot` sinh ra từ luật. Nếu cho `honeypot.link` vào làm đầu vào thì mô hình chỉ học lại luật (rò rỉ nhãn).
- Không dùng `xshop.*` và `ml.*` làm đầu vào (tín hiệu dẫn xuất, [MVP10 04 §2](../mvp10/04-scoring.md#2-tín-hiệu-gốc-và-tín-hiệu-dẫn-xuất)).
- **Không dùng đặc trưng mạng** (`asn`, `asnKind`, `country`, chênh lệch timezone theo quốc gia): nhãn `synthetic` / `internal-human` dễ gắn chặt với mạng của máy chạy ([MVP2 06 §1](../mvp2/06-labels-and-data.md#1-nguồn-nhãn)), đưa vào thì mô hình học "ASN máy test = bot". Mạng đã có luật `ip.*` lo.
- **Kiểm tra rò nhãn** trong model card: 10 đặc trưng quan trọng nhất không được là đặc trưng gắn với môi trường chạy ma trận (kích thước cửa sổ, `scriptVersion`, thời điểm trong ngày); có thì xem lại dữ liệu trước khi phát hành.

## 2. Trích đặc trưng: một hàm dùng cho cả train lẫn chạy

- `bot-server` (`src/ml/features.js`): `toVector(doc) → number[]` (thứ tự cột cố định), kèm `FEATURE_NAMES` và `FEATURE_VERSION`. Đầu vào là bản ghi session / `features`.
- `scripts/export-dataset.js` (nội bộ): đọc `features` + `labels`, gọi **đúng** `toVector` import từ `bot-server`, xuất CSV (`label`, `weight`, `siteId`, `createdAt`, các cột đặc trưng).
- Python **không** tự trích đặc trưng, chỉ đọc CSV. Nhờ vậy train và chạy luôn khớp nhau.
- Thiếu giá trị → `NaN` (LightGBM xử lý được giá trị thiếu).

## 3. Mô hình & train

Thư mục `ml/` (Python, chạy offline, không deploy).

- LightGBM nhị phân: ≤ 200 cây, `max_depth ≤ 6`, ≤ 100 đặc trưng.
- **Chia tập theo site và theo thời gian:** tuần mới nhất làm test; giữ hẳn 10% số site cho test. Một đợt bot thường dính tới một site / một khoảng thời gian, chia ngẫu nhiên sẽ cho điểm ảo. Nhãn `synthetic` chỉ có ở vài site dev nên chỉ chia theo thời gian.
- Xuất `booster.dump_model()` → `packages/bot-server/models/<version>.json`, kèm **model card** `<version>.md` cùng thư mục (không đưa model card vào bản publish): khoảng ngày của dữ liệu, số mẫu theo nguồn, `FEATURE_VERSION`, các chỉ số, ngưỡng đã chọn.

### Chỉ số và chọn ngưỡng

| Chỉ số | Đo trên |
|---|---|
| FPR (tỷ lệ gắn nhầm) | Chủ yếu nhãn `merchant` (human) và `completed-order` (người dùng thật, đa dạng), **tách theo** họ trình duyệt, iOS, in-app browser. `internal-human` (ít máy, ít mạng) chỉ để kiểm tra sơ bộ, không đại diện |
| Recall | Tập test `bot`, tách riêng nhóm **luật bỏ sót** (session `synthetic` mà luật chỉ cho `human` / `suspicious`) |

- `T1` = ngưỡng cho FPR ≤ 0,5% → `ml.high`.
- `T2` = ngưỡng cho FPR ≤ 0,05% → `ml.very-high`.
- Không nhóm nào (Safari iOS, in-app…) có FPR lớn hơn 2 lần FPR chung; có thì không phát hành, xem lại dữ liệu.

## 4. Chạy trong `bot-server`

- `src/ml/gbdt.js`: `predict(model, vector) → p ∈ [0, 1]`. Duyệt cây theo định dạng `dump_model` của LightGBM (cả nhánh mặc định cho giá trị thiếu), cộng điểm lá, qua sigmoid. Không dùng thư viện native.
- Test khớp: 1.000 dòng fixture xuất từ Python kèm `p` do LightGBM tính, chênh lệch < 1e-6.
- Chạy sau mỗi lần cập nhật session (bước 2 của [MVP2 07 §2](../mvp2/07-infra-scale.md#2-ghi-session-nguyên-tử)). Lưu `session.ml = { p, modelVersion }`.
- Package kèm bản mặc định và **một bản trước đó**; option `mlModelVersion` chọn bản, `mlModel` truyền bản riêng. Rollback = đổi option, không cần nâng package. Không có mô hình hợp lệ → không có `ml.*`.
- `FEATURE_VERSION` của mô hình khác `FEATURE_VERSION` của code → không chạy mô hình, log lỗi (fail open).

## 5. Bật dần & tiêu chí go-live

1. **Shadow 4 tuần:** tính và lưu `p`, trọng số `ml.*` = 0.
2. So sánh trong shadow:
   - FPR thực tế trên đơn có nhãn `merchant` `human`: `ml.very-high` ≤ 0,1%.
   - Lợi ích: ≥ 30% session `synthetic` stealth mà luật bỏ sót đạt `ml.high`.
   - FPR theo từng nhóm trình duyệt đạt điều kiện §3.
3. Đạt → bật `ml.high` (40). Sau 4 tuần không tăng tỷ lệ "Không phải bot" → bật `ml.very-high` (70).
4. Không đạt → ghi kết quả vào model card, train lại khi có thêm nhãn.

## 6. Vòng đời

- Train lại hằng tháng bằng cùng pipeline; mỗi lần phát hành vẫn qua 1 tuần shadow (chạy song song bản cũ, so sánh `p`).
- Theo dõi hằng tuần (thêm vào script số liệu hằng tuần, [MVP2 06 §4](../mvp2/06-labels-and-data.md#4-số-liệu-nội-bộ)): phân bố `p` theo nhóm trình duyệt; tỷ lệ `ml.high` trên `human` có tương tác thật. Tỷ lệ tăng gấp đôi so với tuần phát hành → rollback và điều tra.

## 7. Tín hiệu

Bổ sung bảng điểm [MVP1 06](../mvp1/06-scoring.md), [MVP2 08](../mvp2/08-scoring.md), [MVP3 06](../mvp3/06-scoring.md), [MVP10 04](../mvp10/04-scoring.md). `ml.*` là tín hiệu **dẫn xuất**, theo đúng quy tắc của [MVP10 04 §2](../mvp10/04-scoring.md#2-tín-hiệu-gốc-và-tín-hiệu-dẫn-xuất): không tính vào điểm gốc, không ghi vào bộ đếm xuyên site, không tạo nhãn.

| id | Trọng số | Loại | Nhóm | Câu mô tả cho chủ website |
|---|---|---|---|---|
| `ml.high` | 40 | dẫn xuất | trực tiếp | Mô hình đánh giá tổng thể hành vi bất thường |
| `ml.very-high` | 70 (thay cho `ml.high`) | dẫn xuất | trực tiếp | Như trên |

Câu mô tả chung chung, không giải thích từng đặc trưng.

| Client | Tín hiệu | Điểm gốc | Điểm | `type` |
|---|---|---|---|---|
| `patchright` trên proxy dân cư, chỉ xem trang, mô hình cho `p` ≥ `T1` | `ml.high` | 0 | 40 | `suspicious` |
| Bot stealth, mô hình cho `p` ≥ `T2` | `ml.very-high` | 0 | 70 | `bot` (không ghi vào bộ đếm xuyên site) |

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| `export-dataset` chạy hai lần trên cùng dữ liệu | CSV giống hệt nhau |
| `toVector` trên bản ghi thiếu trường | `NaN` ở cột đó, không lỗi |
| `gbdt.js` so với LightGBM Python (1.000 dòng) | Chênh lệch < 1e-6 |
| Mô hình có `FEATURE_VERSION` lệch code | Không chạy, log lỗi, session vẫn được chấm theo luật |
| Đổi `mlModelVersion` về bản cũ | Có hiệu lực không cần nâng package |
| `bot-server` không có mô hình hợp lệ | Không `ml.*`, không lỗi |
| Dataset: một site chiếm 30% nhãn `merchant` | Bị cắt còn 5% |
| Đầu vào mô hình | Không chứa id tín hiệu `honeypot.*`, `xshop.*`, `ml.*` |
| `bot-server` chạy mô hình | p95 vẫn < 20 ms |
| Session chỉ có `xshop.*` + `ml.*` (không tín hiệu gốc) đạt ≥ 70 | **Không** ghi bộ đếm xuyên site |
