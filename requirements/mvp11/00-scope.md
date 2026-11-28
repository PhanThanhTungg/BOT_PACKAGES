# MVP11 — Phạm vi, kiến trúc & kế hoạch triển khai

> Tài liệu mô tả cách triển khai, chưa có code. Gồm các phần cần ML (trước đây xếp ngay sau MVP3, lùi ra sau [MVP10](../mvp10/00-scope.md) khi các phần cần pháp lý / nhãn của MVP3 chuyển sang đó). Chi tiết ở [01-ml-model.md](01-ml-model.md). Nền tảng: [../overview.md](../overview.md), [../packages.md](../packages.md), [../mvp2/](../mvp2/00-scope.md), [../mvp3/](../mvp3/00-scope.md), [../mvp10/](../mvp10/00-scope.md). Quyết định của MVP1–3, MVP10 giữ nguyên trừ khi ghi rõ là đổi.

## 1. Mục tiêu

MVP3, MVP10 bắt bot stealth bằng luật (hành vi chi tiết, xuyên site, WebRTC) và MVP10 đã hiệu chỉnh trọng số luật từ nhãn. MVP11 nhắm vào phần **luật vẫn bỏ sót**: bot stealth không có tín hiệu nào vượt ngưỡng. Cách làm là **mô hình học từ dữ liệu có nhãn** (GBDT) và **phát hiện bất thường không cần nhãn** (chỉ báo cáo nội bộ, để tìm luật mới).

MVP11 coi là thành công khi:

- ≥ 30% session `synthetic` stealth mà luật bỏ sót đạt `ml.high`, trên `express-demo` ([01 §5](01-ml-model.md#5-bật-dần--tiêu-chí-go-live)).
- Tỷ lệ "Không phải bot" do chủ site đánh dấu trên các site pilot **không tăng** so với cuối MVP10.
- `ml.*` chạy shadow trước rồi mới bật, có số liệu chứng minh.

## 2. Điều kiện bắt đầu

| Phần | Điều kiện |
|---|---|
| Tất cả | MVP3 đạt DoD; hiệu chỉnh trọng số luật của MVP10 đã chạy ([MVP10 03](../mvp10/03-weight-calibration.md)). C4 / A11 của MVP10 không cần xong |
| Isolation Forest ([01 §0b](01-ml-model.md#0b-phát-hiện-bất-thường-không-cần-nhãn)) | ≥ 4 tuần `features` có `bx` ([MVP3 02](../mvp3/02-behavior-detail.md)) |
| D2 ([01](01-ml-model.md)) | Sau hiệu chỉnh trọng số vẫn còn nhiều bot `synthetic` stealth bị luật bỏ sót; ≥ 2.000 session nhãn `bot` từ nguồn **không phải luật** (`synthetic`, `merchant`); ≥ 2.000 nhãn `human` mạnh (`internal-human`, `merchant`); ≥ 50.000 nhãn `human` yếu |

Không đạt điều kiện D2 → chỉ làm Isolation Forest, D2 chờ.

## 3. Phạm vi

| Trong MVP11 | Kỹ thuật | Package | File |
|---|---|---|---|
| Phát hiện bất thường không cần nhãn (chỉ báo cáo nội bộ) | D2 | nội bộ | [01 §0b](01-ml-model.md#0b-phát-hiện-bất-thường-không-cần-nhãn) |
| Mô hình ML | D2 | server (chạy + mô hình mặc định); train nội bộ | [01](01-ml-model.md) |
| Tín hiệu `ml.high`, `ml.very-high` | D2 | server | [01 §7](01-ml-model.md#7-tín-hiệu) |

**Ngoài phạm vi:** mô hình deep learning / chạy trên GPU; phát hành pipeline train cho bên dùng; bên dùng ngoài đóng góp nhãn để train mô hình chung.

## 4. Kiến trúc (thay đổi so với MVP10 được đánh dấu ★)

```
bot-server
 ├─ RAM: mô hình GBDT★ (mặc định kèm package)
 └─ chấm điểm (+ ml.*★) ──► store của bên dùng

Nội bộ★: export dataset (JS, dùng toVector của bot-server) → train LightGBM (Python) → model JSON
         → kèm vào bản phát hành bot-server kế tiếp
Nội bộ★: Isolation Forest (Python) → báo cáo cụm session bất thường hằng tuần
```

## 5. Dữ liệu (thêm / đổi)

| Nơi lưu | Thay đổi | Giữ trong |
|---|---|---|
| `Session` (package) / `sessions` (bên dùng) | + `ml: { p, modelVersion }` | 30 ngày |
| `packages/bot-server/models/<version>.json` ★ | Mô hình mặc định + model card, lưu trong repo | Theo git |

## 6. Yêu cầu phi chức năng (bổ sung)

| Yêu cầu | Chi tiết |
|---|---|
| `bot-server` | Vẫn p95 < 20 ms: GBDT ~200 cây chạy cỡ micro-giây |
| Phụ thuộc mới | `bot-server`: không thêm (GBDT tự viết ~100 dòng). Nội bộ: Python + `lightgbm`, `pandas`, `scikit-learn` |
| Kích thước package | Mô hình mặc định làm `bot-server` nặng thêm; giữ tổng ≤ vài MB, chỉ kèm 2 bản mô hình gần nhất |

## 7. Quyết định đã chốt trong tài liệu này

- ML là **một tín hiệu** trong bảng điểm, không thay thế luật.
- Mô hình train offline bằng Python, chạy bằng JS thuần trong `bot-server`; trích đặc trưng dùng **cùng một hàm JS** cho cả train lẫn chạy. Pipeline train không phát hành; package chỉ kèm mô hình đã train.
- `ml.*` là tín hiệu dẫn xuất ([MVP10 04 §2](../mvp10/04-scoring.md#2-tín-hiệu-gốc-và-tín-hiệu-dẫn-xuất)).
- Isolation Forest không chạy trong `bot-server`, không thành tín hiệu.

## 8. Kế hoạch triển khai

Ước lượng tính bằng ngày công của 1 dev, **ước lượng thô**.

| # | Task | File | Phụ thuộc | Ước lượng | Xong khi |
|---|---|---|---|---|---|
| T11.1 | `toVector` trong `bot-server` + `scripts/export-dataset.js` (nội bộ) | [01 §1–2](01-ml-model.md#1-dữ-liệu) | MVP3 xong | 3 | CSV tái lập được từ `features` + `labels` |
| T11.2 | Isolation Forest nội bộ + báo cáo ứng viên hằng tuần | [01 §0b](01-ml-model.md#0b-phát-hiện-bất-thường-không-cần-nhãn) | T11.1, ≥ 4 tuần `features` | 2 | Báo cáo có danh sách cụm session bất thường mà luật cho `human` |
| T11.3 | Pipeline train (Python), model card, chọn ngưỡng | [01 §3](01-ml-model.md#3-mô-hình--train) | T11.1, đủ nhãn D2 | 4 | Model đạt tiêu chí offline |
| T11.4 | `gbdt.js` trong `bot-server` + option `mlModel` / `mlModelVersion` + test khớp với Python + chạy shadow | [01 §4](01-ml-model.md#4-chạy-trong-bot-server) | T11.3 | 3 | Sai lệch < 1e-6 trên 1.000 dòng fixture; `sessions.ml` có giá trị |
| T11.5 | Đánh giá shadow 4 tuần → bật `ml.*` | [01 §5](01-ml-model.md#5-bật-dần--tiêu-chí-go-live) | T11.4 | 2 | Đạt tiêu chí go-live |
| | **Tổng** (chưa tính thời gian chờ dữ liệu) | | | **~14** | |

## 9. Kiểm thử & Definition of Done

- **Unit test:** GBDT khớp Python; `toVector` thiếu trường; mô hình lệch `FEATURE_VERSION`; test case [01](01-ml-model.md#test-case).
- **Ma trận:** dùng lại ma trận người thật và ma trận bot của [MVP3 §8](../mvp3/00-scope.md#8-kiểm-thử--definition-of-done) và [MVP10 §8](../mvp10/00-scope.md#8-kiểm-thử--definition-of-done); so với số liệu cuối MVP10.

**Definition of Done**

- [ ] Đạt tiêu chí go-live [01 §5](01-ml-model.md#5-bật-dần--tiêu-chí-go-live) trên `express-demo`.
- [ ] `express-demo` cài bản `bot-server` mới, không cấu hình gì thêm: chạy được với mô hình mặc định, không lỗi.
- [ ] Có số liệu shadow 4 tuần được lưu lại trước khi bật `ml.*`.
- [ ] Tỷ lệ "Không phải bot" của chủ site (site pilot) không tăng so với cuối MVP10 (so 4 tuần với 4 tuần).

## 10. Rủi ro

| Rủi ro | Giảm thiểu |
|---|---|
| Không bao giờ đủ nhãn D2 | Isolation Forest vẫn cho giá trị (tìm luật mới); D2 chờ, không chặn phần khác |
| Kẻ xấu đầu độc nhãn | Nhãn `merchant` mỗi site có trần 5% ([01 §1](01-ml-model.md#1-dữ-liệu)) |
| Mô hình học môi trường chạy của nhãn (ASN máy test, IP văn phòng) thay vì học bot | Không đưa đặc trưng mạng vào mô hình; ma trận bot chạy qua nhiều mạng; model card kiểm tra rò nhãn ([01 §1](01-ml-model.md#1-dữ-liệu)) |
| Mô hình trôi theo thời gian | Theo dõi phân bố `p` hằng tuần, train lại hằng tháng, rollback bằng `mlModelVersion` |
| Mô hình train từ traffic site pilot không hợp site khác (ngành, nhóm người dùng khác) | Bên dùng chạy shadow trên site của mình trước khi bật; `ml.*` chỉ là một tín hiệu; bên dùng tắt bằng `weights` |

## 11. Còn để ngỏ

- Chạy ML ở mức page view (bắt sớm hơn) thay vì chỉ mức session.
- Bên dùng ngoài đóng góp dữ liệu nhãn để train mô hình chung.
