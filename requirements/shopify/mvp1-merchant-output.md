# Shopify MVP1 — Dashboard, cờ rủi ro đơn hàng, dữ liệu & GDPR

> Phần riêng của app Shopify, dùng `bot-server` qua hook / `getVerdict()` — xem [00-integration.md](00-integration.md). Trước đây là `mvp1/07-merchant-output.md`.

## Phần A — Trang admin (dashboard)

Trang admin nhúng trong Shopify (App Bridge + Polaris), phục vụ từ Express.

### Checklist cài đặt (hiện đầu trang tới khi xong)

| Bước | Kiểm tra bằng | Hành động |
|---|---|---|
| Bật app embed | Đã nhận beacon từ shop trong 24 giờ qua (cách chắc chắn nhất, không phụ thuộc theme) | Nút **deep link** mở theme editor, bật sẵn app embed |
| Web pixel đã kết nối | Pixel đã được tạo cho shop qua Admin API | Tự tạo khi cài; nút thử lại nếu lỗi |
| Gợi ý robots.txt (tuỳ chọn) | — | Hướng dẫn thêm `Disallow` cho link bẫy ([00 §4](00-integration.md#4-link-bẫy-qua-app-proxy)) |

### Nội dung dashboard (khoảng thời gian: 24 giờ / 7 ngày / 30 ngày)

| Khối | Dữ liệu |
|---|---|
| Thẻ tổng | Số session; % `bot`, `suspicious`, `good-bot`, `declared-bot`, `human` |
| Biểu đồ theo ngày | Số session theo `type` (`dailyStats`, cập nhật trong `onSessionChange`) |
| Lý do hàng đầu | Top reason của session `bot` / `suspicious`, mô tả bằng lời dễ hiểu ("Trình duyệt bị điều khiển tự động", "Giả danh Googlebot"…) |
| Crawler phát hiện bằng bẫy | Số lượt vào link bẫy, top IP / UA (`onTrapHit`, [00 §4](00-integration.md#4-link-bẫy-qua-app-proxy)) |
| Đơn hàng bị gắn cờ | Danh sách đơn kèm mức rủi ro, link sang trang đơn trong admin |

Mỗi reason id có một câu mô tả bằng ngôn ngữ của merchant, giữ trong một bảng dịch duy nhất ở frontend.

## Phần B — Cờ rủi ro trên đơn hàng

### Luồng

1. **Web pixel** đăng ký sự kiện `checkout_completed`.
2. Pixel đọc `visitorId` (và `sessionId` nếu có) bằng API `browser.localStorage` / `browser.sessionStorage` của pixel. **Spike cần xác nhận:** pixel đọc được đúng giá trị mà app embed đã ghi trên storefront không — checkout có thể nằm khác origin với storefront tuỳ cấu hình domain.
3. Pixel gửi `POST /v1/order` (CORS, `keepalive`) gồm `shop`, `orderId` (từ dữ liệu checkout của sự kiện — kiểm tra đúng field khi code), `clientId` của Shopify, `visitorId`, `sessionId`.
4. Server:
   1. Validate schema + giới hạn tần suất như [../mvp1/03](../mvp1/03-ingest-api.md).
   2. Tìm nhãn: `bot.getVerdict({ siteId: shop, sessionId })`; không có thì `getVerdict({ siteId: shop, visitorId })` (session gần nhất trong 24 giờ).
   3. `type` là `bot` → `HIGH`; `suspicious` → `MEDIUM`; còn lại → không làm gì.
   4. Gọi Admin API kiểm tra đơn: tồn tại, thuộc shop, tạo trong vòng 1 giờ, chưa có đánh giá của app → nếu không thoả thì bỏ.
   5. Gọi `orderRiskAssessmentCreate` với `riskLevel` và các `facts` (mô tả bằng lời các reason chính, `sentiment` tiêu cực).
   6. Ghi `orderRisks`.

### Vì sao kiểm tra đơn ở bước 4.4

`/v1/order` là endpoint công khai: kẻ xấu có thể gửi `orderId` của người khác kèm `sessionId` của một session bot để gắn cờ oan cho đơn thật. Bước 4.4 thu hẹp rủi ro: đơn phải mới, chưa có đánh giá. **Giới hạn còn lại:** trong khoảng 1 giờ, một đơn có thể bị gắn cờ oan nếu kẻ xấu biết `orderId` — chấp nhận được với MVP1 vì `orderId` không công khai; MVP2 có thể đối chiếu thêm với dữ liệu đơn (IP khách nếu Shopify cung cấp).

### Thiếu dữ liệu

Pixel chỉ được nạp khi khách đồng ý các quyền riêng tư mà pixel khai báo; bot hoặc khách từ chối → không có sự kiện → đơn **không có đánh giá** (không phải "an toàn"). Dashboard ghi rõ: "Đơn không có đánh giá ≠ đơn sạch".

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
| Đặt đơn test từ trình duyệt Puppeteer | Đơn có đánh giá rủi ro `HIGH`, facts dễ hiểu |
| Đặt đơn từ trình duyệt thật | Không có đánh giá của app |
| Gửi `/v1/order` với `orderId` cũ hơn 1 giờ | Bỏ qua |
| Gửi `/v1/order` hai lần cho cùng đơn | Chỉ một đánh giá |
| Gửi các webhook GDPR | Dữ liệu được trả / xoá đúng |
| Gỡ app | Beacon của shop bị bỏ ở ingest |
