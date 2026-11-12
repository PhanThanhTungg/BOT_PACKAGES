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
| Cờ `rate.ip-flood` (`lru-cache`) | `SET flood:<ip>:<uaHash> 1 EX 3600` |
| Cache DNS xác thực bot tốt | **Giữ** `lru-cache` riêng mỗi instance. Trùng vài lần tra DNS là chấp nhận được |
| Cache `resolveSite()`, GeoIP, Tor list, dải IP bot | Giữ RAM, mỗi instance tự làm mới |

- (Shopify) Bộ đếm commerce ([shopify/mvp2-commerce-signals](../shopify/mvp2-commerce-signals.md)) do app Shopify tự đếm trên cùng Redis.
- `ioredis` là peer dependency tuỳ chọn của `bot-server`, không cài thì không dùng được option `redis`.
- **Redis lỗi:** `rate-limiter-flexible` dùng `insuranceLimiter` là bản memory, nên vẫn đếm được theo instance. Đọc cờ bẫy lỗi → coi như không có cờ. Không bao giờ để lỗi Redis làm chậm hoặc làm hỏng response `204`.
- Timeout và `enableOfflineQueue` là cấu hình của instance `ioredis` do bên dùng tạo; README khuyến nghị giá trị dưới đây.
- Timeout lệnh Redis 50 ms. Cấu hình `enableOfflineQueue: false` để không dồn lệnh khi mất kết nối.

## 2. Ghi session nguyên tử

### Vấn đề

Đọc–sửa–ghi chỉ đúng khi một instance thấy **mọi** beacon của session. Với load balancer chia vòng tròn, hai instance cùng ghi một session thì bản ghi sau đè bản ghi trước.

### Cách làm

Interface store đã nguyên tử từ MVP1 (`mergeSession` / `raiseType`, [packages §5](../packages.md#store)), nên `bot-server` không đổi gì khi chạy nhiều instance: chỉ store phải ghi bằng toán tử nguyên tử của DB. Logic chấm điểm vẫn nằm trong package. `memoryStore()` chỉ chạy một instance. Bản Mongo dưới đây là của app Shopify, site tự host dùng Mongo có thể chép lại.

Vẫn gom theo `sessionId` trong mỗi instance 1 giây, nhưng ghi bằng toán tử nguyên tử, chia hai bước:

**Bước 1 — cộng dồn** (`updateOne` với `upsert` trong một `bulkWrite({ ordered: false })`, rồi đọc lại):

- `$inc`: `signals.<id>` (map `{id: count}`), `pageviews`, các bộ đếm hành vi (Shopify: thêm bộ đếm commerce)
- `$min: { firstSeen }`, `$max: { lastSeen }`, `$setOnInsert`: siteId, visitorId, IP, UA, asn…, `typeRank: -1` (chưa phân loại, [MVP1 06](../mvp1/06-scoring.md#đơn-vị-session))
- `asns`: thêm ASN của beacon, giữ tối đa 5 phần tử ([01 §2](01-ip-reputation.md#2-tra-cứu)); dùng update pipeline (`$cond` theo `$size`), vì `$addToSet` không giới hạn được kích thước
- Filter theo cả `{ _id, ua }` ([02 §1](02-anti-forgery.md#1-gắn-session-với-trình-duyệt-tạo-ra-nó)): `sessionId` đã có với UA khác thì upsert trùng khoá → lỗi của đúng lệnh đó (theo `index` trong `writeErrors`) → store trả `null` cho beacon đó, `bot-server` bỏ beacon. `ordered: false` để một lệnh lỗi không chặn cả lô.
- `bulkWrite` không trả document sau khi update → `find({ _id: { $in: ids } })` đọc lại các session vừa ghi.

**Bước 2 — chấm điểm & nâng nhãn:** tính `score`, `type` từ bản ghi đọc lại (logic của MVP1 06 giữ nguyên). Session có `newRank` không lớn hơn `typeRank` đã đọc → gom vào một `bulkWrite` chỉ `$max` điểm. Session cần nâng nhãn (số ít) → từng lệnh riêng, vì `bulkWrite` không cho biết từng lệnh có khớp điều kiện hay không:

```
findOneAndUpdate(
  { _id, typeRank: { $lt: newRank } },
  { $set: { type: newType, typeRank: newRank }, $max: { score: newScore } },
  { returnDocument: "before" }
)
```

- Có bản ghi trả về → đúng lần này đã nâng nhãn → `bot-server` gọi `onSessionChange(session, prevType)` đúng một lần (`prevType = null` nếu bản ghi cũ có `typeRank = -1`); bên dùng cập nhật `dailyStats` ở đó: lần đầu chỉ +1 ở loại mới, về sau −1 ở loại cũ, +1 ở loại mới, đều theo ngày `firstSeen` của session. Chỉ một lần ghi thắng được điều kiện `$lt`, nên không đếm trùng.
- Không khớp (instance khác đã nâng trước) → chỉ `$max` điểm (một `updateOne` riêng).
- **Thứ hạng `typeRank`:** chưa phân loại -1 < `human` 0 < `suspicious` 1 < `declared-bot` 2 < `bot` 3 < `good-bot` 4. Thứ hạng chỉ tăng nên quy tắc "nhãn chỉ nâng, không hạ" của MVP1 06 được giữ bằng `$lt`. Xác thực DNS thành công → `good-bot` có hạng cao nhất nên luôn thắng, đúng ngoại lệ của MVP1.
- `behavior.no-interaction` (cấp session) tính từ các bộ đếm đã `$inc` trong bản ghi.
- Mỗi lô 1 giây: một `bulkWrite` (bước 1) + một `find` + một `bulkWrite` `$max` điểm + vài `findOneAndUpdate` cho session đổi nhãn. Đưa con số này vào load test (§Test case), không ước lượng theo "hai lượt ghi".

## 3. Hàng đợi

- Xử lý beacon: vẫn dùng hàng đợi trong RAM của `bot-server` như MVP1. Chấp nhận mất beacon khi process chết.
- (Shopify) Việc **không được mất** (ghi đánh giá rủi ro, bắn Flow trigger): lưu trạng thái trong `orderRisks` + poller ([shopify/mvp2-commerce-signals §3](../shopify/mvp2-commerce-signals.md#3-job-đơn-hàng-bền)).
- Chỉ thêm queue bền (RabbitMQ / Redis Streams) khi đo được mất dữ liệu đáng kể, hoặc khi có service thứ hai cần tiêu thụ sự kiện.

## 4. Triển khai

Package không quy định chạy bao nhiêu tiến trình. Phần chung:

- `bot.close()`: ngừng nhận beacon mới, xử lý xong hàng đợi trong RAM. Bên dùng gọi khi nhận SIGTERM, rồi tự flush store của mình.
- Redis lỗi **không** được làm health check của bên dùng fail.

**(Shopify)** Cách app Shopify triển khai:

- Hai entrypoint: `web/ingest.js` (`/v1/e`, `/v1/ce`) và `web/admin.js` (OAuth, trang admin, `/proxy`, webhook (kể cả `orders/create`), các job). Dùng chung mã nguồn và cấu hình.
- Ingest có domain riêng (chốt mục để ngỏ ở MVP1 §11). Script và pixel lấy URL ingest từ cấu hình app.
- `GET /healthz` ở cả hai tiến trình: trả `200` khi kết nối được Mongo. Redis lỗi **không** làm health check fail.
- Nhận SIGTERM → ngừng nhận request, flush lô đang chờ, rồi thoát (timeout 10 giây).
- Các job (`features`, poller đơn hàng) chạy trong `admin`; tải Tor list do `bot-server` tự làm trong mỗi instance ([01](01-ip-reputation.md)). Nhiều instance `admin` vẫn an toàn vì job nào cũng có khoá (`lockedUntil` / điều kiện trong update).

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Hai beacon cùng session, gửi song song tới 2 instance | Cả hai tín hiệu đều có trong `signals` |
| Session `human` → `bot` do 2 instance gần như cùng lúc | `onSessionChange` chỉ gọi đúng một lần; `dailyStats` chỉ đổi đúng một lần |
| Session mới, lần phân loại đầu ra `human` | `onSessionChange(session, null)` một lần; `dailyStats.human` +1, không loại nào bị trừ |
| Session tạo 23:59, thành `bot` lúc 00:01 | `dailyStats` trừ / cộng cùng ngày `firstSeen`, không ngày nào âm |
| Lô có một beacon lệch UA | Chỉ beacon đó bị bỏ; các beacon khác trong lô vẫn được ghi |
| Session `bot` nhận beacon sạch | Vẫn `bot` |
| Googlebot đã xác thực sau khi bị `suspicious` | `good-bot` |
| Load test 2 instance, 1000 beacon/giây, 10 phút | p95 < 20 ms; tổng `pageviews` = số beacon `load` đã gửi |
| Tắt Redis giữa load test | Vẫn trả `204`; rate limit chuyển sang bản memory |
| SIGTERM khi đang có lô chờ | `bot.close()` xử lý hết hàng đợi; lô được ghi trước khi thoát |
| Không truyền `redis` | Chạy như MVP1, không lỗi |
| Rate limit theo IP khi traffic chia đều 2 instance | Ngưỡng tính trên tổng 2 instance |
