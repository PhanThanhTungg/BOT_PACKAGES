# 07 — Hạ tầng: Redis, ghi session nguyên tử, tách tiến trình

## Mục đích

MVP1 giả định chỉ có một instance `bot-server` ([MVP1 00 §6](../mvp1/00-scope.md#6-dữ-liệu-lưu)). Khi traffic lớn (app Shopify, hoặc site tự host chạy nhiều instance), backend phải chạy nhiều instance sau load balancer mà:

- bộ đếm tần suất và cờ bẫy vẫn đúng trên toàn hệ thống,
- hai beacon cùng session rơi vào hai instance khác nhau mà chấm điểm vẫn đúng,
- **chỉ thêm Redis**, không thêm hạ tầng nào khác.

Tất cả đều **tuỳ chọn**: site một instance không cần gì ở file này, dùng `memoryStore()` như MVP1.

## 1. Redis cho trạng thái chia sẻ

Bên dùng truyền một instance `ioredis` vào option `redis` của `createBotServer()`. Có `redis` thì `bot-server` tự đổi các trạng thái dưới đây sang Redis; không có thì giữ RAM như MVP1.

| Trạng thái MVP1 (RAM) | MVP2 khi có `redis` |
|---|---|
| Rate limit theo IP | `RateLimiterRedis` (cùng API với bản memory) |
| Bộ đếm tần suất ([MVP1 04 §4](../mvp1/04-server-signals.md#4-tần-suất)) | `RateLimiterRedis`, chỉ dùng để đếm |
| Cờ bẫy (`lru-cache`) | `SET trap:<siteId>:<ip>:<uaHash> 1 EX 86400` (cờ chỉ theo IP: TTL ngắn hơn, như MVP1) |
| Cache DNS xác thực bot tốt | **Giữ** `lru-cache` riêng mỗi instance. Trùng vài lần tra DNS là chấp nhận được |
| Cache `resolveSite()`, GeoIP, Tor list | Giữ RAM, mỗi instance tự làm mới |

- (Shopify) Bộ đếm commerce ([shopify/mvp2-commerce-signals](../shopify/mvp2-commerce-signals.md)) do app Shopify tự đếm trên cùng Redis.
- `ioredis` là peer dependency tuỳ chọn của `bot-server`, không cài thì không dùng được option `redis`.
- **Redis lỗi:** `rate-limiter-flexible` dùng `insuranceLimiter` là bản memory, nên vẫn đếm được theo instance. Đọc cờ bẫy lỗi → coi như không có cờ. Không bao giờ để lỗi Redis làm chậm hoặc làm hỏng response `204`.
- Timeout và `enableOfflineQueue` là cấu hình của instance `ioredis` do bên dùng tạo; README khuyến nghị giá trị dưới đây.
- Timeout lệnh Redis 50 ms. Cấu hình `enableOfflineQueue: false` để không dồn lệnh khi mất kết nối.

## 2. Ghi session nguyên tử

### Vấn đề

Store cơ bản (`getSession` / `saveSession`, [packages §5](../packages.md#store)) đọc–sửa–ghi nên chỉ đúng khi một instance thấy mọi beacon của session. MVP1 (app Shopify) gom thay đổi theo `sessionId` trong RAM 1 giây rồi bulk upsert. Cách này chỉ đúng khi một instance thấy **mọi** beacon của session. Với load balancer chia vòng tròn, hai instance cùng ghi một session thì bản ghi sau đè bản ghi trước.

### Cách làm

Store dùng cho nhiều instance hiện thực thêm hai hàm nguyên tử; `bot-server` thấy store có hai hàm này thì dùng thay cho `saveSession`:

| Hàm | Ý nghĩa |
|---|---|
| `mergeSession(delta)` | Bước 1 dưới đây, trả session sau khi cộng |
| `raiseType(session, newType, newRank, newScore)` | Bước 2, trả loại cũ nếu lần này nâng được nhãn, không thì `null` |

Logic chấm điểm vẫn nằm trong package; store chỉ lo ghi nguyên tử. `memoryStore()` không cần (một instance). Bản Mongo dưới đây là của app Shopify, site tự host dùng Mongo có thể chép lại.

Vẫn gom theo `sessionId` trong mỗi instance 1 giây, nhưng ghi bằng toán tử nguyên tử, chia hai bước:

**Bước 1 — cộng dồn** (`findOneAndUpdate`, `upsert`, `returnDocument: "after"`):

- `$inc`: `signals.<id>` (map `{id: count}`), `pageviews`, các bộ đếm hành vi (Shopify: thêm bộ đếm commerce)
- `$min: { firstSeenAt }`, `$max: { lastSeenAt }`, `$setOnInsert`: siteId, visitorId, IP, UA, asn…

**Bước 2 — chấm điểm & nâng nhãn:** tính `score`, `type` từ bản ghi trả về (logic của MVP1 06 giữ nguyên), rồi:

```
findOneAndUpdate(
  { _id, typeRank: { $lt: newRank } },
  { $set: { type: newType, typeRank: newRank }, $max: { score: newScore } },
  { returnDocument: "before" }
)
```

- Có bản ghi trả về → đúng lần này đã nâng nhãn → `bot-server` gọi `onSessionChange(session, prevType)` đúng một lần; bên dùng cập nhật `dailyStats` ở đó (`$inc` −1 ở loại cũ, +1 ở loại mới). Chỉ một lần ghi thắng được điều kiện `$lt`, nên không đếm trùng.
- Không khớp → chỉ `$max` điểm (một `updateOne` riêng).
- **Thứ hạng `typeRank`:** `human` 0 < `suspicious` 1 < `declared-bot` 2 < `bot` 3 < `good-bot` 4. Thứ hạng chỉ tăng nên quy tắc "nhãn chỉ nâng, không hạ" của MVP1 06 được giữ bằng `$lt`. Xác thực DNS thành công → `good-bot` có hạng cao nhất nên luôn thắng, đúng ngoại lệ của MVP1.
- `behavior.no-interaction` (cấp session) tính từ các bộ đếm đã `$inc` trong bản ghi.
- Mỗi lô 1 giây chỉ tốn hai lượt `bulkWrite` (bước 1, rồi bước 2).

## 3. Hàng đợi

- Xử lý beacon: vẫn dùng hàng đợi trong RAM của `bot-server` như MVP1. Chấp nhận mất beacon khi process chết.
- (Shopify) Việc **không được mất** (ghi đánh giá rủi ro, bắn Flow trigger): lưu trạng thái trong `orderRisks` + poller ([shopify/mvp2-commerce-signals §3](../shopify/mvp2-commerce-signals.md#3-job-đơn-hàng-bền--đối-chiếu-ip)).
- Chỉ thêm queue bền (RabbitMQ / Redis Streams) khi đo được mất dữ liệu đáng kể, hoặc khi có service thứ hai cần tiêu thụ sự kiện.

## 4. Triển khai

Package không quy định chạy bao nhiêu tiến trình. Phần chung:

- `bot.close()`: ngừng nhận beacon mới, xử lý xong hàng đợi trong RAM. Bên dùng gọi khi nhận SIGTERM, rồi tự flush store của mình.
- Redis lỗi **không** được làm health check của bên dùng fail.

**(Shopify)** Cách app Shopify triển khai:

- Hai entrypoint: `web/ingest.js` (`/v1/collect`, `/v1/order`, `/v1/pixel`) và `web/admin.js` (OAuth, trang admin, `/proxy`, webhook, `/v1/api`, các job). Dùng chung mã nguồn và cấu hình.
- Ingest có domain riêng (chốt mục để ngỏ ở MVP1 §11). Script và pixel lấy URL ingest từ cấu hình app.
- `GET /healthz` ở cả hai tiến trình: trả `200` khi kết nối được Mongo. Redis lỗi **không** làm health check fail.
- Nhận SIGTERM → ngừng nhận request, flush lô đang chờ, rồi thoát (timeout 10 giây).
- Các job (`features`, xoay khoá token, poller đơn hàng) chạy trong `admin`; tải Tor list do `bot-server` tự làm trong mỗi instance ([01](01-ip-reputation.md)). Nhiều instance `admin` vẫn an toàn vì job nào cũng có khoá (`lockedUntil` / điều kiện trong update).

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Hai beacon cùng session, gửi song song tới 2 instance | Cả hai tín hiệu đều có trong `signals` |
| Session `human` → `bot` do 2 instance gần như cùng lúc | `onSessionChange` chỉ gọi đúng một lần; `dailyStats` chỉ đổi đúng một lần |
| Session `bot` nhận beacon sạch | Vẫn `bot` |
| Googlebot đã xác thực sau khi bị `suspicious` | `good-bot` |
| Load test 2 instance, 1000 beacon/giây, 10 phút | p95 < 20 ms; tổng `pageviews` = số beacon `load` đã gửi |
| Tắt Redis giữa load test | Vẫn trả `204`; rate limit chuyển sang bản memory |
| SIGTERM khi đang có lô chờ | `bot.close()` xử lý hết hàng đợi; lô được ghi trước khi thoát |
| Không truyền `redis` | Chạy như MVP1, không lỗi |
| Rate limit theo IP khi traffic chia đều 2 instance | Ngưỡng tính trên tổng 2 instance |
