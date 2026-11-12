# MVP2 (Shopify) — Shopify Flow trigger (E3) & API đọc nhãn bot (hoãn)

> Phần riêng của app Shopify, dùng `bot-server` qua hook / `getVerdict()` — xem [00-integration.md](00-integration.md).

## Phần A — Shopify Flow trigger

### Mục đích

Merchant muốn **làm gì đó** với đơn bot: tag, giữ fulfillment, báo Slack, huỷ. Thay vì app tự xây từng hành động, app phát một **trigger** của Flow để merchant tự ghép workflow.

### Extension

Thư mục `extensions/bot-flow-trigger/`, kiểu `flow_trigger`. Các field của trigger:

| Field | Kiểu | Giá trị |
|---|---|---|
| (tham chiếu đơn) | `order_reference` | Đơn bị gắn cờ: Flow tự có toàn bộ dữ liệu đơn, dùng được các action có sẵn như "Add order tags", "Cancel order" |
| `Risk level` | `single_line_text_field` | `HIGH` / `MEDIUM` |
| `Bot score` | `number_integer` | 0–100 |
| `Session type` | `single_line_text_field` | `bot` / `suspicious` |
| `Reasons` | `single_line_text_field` | Câu mô tả các reason chính, nối bằng `; ` |

Tên trigger: **"Bot order detected"**. Kiểm tra danh sách kiểu field được phép và cú pháp `shopify.extension.toml` khi code.

### Bắn trigger

- Ngay sau khi `orderRiskAssessmentCreate` thành công, trong cùng job đơn hàng ([mvp2-commerce-signals §3](mvp2-commerce-signals.md#3-job-đơn-hàng-bền)).
- Gọi `flowTriggerReceive(handle: "bot-order-detected", payload: {...})`. Payload có id đơn ở khoá mà Shopify quy định cho `order_reference` (**kiểm tra tên khoá khi code**) và các field trên. Payload ≤ 50 KB.
- Ghi `orderRisks.flowFiredAt`. Đã có thì không bắn lại. Lỗi thì retry theo cùng lịch của job.
- Shop không cài Flow → mutation không có tác dụng hoặc báo lỗi, ghi log, không retry vô hạn. Trang cài đặt hiện gợi ý cài Flow.

### Workflow mẫu cho merchant

- Trang hướng dẫn trong app kèm ảnh chụp: **Bot order detected → nếu `Risk level = HIGH` → Add order tags `bot-risk` + Hold fulfillment**.
- **Không** đưa "Cancel order" vào mẫu: huỷ nhầm đơn thật gây thiệt hại không lấy lại được. Ghi cảnh báo trong hướng dẫn.
- Nếu Shopify cho app nộp workflow template (kiểm tra khi code) thì nộp đúng mẫu trên.

### Thay cho webhook riêng

Merchant cần đẩy sự kiện ra hệ thống khác (ERP, Slack, máy chủ riêng) → dùng action **"Send HTTP request"** của Flow ngay sau trigger. App không tự xây hệ thống webhook ra ngoài (ký, retry, quản lý endpoint). Kiểm tra gói Shopify nào có action này; nếu nhiều merchant không dùng được thì mới làm webhook riêng.

## Phần B — API đọc nhãn bot (hoãn)

### Cái đã có sẵn

App khác có quyền `read_orders` **đã đọc được** đánh giá rủi ro của app qua `Order.risk.assessments` (MVP1). Đây là kênh chuẩn mà các app chống gian lận / fulfillment dùng, nên chỉ cần nêu trong mô tả app, không làm thêm gì.

### REST API: hoãn

**Không làm ở MVP2**, chỉ làm khi có merchant hỏi. Lý do:

- Bên dùng chính được nêu là storefront headless, nhưng headless (Hydrogen…) không dùng theme app extension nên không có app embed → không có session → API không có gì để trả.
- App khác đã đọc được nhãn qua `Order.risk.assessments` ở trên.
- Hệ thống của merchant cần đẩy dữ liệu ra ngoài đã có Flow "Send HTTP request" (Phần A).

Thiết kế dưới đây giữ lại để dùng khi làm.

### Thiết kế REST API cho merchant và hệ thống họ uỷ quyền

Dùng cho: storefront headless, hệ thống của merchant, app khác được merchant cấp key.

**Key**

- Merchant tạo key trong trang Cài đặt (đặt tên), tối đa 5 key / shop. Key chỉ hiện **một lần**.
- Định dạng `bd_` + 32 byte ngẫu nhiên base64url. Server chỉ lưu `sha256(key)` trong `apiKeys`.
- Thu hồi → `revokedAt`. Ghi `lastUsedAt` (cập nhật tối đa 1 lần / phút / key).

**Xác thực:** `Authorization: Bearer <key>` → tra `apiKeys` theo hash (index unique, cache RAM 60 giây) → ra shop. Sai hoặc đã thu hồi → `401`.

**Endpoint** (đặt trên tiến trình `admin`, không phải `ingest`):

| Endpoint | Trả về |
|---|---|
| `GET /v1/api/orders/:orderId` | `{ orderId, riskLevel, type, score, reasons: [{ id, text }], assessedAt }`; không có thì `404` |
| `GET /v1/api/visitors/:visitorId` | Session gần nhất của visitor trong 24 giờ: `{ type, score, reasons, lastSeen }`; không có thì `404` |
| `GET /v1/api/stats?from=YYYY-MM-DD&to=YYYY-MM-DD` | Dữ liệu `dailyStats` theo ngày; tối đa 90 ngày, sai định dạng → `400` |

- Chỉ trả dữ liệu của đúng shop sở hữu key.
- Rate limit 120 request / phút / key (`rate-limiter-flexible`) → `429` kèm `Retry-After`.
- `reasons[].id` là id ổn định (cam kết không đổi tên); `text` có thể đổi.
- Phiên bản nằm trong đường dẫn (`/v1`). Tài liệu API: một trang markdown, liên kết từ trang Cài đặt.
- GDPR: API chỉ đọc dữ liệu đang có, nên dữ liệu bị xoá theo `customers/redact` / `shop/redact` thì API cũng không còn.

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Đơn `HIGH` trên dev store có workflow mẫu | Đơn có tag `bot-risk`, bị giữ fulfillment |
| Job đơn hàng chạy lại (retry) | Trigger chỉ bắn một lần |
| Shop chưa cài Flow | Không retry vô hạn; trang cài đặt có gợi ý |
| Workflow "Send HTTP request" tới webhook.site | Nhận được payload |
| (Phần B) API: key hợp lệ, đơn đã gắn cờ | `200` đúng dữ liệu |
| (Phần B) API: key của shop A hỏi đơn của shop B | `404` |
| (Phần B) API: key đã thu hồi | `401` |
| (Phần B) API: 121 request trong một phút | Request thứ 121 nhận `429` |
| (Phần B) API: `stats` khoảng 120 ngày | `400` |
| (Phần B) DB chỉ lưu hash của key | Không tìm thấy key gốc trong DB |
