# Shopify — Tích hợp `bot-client` / `bot-server` vào app Shopify

> App Shopify là **một bên dùng** hai package ([../packages.md](../packages.md)), **triển khai sau** khi package đạt DoD của MVP tương ứng ([01-roadmap.md](01-roadmap.md)). Folder này gom mọi phần chỉ có trên Shopify. Logic phát hiện nằm ở [../mvp1/](../mvp1/00-scope.md)–[../mvp3/](../mvp3/00-scope.md), dùng chung cho mọi website, không lặp lại ở đây.

| File | Nội dung |
|---|---|
| [01-roadmap.md](01-roadmap.md) | Thứ tự triển khai S1–S3, task, dữ liệu, DoD, quyết định, rủi ro riêng của Shopify |
| [mvp1-merchant-output.md](mvp1-merchant-output.md) | Dashboard, cờ rủi ro đơn hàng (E1), GDPR |
| [mvp2-commerce-signals.md](mvp2-commerce-signals.md) | Tín hiệu giỏ hàng / checkout qua web pixel (E2), bảng điểm `commerce.*` |
| [mvp2-flow-and-api.md](mvp2-flow-and-api.md) | Shopify Flow (E3); API đọc nhãn (hoãn) |
| [mvp3-checkout-function.md](mvp3-checkout-function.md) | Chặn ở checkout bằng Shopify Function (E4) |

## 1. Ràng buộc của nền tảng Shopify

- **Request tải trang storefront đi vào server của Shopify, không qua server của app.** App không thấy header/IP của request trang và **không chặn được việc tải trang**.
- App chỉ chạm được storefront qua các điểm sau:

| Điểm chạm | Làm được | Giới hạn |
|---|---|---|
| **Theme app extension — app embed block** | Chèn `bot-client` vào mọi trang storefront | Không chạy ở trang checkout. Mặc định **tắt** sau khi cài, merchant phải bật (app cung cấp deep link). Bot không chạy JS thì không thấy được |
| **App proxy** (`/apps/<subpath>/…` trên domain shop → server app) | Có endpoint nằm trên chính domain shop | Shopify gửi kèm IP khách (`X-Forwarded-For`), **xoá cookie** ở cả request lẫn response, có thể xoá thêm header khác |
| **Web pixel app extension** | Nhận sự kiện chuẩn kể cả ở checkout (`checkout_completed`…); đọc/ghi `localStorage` qua API riêng | Chạy trong web worker bị cô lập: không có DOM, phần lớn API trình duyệt bị tắt; chỉ được nạp khi khách đã đồng ý các quyền riêng tư mà pixel khai báo |
| **Admin API** | Ghi đánh giá rủi ro lên đơn hàng (`orderRiskAssessmentCreate`), đọc đơn hàng | Chỉ tác động sau khi sự việc xảy ra |
| **Webhook đơn hàng** (`orders/create`) | Nhận đơn kèm cart attribute (`note_attributes`), IP / UA của khách (`browser_ip`, `client_details`: kiểm tra field và quyền protected customer data khi code); có chữ ký HMAC của Shopify | Đến sau khi đơn đã tạo; đơn mua nhanh ở trang sản phẩm không qua giỏ nên không có cart attribute |

- Shopify đã có lớp bảo vệ riêng (CDN, hCaptcha cho form, bot protection cho Cart với shop Plus). App bổ sung **khả năng nhìn thấy và gắn cờ**, không thay thế lớp đó.
- Hệ quả: A8, A9, A10, B4 và middleware chặn (M1) ở [../overview.md](../overview.md) **không làm được** trên Shopify.
- Cào dữ liệu qua JSON công khai của shop (`/products.json`, `/collections/<handle>/products.json`, `/products/<handle>.js`) không đi qua HTML / JS và không chạm link bẫy → app **không thấy**. Không hứa với merchant phát hiện loại này.

## 2. Thành phần app

| Thành phần | Dùng cho |
|---|---|
| App Express dùng `@shopify/shopify-app-express` | OAuth cài app, lưu session/token, xác thực webhook, chữ ký app proxy |
| `bot-server` mount trong app | `POST /v1/e` (beacon, cross-origin), `bot.trapHit()` từ route app proxy, `bot.checkRequest()` cho đơn không có session |
| Theme app extension, **app embed block** (target `body`) | Nạp `bot-client` (§3) |
| Web pixel app extension (MVP2) | Sự kiện giỏ hàng / checkout cho tín hiệu `commerce.*` ([mvp2-commerce-signals.md](mvp2-commerce-signals.md)) |
| App proxy (`/apps/<subpath>` → `/proxy`) | Link bẫy (§4) |
| Trang admin nhúng (App Bridge + Polaris) | Dashboard, hướng dẫn bật app embed |
| Webhook: `orders/create`; `app/uninstalled` + 3 webhook GDPR bắt buộc | Nối đơn ↔ session ([mvp1-merchant-output.md](mvp1-merchant-output.md)); dọn dữ liệu |

**Access scope dự kiến:** `read_orders`, `write_orders` (webhook đơn, đánh giá rủi ro đơn); MVP2 thêm `write_pixels`, `read_customer_events` (web pixel). Kiểm tra lại tên scope khi code. Đọc IP / UA của đơn cần xin quyền **protected customer data** — kiểm tra khi đăng ký app.

**Cấu hình `bot-server` trong app:**

| Tuỳ chọn | Giá trị trong app Shopify |
|---|---|
| `siteId` | Myshopify domain của shop |
| `resolveSite(shop)` | Giữ **toàn bộ** shop đang cài trong một `Map` trong RAM, nạp lại từ collection `shops` mỗi vài phút; không truy vấn Mongo theo từng beacon (`siteId` ngẫu nhiên luôn trượt cache, [../mvp1/03](../mvp1/03-ingest-api.md#endpoint)). Shop đang cài → `{ origins }` = myshopify domain + các domain của shop (lưu lúc cài, cập nhật định kỳ qua Admin API); không có trong `Map` → `null` |
| `store` | Store MongoDB, ghi lô (§5) |
| `onSessionChange` | Cập nhật `dailyStats` |
| `onTrapHit` | Ghi `trapHits` |

## 3. Nạp `bot-client` qua app embed block

- App embed block khai báo **bản IIFE** của `bot-client` trong `assets/` qua thuộc tính `javascript` của schema. Shopify chèn trước `</body>` và phục vụ file từ CDN của Shopify. Bản build copy từ `@phanthanhtungg/bot-client/dist` lúc build extension.
- Liquid của block in cấu hình vào thẻ: `data-site` = myshopify domain, `data-endpoint` = URL ingest của app, `data-trap` = đường dẫn app proxy hiện hành của shop.
- App embed **mặc định tắt**; trang admin hiện trạng thái và deep link bật ([mvp1-merchant-output.md](mvp1-merchant-output.md)).
- Không chạy ở checkout; checkout chỉ có web pixel.
- **Consent:** truyền `consent` đọc từ Customer Privacy API của Shopify. Merchant chọn `requireConsent` trong cài đặt app (mặc định theo quyết định pháp lý, [../mvp1/01 §5](../mvp1/01-storefront-script.md#5-consent-quyền-riêng-tư)).
- **Ghi `sessionId` vào giỏ hàng (nối đơn ↔ session, E1):** Liquid in thêm `data-cart-bds="{{ cart.attributes._bds }}"`. Script so với `sessionId` hiện tại; khác thì `POST /cart/update.js` với `{ attributes: { _bds: sessionId, _bdu: visitorId } }` — giỏ Shopify dùng chung giữa các tab nên tab mở sau ghi đè `_bds`; `_bdu` cho webhook fallback `getVerdict({ visitorId })` khi session trong `_bds` không còn — **một lần mỗi session**, ghi cả khi giỏ còn rỗng để kịp trước khi khách thêm giỏ bằng AJAX rồi đi thẳng checkout (không tải lại trang nào). Attribute bắt đầu bằng `_` thường bị ẩn ở checkout. Theo cùng chế độ consent với beacon. Attribute đi theo đơn (`note_attributes`) tới webhook `orders/create` ([mvp1-merchant-output.md](mvp1-merchant-output.md#phần-b--cờ-rủi-ro-trên-đơn-hàng)). **Kiểm tra khi code:** ghi attribute vào giỏ rỗng có tạo giỏ mới không, có làm theme / app khác đang theo dõi giỏ phản ứng không.
- Beacon gửi **thẳng về domain app, không qua app proxy**: đi qua app proxy thì Shopify có thể xoá bớt header, các luật ở [../mvp1/04](../mvp1/04-server-signals.md) không chạy được. Đổi lại phải bật CORS (`resolveSite` trả `origins`).

## 4. Link bẫy qua app proxy

Trên Shopify, route bẫy phải nằm trên domain shop nên đi qua app proxy, thay cho route bẫy thông thường ở [../mvp1/05](../mvp1/05-honeypot.md).

1. App khai báo **app proxy** `/apps/<subpath>` → `https://<domain-app>/proxy`. Merchant có thể đổi prefix / subpath, nên đường dẫn thực tế lấy từ cấu hình hiện hành của shop và in vào `data-trap`.
2. `bot-client` chèn link ẩn như bình thường, trỏ tới `/apps/<subpath>/t/<sessionId>`.
3. Link tĩnh cho bot không chạy JS: đặt trong **Liquid của app embed block**, token cố định theo shop.
4. Route `GET /proxy/t/...` của app:
   1. **Xác thực chữ ký app proxy** (`shop`, `timestamp`, `signature` — HMAC-SHA256, khoá là shared secret của app) bằng hàm của thư viện Shopify. Sai → `404`, không ghi.
   2. IP lấy từ `X-Forwarded-For`: lấy **đúng phần tử do Shopify thêm**, đếm từ bên phải (bỏ các hop của hạ tầng app), **không** lấy phần tử đầu tiên — phần tử đầu do client tự đặt được, lấy nhầm thì kẻ xấu gắn cờ bẫy cho IP bất kỳ. Tin được vì chữ ký chứng minh request đi qua Shopify. **Spike:** ghi lại cấu trúc `X-Forwarded-For` thực tế khi client gửi kèm XFF giả. UA lấy nếu được chuyển tiếp — **spike: Shopify có chuyển tiếp `User-Agent` qua app proxy không**. Không có UA thì `bot-server` tự khoá cờ chỉ theo IP với TTL ngắn hơn.
   3. Gọi `bot.trapHit({ siteId: shop, ip, ua, token })`. Phần còn lại (bỏ qua prefetch, xác thực bot tốt, gắn cờ session / IP + UA, `onTrapHit`) như [../mvp1/05](../mvp1/05-honeypot.md#xử-lý-ở-server-traphit-siteid-ip-ua-token-).
   4. Trả `404` rỗng. App proxy xoá `Set-Cookie` nên không đặt cookie.
- **robots.txt:** app không sửa được `robots.txt` của shop. Trong trang cài đặt, gợi ý merchant thêm `Disallow: /apps/<subpath>/t/` vào `robots.txt.liquid`; không bắt buộc.

## 5. Dữ liệu lưu (MongoDB)

Store MongoDB của app cài interface store (nguyên tử) của `bot-server`, gom delta theo `sessionId` (~1 giây) rồi bulk upsert bằng `$inc` / `$min` / `$max` ([../mvp2/07 §2](../mvp2/07-infra-scale.md#2-ghi-session-nguyên-tử)). Cần TTL index.

| Collection | Nội dung | Nguồn | Giữ trong |
|---|---|---|---|
| `shops` | Shop, token, trạng thái cài, domain của shop, cấu hình | OAuth, Admin API | Tới khi gỡ app + `shop/redact` |
| `sessions` | Object `Session` của `bot-server` | `store.mergeSession` / `raiseType` | 30 ngày (TTL) |
| `trapHits` | `shop`, IP, UA, thời điểm, đã xác thực bot tốt chưa | `onTrapHit` | 30 ngày (TTL) |
| `dailyStats` | `shop`, ngày, số session theo `type`, đếm theo reason | `onSessionChange` | 13 tháng |
| `orderRisks` | `shop`, `orderId`, `sessionId`, mức rủi ro, đã ghi lên Shopify chưa | Webhook `orders/create` | 90 ngày |

Index `sessions`: (`siteId`, `sessionId`) unique; (`siteId`, `visitorId`, `lastSeen`) cho `findLatestByVisitor`; (`siteId`, `firstSeen`); TTL theo `firstSeen`.

**Lưu lượng:** mỗi page view ~2 beacon trên **mọi shop đã cài** → ghi lô, index đúng, TTL ngay từ đầu.

## 6. Luồng chính

1. Merchant cài app → OAuth → trang admin hiện checklist, có **deep link bật app embed**.
2. Khách mở trang → `bot-client` gửi beacon về `POST /v1/e` của app → `bot-server` chấm điểm, lưu qua store Mongo.
3. Crawler đi theo link bẫy → app proxy → `/proxy/t` → `bot.trapHit()`.
4. Khách đặt hàng → webhook `orders/create` mang `_bds` → app gọi `getVerdict({ sessionId })`; không có `_bds` → `checkRequest()` trên IP / UA của đơn → tạo đánh giá rủi ro nếu cần ([mvp1-merchant-output.md](mvp1-merchant-output.md)).
5. Merchant mở app → dashboard tổng hợp từ `dailyStats`, `trapHits`, `orderRisks`.

## 7. Test & Definition of Done (Shopify)

Ma trận người thật / bot của [../mvp1/00 §9](../mvp1/00-scope.md#9-kiểm-thử--definition-of-done) chạy lại trên dev store (theme và app cụ thể: [01-roadmap §2](01-roadmap.md#2-s1--trên-nền-mvp1)). Thêm:

| Tình huống | Kỳ vọng |
|---|---|
| `curl` vào URL bẫy trên domain shop | `trapHits` có bản ghi, response `404` |
| Gọi thẳng `/proxy/t/...` không có chữ ký hợp lệ | `404`, không ghi |
| `curl` vào URL bẫy kèm `X-Forwarded-For` giả | Cờ ghi theo IP thật của `curl`, không theo IP giả |
| Duyệt vài trang, thêm giỏ bằng AJAX, đi thẳng checkout | Đơn có `note_attributes._bds` = `sessionId` |
| HTML trang (xem nguồn) | Có link bẫy từ Liquid, kể cả khi tắt JS |
| Spike: header nào được app proxy chuyển tiếp | Ghi kết quả vào tài liệu này |
| Gỡ app | `resolveSite` trả `null`, beacon của shop bị bỏ |

- [ ] Cài trên dev store, bật app embed qua deep link, beacon về đều.
- [ ] Ma trận người thật / bot đạt trên dev store.
- [ ] Đơn test từ session bot có cờ rủi ro trên trang đơn hàng.
- [ ] Dashboard hiện đúng số liệu.
- [ ] 3 webhook GDPR + `app/uninstalled` hoạt động.

## 8. Bổ sung ở MVP2

| Việc | Cách làm trên Shopify | Đặc tả chung |
|---|---|---|
| Token có ký | **Không làm**: token chung cho mọi khách, tải một trang là có, không bao giờ là tín hiệu quyết định | [../mvp2/02 §2](../mvp2/02-anti-forgery.md#2-token-có-ký-không-làm) |
| Bẫy form | Bản IIFE trong app embed gọi `protectForms('form:has(input[name="form_type"])')` khi merchant bật `formProtection` (cài đặt `shops.settings.formProtection`, Liquid in giá trị `mode` cho script). Chi tiết ở dưới bảng | [../mvp2/04](../mvp2/04-form-honeypot.md) |
| Tín hiệu `commerce.*` | Web pixel gửi sự kiện về `/v1/ce`; app tính tín hiệu rồi khai trong `extraSignals`, nạp vào `bot-server` bằng `bot.addSignals({ siteId: shop, sessionId, signals })` | [mvp2-commerce-signals.md](mvp2-commerce-signals.md), [../mvp2/08](../mvp2/08-scoring.md) |
| Spike header qua app proxy | Kết quả ghi ở §4 | — |

**Bẫy form trên form của theme.** Form của theme gửi về Shopify, không qua server app, nên chỉ làm được ở `bot-client`. Shopify đã có hCaptcha cho các form này; bẫy chỉ bổ sung khả năng nhìn thấy.

- Nhận diện bằng `input[name="form_type"]` bên trong `<form>`, không dựa vào class của theme; `formType` = giá trị `form_type`:

| `form_type` | Form |
|---|---|
| `contact` | Liên hệ |
| `customer` | Đăng ký nhận tin |
| `create_customer` | Tạo tài khoản |
| `customer_login` | Đăng nhập (coi như `login`: chỉ áp `form.honeypot`) |
| `recover_customer_password` | Quên mật khẩu |

- Field bẫy nằm **ngoài** namespace `contact[...]` / `customer[...]` để Shopify không đưa giá trị vào email gửi chủ shop. **Spike:** xác nhận Shopify bỏ qua tham số lạ ở cấp ngoài cùng, không báo lỗi, không đưa vào email; ghi kết quả vào tài liệu này.
- Dashboard thêm khối **"Form bị spam"**: số lần gửi form có tín hiệu `form.*`, chia theo `formType`; nếu bật `block` thì kèm số lượt đã chặn.

## 9. Còn để ngỏ

- Domain riêng cho ingest (nên tách khỏi domain admin để scale riêng).
- Mặc định `requireConsent` cho merchant EU.
