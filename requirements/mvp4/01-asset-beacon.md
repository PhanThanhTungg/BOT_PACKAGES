# 01 — CSS mồi trên route HTML (A9)

## Mục đích

`html.no-beacon` ([MVP2 00](../mvp2/00-scope.md#middleware-trên-route-html)) đếm IP + UA tải ≥ 20 trang HTML mà không có beacon. Nó không tách được hai loại:

| | Chạy JS | Tải CSS | Hiện nay |
|---|---|---|---|
| Người tắt JS / chặn script | Không | **Có** | `html.no-beacon` |
| Client HTTP giả Chrome (`curl_cffi`, `got-scraping`, Scrapy) | Không | **Không** | `html.no-beacon` |

Vì vậy `html.no-beacon` phải để trọng số 0. Mọi trình duyệt đồ hoạ, kể cả khi tắt JS, đều tải stylesheet trong `<head>`; client HTTP chỉ lấy HTML. Thêm một stylesheet mồi tách được hai loại này.

**Chỉ tự host:** cần request trang đi qua backend ([overview §2](../overview.md#2-hai-môi-trường-chạy)). Shopify không làm được.

## 1. Server

- Option `assetPath` của `createBotServer` (mặc định `/_s/site.css`, **trung tính**: không chứa `bot`, `track`, `beacon` để không lọt vào danh sách chặn của extension). Site mount `app.get(assetPath, h.asset)`, giống `h.challenge`.
- `h.asset`: IP không đáng tin hoặc thiếu UA thì chỉ trả CSS. Còn lại `count(assetsPerIpUa, site + IP + uaHash(UA))`, trả `200`, `Content-Type: text/css`, `Cache-Control: no-store`, thân là một dòng comment. Không đọc / ghi store session.
- `middleware({ html: true })` gắn `req.bot.assetTag` = `<link rel="stylesheet" href="<assetPath>">`. Site in thẻ này vào `<head>` của layout (Express: `res.locals`).
- `htmlCheck` xét `html.no-assets` **độc lập** với `html.no-beacon`: IP + UA tải ≥ 20 trang HTML trong 10 phút mà không có lượt tải CSS mồi nào theo cùng khoá → thêm `html.no-assets`, **kể cả** khi IP + UA đó có beacon hoặc request mang cookie `_bds` hợp lệ. Không ghi vào session. Vẫn bỏ qua IP không đáng tin và bot tốt đã xác thực như hiện nay.
- `onNoScriptTraffic` gọi khi có `html.no-beacon` **hoặc** `html.no-assets` (vẫn một lần / khoá / 10 phút), nhận thêm `noAssets: boolean` và `noBeacon: boolean`.

### Vì sao không xét sau `html.no-beacon`

Beacon không ký ([MVP2 02 §2](../mvp2/02-anti-forgery.md#2-token-có-ký-không-làm)), schema chỉ bắt buộc định danh. Client HTTP gửi một beacon `load` giả mỗi 10 phút cho mỗi IP + UA là không bao giờ đủ điều kiện `html.no-beacon`. Request mang `_bds` của session giả còn bỏ qua cả `htmlCheck` (code hiện tại thoát sớm khi có session). Nếu `html.no-assets` chỉ xét sau `html.no-beacon` thì một beacon giả miễn luôn A9. Trình duyệt thật, có session hay không, đều tải CSS mồi nên đếm độc lập không làm người thật dính thêm.
- Request HTML có `Sec-Purpose: prefetch` / `prerender` (hoặc `Purpose: prefetch`) không tính vào `htmlPages`: trình duyệt prefetch HTML mà chưa tải CSS.

### Vì sao không dùng token

Thiết kế khác: in token `HMAC(site|ts)` vào URL CSS, chỉ đếm lượt tải có token hợp lệ. Bỏ vì: HTML bị CDN cache giữ token cũ nên người thật dính khi token hết hạn; còn crawler đã chịu parse HTML để tìm thẻ `<link>` thì cũng lấy được token. Đường dẫn cố định cho cùng kết quả với ít phần phải giữ hơn.

## 2. Ai dính, ai không

| Trường hợp | Kết quả |
|---|---|
| Trình duyệt thật, JS bật hoặc tắt | Tải CSS → không dính |
| Client HTTP giả Chrome tải ≥ 20 trang | `html.no-beacon` + `html.no-assets` |
| Client HTTP gửi beacon giả hoặc mang `_bds` của session giả, không tải CSS mồi | Chỉ `html.no-assets` (đếm độc lập với beacon, §1) |
| Crawler tải luôn mọi stylesheet trong HTML (vòng lặp chung, không cần nhắm riêng site) | Không dính: giới hạn đã biết, xem [00 §1](00-scope.md#1-mục-tiêu) |
| Client HTTP đổi UA hoặc xoay IP theo request (mặc định của Crawlee / `got-scraping`) | Mỗi khoá IP + UA < 20 trang → không dính: giới hạn đã biết |
| Trình duyệt thật chặn script `bot-client` | Có tải CSS → không dính; không có session. Chỉ T4.7 (a) chặn được |
| Link preview (Slack, Zalo, iMessage), reader mode | Thường < 20 trang / IP + UA; phần lớn tự khai UA bot (`ua.known-bot`). Kiểm ở T4.2: nếu dính thì thêm điều kiện bỏ qua UA đã khai là bot |
| Trình duyệt văn bản (Lynx, w3m) | Dính, nhóm môi trường: không lên `bot` |
| Nhiều người sau một NAT, cùng UA | Đã có người tải CSS → không dính (fail open) |

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| 25 request HTML từ cùng IP + UA, không beacon, không tải `assetPath` | `req.bot.reasons` có `html.no-beacon` và `html.no-assets`; hook nhận `noAssets: true`, `noBeacon: true` |
| Như trên nhưng có 1 lượt tải `assetPath` | Chỉ `html.no-beacon`; hook nhận `noAssets: false`, `noBeacon: true` |
| 25 request HTML từ cùng IP + UA, có 1 beacon `load`, không tải `assetPath` | Chỉ `html.no-assets`; hook nhận `noAssets: true`, `noBeacon: false` |
| 25 request HTML mang cookie `_bds` hợp lệ, không tải `assetPath` | `html.no-assets`; session không bị ghi thêm gì |
| Trình duyệt thật bật JS duyệt 25 trang `express-demo` | Không có `html.no-assets` |
| 25 request HTML có `Sec-Purpose: prefetch` | Không tính, không reason |
| `h.asset` | `200`, `text/css`, `no-store`; không gọi store session |
| Route HTML không có `html: true` | Không có `assetTag`, không đếm |
| Trình duyệt thật tắt JS duyệt 25 trang `express-demo` (ma trận người thật) | Không có `html.no-assets` |
| Đường dẫn mặc định qua EasyList + uBlock filters mặc định | Không bị chặn |
