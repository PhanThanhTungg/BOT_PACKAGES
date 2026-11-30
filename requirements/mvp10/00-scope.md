# MVP10 — Phạm vi, kiến trúc & kế hoạch triển khai

> Tài liệu mô tả cách triển khai, chưa có code. Gồm các phần tách từ MVP3 vì phụ thuộc điều kiện ngoài tầm của dev: **pháp lý duyệt**, **quy mô** (≥ 200 site trên cùng `bot-server`) và **tích luỹ nhãn** (≥ 8 tuần). Ba phần độc lập với nhau; phần nào đủ điều kiện thì làm trước. Các file 01–04 đi vào chi tiết. ML ở [MVP11](../mvp11/00-scope.md). Tích hợp Shopify triển khai sau ([../shopify/](../shopify/01-roadmap.md)), không thuộc DoD của MVP này. Nền tảng: [../overview.md](../overview.md), [../packages.md](../packages.md), [../mvp3/](../mvp3/00-scope.md). Quyết định của MVP1–3 giữ nguyên trừ khi ghi rõ là đổi.

## 1. Mục tiêu

MVP3 bắt bot stealth bằng hành vi chi tiết trên từng site. MVP10 thêm ba thứ mà một site đơn lẻ, hoặc một bảng trọng số đặt tay, không có:

- **Dữ liệu xuyên site (C4):** với bên vận hành nhiều site, thiết bị / IP đã bị bắt là bot ở site A là bằng chứng ở site B. Bot đi càn nhiều site thì càng chạy càng lộ.
- **Lộ IP thật qua WebRTC (A11):** bắt bot qua proxy dân cư giữ cố định IP, thứ mà uy tín IP của MVP2 không thấy.
- **Hiệu chỉnh trọng số luật từ nhãn (D1):** đo từng tín hiệu trên dữ liệu có nhãn, rồi nâng / hạ trọng số.

MVP10 coi là thành công khi:

- Trên ma trận bot xuyên site và bot qua proxy dân cư (§8), tỷ lệ `bot` + `suspicious` tăng rõ rệt so với cuối MVP3. Đo nền lúc bắt đầu T10.6, đặt mục tiêu bằng số và ghi vào §8 trước khi bật trọng số của phần tương ứng.
- Tỷ lệ "Không phải bot" do chủ site đánh dấu trên các site pilot **không tăng** so với cuối MVP3, hoặc thước đo thay thế của [MVP3 00 §1](../mvp3/00-scope.md#1-mục-tiêu).
- Mọi phần mới chạy shadow trước rồi mới bật, có số liệu chứng minh.
- Phần mới mặc định tắt: `crossSite`, `fingerprint`, `webrtc`.

## 2. Điều kiện bắt đầu

| Phần | Điều kiện |
|---|---|
| Tất cả | MVP3 đã phát hành bản minor có trọng số thật (bảng điểm MVP10 dựa trên bảng của MVP3) |
| Code + test C4, A11 trên `express-demo` | Không cần pháp lý hay số site. Chạy trên nhiều `siteId` của `express-demo` |
| C4 trên traffic thật ([01](01-cross-shop.md)) | Pháp lý duyệt việc xử lý dữ liệu xuyên site (DPA, privacy policy, consent); bên vận hành có ≥ 200 site đang hoạt động trên cùng `bot-server`; Redis không chạy cluster mode ([01 §2](01-cross-shop.md#2-bộ-đếm-xuyên-site)). **Mọi** lần chạy `crossSite: true` trên traffic thật, kể cả shadow (trọng số 0), đều cần đủ các điều kiện này |
| A11 trên traffic thật ([02](02-webrtc-proxy.md)) | Pháp lý duyệt việc thu IP thật qua WebRTC (cần cả cho shadow); bên dùng có STUN server riêng |
| Hiệu chỉnh trọng số ([03](03-weight-calibration.md)) | ≥ 8 tuần `features` + `labels` (của `express-demo` và site pilot); ≥ 1.000 nhãn `human` mạnh và ≥ 300 nhãn `bot` không từ luật ([03 §1](03-weight-calibration.md#1-điều-kiện-chạy)) |

## 3. Phạm vi

| Trong MVP10 | Kỹ thuật | Package | File |
|---|---|---|---|
| Fingerprint và uy tín xuyên site (chỉ bên vận hành nhiều site) | C4 | client + server, option `crossSite` | [01-cross-shop.md](01-cross-shop.md) |
| Lộ IP thật qua WebRTC (tuỳ chọn, tắt mặc định) | A11 | client + server | [02-webrtc-proxy.md](02-webrtc-proxy.md) |
| Hiệu chỉnh trọng số luật từ nhãn | D1 | nội bộ → bảng trọng số mặc định của `bot-server` | [03-weight-calibration.md](03-weight-calibration.md) |
| Tín hiệu mới, tín hiệu "dẫn xuất" | D1 | server | [04-scoring.md](04-scoring.md) |

**Ngoài phạm vi:** mô hình ML (D2) và phát hiện bất thường không nhãn → [MVP11](../mvp11/00-scope.md); bán dữ liệu uy tín cho bên ngoài; tích hợp nền tảng cụ thể ([../shopify/](../shopify/01-roadmap.md)).

## 4. Kiến trúc (thay đổi so với MVP3 được đánh dấu ★)

```
bot-client
 ├─ load: + fpc (hash từng thành phần, khi fingerprint)★ ──► <endpoint> ┐
 └─ leave: + IP srflx (khi webrtc)★ ─────────────────────► <endpoint> │ bot-server
                                                                       │  ├─ Redis★ (một node): bộ đếm xuyên site (fp, IP)
                                                                       ┘  └─ chấm điểm (+ xshop.*, ip.proxy-leak) ──► store của bên dùng

Nội bộ★: script hiệu chỉnh trọng số (features.signals + labels) → bảng trọng số mặc định mới
```

## 5. Dữ liệu (thêm / đổi)

| Nơi lưu | Thay đổi | Giữ trong |
|---|---|---|
| `Session` (package) / `sessions` (bên dùng) | + `fp` (hash của `fpc` đầu tiên trong session), `xsIp` (bucket IP của beacon đầu, trống khi IP relay), `xsCnt` (mảng các lượt đếm `ip` / `fp` đã chạy), `xsBot` (mảng các phần `ip` / `fp` đã ghi `b` xuyên site) — cả bốn ở [01 §2](01-cross-shop.md#2-bộ-đếm-xuyên-site); `baseScore` ([04 §2](04-scoring.md#2-tín-hiệu-gốc-và-tín-hiệu-dẫn-xuất)); `rtcAsn` (khi bật WebRTC) | 30 ngày |
| `features` (bên dùng) | + `fpRare` (cờ fp hiếm, [01 §2](01-cross-shop.md#2-bộ-đếm-xuyên-site); không lưu hash); tăng `featureVersion` | 13 tháng |
| Redis `xs:*` ★ | Bộ đếm xuyên site và khoá `xs:once` chống ghi hai lần (chỉ khi `crossSite`) | 1–48 giờ (TTL) |

## 6. Yêu cầu phi chức năng (bổ sung)

| Yêu cầu | Chi tiết |
|---|---|
| `bot-client` | Fingerprint ~1,5 KB gzip, **đo trước**; cả bản vẫn ≤ 10 KB gzip ([MVP3 00 §6](../mvp3/00-scope.md#6-yêu-cầu-phi-chức-năng-bổ-sung)). Fingerprint chỉ chạy khi `init({ fingerprint: true })`, một lần mỗi session, ≤ 50 ms CPU trên máy tầm trung. WebRTC chỉ chạy khi có option `webrtc` |
| `bot-server` | Vẫn p95 < 20 ms; mỗi lượt đếm xuyên site một round-trip Redis (Lua script), bước ghi bot thêm một round-trip, chỉ khi session là bot gốc ([01 §2](01-cross-shop.md#thứ-tự-xử-lý)) |
| Redis | `crossSite` cần Redis không chạy cluster mode ([01 §2](01-cross-shop.md#2-bộ-đếm-xuyên-site)) |
| Phụ thuộc mới | `bot-server`: không thêm (Redis đã có) |
| Quyền riêng tư | Fingerprint chỉ là hash có pepper (bên vận hành truyền `fpPepper`), không lưu thành phần thô; dữ liệu xuyên site chỉ là bộ đếm có TTL; từng site tắt được `networkSharing`; không lưu IP `srflx`, chỉ lưu `rtcAsn` |

## 7. Kế hoạch triển khai

### Giai đoạn

| Giai đoạn | Nội dung | Vì sao |
|---|---|---|
| **10.0 Pháp lý & nhãn** | Gửi pháp lý duyệt C4 và A11 **ngay khi bắt đầu MVP3**; theo dõi số nhãn theo nguồn hằng tuần ([MVP2 06](../mvp2/06-labels-and-data.md)) | Đây là đường dài nhất trong lịch, không phụ thuộc code |
| **10.1 Code** | C4, A11 trên `express-demo`, nhiều `siteId` | Không cần chờ điều kiện ngoài |
| **10.2 Chạy thật** | Shadow C4 / A11 trên traffic thật, cổng bật | Chờ pháp lý + đủ site |
| **10.3 Nhãn → trọng số** | Hiệu chỉnh trọng số; đo phần luật vẫn bỏ sót làm đầu vào cho [MVP11](../mvp11/00-scope.md) | Chờ đủ nhãn. Rẻ và giải thích được |

### Task

Ước lượng tính bằng ngày công của 1 dev, **ước lượng thô**.

| # | Task | File | Phụ thuộc | Ước lượng | Xong khi |
|---|---|---|---|---|---|
| T10.1 | Thu fingerprint trong `bot-client` (option `fingerprint`, tôn trọng `fpConsent`, tính một lần và cache `fpc` trong `sessionStorage`) + hash có pepper ở `bot-server` (chỉ khi `crossSite`) | [01 §1](01-cross-shop.md#1-fingerprint), [01 §4](01-cross-shop.md#4-pháp-lý--quyền-riêng-tư) | MVP3 phát hành | 3 | `sessions.fp` có giá trị trên `express-demo`; đo được CPU và kích thước |
| T10.2 | Option `crossSite`: bộ đếm xuyên site trên Redis theo đúng thứ tự xử lý ([01 §2](01-cross-shop.md#thứ-tự-xử-lý)), gồm hai lượt đếm IP / fp đánh dấu bằng `xsCnt`, đếm "site khác", bước ghi bot ở mọi lần chấm lại (beacon, `addSignals()`, middleware) + `xsIp` (miễn IP relay) / `xsBot` + Lua script với khoá `xs:once` chống ghi hai lần khi beacon chạy song song + kiểm Redis cluster lúc khởi tạo + fp hiếm + 3 tín hiệu `xshop.*` (họ `xshop`) + `extraSignals.derived` ([04 §2](04-scoring.md#2-tín-hiệu-gốc-và-tín-hiệu-dẫn-xuất)) + `networkSharing` qua `resolveSite()` | [01 §2–4](01-cross-shop.md#2-bộ-đếm-xuyên-site), [04](04-scoring.md) | T10.1 | 6 | Test case 01 đạt trên nhiều `siteId` của `express-demo` |
| T10.3 | WebRTC `srflx` + `ip.proxy-leak` (tắt mặc định) | [02](02-webrtc-proxy.md) | STUN test + proxy dân cư (nguồn lực) | 3 | Test case 02 đạt |
| T10.4 | Script hiệu chỉnh trọng số → đề xuất bảng trọng số mặc định mới | [03](03-weight-calibration.md) | Đủ nhãn ([03 §1](03-weight-calibration.md#1-điều-kiện-chạy)) | 2 | Test case 03 đạt; bảng trọng số mới qua chấm lại offline trên 2 tuần dữ liệu ([03 §5](03-weight-calibration.md#5-phát-hành)), tỷ lệ gắn nhầm không tăng |
| T10.5 | Phát hành: `bot-server` lên npm **trước** `bot-client` (quy tắc `okVersion` của [MVP2.1 00 §3](../mvp2.1/00-scope.md#3-tín-hiệu-mới)); tín hiệu mới để 0 trong `TABLE` ở các bản patch, bản minor đặt trọng số thật cho tín hiệu đã qua cổng bật; tăng `featureVersion`; `express-demo` lưu `fp`, `xsIp`, `xsCnt`, `xsBot`, `baseScore`, `rtcAsn`, `fpRare`; README (option mới, họ `xshop`, câu mô tả, yêu cầu Redis không cluster) và CHANGELOG | §5, [04](04-scoring.md) | Theo từng phần | 2 | Bản `bot-server` cũ nhận beacon mới không lỗi (trường lạ bị bỏ); `express-demo` ghi đủ trường mới |
| T10.6 | Đo nền và ma trận của §8 (bot xuyên site, proxy dân cư, người thật xuyên site) | §8 | T10.1–T10.3 | 3 | Có bảng số liệu nền, mục tiêu, kết quả |
| | **Tổng** (chưa tính thời gian chờ pháp lý / site / nhãn) | | | **~19** | |

Thứ tự gợi ý: T10.1 rồi T10.2; T10.3 song song. T10.4 khi đủ nhãn, có thể làm trước C4 / A11.

**Lịch thực tế** dài hơn tổng ngày công:

- **C4 live:** sau khi pháp lý duyệt và có ≥ 200 site, cộng ≥ 2 tuần shadow trên traffic thật để chọn `RARE_FP_N` và qua cổng bật.
- **A11 live:** sau khi pháp lý duyệt, cộng ≥ 2 tuần shadow.
- **T10.4:** ≥ 8 tuần `features` + `labels` kể từ lúc có đủ nguồn nhãn ([03 §1](03-weight-calibration.md#1-điều-kiện-chạy)).

### Nguồn lực cần chốt

Cột "Người phụ trách" phải có tên trước khi giao task ở cột "Cần trước".

| Mục | Cần trước | Người phụ trách | Thiếu thì |
|---|---|---|---|
| Người phụ trách pháp lý cho C4 và A11 | Giai đoạn 10.0 (gửi khi bắt đầu MVP3) | **chưa chốt** | C4 và A11 chỉ chạy trên `express-demo` |
| ≥ 200 site đang hoạt động trên cùng `bot-server` | C4 live | **chưa chốt** | C4 chỉ chạy trên `express-demo` |
| Redis một node / primary-replica cho môi trường bật `crossSite` | C4 live | **chưa chốt** | Không bật `crossSite` |
| STUN server test (coturn) và một proxy HTTP dân cư | T10.3 | **chưa chốt** | Không chạy được test case 02 |
| Nguồn nhãn: QA chạy `internal-human`, ma trận `synthetic` hằng ngày, phản hồi của chủ site pilot ([MVP2 06](../mvp2/06-labels-and-data.md)) | T10.4 | **chưa chốt** | T10.4 ghi "chưa đủ nhãn" kèm số còn thiếu |
| Thiết bị ma trận xuyên site: ≥ 2 máy cùng image + GPU, iPhone cùng đời | T10.6 | **chưa chốt** | Bỏ ca đó, ghi lý do; không được bật `xshop.fingerprint-bot` |

## 8. Kiểm thử & Definition of Done

- **Unit test:** hash fingerprint; bộ đếm xuyên site (gồm thứ tự đọc / ghi, `xsCnt`, `xs:once`); script hiệu chỉnh trọng số; option tắt mặc định (`crossSite`, `fingerprint`, `webrtc`) không sinh tín hiệu.
- **Ma trận người thật (bổ sung):** iPhone cùng đời ở nhiều site; ≥ 2 máy cùng cấu hình (cùng image, cùng GPU) sau cùng một IP văn phòng ở nhiều site; VPN công ty chia luồng; Safari bật Private Relay; Brave. Không được thành `bot`.
- **Ma trận bot (bổ sung):** cùng một bot đi qua ≥ 5 site test (`crossSite`, nhiều `siteId` trên một `bot-server`); `patchright` trên proxy dân cư sticky. So với số liệu nền T10.6.

**Definition of Done.** Mỗi phần đóng riêng. MVP10 đóng khi cả ba phần đã đóng, hoặc phần nào bị bỏ (pháp lý từ chối, không đủ site) thì ghi lý do.

C4:

- [ ] Test case 01 đạt trên nhiều `siteId` của `express-demo`.
- [ ] Pháp lý đã duyệt C4; ≥ 200 site; từng site tắt được `networkSharing`; `xshop.*` qua cổng bật ([MVP3 06 §1](../mvp3/06-scoring.md#cổng-bật-trọng-số)).

A11:

- [ ] Test case 02 đạt; pháp lý đã duyệt; `ip.proxy-leak` qua cổng bật.

Hiệu chỉnh trọng số:

- [ ] Bảng trọng số mới đã phát hành ([03 §5](03-weight-calibration.md#5-phát-hành)), hoặc ghi "chưa đủ nhãn" kèm số còn thiếu.

Chung:

- [ ] `express-demo` cài bản `bot-server` mới, không cấu hình gì thêm: `crossSite`, `fingerprint`, `webrtc` tắt, không lỗi.
- [ ] Tỷ lệ "Không phải bot" của chủ site (site pilot) không tăng so với cuối MVP3 (so 4 tuần với 4 tuần).
- [ ] Ma trận người thật (§8) không có ca nào lên `bot`.

## 9. Quyết định đã chốt trong tài liệu này

- Tín hiệu **dẫn xuất** (`xshop.fingerprint-bot`, `xshop.ip-bot`; `ml.*` ở MVP11) không được dùng để tạo dữ liệu đầu vào cho chính chúng: không góp vào bộ đếm xuyên site, không dùng làm nhãn ([04 §2](04-scoring.md#2-tín-hiệu-gốc-và-tín-hiệu-dẫn-xuất)). Mục đích: tránh vòng phản hồi tự khuếch đại.
- `crossSite` tắt mặc định: phụ thuộc quy mô của bên dùng.
- Fingerprint tính một lần mỗi session, cache trong `sessionStorage` ([01 §1](01-cross-shop.md#1-fingerprint)).
- `crossSite` chỉ chạy trên Redis không cluster mode, không tách Lua script thành nhiều lệnh rời (mất tính nguyên tử, ghi hai lần khi beacon chạy song song).
- Hiệu chỉnh trọng số luật từ nhãn ở MVP10; ML (cần nhiều nhãn hơn) để MVP11.

## 10. Rủi ro

| Rủi ro | Giảm thiểu |
|---|---|
| Pháp lý không cho xử lý fingerprint xuyên site | C4 là phần độc lập, bỏ được mà không ảnh hưởng phần khác |
| Fingerprint trùng giữa hàng triệu iPhone cùng đời | Không dùng fingerprint một mình; luật cần tỷ lệ bot cao trên chính fingerprint đó ([01 §3](01-cross-shop.md#3-tín-hiệu)) |
| Kẻ xấu đầu độc dữ liệu xuyên site / nhãn | Chỉ tín hiệu gốc mạnh mới góp dữ liệu; nhãn `merchant` mỗi site có trần ([03 §2](03-weight-calibration.md#2-dữ-liệu-đầu-vào)) |
| Bot pha loãng tỷ lệ `b / n` bằng nhiều phiên stealth cùng fp, hoặc chạy > `RARE_FP_N` phiên / ngày để fp thành "phổ biến" | Ngưỡng thấp hơn cho fp hiếm; đo phân bố `n` của fp có `b > 0` trong shadow; còn lại là giới hạn đã biết ([01 §3](01-cross-shop.md#3-tín-hiệu)) |
| Bot đổi fingerprint mỗi session (anti-detect browser) | Giới hạn đã biết: C4 chỉ còn `xshop.ip-bot` ([01 §3](01-cross-shop.md#3-tín-hiệu)) |
| Người thật trùng fp hiếm với bot (đội máy cùng cấu hình) | Đo trong shadow; `xshop.fingerprint-bot` một mình chỉ ra `suspicious` ([01 §3](01-cross-shop.md#3-tín-hiệu)) |
| Không bao giờ đủ nhãn để chạy T10.4 | Bảng trọng số đặt tay của MVP1–3 vẫn dùng được; MVP11 không bắt đầu khi chưa có kết quả T10.4 |

## 11. Còn để ngỏ

- Tận dụng dữ liệu xuyên site thành sản phẩm (danh sách IP bot cho chủ site xem): chờ pháp lý.
