# Shopify MVP1 — Dashboard, cờ rủi ro đơn hàng, dữ liệu & GDPR

> Phần riêng của app Shopify, dùng `bot-server` qua hook / `getVerdict()` — xem [00-integration.md](00-integration.md). Triển khai ở giai đoạn S1 ([01-roadmap.md](01-roadmap.md)), sau khi package MVP1 đạt DoD.

## Phần A — Trang admin (dashboard)

Trang admin nhúng trong Shopify (App Bridge + Polaris), phục vụ từ Express.

### Checklist cài đặt (hiện đầu trang tới khi xong)

| Bước | Kiểm tra bằng | Hành động |
|---|---|---|
| Bật app embed | Đã nhận beacon từ shop trong 24 giờ qua (cách chắc chắn nhất, không phụ thuộc theme) | Nút **deep link** mở theme editor, bật sẵn app embed |
| Webhook đơn hàng | Webhook `orders/create` đã đăng ký cho shop | Tự đăng ký khi cài; nút thử lại nếu lỗi |
| Gợi ý robots.txt (tuỳ chọn) | — | Hướng dẫn thêm `Disallow` cho link bẫy ([00 §4](00-integration.md#4-link-bẫy-qua-app-proxy)) |

### Nội dung dashboard (khoảng thời gian: 24 giờ / 7 ngày / 30 ngày)

| Khối | Dữ liệu |
|---|---|
| Thẻ tổng | Số session; % `bot`, `suspicious`, `good-bot`, `declared-bot`, `human`. Tách riêng AI crawler (`ua.ai-crawler`, `verifiedBot`) |
| Biểu đồ theo ngày | Số session theo `type` (`dailyStats`, cập nhật trong `onSessionChange`) |
| Lý do hàng đầu | Top reason của session `bot` / `suspicious`, mô tả bằng lời dễ hiểu ("Trình duyệt bị điều khiển tự động", "Giả danh Googlebot"…) |
| Crawler phát hiện bằng bẫy | Số lượt vào link bẫy, top IP / UA (`onTrapHit`, [00 §4](00-integration.md#4-link-bẫy-qua-app-proxy)) |
| Đơn hàng bị gắn cờ | Danh sách đơn kèm mức rủi ro, link sang trang đơn trong admin |
| Đơn từ session đáng ngờ | Đơn từ session `suspicious` (không ghi lên Shopify): để merchant tự xem, và để đo gắn nhầm trước khi bật `MEDIUM` ([mvp2-commerce-signals](mvp2-commerce-signals.md)) |
| Độ phủ | % đơn gắn được session (có `_bds`). Thấp → app embed chưa bật, khách dùng nút mua nhanh ở trang sản phẩm, hoặc bot bỏ qua script |

Mỗi reason id có một câu mô tả bằng ngôn ngữ của merchant, giữ trong một bảng dịch duy nhất ở frontend.

## Phần B — Cờ rủi ro trên đơn hàng

### Luồng

1. App embed ghi `sessionId` vào cart attribute `_bds`, mỗi session một lần ([00 §3](00-integration.md#3-nạp-bot-client-qua-app-embed-block)). Attribute đi theo đơn thành `note_attributes`.
2. Shopify gửi webhook `orders/create`. App xác thực HMAC bằng thư viện Shopify; sai → bỏ. Trả `200` ngay, xử lý tiếp ở nền.
3. Đọc `_bds` trong `note_attributes`.
4. Có `_bds` → `bot.getVerdict({ siteId: shop, sessionId: _bds })`; trả `null` (session hết hạn, hay tab khác đã ghi đè) mà có `_bdu` → `bot.getVerdict({ siteId: shop, visitorId: _bdu })`. Không có cả hai → `bot.checkRequest({ siteId: shop, ip: browser_ip, ua: client_details.user_agent })`: luật UA và xác thực bot tốt chạy ngay trên đơn (MVP2 thêm uy tín IP). Bot gom hàng checkout qua cart permalink / API không tải script nên không có `_bds`; đây là cách duy nhất chạm tới chúng. Đọc `browser_ip` / `client_details` cần quyền protected customer data ([00 §2](00-integration.md#2-thành-phần-app)); chưa có quyền thì đơn không có `_bds` không được đánh giá, tính vào "Độ phủ".
5. Kết quả `bot` → `HIGH`. Còn lại (kể cả `suspicious`) → không ghi lên Shopify; đơn `suspicious` chỉ hiện ở khối "Đơn từ session đáng ngờ".
6. Đơn đã có đánh giá của app (webhook có thể được gửi lại nhiều lần) → bỏ.
7. Gọi `orderRiskAssessmentCreate` với `riskLevel` và các `facts` (mô tả bằng lời các reason chính, `sentiment` tiêu cực).
8. Ghi `orderRisks` (kèm nguồn: `session` / `order-request`).

**Chạy thử trước khi bật cho mọi shop:** ≥ 2 tuần trên các shop pilot với bước 7 tắt (chỉ ghi `orderRisks`, dashboard hiện "sẽ gắn cờ"), đo chỉ số báo động gắn nhầm ([../mvp1/00 §9](../mvp1/00-scope.md#9-kiểm-thử--definition-of-done)).

### Vì sao dùng cart attribute + webhook, không dùng web pixel

| | Web pixel → endpoint công khai | Cart attribute + webhook |
|---|---|---|
| Giả mạo | Ai biết `orderId` gửi kèm `sessionId` của một session bot là gắn cờ oan được → phải thêm kiểm tra tuổi đơn, đối chiếu IP | Webhook có chữ ký của Shopify, không có endpoint công khai |
| Consent | Pixel chỉ nạp khi khách đồng ý các quyền riêng tư mà pixel khai báo; bot không bao giờ đồng ý | Theo chế độ consent của beacon |
| Bot chặn pixel / script | Mất liên kết | Mất liên kết (như nhau) |
| Mua nhanh ở trang sản phẩm (Shop Pay / Apple Pay) | Có liên kết (đọc `localStorage`) | Không qua giỏ → không có `_bds` (kiểm tra khi code) |
| Thành phần cần có ở MVP1 | Pixel extension, spike đọc storage, endpoint công khai, kiểm tra đơn | Một lệnh `/cart/update.js`, một webhook |

Web pixel vẫn dùng ở MVP2 cho tín hiệu giỏ hàng / thanh toán ([mvp2-commerce-signals](mvp2-commerce-signals.md)).

### Thiếu dữ liệu

Đơn không có `_bds` hoặc session đã hết hạn chỉ được chấm theo IP / UA của đơn — yếu hơn nhiều so với có session; bot dùng UA trình duyệt thật qua được. `checkRequest()` không ra `bot` thì **không có đánh giá** (không phải "an toàn"). Dashboard ghi rõ: "Đơn không có đánh giá ≠ đơn sạch" và hiện "Độ phủ".

## Phần C — Dữ liệu & GDPR

| Webhook | Xử lý |
|---|---|
| `app/uninstalled` | Đánh dấu shop đã gỡ, ngừng nhận beacon của shop |
| `customers/data_request` | Trả về các `orderRisks` thuộc các đơn có trong payload |
| `customers/redact` | Xoá `orderRisks` của các đơn trong payload; xoá session nối với các đơn đó |
| `shop/redact` | Xoá toàn bộ dữ liệu của shop |

- Session và bẫy không chứa PII trực tiếp; IP tự hết hạn sau 30 ngày (TTL).
- Xác thực HMAC mọi webhook bằng thư viện Shopify.

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Cài mới, chưa bật app embed | Checklist hiện, deep link mở đúng theme editor |
| Bật app embed, duyệt vài trang | Checklist chuyển "đã xong" trong vài phút; dashboard có số liệu |
| Duyệt trang, thêm giỏ bằng AJAX, đi thẳng checkout | Đơn có `_bds` đúng `sessionId` |
| Đặt đơn test từ trình duyệt Puppeteer | Đơn có đánh giá rủi ro `HIGH`, facts dễ hiểu |
| Đặt đơn từ trình duyệt thật | Không có đánh giá của app |
| Session `suspicious` đặt đơn | Không ghi lên Shopify; có trong khối "Đơn từ session đáng ngờ" |
| Webhook sai HMAC | Bỏ, không ghi |
| Webhook giao 2 lần cho cùng đơn | Chỉ một đánh giá |
| Đơn mua nhanh ở trang sản phẩm (không có `_bds`), UA trình duyệt thường | Không đánh giá; "Độ phủ" giảm |
| Đơn không có `_bds`, `client_details.user_agent` là `python-requests` / `HeadlessChrome` | Đánh giá `HIGH`, `orderRisks` ghi nguồn `order-request` |
| Chế độ chạy thử | `orderRisks` có bản ghi, Shopify không có đánh giá |
| Gửi các webhook GDPR | Dữ liệu được trả / xoá đúng |
| Gỡ app | Beacon của shop bị bỏ ở ingest |
