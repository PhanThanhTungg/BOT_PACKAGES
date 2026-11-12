# MVP3 — Phạm vi, kiến trúc & kế hoạch triển khai

> Tài liệu mô tả cách triển khai, chưa có code. Các file 01–06 đi vào chi tiết; phần riêng Shopify (05 cũ) đã chuyển sang [../shopify/mvp3-checkout-function.md](../shopify/mvp3-checkout-function.md). Nền tảng: [../overview.md](../overview.md), [../packages.md](../packages.md), [../mvp1/](../mvp1/00-scope.md), [../mvp2/](../mvp2/00-scope.md). Quyết định của MVP1–2 giữ nguyên trừ khi ghi rõ là đổi.

## 1. Mục tiêu

MVP1–2 bắt tốt bot "lộ dấu vết". MVP3 nhắm vào **bot tinh vi**: bản stealth / `patchright` / `rebrowser-patches`, bot chạy qua proxy dân cư. Cách làm là dùng ba thứ mà luật đơn giản không có: **hành vi chi tiết**, **mô hình học từ dữ liệu có nhãn** và — với bên vận hành nhiều site (app Shopify) — **dữ liệu xuyên site**. Ngoài ra app Shopify có thêm tuỳ chọn **chặn ở checkout**; site tự host đã chặn được từ MVP2 bằng `bot.middleware()`.

MVP3 coi là thành công khi:

- Trên ma trận bot stealth (`patchright`, `rebrowser-patches`, Puppeteer stealth + `ghost-cursor`), tỷ lệ `bot` + `suspicious` tăng rõ rệt so với cuối MVP2, trên cả dev store lẫn `express-demo`. Đặt mục tiêu bằng số sau khi đo nền ở T3.1.
- (Shopify) Tỷ lệ "Không phải bot" do chủ shop đánh dấu ([MVP2 06 §2](../mvp2/06-labels-and-data.md#2-phản-hồi-của-merchant)) **không tăng** so với cuối MVP2.
- Mọi phần mới chạy shadow / log-only trước rồi mới bật, có số liệu chứng minh.
- Phần mới mặc định an toàn cho site tự host: `crossSite`, `headerOrder` tắt mặc định; mô hình mặc định kèm trong package.
- (Shopify) E4 được **đánh giá** xong, có kết luận go / no-go. Nếu go thì chủ shop bật được chế độ chặn.

## 2. Điều kiện bắt đầu

Từng phần có điều kiện riêng. Phần nào chưa đủ điều kiện thì làm phần khác trước.

| Phần | Điều kiện |
|---|---|
| Tất cả | MVP2 đạt DoD; `features` + `labels` (của app Shopify) đã ghi ≥ 8 tuần |
| C4 xuyên site ([01](01-cross-shop.md)) | Pháp lý duyệt việc xử lý dữ liệu xuyên site (DPA, privacy policy, consent); app Shopify có ≥ 200 shop đang hoạt động (lợi thế xuyên site chỉ có ý nghĩa khi có nhiều site) |
| C5b ([02](02-behavior-detail.md)) | Không cần dữ liệu để bắt đầu; ngưỡng hiệu chỉnh bằng nhãn `synthetic` + `internal-human` |
| A4 ([03](03-header-order.md)) | Spike load balancer của app Shopify đạt (thứ tự header được giữ nguyên); `features` có chữ ký header ≥ 4 tuần |
| D2 ([04](04-ml-model.md)) | ≥ 2.000 session nhãn `bot` từ nguồn **không phải luật** (`synthetic`, `merchant`); ≥ 2.000 nhãn `human` mạnh (`internal-human`, `merchant`); ≥ 50.000 nhãn `human` yếu |
| (Shopify) E4 ([shopify/mvp3-checkout-function](../shopify/mvp3-checkout-function.md)) | Spike đánh giá đạt tiêu chí go ([shopify/mvp3-checkout-function §1](../shopify/mvp3-checkout-function.md#1-spike-đánh-giá-go--no-go)) |

## 3. Phạm vi

| Trong MVP3 | Kỹ thuật | Package | File |
|---|---|---|---|
| Fingerprint và uy tín xuyên site (chỉ bên vận hành nhiều site) | C4 | client + server, option `crossSite` | [01-cross-shop.md](01-cross-shop.md) |
| Hành vi chi tiết: chuột, phím, cuộn | C5b | client + server | [02-behavior-detail.md](02-behavior-detail.md) |
| Thứ tự header | A4 | server, option `headerOrder`, hồ sơ mặc định kèm package | [03-header-order.md](03-header-order.md) |
| Mô hình ML | D2 | server (chạy + mô hình mặc định); train nội bộ | [04-ml-model.md](04-ml-model.md) |
| Tín hiệu mới, tín hiệu "dẫn xuất" | D1 | server | [06-scoring.md](06-scoring.md) |
| **(Shopify)** Chặn ở checkout bằng Shopify Function | E4 | app Shopify | [shopify/mvp3-checkout-function](../shopify/mvp3-checkout-function.md) |

**Ngoài phạm vi:** chặn tải trang (site tự host làm được nhưng chưa lên kế hoạch; Shopify không làm được); fingerprint TLS (overview A10); mô hình deep learning / chạy trên GPU; bán dữ liệu uy tín cho bên ngoài; phát hành pipeline train cho bên dùng.

## 4. Kiến trúc (thay đổi so với MVP2 được đánh dấu ★)

```
bot-client
 ├─ load: + fingerprint (hash từng thành phần, khi crossSite)★ ─► <endpoint> ┐
 └─ leave: + đặc trưng hành vi chi tiết★ ───────────────────────► <endpoint> │ bot-server
                                                                             │  ├─ Redis★ (tuỳ chọn): bộ đếm xuyên site (fp, IP)
                                                                             │  ├─ RAM: hồ sơ thứ tự header★, mô hình GBDT★ (mặc định kèm package)
                                                                             ┘  └─ chấm điểm (+ xshop.*, header.order-*, ml.*) ──► store của bên dùng

Nội bộ★: export dataset (JS, dùng toVector của bot-server) → train LightGBM (Python) → model JSON
         → kèm vào bản phát hành bot-server kế tiếp

┌ (Shopify) app Shopify ───────────────────────────────────────────────────────────────┐
│ /v1/verdict★ → app embed ghi cart attribute _bdv★                                       │
│ Cart & Checkout Validation Function★ (Rust) đọc _bdv + cấu hình metafield               │
│ Chi tiết: ../shopify/mvp3-checkout-function.md                                          │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

## 5. Dữ liệu (thêm / đổi)

| Nơi lưu | Thay đổi | Giữ trong |
|---|---|---|
| `Session` (package) / `sessions` (bên dùng) | + `fp` (hash), `bx` (đặc trưng hành vi), `ml: { p, modelVersion }`, `baseScore`; `headerSig` đã có từ MVP2 | 30 ngày |
| `features` (bên dùng) | + `fp` hiếm / phổ biến (không lưu hash), `bx`; tăng `featureVersion` | 13 tháng |
| `headerProfiles` ★ | Mặc định kèm `bot-server`; bên dùng truyền bản riêng qua option. (Shopify) `{ group, signatures[], n, builtAt }`, ghi đè hằng tuần | Theo phiên bản package |
| Redis `xs:*` ★ | Bộ đếm xuyên site (chỉ khi `crossSite`) | 1–48 giờ (TTL) |
| `shops.settings` (Shopify) | + `networkSharing` (mặc định theo quyết định pháp lý), `checkoutProtection` (`off` / `block-flagged` / `require-human`), `fnSecrets[]` | Như MVP1 |
| `packages/bot-server/models/<version>.json` ★ | Mô hình mặc định + model card, lưu trong repo | Theo git |

## 6. Yêu cầu phi chức năng (bổ sung)

| Yêu cầu | Chi tiết |
|---|---|
| `bot-client` | Fingerprint + hành vi chi tiết **đo trước**. Tổng vẫn ≤ 10 KB gzip thì để một file; vượt thì tách bản `bot-client-x` nạp lúc rảnh **sau** beacon `load`, ≤ 6 KB gzip. Fingerprint chỉ chạy khi `crossSite`, ≤ 50 ms CPU trên máy tầm trung |
| Hành vi | Listener `passive`, bộ nhớ O(1) (cộng dồn online, không lưu từng sự kiện); không gửi toạ độ, không gửi phím |
| `bot-server` | Vẫn p95 < 20 ms: GBDT ~200 cây chạy cỡ micro-giây; một lượt Redis pipeline cho mọi bộ đếm `xs:*` |
| Phụ thuộc mới | `bot-server`: không thêm (GBDT tự viết ~100 dòng, Redis đã có). Nội bộ: Python + `lightgbm`, `pandas`. (Shopify) Function: Rust + crate `hmac`, `sha2` |
| Kích thước package | Mô hình + hồ sơ header mặc định làm `bot-server` nặng thêm; giữ tổng ≤ vài MB, chỉ kèm 2 bản mô hình gần nhất |
| Quyền riêng tư | Fingerprint chỉ là hash có pepper (bên vận hành truyền `fpPepper`), không lưu thành phần thô; dữ liệu xuyên site chỉ là bộ đếm có TTL; (Shopify) chủ shop tắt được `networkSharing` |

## 7. Kế hoạch triển khai

### Giai đoạn

| Giai đoạn | Nội dung | Vì sao |
|---|---|---|
| **3.0 Thu thêm & đo nền** | Đo nền ma trận stealth; phát hành thu fingerprint + hành vi chi tiết ở chế độ **shadow** (trọng số 0); spike load balancer cho A4; (Shopify) spike E4; gửi pháp lý duyệt C4 | Tất cả phần sau đều cần dữ liệu này, phải bắt đầu sớm |
| **3.1 Luật mới** | Luật C5b, A4 | Ít phụ thuộc, có giá trị ngay |
| **3.2 Xuyên shop** | C4 live | Chờ pháp lý + đủ số shop |
| **3.3 ML** | D2 shadow → live | Chờ đủ nhãn; dùng cả đặc trưng của 3.0 |
| **3.4 Checkout (Shopify)** | E4 (nếu go) | Rủi ro doanh thu cao nhất nên làm sau cùng, khi điểm số đã ổn định |

### Task

Ước lượng tính bằng ngày công của 1 dev, **ước lượng thô**.

| # | Task | File | Phụ thuộc | Ước lượng | Xong khi |
|---|---|---|---|---|---|
| T3.1 | Đo nền: chạy ma trận stealth (+ `ghost-cursor`, gõ phím có delay ngẫu nhiên) trên dev store và `express-demo`, ghi tỷ lệ theo `type` | §1 | — | 1 | Có bảng số liệu nền trong tài liệu này |
| T3.2 | Spike load balancer giữ thứ tự header (hạ tầng app Shopify) + hướng dẫn tự chạy trong README | [03 §1](03-header-order.md#1-spike-load-balancer-có-giữ-thứ-tự-header-không) | — | 1 | Kết luận go / no-go cho A4 |
| T3.3 | Thu fingerprint trong `bot-client` (shadow, khi `crossSite`) + hash có pepper ở `bot-server` | [01 §1](01-cross-shop.md#1-fingerprint) | — | 3 | `sessions.fp` có giá trị; đo được CPU và kích thước |
| T3.4 | Thu đặc trưng hành vi chi tiết trong `bot-client` (shadow) | [02 §1](02-behavior-detail.md#1-script-thu-đặc-trưng-beacon-leave) | — | 4 | `sessions.bx` có giá trị; kích thước script đạt |
| T3.5 | Luật C5b + hiệu chỉnh ngưỡng + bật trọng số | [02 §2](02-behavior-detail.md#2-tín-hiệu) | T3.4 + 2 tuần dữ liệu | 2 | Test case 02 đạt; FP < 0,5% trên `internal-human` |
| T3.6 | Script `build-header-profiles` + hồ sơ mặc định kèm package + option `headerOrder` / `headerProfiles` + luật + cầu dao tự ngắt; (Shopify) job hằng tuần | [03 §2–4](03-header-order.md#2-hồ-sơ-thứ-tự-header) | T3.2 go | 3 | Test case 03 đạt |
| T3.7 | Option `crossSite`: bộ đếm xuyên site trên Redis + 3 tín hiệu `xshop.*` + `networkSharing` qua `resolveSite()`; (Shopify) cài đặt `networkSharing` | [01 §2–4](01-cross-shop.md#2-bộ-đếm-xuyên-site) | T3.3, pháp lý | 4 | Test case 01 đạt |
| T3.8 | `toVector` trong `bot-server` + `scripts/export-dataset.js` (nội bộ) | [04 §1–2](04-ml-model.md#1-dữ-liệu) | Đủ nhãn | 3 | CSV tái lập được từ `features` + `labels` |
| T3.9 | Pipeline train (Python), model card, chọn ngưỡng | [04 §3](04-ml-model.md#3-mô-hình--train) | T3.8 | 4 | Model đạt tiêu chí offline |
| T3.10 | `gbdt.js` trong `bot-server` + option `mlModel` / `mlModelVersion` + test khớp với Python + chạy shadow | [04 §4](04-ml-model.md#4-chạy-trong-bot-server) | T3.9 | 3 | Sai lệch < 1e-6 trên 1.000 dòng fixture; `sessions.ml` có giá trị |
| T3.11 | Đánh giá shadow 4 tuần → bật `ml.*` | [04 §5](04-ml-model.md#5-bật-dần--tiêu-chí-go-live) | T3.10 | 2 | Đạt tiêu chí go-live |
| T3.12 | (Shopify) Spike đánh giá E4 | [shopify/mvp3-checkout-function §1](../shopify/mvp3-checkout-function.md#1-spike-đánh-giá-go--no-go) | — | 3 | Kết luận go / no-go có số liệu |
| T3.13 | (Shopify) E4: `/v1/verdict`, script ghi cart attribute, Function Rust, cài đặt, ước tính "sẽ chặn" | [shopify/mvp3-checkout-function §2–4](../shopify/mvp3-checkout-function.md#2-thiết-kế) | T3.12 go | 8 | Test case 05 đạt trên dev store |
| T3.14 | Bảng điểm; (Shopify) câu mô tả reason, dashboard; mở rộng ma trận, DoD | [06](06-scoring.md), §8 | Tất cả | 3 | DoD đạt |
| | **Tổng** (chưa tính thời gian chờ dữ liệu / pháp lý) | | | **~44** | |

## 8. Kiểm thử & Definition of Done

- **Unit test:** đặc trưng hành vi (chuỗi sự kiện giả lập → giá trị kỳ vọng), hash fingerprint, bộ đếm xuyên site, khớp hồ sơ header, GBDT khớp Python, các option tắt mặc định (`crossSite`, `headerOrder`) không sinh tín hiệu; (Shopify) xác thực verdict token (cả bên Node lẫn Rust, dùng chung vector test).
- **Ma trận người thật (bổ sung):** người gõ tiếng Việt bằng Unikey / EVKey (Telex, VNI); người dùng trackpad / chuột / bàn phím thuần; điều khiển bằng giọng nói / switch access; remote desktop; iPhone cùng đời máy ở nhiều site. Không được thành `bot`.
- **Ma trận bot (bổ sung):** `patchright`, `rebrowser-patches`, Puppeteer stealth + `ghost-cursor`, Playwright `type` có delay ngẫu nhiên, cùng một bot đi qua ≥ 5 shop test (app Shopify, `crossSite`). So với số liệu nền T3.1.

**Definition of Done**

- [ ] Tỷ lệ phát hiện trên ma trận stealth đạt mục tiêu đặt ở T3.1, trên cả dev store và `express-demo`.
- [ ] `express-demo` cài bản `bot-server` mới, không cấu hình gì thêm: chạy được với mô hình mặc định; `crossSite`, `headerOrder` tắt, không lỗi.
- [ ] Mỗi phần mới có số liệu shadow được lưu lại trước khi bật.
- [ ] `bot-client` đạt ngân sách §6.
- [ ] (Shopify) Tỷ lệ "Không phải bot" của chủ shop không tăng so với cuối MVP2 (so 4 tuần với 4 tuần).
- [ ] (Shopify) Pháp lý đã duyệt C4; chủ shop tắt được `networkSharing`.
- [ ] (Shopify) E4 có kết luận go / no-go; nếu go thì chạy được trên dev store, chế độ mặc định là `off`.

## 9. Quyết định đã chốt trong tài liệu này

- Tín hiệu **dẫn xuất** (`xshop.fingerprint-bot`, `xshop.ip-bot`, `ml.*`) không được dùng để tạo dữ liệu đầu vào cho chính chúng: không góp vào bộ đếm xuyên site, không dùng làm nhãn ([06 §2](06-scoring.md#2-tín-hiệu-gốc-và-tín-hiệu-dẫn-xuất)). Mục đích: tránh vòng phản hồi tự khuếch đại.
- ML là **một tín hiệu** trong bảng điểm, không thay thế luật.
- Mô hình train offline bằng Python, chạy bằng JS thuần trong `bot-server`; trích đặc trưng dùng **cùng một hàm JS** cho cả train lẫn chạy. Pipeline train không phát hành; package chỉ kèm mô hình đã train.
- `crossSite` và `headerOrder` tắt mặc định: phụ thuộc hạ tầng / quy mô của bên dùng.
- (Shopify) E4 mặc định `off`; Function lỗi thì checkout vẫn đi tiếp (fail open). Site tự host dùng `bot.middleware()` thay cho E4.

## 10. Rủi ro

| Rủi ro | Giảm thiểu |
|---|---|
| Pháp lý không cho xử lý fingerprint xuyên site | C4 là phần độc lập, bỏ được mà không ảnh hưởng phần khác |
| Fingerprint trùng giữa hàng triệu iPhone cùng đời | Không dùng fingerprint một mình; luật cần tỷ lệ bot cao trên chính fingerprint đó ([01 §3](01-cross-shop.md#3-tín-hiệu)) |
| Kẻ xấu đầu độc dữ liệu xuyên site / nhãn | Chỉ tín hiệu gốc mạnh mới góp dữ liệu; nhãn `merchant` mỗi site có trần ([04 §1](04-ml-model.md#1-dữ-liệu)) |
| Trình duyệt bản mới đổi thứ tự header → gắn nhầm hàng loạt | Cầu dao tự ngắt theo nhóm ([03 §4](03-header-order.md#4-cầu-dao-tự-ngắt)) |
| Mô hình trôi theo thời gian | Theo dõi phân bố `p` hằng tuần, train lại hằng tháng, rollback bằng `mlModelVersion` |
| Mô hình train từ traffic Shopify không hợp site khác (ngành, nhóm người dùng khác) | Chạy shadow trên `express-demo` và site tự host thử nghiệm; `ml.*` chỉ là một tín hiệu; bên dùng tắt bằng `weights` |
| (Shopify) E4 chặn nhầm khách thật → mất doanh thu | Mặc định `off`, có ước tính "sẽ chặn" trước khi bật, Function fail open |

## 11. Còn để ngỏ

- Tận dụng dữ liệu xuyên site thành sản phẩm (danh sách IP bot cho chủ shop xem): chờ pháp lý.
- Ngưỡng `bot` riêng theo site / ngành hàng (shop bán hàng drop chịu được độ nhạy cao hơn) — package đã có `thresholds`, cần số liệu.
- Site tự host đóng góp dữ liệu nhãn để train mô hình chung: chưa làm.
- Chạy ML ở mức page view (bắt sớm hơn) thay vì chỉ mức session.
