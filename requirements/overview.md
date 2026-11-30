# Bot Detection — Tổng quan kỹ thuật

Tài liệu liệt kê các kỹ thuật phát hiện bot, **chỗ chúng chạy** (package client, package server, hay phần riêng của Shopify), giới hạn và giai đoạn dự kiến làm.

- API của hai package: [packages.md](packages.md)
- Phạm vi MVP1: [mvp1/00-scope.md](mvp1/00-scope.md)
- Phần riêng của app Shopify: [shopify/00-integration.md](shopify/00-integration.md)

## 1. Sản phẩm

Hai package npm private dùng cho **mọi website**:

- `@phanthanhtungg/bot-client`: chạy trong trình duyệt, thu tín hiệu rồi gửi beacon về backend của site.
- `@phanthanhtungg/bot-server`: chạy trong backend Node của site, nhận beacon, chấm điểm session, trả nhãn bot (`human`, `suspicious`, `declared-bot`, `good-bot`, `bot`) kèm lý do.

Chủ website dùng nhãn này để biết bao nhiêu phần trăm traffic là bot, vì sao bị coi là bot, đơn hàng / form nào do bot gửi; từ MVP2 thì chặn được ở API của chính họ.

**App Shopify** (triển khai sau, [shopify/01-roadmap.md](shopify/01-roadmap.md)) là một bên dùng hai package: thêm app embed, app proxy, web pixel, cờ rủi ro đơn hàng, dashboard trong admin.

## 2. Hai môi trường chạy

| | Website tự host | Shopify |
|---|---|---|
| Request tải trang | Đi qua backend của site | Đi vào server Shopify, app **không thấy và không chặn được** |
| Nạp `bot-client` | Bundler hoặc thẻ `<script>` | App embed block (mặc định tắt, merchant phải bật) |
| Beacon về | `bot-server` trong backend của site, thường cùng domain | `bot-server` trong server app, qua CORS |
| Link bẫy | Route của site tại `trapPath` | App proxy `/apps/<subpath>/…`, kiểm tra chữ ký Shopify |
| Chặn bot | Được, ở API của site (`bot.middleware()`, MVP2) | Chỉ ở checkout bằng Shopify Function (lộ trình Shopify, cần đánh giá, [shopify/](shopify/01-roadmap.md)) |
| Riêng có | Thấy request trang: A8, A9, B4 làm được (chưa lên kế hoạch) | Web pixel ở checkout, cờ rủi ro đơn hàng, Shopify Flow, dữ liệu xuyên nhiều shop |

Chi tiết ràng buộc của Shopify (app proxy xoá cookie, pixel chạy trong web worker…): [shopify/00-integration.md](shopify/00-integration.md).

**Giới hạn không vượt qua được trên Shopify:** cào dữ liệu qua JSON công khai của shop (`/products.json`, `/collections/<handle>/products.json`, `/products/<handle>.js`) không đi qua HTML / JS và không chạm link bẫy → app không thấy. Không hứa với merchant phát hiện loại này.

## 3. Nguyên tắc

| Nguyên tắc | Vì sao |
|---|---|
| Chấm điểm, không phán quyết bằng một tín hiệu | Không tín hiệu đơn lẻ nào chắc chắn; nhiều tín hiệu yếu cộng lại đáng tin hơn |
| Tín hiệu môi trường / mạng không bao giờ mở khoá `bot` | VPN, VDI, máy ảo, DevTools đang mở, IP dùng chung đều có ở người thật; muốn thành `bot` thì bằng chứng trực tiếp phải ≥ 40 **và** đến từ ≥ 2 họ, hoặc một tín hiệu trực tiếp ≥ 70 ([mvp1/06](mvp1/06-scoring.md#nhóm-tín-hiệu)). Bộ đếm theo IP (session, checkout, thanh toán) luôn là môi trường; ngoại lệ có chủ đích duy nhất: `rate.single-page-sessions` ([mvp1/04 §4](mvp1/04-server-signals.md#4-tần-suất)) |
| Một sự việc chỉ tính một lần | Các tín hiệu cùng nguồn (UA bị sửa, khách mua nhanh) gộp thành họ, chỉ lấy tín hiệu nặng nhất ([mvp1/06](mvp1/06-scoring.md#họ-tín-hiệu)) |
| Không thấy dữ liệu ≠ sạch | Bot chặn script là hết beacon. Chỗ cần chặn (API của site) coi "không có session" là `unknown`, không phải `human` ([mvp2/00](mvp2/00-scope.md#botmiddleware)) |
| Tín hiệu khó giả nặng ký hơn tín hiệu dễ giả | UA ai cũng sửa được; dính bẫy, DNS của IP, dấu vết CDP thì khó |
| Không gắn nhầm bot tốt | Googlebot có chạy JS khi render trang → phải xác thực rồi tách riêng |
| Luôn lưu lý do (`reasons`) | Chủ website cần hiểu vì sao; dev cần để hiệu chỉnh |
| Không làm chậm website | Script nhỏ, chạy lúc rảnh, lỗi thì im lặng |
| Dữ liệu từ trình duyệt là không đáng tin | Payload có thể bị giả; mọi tín hiệu client chỉ là "lời khai" có trọng số |
| Luật nằm ở server | Package private chỉ giấu được mã server; mã client ai cũng đọc được trong trình duyệt ([packages §3](packages.md#3-phân-phối-private)) |
| Package không sở hữu DB | Bên dùng cung cấp store và nhận hook ([packages §5](packages.md#5-phanthanhtunggbot-server)) |

## 4. Các kỹ thuật và chỗ chạy

Cột "Chạy ở": **Client** = `bot-client` · **Server** = `bot-server` · **Shopify** = phần riêng của app Shopify.

| # | Kỹ thuật | Chạy ở | Bắt được | Độ khó né | Giai đoạn |
|---|---|---|---|---|---|
| A1 | Danh sách bot theo User-Agent (`isbot`) | Server | Bot tự khai có chạy JS | Rất dễ | MVP1 |
| A2 | Thư viện HTTP / headless trong UA | Server | Headless mặc định | Dễ | MVP1 |
| A3 | Header thiếu / mâu thuẫn với UA | Server | Trình duyệt bị sửa UA, client giả beacon | Trung bình | MVP1 |
| A4 | Thứ tự header | — | — | — | Không làm: client giả dùng `curl_cffi` / `curl-impersonate` sao chép đúng thứ tự header của Chrome; chỉ ghi `headerSig` làm dữ liệu ([mvp3/03](mvp3/03-header-order.md)) |
| A5 | Xác thực bot tốt: DNS (MVP1), dải IP công bố gồm cả AI crawler, chữ ký Web Bot Auth (MVP2) | Server | Bot giả Googlebot / GPTBot; tách bot thật | Rất khó | MVP1, MVP2 |
| A6 | Uy tín IP (datacenter theo dải IP cloud công bố + ASN, Tor, đổi ASN liên tục trong session) | Server | Bot chạy trên cloud, bot xoay proxy dân cư theo request | Trung bình | MVP2 |
| A7 | Tần suất (page view / phút theo session, beacon / phút theo IP) | Server | Crawler chạy JS | Trung bình | MVP1 |
| A8 | Không giữ cookie | Server | Scraper HTTP không giữ cookie (chỉ báo cáo) | Dễ | MVP2, chỉ tự host: `middleware({ html: { cookie: true } })` ([mvp2/00](mvp2/00-scope.md#middleware-trên-route-html)). Shopify: không làm được. ID chính vẫn nằm trong `localStorage` |
| A9 | Không tải tài nguyên (CSS mồi trên route HTML) | Server | Client HTTP giả header / TLS của Chrome không chạy JS (`curl_cffi`, `got-scraping`) | Dễ (tải mọi stylesheet; đổi UA / xoay IP theo request là mặc định của Crawlee / `got-scraping`) | MVP4, chỉ tự host ([mvp4/01](mvp4/01-asset-beacon.md)). Shopify: không làm được |
| A12 | Mẫu điều hướng: mọi trang đều vào thẳng, không qua link của site | Client + Server | Crawler chạy trình duyệt đi theo danh sách URL, kể cả anti-detect | Dễ (`page.goto(url, { referer })`, một tham số) | MVP4 ([mvp4/02](mvp4/02-navigation-pattern.md)) |
| A10 | Fingerprint TLS / HTTP2 | — | — | — | Không làm: TLS thường do CDN / load balancer terminate |
| A11 | Lộ IP thật qua WebRTC (STUN) | Client + Server | Proxy dân cư giữ cố định IP | Trung bình (anti-detect browser giả được) | MVP10, tuỳ chọn, cần pháp lý ([mvp10/02](mvp10/02-webrtc-proxy.md)) |
| B1 | Link bẫy | Client + Server | Crawler đi theo link (kể cả không chạy JS) | Khó | MVP1 |
| B3 | Bẫy robots.txt (đường dẫn chỉ khai trong `Disallow`, không trang nào trỏ tới) | Server | Bot đọc robots.txt rồi cố tình vi phạm | Khó | MVP1 ([mvp1/05](mvp1/05-honeypot.md#bẫy-robotstxt)) |
| B2 | Field bẫy trong form | Client | Bot spam form | Trung bình | MVP2 |
| B4 | Proof-of-work + clearance gắn session | Client + Server | Tăng chi phí cho bot giả beacon / gọi API hàng loạt; thay CAPTCHA bên thứ ba cho `unknown` / `suspicious` | Trung bình (chỉ tăng chi phí) | MVP2, chỉ tự host ([mvp2/03](mvp2/03-challenge.md)). Shopify: không áp dụng |
| C1 | Cờ automation (`navigator.webdriver`, `cdc_*`, `__playwright__binding__`…) | Client | Selenium, Puppeteer, Playwright chưa che giấu | Trung bình | MVP1 |
| C2 | Phát hiện CDP | Client | Puppeteer/Playwright kể cả bản stealth | Khó | MVP1 |
| C3 | Môi trường bất thường (WebGL phần mềm, `outerWidth = 0`, thiếu `window.chrome`…) | Client | Trình duyệt headless | Trung bình | MVP1 |
| C3b | UA trong JS khác UA trong header | Client + Server | Bot sửa UA không đồng bộ | Trung bình | MVP1 |
| C3c | Timezone lệch quốc gia của IP | Client + Server | Bot dùng proxy nước khác | Trung bình | MVP2 |
| C3d | API bị sửa (getter không native) & lệch giữa window / Web Worker | Client | Stealth plugin, script vá thuộc tính `navigator` | Khó | MVP1 ([mvp1/02](mvp1/02-client-signals.md#c3d--api-bị-sửa--lệch-ngữ-cảnh-beacon-load)) |
| C3e | Nhất quán của anti-detect browser (GPU lệch nền tảng, canvas có nhiễu mỗi lần đọc) | Client + Server | GoLogin, AdsPower, Camoufox | Khó | MVP4 phần GPU; canvas hoãn ([mvp4/03](mvp4/03-antidetect-consistency.md)) |
| C4 | Fingerprint nhất quán — **xuyên nhiều site** | Client + Server | Bot farm, bot đi càn nhiều site | Khó | MVP10, chỉ có nghĩa với bên vận hành nhiều site (app Shopify), cần pháp lý ([mvp10/01](mvp10/01-cross-shop.md)) |
| C5a | Hành vi tóm tắt (có / không tương tác, event `isTrusted = false`) | Client | Bot không giả tương tác | Trung bình | MVP1 |
| C5b | Hành vi chi tiết (quỹ đạo chuột, nhịp phím) | Client | Bot tinh vi | Rất khó | MVP3 |
| C5c | Dấu vết input do CDP tạo (toạ độ màn hình, `movementX/Y`) | Client | Bot dùng `ghost-cursor` / chuột giả lập qua CDP | Khó | MVP3, cần spike ([mvp3/02](mvp3/02-behavior-detail.md)) |
| D1 | Chấm điểm có trọng số theo session | Server | Tổng hợp | — | MVP1 |
| D2 | Mô hình ML | Server | Tổng hợp | — | MVP11 |
| M1 | Middleware gắn nhãn cho request API của site, cho phép chặn | Server | Bot gọi login / đăng ký / thêm giỏ, kể cả HTTP thô không chạy JS | — | MVP2 |
| M2 | Tín hiệu theo tài khoản ở login (`reportOutcome`) | Server | Dò mật khẩu phân tán qua nhiều IP | Trung bình | MVP2 ([mvp2/05](mvp2/05-account-signals.md)) |
| E1 | Gắn cờ rủi ro lên đơn hàng (nối đơn ↔ session qua cart attribute + webhook `orders/create`; đơn không có session thì chạy `checkRequest()` trên IP / UA của đơn) | Shopify | Đơn do bot đặt, kể cả bot checkout qua API không tải script | — | MVP1. Site tự host tự làm bằng `getVerdict()` / `checkRequest()` |
| E2 | Tốc độ thêm giỏ / checkout bất thường | Shopify | Bot gom hàng | Trung bình | MVP2 |
| E3 | Trigger Shopify Flow ("phát hiện đơn bot") | Shopify | Để merchant tự động huỷ / tag đơn | — | MVP2 |
| E4 | Chặn ở bước checkout bằng Shopify Function | Shopify | Bot đặt hàng | Bot tự sửa được cờ trong cart | Lộ trình Shopify, cần đánh giá ([shopify/](shopify/01-roadmap.md)); không thuộc MVP3 của package |

## 5. Ghi chú kỹ thuật

**ID trong `localStorage` thay cho cookie (A8).** Dùng được ở cả hai môi trường (trên Shopify, cookie bên thứ ba bị chặn và app proxy xoá cookie). `bot-client` tự sinh `visitorId` (`localStorage`) và `sessionId` (`sessionStorage`).

**Link bẫy (B1).** `bot-client` chèn link ẩn trỏ tới `trapPath`, mang `sessionId` của trang: bot JS bấm vào bị gắn đúng session của nó (100). Site đặt thêm link tĩnh trong HTML để bắt bot không chạy JS; link tĩnh chỉ cho cờ theo IP + UA (40), vì người thật dùng chung IP với crawler là chuyện thường. Đây là cách duy nhất thấy bot không chạy JS khi server không thấy request trang (Shopify). Chi tiết: [mvp1/05](mvp1/05-honeypot.md).

**C2 — phát hiện CDP.** Khi công cụ tự động hoá điều khiển Chrome qua DevTools Protocol, các lệnh `console.*` bị serialize để gửi về công cụ, nên getter cài trên object được log sẽ bị gọi. Kích hoạt cả khi người dùng mở DevTools → chỉ cộng điểm. Cách kinh điển (getter trên `stack` của `Error`) đã bị V8 vá từ 5/2025 → phải spike biến thể còn chạy trước khi code ([mvp1/02](mvp1/02-client-signals.md#c2--phát-hiện-cdp-beacon-load)).

**C3b — so UA hai phía.** Client gửi `navigator.userAgent`; server so với header `User-Agent` của chính beacon đó.

**C4 xuyên site.** Cùng một fingerprint / IP bị gắn bot ở site A là tín hiệu cho site B. Chỉ bên vận hành `bot-server` cho nhiều site (app Shopify) mới có dữ liệu này; site tự host đơn lẻ thì không.

**M1 — middleware.** `bot-client` gắn `X-Bot-Session` vào `fetch` của site, và ghi cookie first-party cho request không gắn được header (form POST). Middleware tra nhãn session (chỉ khi cùng UA / ASN với request), chạy luật UA / header / tần suất trên chính request API, và **luôn** gắn `req.bot`; không có session hợp lệ → `type: 'unknown'`. Nhờ vậy bắt được cả bot gọi HTTP thô không chạy JS. Site tự quyết định chặn / challenge ở route nào, và loại webhook / app mobile ra bằng `skip`. Chỉ có ở môi trường tự host, vì trên Shopify request không đi qua server app.

Các kỹ thuật A1–A7, C1, C3, C5, D1, D2 áp lên **beacon** ở cả hai môi trường.

## 6. Thư viện & dịch vụ tham khảo

**Dùng trong MVP1**

| Tên | License | Dùng ở | Liên quan |
|---|---|---|---|
| `isbot` | Unlicense | Server | A1 |
| `ai.robots.txt` (`robots.json`) | MIT | Server (dữ liệu, sinh lúc build) | Token AI crawler cho A1 / A5 |
| CreepJS | MIT | Client (tham chiếu mã nguồn, không nhúng) | C3d |
| `@fingerprintjs/botd` (BotD) | MIT | Client | C1, C3 — nhúng nếu vừa ngân sách kích thước, không thì tham chiếu mã nguồn |
| `rate-limiter-flexible` | ISC | Server | A7, giới hạn ingest — bản memory, sau đổi Redis cùng API |
| `lru-cache` | BlueOak-1.0.0 | Server | Cache DNS, cờ bẫy, `memoryStore` |
| `ajv` | MIT | Server | Validate payload beacon |
| `esbuild` | MIT | Build | Build client ESM + IIFE |
| `@shopify/shopify-app-express` | MIT | Shopify | OAuth, session, webhook, chữ ký app proxy |
| `@shopify/web-pixels-extension` | — | Shopify | E2 (MVP2) |

**Dùng ở giai đoạn sau**

| Tên | License | Liên quan |
|---|---|---|
| MaxMind GeoLite2 ASN / Country + `@maxmind/geoip2-node` | Dữ liệu theo điều khoản MaxMind (bên dùng tự tải, không đóng vào package); thư viện Apache-2.0 | A6, C3c |
| Danh sách dải IP bot do Google, Bing, Apple, OpenAI, Perplexity công bố (JSON) | Công khai | Mở rộng A5 (MVP2); so khớp bằng `net.BlockList` có sẵn trong Node |
| CrowdSec | Agent mã nguồn mở; xem điều khoản dữ liệu | A6 |
| DB-IP Lite ASN / Country (`.mmdb`) | CC BY 4.0 (ghi nguồn) | A6, C3c — mặc định khi bên dùng không có GeoLite2 (MVP2) |
| Dải IP cloud công bố (AWS, GCP, Azure, Oracle, DigitalOcean…) | Công khai | A6 (MVP2), so khớp bằng `net.BlockList` |
| ALTCHA | MIT | B4 — tham chiếu giao thức PoW; package tự cài bằng `node:crypto` (MVP2) |
| `web-bot-auth` (Cloudflare) | Kiểm tra khi dùng; chỉ tham chiếu, kiểm chữ ký bằng `node:crypto` | A5 (MVP2) |
| HIBP Pwned Passwords (range API) | Miễn phí | README gợi ý cho login, bên dùng tự làm (MVP2) |
| scikit-learn `IsolationForest` | BSD-3 | Nội bộ, tìm bot luật bỏ sót (MVP11) |
| `@fingerprintjs/fingerprintjs` | MIT (bản 5.x; license từng đổi giữa các bản lớn — kiểm tra lại khi dùng) | C4 |

**Công cụ test bot:** Puppeteer, Playwright, Selenium, `puppeteer-extra-plugin-stealth` (MIT, không cập nhật từ 2023), `rebrowser-patches` (MIT) và `patchright` (Apache-2.0) — hai công cụ sau vá đúng lỗ hổng CDP mà C2 dựa vào. Thêm: `nodriver`, SeleniumBase UC, `undetected-chromedriver`; Camoufox (anti-detect nhân Firefox, C2 không áp dụng); anti-detect browser (Multilogin, GoLogin, AdsPower — bot gom hàng dùng nhiều); `curl_cffi` (giả request với header và TLS giống Chrome); AI agent (Browser Use, Stagehand…); `zendriver`, `botasaurus`; cloud browser có sẵn stealth + proxy dân cư (Browserbase, Steel).

**Không dùng:** `ua-parser-js` 2.x (AGPL-3.0, không hợp package thương mại đóng nguồn) — dùng regex hoặc `bowser` (MIT). Anubis, SafeLine và các WAF/proxy khác: là sản phẩm đứng chắn trước traffic, khác hướng của package (nhúng vào site) và không áp được cho Shopify. mCaptcha (AGPL-3.0). JA4+ ngoài JA4 gốc (FoxIO License, hạn chế thương mại) — JA4 gốc (BSD-3) bên dùng tự tính ở nginx / HAProxy rồi nạp qua `extraSignals`.

## 7. Lộ trình

| Giai đoạn | Package (mọi website) | Shopify | Chi tiết |
|---|---|---|---|
| **MVP1** | Client (C1, C2, C3, C3b, C3d, C5a) · Server (A1, A2, A3, A5, A7, D1) · Link bẫy (B1), bẫy robots.txt (B3) · Adapter Express, `memoryStore`, site demo | App embed, app proxy, dashboard, cờ đơn hàng (E1) qua cart attribute + webhook | [mvp1/](mvp1/00-scope.md) |
| **MVP2** | A6 (+ dải IP cloud), C3c · A5 theo dải IP (gồm AI crawler) + Web Bot Auth · B2 · B4 PoW + clearance · M1 middleware (+ cookie, `skip`) · M2 tín hiệu theo tài khoản · A8 (route HTML) · gắn session với trình duyệt · Redis · hook dữ liệu cho MVP3 | Web pixel, E2, E3, uy tín IP trên đơn không có session | [mvp2/](mvp2/00-scope.md) |
| **MVP3** | C5b, C5c (làm được ngay, không chờ pháp lý / nhãn) | — (E4 theo lộ trình riêng ở [shopify/](shopify/01-roadmap.md)) | [mvp3/](mvp3/00-scope.md) |
| **MVP4** | Chống cào nội dung: công thức chặn cào trên `express-demo` (lớp chính) · A9 CSS mồi, A12 mẫu điều hướng, C3e GPU | — | [mvp4/](mvp4/00-scope.md) |
| **MVP10** | C4 xuyên site (bên vận hành nhiều site) · A11 WebRTC (tuỳ chọn) · hiệu chỉnh trọng số từ nhãn — cần pháp lý, ≥ 200 site hoặc ≥ 8 tuần nhãn | C4 xuyên shop | [mvp10/](mvp10/00-scope.md) |
| **MVP11** | D2 mô hình ML (GBDT) · phát hiện bất thường không nhãn (nội bộ) | Mô hình riêng từ traffic Shopify | [mvp11/](mvp11/00-scope.md) |

MVP1–4, MVP10–11 chỉ gồm cột **Package**, kiểm thử trên `express-demo`. Cột **Shopify** triển khai sau, theo [shopify/01-roadmap.md](shopify/01-roadmap.md), không nằm trong DoD của MVP nào.
