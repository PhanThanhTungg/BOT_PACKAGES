# Bot Detection — Tổng quan kỹ thuật

Tài liệu liệt kê các kỹ thuật phát hiện bot, **chỗ chúng chạy** (package client, package server, hay phần riêng của Shopify), giới hạn và giai đoạn dự kiến làm.

- API của hai package: [packages.md](packages.md)
- Phạm vi MVP1: [mvp1/00-scope.md](mvp1/00-scope.md)
- Phần riêng của app Shopify: [shopify/00-integration.md](shopify/00-integration.md)

## 1. Sản phẩm

Hai package npm private dùng cho **mọi website**:

- `@tung/bot-client`: chạy trong trình duyệt, thu tín hiệu rồi gửi beacon về backend của site.
- `@tung/bot-server`: chạy trong backend Node của site, nhận beacon, chấm điểm session, trả nhãn bot (`human`, `suspicious`, `declared-bot`, `good-bot`, `bot`) kèm lý do.

Chủ website dùng nhãn này để biết bao nhiêu phần trăm traffic là bot, vì sao bị coi là bot, đơn hàng / form nào do bot gửi; từ MVP2 thì chặn được ở API của chính họ.

**App Shopify** là một bên dùng hai package: thêm app embed, app proxy, web pixel, cờ rủi ro đơn hàng, dashboard trong admin.

## 2. Hai môi trường chạy

| | Website tự host | Shopify |
|---|---|---|
| Request tải trang | Đi qua backend của site | Đi vào server Shopify, app **không thấy và không chặn được** |
| Nạp `bot-client` | Bundler hoặc thẻ `<script>` | App embed block (mặc định tắt, merchant phải bật) |
| Beacon về | `bot-server` trong backend của site, thường cùng domain | `bot-server` trong server app, qua CORS |
| Link bẫy | Route của site tại `trapPath` | App proxy `/apps/<subpath>/…`, kiểm tra chữ ký Shopify |
| Chặn bot | Được, ở API của site (`bot.middleware()`, MVP2) | Chỉ ở checkout bằng Shopify Function (MVP3, cần đánh giá) |
| Riêng có | Thấy request trang: A8, A9, B4 làm được (chưa lên kế hoạch) | Web pixel ở checkout, cờ rủi ro đơn hàng, Shopify Flow, dữ liệu xuyên nhiều shop |

Chi tiết ràng buộc của Shopify (app proxy xoá cookie, pixel chạy trong web worker…): [shopify/00-integration.md](shopify/00-integration.md).

## 3. Nguyên tắc

| Nguyên tắc | Vì sao |
|---|---|
| Chấm điểm, không phán quyết bằng một tín hiệu | Không tín hiệu đơn lẻ nào chắc chắn; nhiều tín hiệu yếu cộng lại đáng tin hơn |
| Tín hiệu khó giả nặng ký hơn tín hiệu dễ giả | UA ai cũng sửa được; dính bẫy, DNS của IP, dấu vết CDP thì khó |
| Không gắn nhầm bot tốt | Googlebot có chạy JS khi render trang → phải xác thực rồi tách riêng |
| Luôn lưu lý do (`reasons`) | Chủ website cần hiểu vì sao; dev cần để hiệu chỉnh |
| Không làm chậm website | Script nhỏ, chạy lúc rảnh, lỗi thì im lặng |
| Dữ liệu từ trình duyệt là không đáng tin | Payload có thể bị giả; mọi tín hiệu client chỉ là "lời khai" có trọng số |
| Luật nằm ở server | Package private chỉ giấu được mã server; mã client ai cũng đọc được trong trình duyệt ([packages §3](packages.md#3-phân-phối-private)) |
| Package không sở hữu DB | Bên dùng cung cấp store và nhận hook ([packages §5](packages.md#5-tungbot-server)) |

## 4. Các kỹ thuật và chỗ chạy

Cột "Chạy ở": **Client** = `bot-client` · **Server** = `bot-server` · **Shopify** = phần riêng của app Shopify.

| # | Kỹ thuật | Chạy ở | Bắt được | Độ khó né | Giai đoạn |
|---|---|---|---|---|---|
| A1 | Danh sách bot theo User-Agent (`isbot`) | Server | Bot tự khai có chạy JS | Rất dễ | MVP1 |
| A2 | Thư viện HTTP / headless trong UA | Server | Headless mặc định | Dễ | MVP1 |
| A3 | Header thiếu / mâu thuẫn với UA | Server | Trình duyệt bị sửa UA, client giả beacon | Trung bình | MVP1 |
| A4 | Thứ tự header | Server | Client HTTP giả beacon | Trung bình | MVP3 |
| A5 | Xác thực bot tốt bằng DNS | Server | Bot giả Googlebot; tách Googlebot thật | Rất khó | MVP1 |
| A6 | Uy tín IP (datacenter, ASN, Tor) | Server | Bot chạy trên cloud | Trung bình | MVP2 |
| A7 | Tần suất (page view / phút theo session, beacon / phút theo IP) | Server | Crawler chạy JS | Trung bình | MVP1 |
| A8 | Không giữ cookie | — | — | — | Shopify: không làm được. Tự host: làm được, chưa lên kế hoạch. Hiện dùng ID trong `localStorage` |
| A9 | Không tải tài nguyên | — | — | — | Shopify: không làm được. Tự host: làm được, chưa lên kế hoạch |
| A10 | Fingerprint TLS / HTTP2 | — | — | — | Không làm: TLS thường do CDN / load balancer terminate |
| B1 | Link bẫy | Client + Server | Crawler đi theo link (kể cả không chạy JS) | Khó | MVP1 |
| B2 | Field bẫy trong form | Client | Bot spam form | Trung bình | MVP2 |
| B4 | JS challenge / proof-of-work | — | — | — | Shopify: không áp dụng. Tự host: chưa lên kế hoạch |
| C1 | Cờ automation (`navigator.webdriver`, `cdc_*`, `__playwright__binding__`…) | Client | Selenium, Puppeteer, Playwright chưa che giấu | Trung bình | MVP1 |
| C2 | Phát hiện CDP | Client | Puppeteer/Playwright kể cả bản stealth | Khó | MVP1 |
| C3 | Môi trường bất thường (WebGL phần mềm, `outerWidth = 0`, thiếu `window.chrome`…) | Client | Trình duyệt headless | Trung bình | MVP1 |
| C3b | UA trong JS khác UA trong header | Client + Server | Bot sửa UA không đồng bộ | Trung bình | MVP1 |
| C3c | Timezone lệch quốc gia của IP | Client + Server | Bot dùng proxy nước khác | Trung bình | MVP2 |
| C4 | Fingerprint nhất quán — **xuyên nhiều site** | Client + Server | Bot farm, bot đi càn nhiều site | Khó | MVP3, chỉ có nghĩa với bên vận hành nhiều site (app Shopify) |
| C5a | Hành vi tóm tắt (có / không tương tác, event `isTrusted = false`) | Client | Bot không giả tương tác | Trung bình | MVP1 |
| C5b | Hành vi chi tiết (quỹ đạo chuột, nhịp phím) | Client | Bot tinh vi | Rất khó | MVP3 |
| D1 | Chấm điểm có trọng số theo session | Server | Tổng hợp | — | MVP1 |
| D2 | Mô hình ML | Server | Tổng hợp | — | MVP3 |
| M1 | Middleware gắn nhãn cho request API của site, cho phép chặn | Server | Bot gọi login / đăng ký / thêm giỏ | — | MVP2 |
| E1 | Gắn cờ rủi ro lên đơn hàng | Shopify | Đơn do bot đặt | — | MVP1. Site tự host tự làm bằng `getVerdict()` |
| E2 | Tốc độ thêm giỏ / checkout bất thường | Shopify | Bot gom hàng | Trung bình | MVP2 |
| E3 | Trigger Shopify Flow ("phát hiện đơn bot") | Shopify | Để merchant tự động huỷ / tag đơn | — | MVP2 |
| E4 | Chặn ở bước checkout bằng Shopify Function | Shopify | Bot đặt hàng | Bot tự sửa được cờ trong cart | MVP3, cần đánh giá |

## 5. Ghi chú kỹ thuật

**ID trong `localStorage` thay cho cookie (A8).** Dùng được ở cả hai môi trường (trên Shopify, cookie bên thứ ba bị chặn và app proxy xoá cookie). `bot-client` tự sinh `visitorId` (`localStorage`) và `sessionId` (`sessionStorage`).

**Link bẫy (B1).** `bot-client` chèn link ẩn trỏ tới `trapPath`; site đặt thêm link tĩnh trong HTML để bắt bot không chạy JS. Đây là cách duy nhất thấy bot không chạy JS khi server không thấy request trang (Shopify). Chi tiết: [mvp1/05](mvp1/05-honeypot.md).

**C2 — phát hiện CDP.** Khi công cụ tự động hoá điều khiển Chrome qua DevTools Protocol, các lệnh `console.*` bị serialize để gửi về công cụ, nên getter cài trên object được log sẽ bị gọi. Kích hoạt cả khi người dùng mở DevTools → chỉ cộng điểm. Hành vi có thể đổi theo phiên bản Chrome → kiểm tra lại khi code.

**C3b — so UA hai phía.** Client gửi `navigator.userAgent`; server so với header `User-Agent` của chính beacon đó.

**C4 xuyên site.** Cùng một fingerprint / IP bị gắn bot ở site A là tín hiệu cho site B. Chỉ bên vận hành `bot-server` cho nhiều site (app Shopify) mới có dữ liệu này; site tự host đơn lẻ thì không.

**M1 — middleware.** `bot-client` gắn `X-Bot-Session` vào `fetch` của site; middleware tra nhãn session và gắn `req.bot`. Site tự quyết định chặn ở route nào. Chỉ có ở môi trường tự host, vì trên Shopify request không đi qua server app.

Các kỹ thuật A1–A7, C1, C3, C5, D1, D2 áp lên **beacon** ở cả hai môi trường.

## 6. Thư viện & dịch vụ tham khảo

**Dùng trong MVP1**

| Tên | License | Dùng ở | Liên quan |
|---|---|---|---|
| `isbot` | Unlicense | Server | A1 |
| `@fingerprintjs/botd` (BotD) | MIT | Client | C1, C3 — nhúng nếu vừa ngân sách kích thước, không thì tham chiếu mã nguồn |
| `rate-limiter-flexible` | ISC | Server | A7, giới hạn ingest — bản memory, sau đổi Redis cùng API |
| `lru-cache` | BlueOak-1.0.0 | Server | Cache DNS, cờ bẫy, `memoryStore` |
| `ajv` | MIT | Server | Validate payload beacon |
| `esbuild` | MIT | Build | Build client ESM + IIFE |
| `@shopify/shopify-app-express` | MIT | Shopify | OAuth, session, webhook, chữ ký app proxy |
| `@shopify/web-pixels-extension` | — | Shopify | E1, E2 |

**Dùng ở giai đoạn sau**

| Tên | License | Liên quan |
|---|---|---|
| MaxMind GeoLite2 ASN / Country + `@maxmind/geoip2-node` | Dữ liệu theo điều khoản MaxMind (bên dùng tự tải, không đóng vào package); thư viện Apache-2.0 | A6, C3c |
| Danh sách IP bot do Google, Bing, OpenAI công bố | Công khai | Mở rộng A5 |
| CrowdSec | Agent mã nguồn mở; xem điều khoản dữ liệu | A6 |
| `@fingerprintjs/fingerprintjs` | MIT (bản 5.x; license từng đổi giữa các bản lớn — kiểm tra lại khi dùng) | C4 |

**Công cụ test bot:** Puppeteer, Playwright, Selenium, `puppeteer-extra-plugin-stealth` (MIT, không cập nhật từ 2023), `rebrowser-patches` (MIT) và `patchright` (Apache-2.0) — hai công cụ sau vá đúng lỗ hổng CDP mà C2 dựa vào.

**Không dùng:** `ua-parser-js` 2.x (AGPL-3.0, không hợp package thương mại đóng nguồn) — dùng regex hoặc `bowser` (MIT). Anubis, SafeLine và các WAF/proxy khác: là sản phẩm đứng chắn trước traffic, khác hướng của package (nhúng vào site) và không áp được cho Shopify.

## 7. Lộ trình

| Giai đoạn | Package (mọi website) | Shopify | Chi tiết |
|---|---|---|---|
| **MVP1** | Client (C1, C2, C3, C3b, C5a) · Server (A1, A2, A3, A5, A7, D1) · Link bẫy (B1) · Adapter Express, `memoryStore`, site demo | App embed, app proxy, dashboard, cờ đơn hàng (E1) | [mvp1/](mvp1/00-scope.md) |
| **MVP2** | A6, C3c · B2 · M1 middleware · chống giả payload · Redis · hook dữ liệu cho MVP3 | E2, E3, API nhãn bot cho app khác | [mvp2/](mvp2/00-scope.md) |
| **MVP3** | C5b · A4 · D2 | C4 xuyên shop · E4 | [mvp3/](mvp3/00-scope.md) |
