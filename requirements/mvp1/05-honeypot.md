# 05 — Link bẫy

> Package: `bot-client` chèn link, `bot-server` xử lý qua `trapHit()` / `expressHandlers().trap`.

## Mục đích

Thấy được bot **không chạy JS** (crawler, scraper thuần HTTP), vì client ([01](01-storefront-script.md)) không chạy trong các bot đó. Đồng thời là tín hiệu gần như chắc chắn cho bot có chạy JS: người thật không nhìn thấy link nên không bao giờ bấm vào.

Khi `bot-server` không thấy request trang (site tĩnh trên CDN, nền tảng hosted), đây là cách **duy nhất** thấy bot không chạy JS. Site có backend thấy request trang còn làm thêm được ở đó (overview A8, A9; MVP2 có `middleware({ html: true })`).

## Cơ chế

1. Bên dùng mount route bẫy: `GET <trapPath>/:siteId/:token` → `expressHandlers(bot).trap` (hoặc tự gọi `bot.trapHit()`). `trapPath` không nên chứa chữ `bot`, `trap`, `honeypot`: scraper có thể lọc link theo tên.
2. Client chèn một link ẩn vào cuối `<body>`, trỏ tới `<trapPath>/<siteId>/<sessionId>`.
   - `rel="nofollow"`, ẩn bằng CSS (đẩy ra ngoài màn hình), `aria-hidden="true"`, `tabindex="-1"`.
   - Token là `sessionId` của chính trang, nên lượt gọi link chỉ ra **đúng session đã bấm**, không phải "ai đó cùng IP".
   - Cách ẩn chọn ngẫu nhiên mỗi page view trong ≥ 3 cách (đẩy ra ngoài màn hình; `clip-path: inset(50%)` kích thước 1 px; nằm trong khung `overflow: hidden` kích thước 0), để scraper không lọc được bằng một mẫu CSS cố định. Không dùng cách nào người thật bấm nhầm được (ví dụ `opacity: 0` trên vùng bấm được). Bot kiểm tra vùng hiển thị (`checkVisibility()`, `getBoundingClientRect`) trước khi bấm vẫn né được — giới hạn đã biết; link bẫy chủ yếu bắt crawler đi theo mọi link.
3. **Bot không chạy JS không thấy link do JS chèn** → site đặt **thêm** một link tĩnh trong template HTML của mình. Tài liệu package cung cấp snippet:
   ```html
   <a href="/bd/t/site_123/s" rel="nofollow" aria-hidden="true" tabindex="-1"
      style="position:absolute;left:-9999px;top:auto">&#8203;</a>
   ```
   Link tĩnh dùng token cố định (`s`).
4. Crawler đi theo link → request tới route bẫy của site.

## Xử lý ở server (`trapHit({ siteId, ip, ua, token })`)

1. Adapter Express lấy `siteId`, `token` từ route, IP từ `req.ip` (cần `trust proxy` đúng như [03](03-ingest-api.md#lấy-ip)), UA từ header `User-Agent`. Không cần chữ ký: request đi thẳng vào backend của site.
2. Request có header `Sec-Purpose` / `Purpose` chứa `prefetch` (trình duyệt prefetch / prerender theo Speculation Rules), `X-Purpose: preview` (Safari Top Hit) hoặc `X-Moz: prefetch` (Firefox) → adapter trả `404`, không gọi `trapHit`. Làm y như vậy với request có `Sec-Fetch-Dest` khác `document` (thiếu header thì vẫn tính): fetch / XHR (`empty`) là script prefetch của site — Quicklink trên Safari (không có `rel=prefetch`) prefetch link trong màn hình bằng XHR, không có `Sec-Purpose`; bấm link thật luôn là `document`. Và với request có `Sec-Fetch-Site: cross-site`: URL bẫy bị nhúng hoặc điều hướng tới từ site khác ([§Rủi ro](#rủi-ro-dương-tính-giả)). Crawler đi theo link trong trang gửi `same-origin`, mở thẳng URL gửi `none`, thư viện HTTP không gửi header này → vẫn tính. Bên dùng tự gọi `trapHit` thì tự làm bước này.
3. `resolveSite(siteId)` trả `null` → trả `404`, không ghi.
4. UA tự nhận bot tốt → xác thực như [04 §3](04-server-signals.md#3-xác-thực-bot-tốt-bằng-dns). Đã xác thực → gọi `onTrapHit` với `verified = true`, **không** gắn cờ.
5. Còn lại: ghi cờ rồi gọi `onTrapHit({ siteId, ip, ua, source, verified: false })`. `source`: `js` (token là UUID), `robots` (token `r`, [§Bẫy robots.txt](#bẫy-robotstxt)), `static` (còn lại).

   | Cờ | Khi nào | Khoá (`lru-cache`, TTL 24 giờ) | Tín hiệu |
   |---|---|---|---|
   | Session | `token` là UUID (link do JS chèn) | `siteId + token`, lưu kèm `hash(ua)` | `honeypot.link` (100) cho đúng session đó, chỉ khi UA khớp. Session đã có → cộng ngay và chấm lại; chưa có → chờ beacon kế tiếp |
   | IP + UA | Mọi lượt | `siteId + ip + hash(ua)`; không có UA thì `siteId + ip`, TTL 1 giờ | `honeypot.ip-ua` (40, nhóm môi trường) cho session **khác** khớp khoá |

6. Trả `404` với body rỗng (như trang không tồn tại), `Cache-Control: no-store`, không đặt cookie.

Cờ chỉ có hiệu lực **trong cùng site**. Dùng cờ bẫy của site này cho site khác là chuyện xuyên site (MVP10, C4).

**Vì sao cờ IP + UA chỉ 40:** scraper luôn dùng UA phổ biến nhất (Chrome Windows bản mới). Người thật chung IP với nó (CGNAT di động, văn phòng, máy đang bị dùng làm proxy dân cư) và chung UA đó sẽ dính. Để 100 thì kẻ xấu chỉ cần gọi link bẫy từ một IP CGNAT là biến cả dải người dùng thành `bot` trong 24 giờ.

**Vì sao cờ session cần UA khớp:** ai đoán / lấy được `sessionId` của người khác cũng không gắn cờ oan được bằng `curl`.

## Dùng kết quả

- **Bot không chạy JS:** chỉ xuất hiện qua `onTrapHit` → bên dùng lưu lại để báo cáo "crawler phát hiện bằng bẫy" (số lượt, IP / UA hàng đầu).
- **Bot có chạy JS:** bấm link do JS chèn → session của nó có `honeypot.link` (100) → `bot` ([04 §5](04-server-signals.md#5-cờ-bẫy)). Session mới của nó (tab / context mới) từ cùng IP + UA nhận `honeypot.ip-ua` (40), cộng với tín hiệu khác.

## robots.txt

Bot tốt vẫn có thể đi theo link (`nofollow` chỉ là gợi ý) → xử lý bằng xác thực ở bước 4. Tài liệu package khuyên site thêm `Disallow: <trapPath>/` vào `robots.txt`: bot tốt tuân thủ sẽ không vào, bot xấu thường bỏ qua `robots.txt` nên vẫn dính. Không bắt buộc.

## Bẫy robots.txt

Site khai thêm trong `robots.txt` một dòng `Disallow: <trapPath>/<siteId>/r` mà **không trang nào trỏ tới**. Chỉ ai đọc `robots.txt` rồi cố tình vào đúng đường bị cấm mới gọi tới URL này: bot tốt tuân thủ không vào, người thật không biết URL. Bắt được cả crawler không chạy JS và không đi theo link ẩn.

- Token `r` xử lý như link tĩnh (`s`): cờ IP + UA (`honeypot.ip-ua`, 40, môi trường), `onTrapHit` nhận `source = 'robots'` để bên dùng báo cáo riêng.
- Dùng cùng route bẫy, không thêm API. README cung cấp dòng mẫu. Không bắt buộc.

## Rủi ro dương tính giả

| Nguồn | Giảm thiểu |
|---|---|
| Extension prefetch mọi link trên trang | Hiếm; theo dõi tỷ lệ `honeypot.link` trên session có tương tác thật |
| Speculation Rules / prefetch của site | Request prefetch mang `Sec-Purpose: prefetch` → bỏ qua (bước 2). Tài liệu package vẫn nhắc site loại `<trapPath>` khỏi rule prefetch |
| Site khác nhúng URL bẫy (`<img src>`, iframe, redirect): khách xem trang đó tự gọi bẫy bằng IP + UA của mình rồi dính `honeypot.ip-ua` 24 giờ ở site này | Bỏ qua request `Sec-Fetch-Site: cross-site` (bước 2). Trình duyệt cũ không gửi `Sec-Fetch-*` (Safari < 16.4) vẫn dính, nhưng cờ chỉ 40 và thuộc nhóm môi trường |
| Screen reader / bàn phím | `aria-hidden`, `tabindex="-1"` |
| Nhiều người chung IP (+ chung UA) với crawler | Cờ IP + UA chỉ 40 và thuộc nhóm môi trường → một mình tối đa `suspicious`; cờ chỉ theo IP TTL 1 giờ |
| Gắn cờ oan bằng `sessionId` của người khác | Cờ session chỉ áp khi UA khớp; `sessionId` không lộ ra ngoài trình duyệt của chủ nó |

## Test case

Chạy trên `express-demo`.

| Tình huống | Kỳ vọng |
|---|---|
| `curl` vào URL bẫy | `onTrapHit` được gọi, response `404` rỗng |
| `curl` vào `<trapPath>/<siteId>/r` (chỉ khai trong `robots.txt`) | `onTrapHit` với `source = 'robots'`; IP + UA có cờ `honeypot.ip-ua` |
| `siteId` không hợp lệ | `404`, không gọi hook |
| Trình duyệt automation bấm link bẫy JS rồi xem tiếp trang khác | Session đó có `honeypot.link` → `bot` |
| Bot bấm link bẫy JS rồi đóng trang ngay (không còn beacon nào) | Session đã có → được cộng `honeypot.link` ngay trong `trapHit` |
| Cùng bot mở session mới (tab / context mới), cùng IP + UA | Session mới có `honeypot.ip-ua` |
| Người thật khác, cùng IP + cùng UA với crawler đã vào link tĩnh | `honeypot.ip-ua` (40) → tối đa `suspicious` |
| `curl` gọi link bẫy với `sessionId` của người khác, UA khác | Session đó không bị gắn cờ |
| Request có `Sec-Purpose: prefetch`, `X-Purpose: preview` hoặc `X-Moz: prefetch` | `404`, không ghi cờ |
| Trang ở domain khác nhúng `<img src="<URL bẫy>">`, người thật mở trang đó (`Sec-Fetch-Site: cross-site`) | `404`, không ghi cờ, không gọi `onTrapHit` |
| Automation `page.goto(<URL bẫy>)` (`Sec-Fetch-Site: none`) | Ghi cờ như bình thường |
| Googlebot đã xác thực vào link bẫy | `onTrapHit` với `verified = true`, không gắn cờ |
| Cờ bẫy ở site A, beacon cùng IP + UA ở site B | Site B không có `honeypot.*` |
| Người dùng thật dùng bàn phím (Tab) đi hết trang | Không bao giờ focus vào link bẫy |
| Link bẫy JS qua 10 page view | Có ≥ 2 cách ẩn khác nhau; không cách nào nhìn thấy / bấm được bằng chuột |
| HTML trang (xem nguồn) có snippet tĩnh | Có link bẫy kể cả khi tắt JS |
