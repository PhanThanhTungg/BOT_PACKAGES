# 05 — Link bẫy

> Package: `bot-client` chèn link, `bot-server` xử lý qua `trapHit()` / `expressHandlers().trap`. Trên Shopify, link bẫy đi qua app proxy: [../shopify/00-integration.md](../shopify/00-integration.md).

## Mục đích

Thấy được bot **không chạy JS** (crawler, scraper thuần HTTP), vì client ([01](01-storefront-script.md)) không chạy trong các bot đó. Đồng thời là tín hiệu gần như chắc chắn cho bot có chạy JS: người thật không nhìn thấy link nên không bao giờ bấm vào.

Trên Shopify đây là cách **duy nhất** thấy bot không chạy JS. Website tự host còn có thể làm thêm ở request trang (overview A8, A9), nhưng chưa lên kế hoạch.

## Cơ chế

1. Bên dùng mount route bẫy: `GET <trapPath>/:siteId/:token` → `expressHandlers(bot).trap` (hoặc tự gọi `bot.trapHit()`). `trapPath` không nên chứa chữ `bot`, `trap`, `honeypot`: scraper có thể lọc link theo tên.
2. Client chèn một link ẩn vào cuối `<body>`, trỏ tới `<trapPath>/<siteId>/<sessionId>`.
   - `rel="nofollow"`, ẩn bằng CSS (đẩy ra ngoài màn hình), `aria-hidden="true"`, `tabindex="-1"`.
   - Token là `sessionId` của chính trang, nên lượt gọi link chỉ ra **đúng session đã bấm**, không phải "ai đó cùng IP".
3. **Bot không chạy JS không thấy link do JS chèn** → site đặt **thêm** một link tĩnh trong template HTML của mình. Tài liệu package cung cấp snippet:
   ```html
   <a href="/bd/t/site_123/s" rel="nofollow" aria-hidden="true" tabindex="-1"
      style="position:absolute;left:-9999px;top:auto">&#8203;</a>
   ```
   Link tĩnh dùng token cố định (`s`).
4. Crawler đi theo link → request tới route bẫy của site.

## Xử lý ở server (`trapHit({ siteId, ip, ua, token })`)

1. Adapter Express lấy `siteId`, `token` từ route, IP từ `req.ip` (cần `trust proxy` đúng như [03](03-ingest-api.md#lấy-ip)), UA từ header `User-Agent`. Không cần chữ ký: request đi thẳng vào backend của site.
2. Request có header `Sec-Purpose` / `Purpose` chứa `prefetch` (trình duyệt prefetch / prerender theo Speculation Rules), `X-Purpose: preview` (Safari Top Hit) hoặc `X-Moz: prefetch` (Firefox) → adapter trả `404`, không gọi `trapHit`. Bên dùng tự gọi `trapHit` thì tự làm bước này.
3. `resolveSite(siteId)` trả `null` → trả `404`, không ghi.
4. UA tự nhận bot tốt → xác thực như [04 §3](04-server-signals.md#3-xác-thực-bot-tốt-bằng-dns). Đã xác thực → gọi `onTrapHit` với `verified = true`, **không** gắn cờ.
5. Còn lại: ghi cờ rồi gọi `onTrapHit({ siteId, ip, ua, verified: false })`.

   | Cờ | Khi nào | Khoá (`lru-cache`, TTL 24 giờ) | Tín hiệu |
   |---|---|---|---|
   | Session | `token` là UUID (link do JS chèn) | `siteId + token`, lưu kèm `hash(ua)` | `honeypot.link` (100) cho đúng session đó, chỉ khi UA khớp. Session đã có → cộng ngay và chấm lại; chưa có → chờ beacon kế tiếp |
   | IP + UA | Mọi lượt | `siteId + ip + hash(ua)`; không có UA thì `siteId + ip`, TTL 1 giờ | `honeypot.ip-ua` (40, nhóm môi trường) cho session **khác** khớp khoá |

6. Trả `404` với body rỗng (như trang không tồn tại), `Cache-Control: no-store`, không đặt cookie.

Cờ chỉ có hiệu lực **trong cùng site**. Dùng cờ bẫy của site này cho site khác là chuyện xuyên site (MVP3, C4).

**Vì sao cờ IP + UA chỉ 40:** scraper luôn dùng UA phổ biến nhất (Chrome Windows bản mới). Người thật chung IP với nó (CGNAT di động, văn phòng, máy đang bị dùng làm proxy dân cư) và chung UA đó sẽ dính. Để 100 thì kẻ xấu chỉ cần gọi link bẫy từ một IP CGNAT là biến cả dải người dùng thành `bot` trong 24 giờ.

**Vì sao cờ session cần UA khớp:** ai đoán / lấy được `sessionId` của người khác cũng không gắn cờ oan được bằng `curl`.

## Dùng kết quả

- **Bot không chạy JS:** chỉ xuất hiện qua `onTrapHit` → bên dùng lưu lại để báo cáo "crawler phát hiện bằng bẫy" (số lượt, IP / UA hàng đầu).
- **Bot có chạy JS:** bấm link do JS chèn → session của nó có `honeypot.link` (100) → `bot` ([04 §5](04-server-signals.md#5-cờ-bẫy)). Session mới của nó (tab / context mới) từ cùng IP + UA nhận `honeypot.ip-ua` (40), cộng với tín hiệu khác.

## robots.txt

Bot tốt vẫn có thể đi theo link (`nofollow` chỉ là gợi ý) → xử lý bằng xác thực ở bước 4. Tài liệu package khuyên site thêm `Disallow: <trapPath>/` vào `robots.txt`: bot tốt tuân thủ sẽ không vào, bot xấu thường bỏ qua `robots.txt` nên vẫn dính. Không bắt buộc.

## Rủi ro dương tính giả

| Nguồn | Giảm thiểu |
|---|---|
| Extension prefetch mọi link trên trang | Hiếm; theo dõi tỷ lệ `honeypot.link` trên session có tương tác thật |
| Speculation Rules / prefetch của site | Request prefetch mang `Sec-Purpose: prefetch` → bỏ qua (bước 2). Tài liệu package vẫn nhắc site loại `<trapPath>` khỏi rule prefetch |
| Screen reader / bàn phím | `aria-hidden`, `tabindex="-1"` |
| Nhiều người chung IP (+ chung UA) với crawler | Cờ IP + UA chỉ 40 và thuộc nhóm môi trường → một mình tối đa `suspicious`; cờ chỉ theo IP TTL 1 giờ |
| Gắn cờ oan bằng `sessionId` của người khác | Cờ session chỉ áp khi UA khớp; `sessionId` không lộ ra ngoài trình duyệt của chủ nó |

## Test case

Chạy trên `express-demo`; bản Shopify ở [../shopify/00-integration.md](../shopify/00-integration.md).

| Tình huống | Kỳ vọng |
|---|---|
| `curl` vào URL bẫy | `onTrapHit` được gọi, response `404` rỗng |
| `siteId` không hợp lệ | `404`, không gọi hook |
| Trình duyệt automation bấm link bẫy JS rồi xem tiếp trang khác | Session đó có `honeypot.link` → `bot` |
| Bot bấm link bẫy JS rồi đóng trang ngay (không còn beacon nào) | Session đã có → được cộng `honeypot.link` ngay trong `trapHit` |
| Cùng bot mở session mới (tab / context mới), cùng IP + UA | Session mới có `honeypot.ip-ua` |
| Người thật khác, cùng IP + cùng UA với crawler đã vào link tĩnh | `honeypot.ip-ua` (40) → tối đa `suspicious` |
| `curl` gọi link bẫy với `sessionId` của người khác, UA khác | Session đó không bị gắn cờ |
| Request có `Sec-Purpose: prefetch`, `X-Purpose: preview` hoặc `X-Moz: prefetch` | `404`, không ghi cờ |
| Googlebot đã xác thực vào link bẫy | `onTrapHit` với `verified = true`, không gắn cờ |
| Cờ bẫy ở site A, beacon cùng IP + UA ở site B | Site B không có `honeypot.*` |
| Người dùng thật dùng bàn phím (Tab) đi hết trang | Không bao giờ focus vào link bẫy |
| HTML trang (xem nguồn) có snippet tĩnh | Có link bẫy kể cả khi tắt JS |
