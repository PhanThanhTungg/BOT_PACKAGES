# 05 — Link bẫy

> Package: `bot-client` chèn link, `bot-server` xử lý qua `trapHit()` / `expressHandlers().trap`. Trên Shopify, link bẫy đi qua app proxy: [../shopify/00-integration.md](../shopify/00-integration.md).

## Mục đích

Thấy được bot **không chạy JS** (crawler, scraper thuần HTTP), vì client ([01](01-storefront-script.md)) không chạy trong các bot đó. Đồng thời là tín hiệu gần như chắc chắn cho bot có chạy JS: người thật không nhìn thấy link nên không bao giờ bấm vào.

Trên Shopify đây là cách **duy nhất** thấy bot không chạy JS. Website tự host còn có thể làm thêm ở request trang (overview A8, A9), nhưng chưa lên kế hoạch.

## Cơ chế

1. Bên dùng mount route bẫy: `GET <trapPath>/:siteId/:token` → `expressHandlers(bot).trap` (hoặc tự gọi `bot.trapHit()`).
2. Client chèn một link ẩn vào cuối `<body>`, trỏ tới `<trapPath>/<siteId>/<token ngẫu nhiên>`.
   - `rel="nofollow"`, ẩn bằng CSS (đẩy ra ngoài màn hình), `aria-hidden="true"`, `tabindex="-1"`.
   - Token ngẫu nhiên theo từng page view để URL không bị cache và không trùng nhau.
3. **Bot không chạy JS không thấy link do JS chèn** → site đặt **thêm** một link tĩnh trong template HTML của mình. Tài liệu package cung cấp snippet:
   ```html
   <a href="/bot/t/site_123/s" rel="nofollow" aria-hidden="true" tabindex="-1"
      style="position:absolute;left:-9999px;top:auto">&#8203;</a>
   ```
   Link tĩnh dùng token cố định (`s`).
4. Crawler đi theo link → request tới route bẫy của site.

## Xử lý ở server (`trapHit({ siteId, ip, ua })`)

1. Adapter Express lấy `siteId` từ route, IP từ `req.ip` (cần `trust proxy` đúng như [03](03-ingest-api.md#lấy-ip)), UA từ header `User-Agent`. Không cần chữ ký: request đi thẳng vào backend của site.
2. `resolveSite(siteId)` trả `null` → trả `404`, không ghi.
3. UA tự nhận bot tốt → xác thực DNS như [04 §3](04-server-signals.md#3-xác-thực-bot-tốt-bằng-dns). Đã xác thực → gọi `onTrapHit` với `verified = true`, **không** gắn cờ.
4. Còn lại: gắn cờ trong `lru-cache` theo `siteId + ip + hash(ua)`, TTL 24 giờ; gọi `onTrapHit({ siteId, ip, ua, verified: false })`. Không có UA thì khoá cờ chỉ theo `siteId + ip`, TTL ngắn hơn.
5. Trả `404` với body rỗng (như trang không tồn tại), không đặt cookie.

Cờ chỉ có hiệu lực **trong cùng site**. Dùng cờ bẫy của site này cho site khác là chuyện xuyên site (MVP3, C4).

## Dùng kết quả

- **Bot không chạy JS:** chỉ xuất hiện qua `onTrapHit` → bên dùng lưu lại để báo cáo "crawler phát hiện bằng bẫy" (số lượt, IP / UA hàng đầu).
- **Bot có chạy JS:** beacon sau đó từ cùng IP + UA nhận tín hiệu `honeypot.link` (100) → session thành `bot` ([04 §5](04-server-signals.md#5-cờ-bẫy)).

## robots.txt

Bot tốt vẫn có thể đi theo link (`nofollow` chỉ là gợi ý) → xử lý bằng xác thực DNS ở bước 3. Tài liệu package khuyên site thêm `Disallow: <trapPath>/` vào `robots.txt`: bot tốt tuân thủ sẽ không vào, bot xấu thường bỏ qua `robots.txt` nên vẫn dính. Không bắt buộc.

## Rủi ro dương tính giả

| Nguồn | Giảm thiểu |
|---|---|
| Extension prefetch mọi link trên trang | Hiếm; theo dõi tỷ lệ `honeypot.link` trên session có tương tác thật |
| Speculation Rules / prefetch của site | Link nằm ngoài màn hình, không hover được. Tài liệu package nhắc site loại `<trapPath>` khỏi rule prefetch |
| Screen reader / bàn phím | `aria-hidden`, `tabindex="-1"` |
| Nhiều người chung IP khi không có UA | TTL ngắn hơn cho cờ chỉ theo IP; trọng số giữ 100 nhưng xem lại sau giai đoạn chạy thử |

## Test case

Chạy trên `express-demo`; bản Shopify ở [../shopify/00-integration.md](../shopify/00-integration.md).

| Tình huống | Kỳ vọng |
|---|---|
| `curl` vào URL bẫy | `onTrapHit` được gọi, response `404` rỗng |
| `siteId` không hợp lệ | `404`, không gọi hook |
| Trình duyệt automation bấm link bẫy rồi xem tiếp trang khác | Session sau đó có `honeypot.link` → `bot` |
| Googlebot đã xác thực vào link bẫy | `onTrapHit` với `verified = true`, không gắn cờ |
| Cờ bẫy ở site A, beacon cùng IP + UA ở site B | Site B không có `honeypot.link` |
| Người dùng thật dùng bàn phím (Tab) đi hết trang | Không bao giờ focus vào link bẫy |
| HTML trang (xem nguồn) có snippet tĩnh | Có link bẫy kể cả khi tắt JS |
