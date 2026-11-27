# MVP3 — Phạm vi, kiến trúc & kế hoạch triển khai

> Tài liệu mô tả cách triển khai, chưa có code. Các file 01–06 đi vào chi tiết; các phần cần ML (mô hình D2, phát hiện bất thường không nhãn) đã chuyển sang [MVP4](../mvp4/00-scope.md); tích hợp Shopify triển khai sau, đặc tả riêng ở [../shopify/](../shopify/01-roadmap.md), không thuộc phạm vi và DoD của MVP này. Nền tảng: [../overview.md](../overview.md), [../packages.md](../packages.md), [../mvp1/](../mvp1/00-scope.md), [../mvp2/](../mvp2/00-scope.md). Quyết định của MVP1–2 giữ nguyên trừ khi ghi rõ là đổi.

## 1. Mục tiêu

MVP1–2 bắt tốt bot "lộ dấu vết". MVP3 nhắm vào **bot tinh vi**: bản stealth / `patchright` / `rebrowser-patches`, bot chạy qua proxy dân cư. Cách làm là dùng hai thứ mà luật đơn giản không có: **hành vi chi tiết** và — với bên vận hành nhiều site — **dữ liệu xuyên site**; cộng với **hiệu chỉnh trọng số luật từ dữ liệu có nhãn**. Việc chặn đã có từ MVP2 bằng `bot.middleware()`.

MVP3 coi là thành công khi:

- Trên ma trận bot stealth (`patchright`, `rebrowser-patches`, Puppeteer stealth + `ghost-cursor`), tỷ lệ `bot` + `suspicious` tăng rõ rệt so với cuối MVP2.1, trên `express-demo`. Đặt mục tiêu bằng số ngay sau khi đo nền ở T3.1, ghi vào §8 trước khi bắt đầu T3.5.
- Tỷ lệ "Không phải bot" do chủ site đánh dấu trên các site pilot có thu phản hồi ([MVP2 06 §2](../mvp2/06-labels-and-data.md#2-phản-hồi-của-chủ-site)) **không tăng** so với cuối MVP2.1. Chưa có site pilot thu phản hồi thì thay bằng: tỷ lệ `bot` trên nhóm đối chứng ([MVP2.1 01 §3](../mvp2.1/01-reduce-false-positives.md#3-đo-gắn-nhầm-theo-nhóm)) của các site đang chạy không tăng; ghi rõ đã dùng thước đo nào trong kết quả T3.10.
- Mọi phần mới chạy shadow / log-only trước rồi mới bật, có số liệu chứng minh.
- Phần mới mặc định an toàn cho site đơn lẻ: `crossSite` tắt mặc định.

## 2. Điều kiện bắt đầu

Từng phần có điều kiện riêng. Phần nào chưa đủ điều kiện thì làm phần khác trước.

| Phần | Điều kiện |
|---|---|
| Tất cả (trừ dòng dưới) | MVP2.1 đạt DoD: T21.9 đã chốt nhóm của `behavior.click-teleport` (trực tiếp 50 hay môi trường 40) và đã phát hành bản `1.1.0`. Bảng điểm và ví dụ của MVP3 dựa trên kết quả này |
| Spike T3.4, các mục "kiểm tra khi làm T3.3" của [02](02-behavior-detail.md) | Không chờ MVP2.1: chỉ chạy thử trên Chrome / thiết bị thật, không merge, không phát hành. Code MVP3 merge vào nhánh chính sau khi có `1.1.0`, phát hành dạng `1.1.x` (patch, trọng số 0) rồi `1.2.0`. Chỉ tăng patch dù có option mới là **có chủ đích**, trái semver: `okVersion` chỉ nhận client có minor không lớn hơn server và không cũ quá 2 bản, nên mỗi lần tăng minor tốn một bản trong khoảng đó (cùng quy ước [MVP2.1 00 §3](../mvp2.1/00-scope.md#3-tín-hiệu-mới)). Ghi rõ trong CHANGELOG |
| Đo nền T3.1, thu `bx` (T3.3), spike CDP (T3.4) | Không cần dữ liệu tích luỹ |
| C5b — bật luật ([02](02-behavior-detail.md)) | ≥ 2 tuần `bx` ở chế độ shadow; qua cổng bật ([06 §1](06-scoring.md#cổng-bật-trọng-số)) |
| C4 xuyên site ([01](01-cross-shop.md)) | Pháp lý duyệt việc xử lý dữ liệu xuyên site (DPA, privacy policy, consent); bên vận hành có ≥ 200 site đang hoạt động trên cùng `bot-server` (lợi thế xuyên site chỉ có ý nghĩa khi có nhiều site). Code + test chạy được trên nhiều `siteId` của `express-demo` mà không cần đủ hai điều kiện này. **Mọi** lần chạy `crossSite: true` trên traffic thật, kể cả shadow (trọng số 0), đều cần đủ hai điều kiện |
| A11 ([05](05-webrtc-proxy.md)) | Pháp lý duyệt việc thu IP thật qua WebRTC (cần cả cho shadow trên traffic thật); bên dùng có STUN server riêng |
| Hiệu chỉnh trọng số ([04](04-weight-calibration.md)) | ≥ 8 tuần `features` + `labels` (của `express-demo` và site pilot); ≥ 1.000 nhãn `human` mạnh và ≥ 300 nhãn `bot` không từ luật ([04 §1](04-weight-calibration.md#1-điều-kiện-chạy)) |

## 3. Phạm vi

| Trong MVP3 | Kỹ thuật | Package | File |
|---|---|---|---|
| Fingerprint và uy tín xuyên site (chỉ bên vận hành nhiều site) | C4 | client + server, option `crossSite` | [01-cross-shop.md](01-cross-shop.md) |
| Hành vi chi tiết: chuột, phím, cuộn | C5b | client + server | [02-behavior-detail.md](02-behavior-detail.md) |
| Dấu vết input do CDP tạo (cần spike) | C5c | client + server | [02 §1](02-behavior-detail.md#1-script-thu-đặc-trưng-beacon-leave) |
| Hiệu chỉnh trọng số luật từ nhãn | D1 | nội bộ → bảng trọng số mặc định của `bot-server` | [04-weight-calibration.md](04-weight-calibration.md) |
| Lộ IP thật qua WebRTC (tuỳ chọn, tắt mặc định) | A11 | client + server | [05-webrtc-proxy.md](05-webrtc-proxy.md) |
| Tín hiệu mới, tín hiệu "dẫn xuất" | D1 | server | [06-scoring.md](06-scoring.md) |

**Ngoài phạm vi:** tích hợp nền tảng cụ thể, gồm chặn ở checkout của Shopify (E4) — triển khai sau: [../shopify/](../shopify/01-roadmap.md); chặn tải trang (làm được khi request trang qua backend, chưa lên kế hoạch); fingerprint TLS (overview A10); luật thứ tự header (A4, [03](03-header-order.md)); mô hình ML (D2) và phát hiện bất thường không nhãn → [MVP4](../mvp4/00-scope.md); bán dữ liệu uy tín cho bên ngoài.

## 4. Kiến trúc (thay đổi so với MVP2 được đánh dấu ★)

```
bot-client
 ├─ load: + fingerprint (hash từng thành phần, khi fingerprint)★ ► <endpoint> ┐
 └─ leave: + đặc trưng hành vi chi tiết★ ───────────────────────► <endpoint> │ bot-server
                                                                             │  ├─ Redis★ (tuỳ chọn): bộ đếm xuyên site (fp, IP)
                                                                             ┘  └─ chấm điểm (+ xshop.*, behavior.*) ──► store của bên dùng

Nội bộ★: script hiệu chỉnh trọng số (features.signals + labels) → bảng trọng số mặc định mới
```

## 5. Dữ liệu (thêm / đổi)

| Nơi lưu | Thay đổi | Giữ trong |
|---|---|---|
| `Session` (package) / `sessions` (bên dùng) | + `fp` (hash của `fpc` đầu tiên trong session), `xsIp` (bucket IP của beacon đầu, trống khi IP relay; [01 §2](01-cross-shop.md#2-bộ-đếm-xuyên-site)), `xsBot` (mảng các phần `ip` / `fp` đã ghi `b` xuyên site, [01 §2](01-cross-shop.md#thứ-tự-xử-lý)), `bx` (mảng theo page view, [02 §1](02-behavior-detail.md#1-script-thu-đặc-trưng-beacon-leave)), `baseScore`, `rtcAsn` (khi bật WebRTC); `headerSig` đã có từ MVP2 | 30 ngày |
| `features` (bên dùng) | + `fpRare` (cờ fp hiếm, [01 §2](01-cross-shop.md#2-bộ-đếm-xuyên-site); không lưu hash), `bx` (mảng như session); tăng `featureVersion` | 13 tháng |
| Redis `xs:*` ★ | Bộ đếm xuyên site và khoá `xs:once` chống ghi hai lần (chỉ khi `crossSite`) | 1–48 giờ (TTL) |

## 6. Yêu cầu phi chức năng (bổ sung)

| Yêu cầu | Chi tiết |
|---|---|
| `bot-client` | Fingerprint + hành vi chi tiết **đo trước** (bản hiện tại ~5 KB gzip). Tổng vẫn ≤ 10 KB gzip thì để một file; vượt thì tách **phần hành vi chi tiết** sang bản `bot-client-x` nạp lúc rảnh **sau** beacon `load`, ≤ 6 KB gzip (`bx` gửi ở `leave` nên nạp muộn được). Fingerprint luôn ở bản chính vì `fpc` đi trong beacon `load` ([01 §1](01-cross-shop.md#1-fingerprint)). Fingerprint chỉ chạy khi client có `init({ fingerprint: true })`, ≤ 50 ms CPU trên máy tầm trung |
| Hành vi | Listener `passive`, bộ nhớ O(1) (cộng dồn online, không lưu từng sự kiện); không gửi toạ độ, không gửi phím |
| `bot-server` | Vẫn p95 < 20 ms; mỗi lượt đếm xuyên site một round-trip Redis (Lua script), bước ghi bot thêm một round-trip, chỉ khi session là bot gốc ([01 §2](01-cross-shop.md#thứ-tự-xử-lý)) |
| Phụ thuộc mới | `bot-server`: không thêm (Redis đã có) |
| Quyền riêng tư | Fingerprint chỉ là hash có pepper (bên vận hành truyền `fpPepper`), không lưu thành phần thô; dữ liệu xuyên site chỉ là bộ đếm có TTL; từng site tắt được `networkSharing` |

## 7. Kế hoạch triển khai

### Giai đoạn

| Giai đoạn | Nội dung | Vì sao |
|---|---|---|
| **3.0 Thu thêm & đo nền** | Đo nền ma trận stealth; phát hành thu fingerprint + hành vi chi tiết ở chế độ **shadow** (trọng số 0); gửi pháp lý duyệt C4 và A11, kèm xác nhận việc thu `bx` (thống kê nhịp gõ phím / chuột có thể bị coi là sinh trắc hành vi; không định danh, không gửi phím, không gửi toạ độ) | Tất cả phần sau đều cần dữ liệu này, phải bắt đầu sớm |
| **3.1 Luật mới** | Luật C5b | Ít phụ thuộc, có giá trị ngay |
| **3.2 Xuyên site** | C4 live | Chờ pháp lý + đủ số site |
| **3.3 Nhãn → trọng số** | Hiệu chỉnh trọng số luật từ nhãn; đo phần luật vẫn bỏ sót làm đầu vào cho [MVP4](../mvp4/00-scope.md) | Chờ đủ nhãn. Rẻ và giải thích được |

### Task

Ước lượng tính bằng ngày công của 1 dev, **ước lượng thô**.

| # | Task | File | Phụ thuộc | Ước lượng | Xong khi |
|---|---|---|---|---|---|
| T3.1 | Đo nền: chạy ma trận bot bổ sung (§8, gồm cloud browser và AI agent) trên code cuối MVP2.1, trên `express-demo`, ghi tỷ lệ theo `type`; đặt mục tiêu bằng số cho DoD | §1, §8 | Nguồn lực (bảng dưới) | 2 | Có bảng số liệu nền và mục tiêu trong tài liệu này |
| T3.2 | Thu fingerprint trong `bot-client` (shadow, option client `fingerprint`; tôn trọng `fpConsent`) + hash có pepper ở `bot-server` (chỉ khi `crossSite`) | [01 §1](01-cross-shop.md#1-fingerprint), [01 §4](01-cross-shop.md#4-pháp-lý--quyền-riêng-tư) | — | 3 | `sessions.fp` có giá trị trên `express-demo`; đo được CPU và kích thước |
| T3.3 | Thu đặc trưng hành vi chi tiết trong `bot-client` (shadow), gồm các mục "kiểm tra khi làm T3.3" của 02 | [02 §1](02-behavior-detail.md#1-script-thu-đặc-trưng-beacon-leave) | — | 4 | `sessions.bx` có giá trị; kích thước script đạt; có kết quả kiểm tra `steps` của Puppeteer (số sự kiện, `stepCv`) và bàn phím ảo |
| T3.4 | Spike + thu dấu vết input CDP (shadow) → `behavior.synthetic-input` | [02 §1](02-behavior-detail.md#dấu-vết-input-do-cdp-c5c-cần-spike) | T3.3 | 2 | Có bảng kết quả spike trên Puppeteer / `patchright` / `ghost-cursor` và các ca người thật của 02 §1 (DPR lẻ, thiết bị trỏ tuyệt đối, Firefox, Safari), ghi họ trình duyệt nào được áp luật; trường nào giữ làm luật thì luật đó qua cổng bật ([06 §1](06-scoring.md#cổng-bật-trọng-số)) |
| T3.5 | Luật C5b (gồm họ `mouse`) + hiệu chỉnh ngưỡng + bật trọng số | [02 §2](02-behavior-detail.md#2-tín-hiệu) | T3.3 + 2 tuần dữ liệu | 2 | Test case 02 đạt; mọi tín hiệu C5b qua cổng bật ([06 §1](06-scoring.md#cổng-bật-trọng-số)) |
| T3.6 | Option `crossSite`: bộ đếm xuyên site trên Redis theo đúng thứ tự xử lý ([01 §2](01-cross-shop.md#thứ-tự-xử-lý)), gồm hai lượt đếm IP / fp, đếm "site khác", bước ghi bot ở mọi lần chấm lại (beacon, `addSignals()`, middleware) + `xsIp` (miễn IP relay) / `xsBot` + Lua script với khoá `xs:once` chống ghi hai lần khi beacon chạy song song + fp hiếm + 3 tín hiệu `xshop.*` (họ `xshop`) + `extraSignals.derived` ([06 §2](06-scoring.md#2-tín-hiệu-gốc-và-tín-hiệu-dẫn-xuất)) + `networkSharing` qua `resolveSite()` | [01 §2–4](01-cross-shop.md#2-bộ-đếm-xuyên-site) | T3.2 (code); pháp lý + đủ site (mọi traffic thật, kể cả shadow) | 6 | Test case 01 đạt trên nhiều `siteId` của `express-demo` |
| T3.7 | Script hiệu chỉnh trọng số → đề xuất bảng trọng số mặc định mới | [04](04-weight-calibration.md) | Đủ nhãn ([04 §1](04-weight-calibration.md#1-điều-kiện-chạy)) | 2 | Test case 04 đạt; bảng trọng số mới qua chấm lại offline trên 2 tuần dữ liệu ([04 §5](04-weight-calibration.md#5-phát-hành)), tỷ lệ gắn nhầm không tăng |
| T3.8 | WebRTC `srflx` + `ip.proxy-leak` (tắt mặc định) | [05](05-webrtc-proxy.md) | Pháp lý | 3 | Test case 05 đạt |
| T3.9 | Phát hành: `bot-server` lên npm **trước** `bot-client` (quy tắc `okVersion` của [MVP2.1 00 §3](../mvp2.1/00-scope.md#3-tín-hiệu-mới)); tín hiệu mới để 0 trong `TABLE` ở các bản patch, bản minor mới đặt trọng số thật; tăng `featureVersion`; `express-demo` lưu `fp`, `xsIp`, `xsBot`, `bx`, `baseScore`, `rtcAsn`, `fpRare`; README (option mới, họ mới, câu mô tả) và CHANGELOG | §5, [06](06-scoring.md) | Theo từng phần | 2 | Bản `bot-server` cũ nhận beacon mới không lỗi (trường lạ bị bỏ); `express-demo` ghi đủ trường mới |
| T3.10 | Bảng điểm; mở rộng ma trận, chạy ma trận người thật trên thiết bị thật (Unikey / EVKey, auto-type, trợ năng, iPhone / Android, đội máy cùng cấu hình, chuột cuộn tự do) và ma trận bot; DoD | [06](06-scoring.md), §8 | T3.1–T3.6, T3.9 | 4 | DoD lõi đạt |
| | **Tổng** (chưa tính thời gian chờ dữ liệu / pháp lý) | | | **~30** | |

Thứ tự gợi ý: T3.1, T3.3, T3.2 song song (không chờ dữ liệu). T3.4 sau T3.3. T3.5 khi đủ 2 tuần `bx`. T3.6 code được ngay sau T3.2; chạy trên traffic thật (kể cả shadow) khi đủ điều kiện ở §2. T3.7 và T3.8 chờ điều kiện ở §2.

**Lịch thực tế** dài hơn tổng ngày công:

- **MVP3 lõi** (T3.1–T3.6 code, T3.9, T3.10): ~25 ngày công, cộng ≥ 2 tuần shadow `bx` trước T3.5 (chạy song song với T3.2 / T3.4 / T3.6). Nếu shadow chưa đủ 600 session `internal-human` thì kéo dài theo cổng bật ([06 §1](06-scoring.md#cổng-bật-trọng-số)).
- **C4 live:** sau khi pháp lý duyệt và có ≥ 200 site, cộng ≥ 2 tuần shadow trên traffic thật để chọn `RARE_FP_N` và qua cổng bật.
- **T3.7:** ≥ 8 tuần `features` + `labels` kể từ lúc có đủ nguồn nhãn ([04 §1](04-weight-calibration.md#1-điều-kiện-chạy)). Có thể rơi sau khi MVP3 lõi đã đóng.
- **T3.8:** sau khi pháp lý duyệt A11, cộng ≥ 2 tuần shadow.

### Nguồn lực cần chốt

Cột "Người phụ trách" phải có tên trước khi giao task ở cột "Cần trước".

| Mục | Cần trước | Người phụ trách | Thiếu thì |
|---|---|---|---|
| Người phụ trách pháp lý cho C4, A11 và xác nhận `bx` | Giai đoạn 3.0 | **chưa chốt** | C4 và A11 không chạy được trên traffic thật; `bx` chỉ thu trên `express-demo` và site của chính bên vận hành cho tới khi có xác nhận; phần còn lại không bị ảnh hưởng |
| Tài khoản cloud browser có stealth + proxy dân cư (Browserbase, Steel) và AI agent (Stagehand, Browser Use); dùng lại tài khoản agent của MVP2.1 nếu còn | T3.1 | **chưa chốt** | Bỏ các ca đó khỏi mốc và DoD, ghi rõ lý do |
| iPhone và Android thật cho kiểm tra bàn phím ảo | T3.3 | **chưa chốt** | Giữ điều kiện `mN > 0` của `robotic-typing` |
| Lượng session `internal-human`: cổng bật cần ≥ 600 session **xét được** mỗi luật trong shadow ([06 §1](06-scoring.md#cổng-bật-trọng-số)), ví dụ ≥ 600 session có `kN ≥ 10` cho `robotic-typing`, tức ~43 session mỗi ngày trong 2 tuần. Ước tính trước khả năng của QA; nếu thiếu, giao QA chạy kịch bản hằng ngày (gõ form, di chuột, cuộn) trên `express-demo` và site pilot | T3.3 (bắt đầu shadow) | **chưa chốt** | Shadow kéo dài, hoặc bật với ghi chú "chưa đủ mẫu `internal-human`" ([06 §1](06-scoring.md#cổng-bật-trọng-số)) |
| Máy Windows có Unikey / EVKey (Telex, VNI) | T3.5 | **chưa chốt** | Không được bật `robotic-typing` (nhóm này là rủi ro gắn nhầm lớn nhất với người dùng Việt Nam) |
| Máy Remote Desktop / VDI có KeePass (ca ghép, [02 §3](02-behavior-detail.md#3-nhóm-người-dùng-dễ-bị-gắn-nhầm)) | T3.5 | **chưa chốt** | Không được bật `robotic-typing` khi `behavior.click-teleport` còn ở nhóm trực tiếp |
| Thiết bị nhóm hỗ trợ tiếp cận (dùng lại danh sách của MVP2.1, gồm bút Wacom); máy Windows DPR 1,25 / 1,5 cho spike T3.4 | T3.4, T3.5 | **chưa chốt** | Như dự phòng của MVP2.1; `synthetic-input` chỉ dùng `scrEq` (không dùng `movZero`) |
| Chuột có bánh cuộn tự do (Logitech MX MagSpeed hoặc tương đương) | T3.5 | **chưa chốt** | Không được bật `uniform-scroll` |
| STUN server test (coturn) và một proxy HTTP dân cư | T3.8 | **chưa chốt** | Không chạy được test case 05 |

## 8. Kiểm thử & Definition of Done

- **Unit test:** đặc trưng hành vi (chuỗi sự kiện giả lập → giá trị kỳ vọng), hash fingerprint, bộ đếm xuyên site (gồm thứ tự đọc / ghi), script hiệu chỉnh trọng số, option tắt mặc định (`crossSite`, `fingerprint`) không sinh tín hiệu.
- **Ma trận người thật (bổ sung):** người gõ tiếng Việt bằng Unikey / EVKey (Telex, VNI); người dùng trackpad / chuột / bàn phím thuần; chuột có bánh cuộn tự do (MX MagSpeed); password manager auto-type (KeePass) / text expander; ca ghép KeePass auto-type qua Remote Desktop / VDI ([02 §3](02-behavior-detail.md#3-nhóm-người-dùng-dễ-bị-gắn-nhầm)); điều khiển bằng giọng nói / switch access; remote desktop; iPhone cùng đời máy ở nhiều site; ≥ 2 máy cùng cấu hình (cùng image, cùng GPU) sau cùng một IP văn phòng ở nhiều site. Không được thành `bot`.
- **Ma trận bot (bổ sung):** `patchright`, `rebrowser-patches`, Puppeteer stealth + `ghost-cursor`, Playwright `type` có delay ngẫu nhiên, cùng một bot đi qua ≥ 5 site test (`crossSite`, nhiều `siteId` trên một `bot-server`); `zendriver`, `botasaurus`, AI agent (Stagehand, Browser Use) chạy trên cloud browser có stealth + proxy dân cư (Browserbase, Steel). So với số liệu nền T3.1. Ít nhất 3 kịch bản trong đó **không** nằm trong ma trận `synthetic` hằng ngày (nhóm giữ riêng, [04 §2](04-weight-calibration.md#2-dữ-liệu-đầu-vào)); tỷ lệ phát hiện trên nhóm này báo cáo riêng.

**Definition of Done — MVP3 lõi** (đóng MVP3: C5b, C5c, code C4 trên `express-demo`, phát hành)

- [ ] Tỷ lệ phát hiện trên ma trận stealth đạt mục tiêu đặt ở T3.1, trên `express-demo`.
- [ ] `express-demo` cài bản `bot-server` mới, không cấu hình gì thêm: `crossSite` tắt, không lỗi.
- [ ] Mỗi tín hiệu được bật có số liệu shadow lưu lại và đã qua cổng bật ([06 §1](06-scoring.md#cổng-bật-trọng-số)).
- [ ] `bot-client` đạt ngân sách §6.
- [ ] Tỷ lệ "Không phải bot" của chủ site (site pilot) không tăng so với cuối MVP2.1 (so 4 tuần với 4 tuần), hoặc thước đo thay thế ở §1.
- [ ] Ma trận người thật (§8) không có ca nào lên `bot`; nhóm hỗ trợ tiếp cận không vượt mức của cuối MVP2.1.
- [ ] Test case 01 đạt trên nhiều `siteId` của `express-demo` (code C4 xong, chưa cần chạy trên traffic thật).

**Đóng sau, không chặn MVP3 lõi.** Mỗi mục có "Xong khi" riêng ở §7. Mục nào chưa đủ điều kiện ở §2 lúc đóng MVP3 lõi thì ghi lý do vào kết quả T3.10.

- [ ] C4 trên traffic thật: pháp lý đã duyệt C4; ≥ 200 site; từng site tắt được `networkSharing`; `xshop.*` qua cổng bật.
- [ ] T3.7: bảng trọng số mới đã phát hành, hoặc đã ghi "chưa đủ nhãn" kèm số còn thiếu.
- [ ] T3.8: test case 05 đạt; `ip.proxy-leak` qua cổng bật.

## 9. Quyết định đã chốt trong tài liệu này

- Tín hiệu **dẫn xuất** (`xshop.fingerprint-bot`, `xshop.ip-bot`; `ml.*` ở MVP4) không được dùng để tạo dữ liệu đầu vào cho chính chúng: không góp vào bộ đếm xuyên site, không dùng làm nhãn ([06 §2](06-scoring.md#2-tín-hiệu-gốc-và-tín-hiệu-dẫn-xuất)). Mục đích: tránh vòng phản hồi tự khuếch đại.
- `crossSite` tắt mặc định: phụ thuộc quy mô của bên dùng.
- Không làm luật thứ tự header (A4): client giả đã dùng `curl_cffi` / `curl-impersonate` sao chép đúng thứ tự; chỉ giữ `headerSig` làm dữ liệu ([03](03-header-order.md)).
- Hiệu chỉnh trọng số luật từ nhãn ở MVP3; ML (cần nhiều nhãn hơn) để MVP4.

## 10. Rủi ro

| Rủi ro | Giảm thiểu |
|---|---|
| Pháp lý không cho xử lý fingerprint xuyên site | C4 là phần độc lập, bỏ được mà không ảnh hưởng phần khác |
| Fingerprint trùng giữa hàng triệu iPhone cùng đời | Không dùng fingerprint một mình; luật cần tỷ lệ bot cao trên chính fingerprint đó ([01 §3](01-cross-shop.md#3-tín-hiệu)) |
| Kẻ xấu đầu độc dữ liệu xuyên site / nhãn | Chỉ tín hiệu gốc mạnh mới góp dữ liệu; nhãn `merchant` mỗi site có trần ([04 §2](04-weight-calibration.md#2-dữ-liệu-đầu-vào)) |
| Bot pha loãng tỷ lệ `b / n` bằng nhiều phiên stealth cùng fp, hoặc chạy > `RARE_FP_N` phiên / ngày để fp thành "phổ biến" | Ngưỡng thấp hơn cho fp hiếm; đo phân bố `n` của fp có `b > 0` trong shadow; còn lại là giới hạn đã biết ([01 §3](01-cross-shop.md#3-tín-hiệu)) |
| Bot đổi fingerprint mỗi session (anti-detect browser) | Giới hạn đã biết: C4 chỉ còn `xshop.ip-bot` ([01 §3](01-cross-shop.md#3-tín-hiệu)) |
| Người thật trùng fp hiếm với bot (đội máy cùng cấu hình) | Đo trong shadow; `xshop.fingerprint-bot` một mình chỉ ra `suspicious` ([01 §3](01-cross-shop.md#3-tín-hiệu)) |

## 11. Còn để ngỏ

- Tận dụng dữ liệu xuyên site thành sản phẩm (danh sách IP bot cho chủ site xem): chờ pháp lý.
- Ngưỡng `bot` riêng theo site / ngành hàng (site bán hàng số lượng giới hạn chịu được độ nhạy cao hơn) — package đã có `thresholds`, cần số liệu.
