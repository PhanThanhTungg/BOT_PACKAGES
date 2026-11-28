# MVP4 — Phạm vi, kiến trúc & kế hoạch triển khai

> Tài liệu mô tả cách triển khai, chưa có code. MVP4 nhắm vào **crawler cào nội dung** đang lọt qua MVP1–3: client HTTP giả header / TLS của Chrome (`curl_cffi`, `got-scraping`), trình duyệt stealth / anti-detect đi theo danh sách URL (Camoufox, `nodriver`, GoLogin, AdsPower), và crawler cho AI (Crawl4AI, Firecrawl). Chỉ gồm phần **làm được ngay** trên `express-demo`, không chờ pháp lý hay nhiều site. Nền tảng: [../overview.md](../overview.md), [../packages.md](../packages.md), [../mvp2/](../mvp2/00-scope.md), [../mvp3/](../mvp3/00-scope.md). Quyết định của MVP1–3 giữ nguyên trừ khi ghi rõ là đổi.

## 1. Mục tiêu

Hiện trạng (đối chiếu bảng điểm, 28/11/2026):

| Loại crawler | Vì sao lọt | MVP4 làm gì |
|---|---|---|
| Client HTTP giả header / TLS, không chạy JS | Không có beacon nên không có `client.*`, `behavior.*`; header đúng nên không dính `header.*`; `html.no-beacon` trọng số 0 vì người tắt JS cũng dính | Tách "không chạy JS" với "không phải trình duyệt" bằng CSS mồi ([01](01-asset-beacon.md)). Chỉ bắt client dùng một IP + một UA |
| Trình duyệt stealth / anti-detect đi theo danh sách URL | Môi trường sạch; tín hiệu hành vi MVP3 còn shadow; `ghost-cursor` vượt được C5b | Đo **cách đi** giữa các trang: mọi trang đều vào thẳng, không qua link ([02](02-navigation-pattern.md)). Chỉ bắt `goto` không đặt referrer |
| Anti-detect browser giả fingerprint | Giá trị giả nhất quán với UA, vá ở tầng native nên `client.tampered-api` không thấy | GPU lệch nền tảng ([03 §1](03-antidetect-consistency.md#1-gpu-lệch-nền-tảng-clientgpu-mismatch)). Canvas: hoãn (§9) |

Cả ba tín hiệu đều né được bằng cấu hình chung, không cần viết riêng cho site (xem "Không nhắm tới" bên dưới). Vì vậy lớp bảo vệ chính cho dữ liệu quý là **công thức T4.7 (a)**: đưa giá / tồn kho ra sau API có `middleware()` và clearance. Mọi loại crawler không có session hợp lệ đều là `unknown` ở đó. A9, A12, C3e là lớp phát hiện, bắt crawler cấu hình mặc định.

MVP4 coi là thành công khi tỷ lệ phát hiện trên **ma trận crawler** (§8) tăng rõ rệt so với số liệu nền T4.1, mọi kịch bản client HTTP và kịch bản né trong ma trận không lấy được dữ liệu giá trên `express-demo` khi bật T4.7, và ma trận người thật không có ca nào lên `bot`.

**Không nhắm tới** (giới hạn đã biết, ghi để không hứa với chủ site). Với các loại này package không phát hiện được; chỉ T4.7 (a), rate limit và clearance chặn hoặc tăng chi phí:

- Device farm / người thật được thuê; AI agent chạy trong trình duyệt của chính người dùng (Comet, Claude in Chrome); tự động hoá ở tầng hệ điều hành điều khiển trình duyệt thật.
- Client HTTP tải luôn mọi stylesheet trong HTML: một vòng lặp chung, không cần nhắm riêng site.
- Client HTTP đổi UA hoặc xoay IP theo request (mặc định của Crawlee / `got-scraping` với `header-generator`): mỗi khoá IP + UA không đạt 20 trang nên không có `html.no-beacon` / `html.no-assets`.
- Crawler trình duyệt tự đặt referrer: `page.goto(url, { referer })` hoặc `location.href = url` cho load `navigate` có `document.referrer` cùng site (đã kiểm bằng Playwright + Chrome, 28/11/2026). Né A12 bằng một tham số.
- Crawler mở mỗi trang trong browser context mới và xoay IP: mỗi session 1 load, dưới `navLoads` tối thiểu.
- Trình duyệt thật chặn script hoặc beacon của `bot-client` (`page.route(...)`): không có session; vẫn tải CSS nên không dính `html.no-assets`. Về bản chất không phân biệt được với người tắt JS.

## 2. Điều kiện bắt đầu

| Phần | Điều kiện |
|---|---|
| Tất cả | **Không chờ DoD của MVP3.** Code MVP4 làm trên nhánh chính hiện tại. Mọi tín hiệu mới vào `TABLE` với trọng số 0 (shadow). **Số phiên bản:** theo quy ước [MVP3 00 §2](../mvp3/00-scope.md#2-điều-kiện-bắt-đầu): bản shadow là patch, bản bật trọng số là minor lấy số **sau** minor của MVP3 và MVP2.1 |
| Đo nền T4.1 | Cần `express-demo` public ([MVP2.1 T21.10](../mvp2.1/00-scope.md)): Firecrawl / Browser Use / cloud browser không vào được `localhost`. Đo trên bản mọi tín hiệu MVP4 còn trọng số 0 |
| Bật trọng số (T4.9) | ≥ 2 tuần shadow; qua cổng bật [MVP3 06 §1](../mvp3/06-scoring.md#cổng-bật-trọng-số). Chấm thử (điều 4) gồm mọi tín hiệu MVP3 / MVP2.1 định bật hoặc đã bật |

## 3. Phạm vi

| Trong MVP4 | Kỹ thuật | Package | File |
|---|---|---|---|
| CSS mồi trên route HTML | A9 | server (+ một thẻ `<link>` do site chèn) | [01-asset-beacon.md](01-asset-beacon.md) |
| Mẫu điều hướng: trang vào thẳng | A12 | client (trường `nav`) + server | [02-navigation-pattern.md](02-navigation-pattern.md) |
| GPU lệch nền tảng | C3e | server | [03-antidetect-consistency.md](03-antidetect-consistency.md) |
| Công thức chặn cào nội dung trên `express-demo` + README | M1 | example + README | §7, T4.7 |
| Tín hiệu mới | D1 | server | §4 |

**Ngoài phạm vi** (giữ quyết định cũ): token ký beacon ([MVP2 02 §2](../mvp2/02-anti-forgery.md#2-token-có-ký-không-làm)), thứ tự header (A4, [MVP3 03](../mvp3/03-header-order.md)), fingerprint TLS trong package (A10: bên dùng tự tính JA4 rồi nạp qua `extraSignals`). Tarpit / dữ liệu mồi trả cho bot: là quyết định của site, README chỉ cách dùng `req.bot` (T4.7). WebRTC (A11), C4 xuyên site: [MVP10](../mvp10/00-scope.md).

## 4. Tín hiệu mới

Bổ sung bảng của [MVP1 06](../mvp1/06-scoring.md), [MVP2 08](../mvp2/08-scoring.md), [MVP3 06](../mvp3/06-scoring.md). Trọng số là **dự kiến**; mọi id vào `TABLE` với 0 cho tới T4.9.

| id | Trọng số dự kiến | Nhóm | Họ | Ghi vào | Nguồn |
|---|---|---|---|---|---|
| `html.no-assets` | 40 | môi trường | riêng | chỉ `req.bot` của route HTML (không có session) | [01](01-asset-beacon.md) |
| `nav.direct-entry` | 40 | trực tiếp | riêng | session | [02](02-navigation-pattern.md) |
| `client.gpu-mismatch` | 50 | trực tiếp | `ua` | session | [03 §1](03-antidetect-consistency.md#1-gpu-lệch-nền-tảng-clientgpu-mismatch) |

- `html.no-assets` là bộ đếm theo IP + UA nên **luôn là môi trường** ([overview §3](../overview.md#3-nguyên-tắc)): không bao giờ một mình thành `bot`. Site muốn chặn cào HTML thì đọc `req.bot.reasons` trên route HTML (T4.7).
- `client.gpu-mismatch` vào họ `ua`: cùng sự việc "khai nền tảng sai" với `client.platform-mismatch`, chỉ tính cái nặng nhất.
- Câu mô tả cho từng id vào `reasons.js` ở T4.9.

## 5. Dữ liệu (thêm / đổi)

| Nơi lưu | Thay đổi | Giữ trong |
|---|---|---|
| Beacon `load` | + `nav` (`navigate` / `reload` / `back_forward` / `prerender`), [02 §1](02-navigation-pattern.md#1-client) | — |
| `Session` / `sessions` | + `navLoads`, `directLoads` (số). **Đổi hợp đồng store:** `mergeSession` cộng dồn hai trường như `pageviews`; sửa `memoryStore`, store mẫu MongoDB, [packages.md §5](../packages.md). Store tự viết chưa sửa thì mất hai trường, luật không chạy, không lỗi: ghi trong CHANGELOG | 30 ngày |
| `features` | + `navLoads`, `directLoads`; tăng `featureVersion` **cùng bản shadow đầu tiên** | 13 tháng |
| Bộ đếm (limiter store sẵn có) | + tải CSS mồi theo `site + IP + UA` ([01](01-asset-beacon.md)); tỷ lệ load có referrer cùng site theo `site` ([02 §2](02-navigation-pattern.md#2-server)) | TTL của bộ đếm |

## 6. Yêu cầu phi chức năng (bổ sung)

| Yêu cầu | Chi tiết |
|---|---|
| `bot-client` | `nav` < 100 B gzip. Cả bản ≤ 10 KB gzip (hiện ~6,1 KB) |
| `bot-server` | Vẫn p95 < 20 ms. Route CSS mồi trả trong < 5 ms, không đọc / ghi store session |
| Phụ thuộc mới | Không |
| Quyền riêng tư | Không thu thêm định danh. `nav` là loại điều hướng, không phải URL |

## 7. Kế hoạch triển khai

### Giai đoạn

| Giai đoạn | Nội dung | Vì sao |
|---|---|---|
| **4.0 Chặn & shadow** | Công thức chặn cào T4.7 (a); đo nền ma trận crawler; code A9, A12, `client.gpu-mismatch`; phát hành patch shadow | T4.7 (a) là lớp bảo vệ duy nhất cho các loại ở §1 "Không nhắm tới"; luật cần ≥ 2 tuần dữ liệu, phải bắt đầu sớm |
| **4.1 Bật** | Chọn ngưỡng theo shadow; qua cổng bật; phát hành minor | |

### Task

Ước lượng bằng ngày công của 1 dev, **ước lượng thô**.

| # | Task | File | Phụ thuộc | Ước lượng | Xong khi |
|---|---|---|---|---|---|
| T4.1 | Đo nền ma trận crawler (§8) trên `express-demo` public, ghi tỷ lệ theo `type` và tỷ lệ có `html.no-beacon`; đặt mục tiêu bằng số cho DoD, kèm tín hiệu MVP4 kỳ vọng bắt từng kịch bản | §8 | MVP2.1 T21.10; nguồn lực (bảng dưới) | 2 | Bảng "Số liệu nền & mục tiêu" ở §8 có số, ghi commit đã đo |
| T4.2 | **A9.** Adapter `h.asset` (CSS mồi) + bộ đếm theo IP + UA; `html.no-assets` vào `htmlCheck` (trọng số 0); `onNoScriptTraffic` thêm `noAssets`; option `assetPath` + `req.bot.assetTag`; `express-demo` chèn thẻ vào layout; bỏ qua request `Sec-Purpose: prefetch`; kiểm đường dẫn mặc định với EasyList / uBlock | [01](01-asset-beacon.md) | — | 2 | Test case 01 đạt |
| T4.3 | **A12 client.** Thêm `nav` vào beacon `load`; schema `payload.js` nhận `nav` (enum, trường lạ bỏ) | [02 §1](02-navigation-pattern.md#1-client) | — | 0,5 | Unit test: bốn giá trị `nav`, trình duyệt không có Navigation Timing thì không gửi `nav` |
| T4.4 | **A12 server.** Đếm `navLoads`, `directLoads` (đổi hợp đồng `mergeSession`, §5); luật `nav.direct-entry` (hàm thuần export, nhận bảng ngưỡng như T3.2b); chốt chặn theo site khi site không gửi referrer; kiểm khôi phục tab báo `nav` gì; `toFeatures()` thêm hai trường, tăng `featureVersion` | [02 §2](02-navigation-pattern.md#2-server), §5 | T4.3 (làm song song với fixture) | 2 | Test case 02 đạt; `sessions.directLoads` có giá trị trên `express-demo` |
| T4.5 | **C3e GPU.** Phân tích offline `features` sẵn có (`client.renderer` × UA) để chọn bảng luật; luật `client.gpu-mismatch` (hàm thuần, trọng số 0, họ `ua`) | [03 §1](03-antidetect-consistency.md#1-gpu-lệch-nền-tảng-clientgpu-mismatch) | — | 1,5 | Test case 03 §1 đạt; có bảng tỷ lệ dính trên `internal-human` và nhóm đối chứng của dữ liệu cũ |
| T4.6 | **Hoãn** (§9): C3e canvas ([03 §2](03-antidetect-consistency.md#2-canvas-có-nhiễu-clientcanvas-noise-cần-spike)) | — | — | 0 | — |
| T4.7 | **Công thức chặn cào** trên `express-demo` + mục README "Chống cào nội dung": (a) dữ liệu quý (giá, tồn kho) nạp qua API sau `middleware()`; `unknown` / `suspicious` chưa `cleared` thì API trả 403, client gọi `bot.challenge()` rồi thử lại; (b) route HTML trả trang challenge khi `req.bot.reasons` có `html.no-assets`; (c) cách nạp JA4 từ nginx / HAProxy qua `extraSignals`. README nói rõ các loại ở §1 "Không nhắm tới" chỉ (a) chặn được | §3 | (a), (c): —; (b): T4.2 | 1 | Mọi kịch bản client HTTP và kịch bản né trong ma trận §8 không lấy được giá trên `express-demo`; trình duyệt thật (kể cả tắt JS khi xem HTML) không bị chặn ở (b) |
| T4.8 | Phát hành **shadow** (patch): `bot-server` lên npm **trước** `bot-client`; id MVP4 trong `TABLE` trọng số 0; README (`assetPath`, `h.asset`, `assetTag`, `nav`, `navLoads` / `directLoads`), `Session` trong [packages.md](../packages.md), CHANGELOG (đổi hợp đồng `mergeSession`) | §5 | T4.2–T4.5 | 1 | Bản `bot-server` cũ nhận beacon có `nav` không lỗi; `express-demo` ghi đủ trường mới. **Ngày phát hành là ngày bắt đầu đếm 2 tuần shadow** |
| T4.9 | Chọn ngưỡng theo shadow; cổng bật ([MVP3 06 §1](../mvp3/06-scoring.md#cổng-bật-trọng-số), dùng lại công cụ T3.7 với "xét được" theo §8); câu mô tả `reasons.js`; phát hành minor với trọng số thật cho tín hiệu đã qua cổng | §4 | T4.8 + 2 tuần shadow | 2 | Mọi tín hiệu bật đã qua cổng bật, ghi lại ngưỡng |
| T4.10 | Chạy ma trận crawler và ma trận người thật (§8); DoD | §8 | T4.9 | 3 | DoD đạt |
| | **Tổng** (chưa tính thời gian chờ shadow) | | | **~15,5** | |

Thứ tự gợi ý: T4.7 (a) làm đầu tiên, song song với T4.2, T4.3 + T4.4, T4.5. T4.7 (b) sau T4.2. T4.1 ngay khi có `express-demo` public. T4.8 khi đủ T4.2–T4.5. Shadow MVP4 nên trùng shadow của MVP3 (chung QA, chung số liệu tuần).

### Nguồn lực cần chốt

| Mục | Cần trước | Người phụ trách | Thiếu thì |
|---|---|---|---|
| `express-demo` public (dùng chung với MVP2.1 T21.10 / MVP3 T3.1) | T4.1 | **chưa chốt** | Bỏ ca Firecrawl / Browser Use / cloud browser khỏi T4.1, T4.10, ghi lý do |
| Tài khoản anti-detect browser (GoLogin hoặc AdsPower, gói thấp nhất) | T4.1 | **chưa chốt** | Bỏ ca đó, ghi lý do |
| Proxy dân cư (dùng lại của MVP3 / MVP10 nếu có) | T4.1 | **chưa chốt** | Đo crawler từ IP datacenter, ghi rõ: kết quả lạc quan vì có `ip.datacenter` |
| Máy Windows chạy Parallels / VDI, máy có GPU rời, iPad (chế độ máy tính) | T4.5 | **chưa chốt** | Không được bật `client.gpu-mismatch` |

## 8. Kiểm thử & Definition of Done

- **Ma trận crawler:** `curl_cffi` (impersonate Chrome), `got-scraping`, Scrapy, Playwright headful đi theo danh sách URL (`page.goto` lần lượt), Camoufox, `nodriver`, anti-detect browser (GoLogin / AdsPower), Crawl4AI, Firecrawl (tự host), Browser Use. Thêm 3 **kịch bản né** (§1 "Không nhắm tới"): Crawlee / `got-scraping` xoay proxy + UA theo request, Playwright `goto` có `referer` cùng site, trình duyệt chặn script `bot-client`. Mỗi kịch bản tải ≥ 30 trang sản phẩm. Ít nhất 2 kịch bản giữ riêng, không chạy hằng ngày, báo cáo riêng.
- **Ma trận người thật (bổ sung cho MVP3):** trình duyệt tắt JS (NoScript, uBlock chặn script), Brave khiên mạnh, Firefox `resistFingerprinting`, Safari riêng tư (chống fingerprint nâng cao), Tor Browser, extension chống canvas fingerprint (CanvasBlocker), người mở nhiều trang từ bookmark / dán link từ chat, khôi phục tab sau khi khởi động lại trình duyệt, Windows trong Parallels trên Mac, VDI. Không được thành `bot`.
- **"Xét được" cho cổng bật:** `nav.direct-entry`: session có `navLoads ≥ 5`; `client.gpu-mismatch`: session có `renderer`. `html.no-assets` không có session nên dùng thay điều 2: tỷ lệ IP + UA của trình duyệt QA (tắt JS, bật JS) dính phải là 0.

**Số liệu nền & mục tiêu** (điền ở T4.1; tỷ lệ = `bot` + `suspicious`, riêng client HTTP tính tỷ lệ IP + UA có `html.no-assets`)

| Kịch bản | Nền (T4.1) | Mục tiêu | Tín hiệu kỳ vọng | Kết quả (T4.10) |
|---|---|---|---|---|
| `curl_cffi` impersonate Chrome | | | `html.no-assets` | |
| `got-scraping` | | | `html.no-assets` | |
| Scrapy | | | `html.no-assets`, `header.*` | |
| Playwright headful theo danh sách URL | | | `nav.direct-entry` | |
| Camoufox | | | `nav.direct-entry` | |
| `nodriver` | | | `nav.direct-entry` | |
| GoLogin / AdsPower | | | `client.gpu-mismatch` (chỉ khi hồ sơ khác hệ điều hành của máy) | |
| Crawl4AI | | | `nav.direct-entry` | |
| Firecrawl (tự host) | | | `nav.direct-entry`, `html.no-assets` | |
| Browser Use | | | `nav.direct-entry` | |
| Né: Crawlee / `got-scraping` xoay proxy + UA | | Không đặt (ghi nhận) | Không có; chỉ T4.7 (a) chặn | |
| Né: Playwright `goto` có `referer` | | Không đặt (ghi nhận) | Không có; chỉ T4.7 (a) chặn | |
| Né: trình duyệt chặn script `bot-client` | | Không đặt (ghi nhận) | Không có; chỉ T4.7 (a) chặn | |
| Nhóm giữ riêng (≥ 2 kịch bản) | | | | |

**Definition of Done**

- [ ] Tỷ lệ phát hiện trên ma trận crawler đạt mục tiêu T4.1 với các kịch bản có tín hiệu kỳ vọng đã bật; tín hiệu không qua cổng bật thì kịch bản phụ thuộc ghi "không áp dụng" kèm lý do. Không tín hiệu MVP4 nào được bật thì MVP4 **chưa** đạt DoD.
- [ ] Client HTTP giả header (3 kịch bản đầu) và 3 kịch bản né không lấy được dữ liệu giá trên `express-demo` khi bật công thức T4.7.
- [ ] Ma trận người thật không có ca nào lên `bot`; trình duyệt tắt JS **không** dính `html.no-assets`.
- [ ] Mỗi tín hiệu được bật có số liệu shadow và đã qua cổng bật.
- [ ] `bot-client` ≤ 10 KB gzip; bản `bot-server` cũ nhận beacon mới không lỗi.

## 9. Quyết định đã chốt trong tài liệu này

- (28/11/2026) MVP4 không chờ DoD của MVP3: cùng chạy shadow, minor bật trọng số lấy số sau MVP3 / MVP2.1.
- CSS mồi dùng đường dẫn cố định, không token có ký: HTML bị CDN cache thì token cũ làm người thật dính; token cũng không chặn được crawler đã chịu parse HTML ([01](01-asset-beacon.md#vì-sao-không-dùng-token)).
- Không làm luật "đi tuần tự id / số trang": người thật phân trang 1 → 2 → 3 cũng y hệt.
- Không dò font: tốn kích thước và là kỹ thuật fingerprint điển hình, dễ vướng pháp lý.
- Không làm tarpit / dữ liệu mồi trong package: tác động lên nội dung site là quyết định của site.
- (28/11/2026) T4.7 (a) là lớp bảo vệ chính, làm đầu tiên: A9 và A12 né được bằng cấu hình chung (§1 "Không nhắm tới"), còn API sau `middleware()` coi mọi request không có session hợp lệ là `unknown`.
- (28/11/2026) Giữ A12 dù né được bằng một tham số (`goto(url, { referer })`): chi phí ~2,5 ngày, và Crawl4AI, Firecrawl, Browser Use mặc định dùng `goto` không đặt referrer.
- (28/11/2026) Hoãn canvas (`client.canvas-noise`, T4.6): nhóm môi trường trọng số 30 nên không bao giờ góp vào `bot`; anti-detect browser cộng nhiễu theo seed cố định của hồ sơ thì hai lần vẽ ra cùng byte, không bắt được. Thiết kế giữ ở [03 §2](03-antidetect-consistency.md#2-canvas-có-nhiễu-clientcanvas-noise-cần-spike).

## 10. Rủi ro

| Rủi ro | Giảm thiểu |
|---|---|
| Crawler né A9 / A12 bằng cấu hình chung (tải mọi stylesheet, xoay UA / IP, đặt `referer`) | Giới hạn đã biết (§1 "Không nhắm tới"). Công thức T4.7 (a) đẩy dữ liệu quý ra sau clearance; 3 kịch bản né trong ma trận §8 kiểm điều này |
| Extension chặn CSS mồi vì tên đường dẫn | Đường dẫn mặc định trung tính (không chứa `bot`, `track`, `beacon`); kiểm tra với EasyList / uBlock ở T4.2 |
| Site đặt `Referrer-Policy: no-referrer` hoặc link nội bộ có `rel=noreferrer` làm mọi người thật dính `nav.direct-entry` | Chốt chặn theo site ([02 §2](02-navigation-pattern.md#2-server)); `rel=noreferrer` trên một phần link là giới hạn đã biết, ma trận người thật và cổng bật bắt |
| VDI / Parallels / remote desktop báo GPU lạ | Luật chỉ bắt cặp chắc chắn mâu thuẫn ([03 §1](03-antidetect-consistency.md#1-gpu-lệch-nền-tảng-clientgpu-mismatch)); ca ảo hoá nằm trong ma trận người thật |
| Bật trọng số MVP4 cùng lúc với MVP3 đẩy người thật lên `bot` (ví dụ `nav.direct-entry` 40 + `behavior.click-teleport` 50) | Điều 4 của cổng bật chấm chung mọi tín hiệu định bật của MVP2.1 / MVP3 / MVP4 |

## 11. Còn để ngỏ

- Có cho `html.no-assets` vào nhóm trực tiếp khi IP + UA đó **cũng** không có cookie `_bdc` (A8) không: hai bộ đếm độc lập cùng chỉ "không phải trình duyệt". Chờ số liệu shadow.
- Mẫu điều hướng thêm "thời gian ở mỗi trang" (dwell) từ beacon `leave`: chờ xem `nav.direct-entry` bắt được bao nhiêu trước.
- Làm lại canvas (T4.6) khi nào: khi có tài khoản anti-detect browser và số liệu T4.1 cho thấy anti-detect lọt nhiều mà `client.gpu-mismatch` không bắt.
