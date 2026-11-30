# 03 — `bot-server`: nhận beacon (ingest)

> Package: `@phanthanhtungg/bot-server`, hàm `collect()` và adapter `expressHandlers().collect`. API: [../packages.md §5](../packages.md#5-phanthanhtunggbot-server).

## Mục đích

Nhận beacon từ client ([01](01-storefront-script.md)). Đây là cửa ngõ của dữ liệu không đáng tin, và với bên dùng nhiều site là chỗ chịu tải lớn nhất.

## Endpoint

Đường dẫn do bên dùng chọn khi mount (ví dụ `POST /bd/e`). Adapter Express làm bước 1–2 và 7; hàm lõi `collect({ body, headers, ip })` làm bước 3–6 và 8.

**Đặt tên trung tính:** tránh `collect`, `track`, `pixel`, `beacon`, `analytics` trong đường dẫn hay tên domain. Danh sách chặn của ad-blocker hay khớp các từ này → người dùng có ad-blocker mất beacon (giảm độ phủ; ở MVP2 thành `unknown` trong `middleware()`). README package ghi rõ.

| Bước | Làm gì | Nếu sai |
|---|---|---|
| 1. CORS | Chỉ khi request có `Origin` khác domain của endpoint: trả `Access-Control-Allow-Origin` nếu `Origin` thuộc `origins` của site (`resolveSite`), trả lời preflight `OPTIONS`. Không dùng cookie nên không cần `Allow-Credentials`. Cùng domain thì bỏ qua bước này | — |
| 2. Giới hạn kích thước | Body tối đa `maxBodyBytes` (mặc định 8 KB), đọc dạng text (vì client gửi `text/plain`) rồi `JSON.parse` | `413` / bỏ |
| 3. Validate schema | `ajv` với JSON Schema compile một lần khi khởi động; bật `removeAdditional` để bỏ trường lạ. Đúng các trường ở [01 §6](01-storefront-script.md#6-payload); kiểu dữ liệu, độ dài chuỗi, ID đúng dạng UUID; `v` nằm trong các phiên bản server còn đọc được ([../packages.md §6](../packages.md#6-phiên-bản)) | Bỏ, trả `204` |
| 4. Kiểm tra site | `resolveSite(siteId)` của bên dùng trả `{ origins }`. Kết quả cache trong RAM vài phút, **kể cả `null`**, bằng `lru-cache` có giới hạn số entry (`siteId` rác không làm phình RAM). Site đơn lẻ trả cố định. `siteId` ngẫu nhiên luôn trượt cache → bên dùng nhiều site nên tra trong RAM, không truy vấn DB mỗi beacon (ví dụ giữ toàn bộ site đang hoạt động trong một `Map`) | `null` → bỏ, trả `204` |
| 5. Giới hạn tần suất theo IP | `rate-limiter-flexible` bản memory, khoá `ip + siteId` (`siteId` đã qua bước 4, nên số khoá bị chặn bởi số site thật): quá `rateLimitPerIp` beacon / phút / IP / site (mặc định 600) thì **bỏ beacon**. Khoá có `siteId` vì bên dùng nhiều site nhận beacon của mọi site: một IP CGNAT nhà mạng lớn cộng dồn trên hàng trăm site sẽ chạm 600 giờ cao điểm, kéo theo mất beacon và `rate.ip-flood` cho cả dải người dùng, tăng bộ đếm "bị bỏ", ghi cờ `ip + hash(ua)` (`lru-cache`, TTL 1 giờ) và gọi `onRateLimit({ ip, ua })` tối đa 1 lần / IP / phút. Beacon lệch `Origin` (bước 6) vẫn bị đếm và bị bỏ, nhưng không ghi cờ này. Beacon sau đó của cùng IP + UA (lọt dưới ngưỡng) nhận `rate.ip-flood` ([04 §4](04-server-signals.md#4-tần-suất)): bot không được càng nhanh càng vô hình | Bỏ im lặng, vẫn trả `204` |
| 6. Kiểm tra Origin | `Origin` thuộc `origins` của site, **hoặc** bằng `https://<Host>` của chính request (site quên khai www / apex vẫn đúng). Request cùng domain vẫn mang `Origin` với `POST`. Origin `http://` phải khai trong `origins`: tự nhận `http://<Host>` thì client giả được miễn luật thiếu Sec-Fetch của trang HTTP ([04 §2](04-server-signals.md#2-header-thiếu--mâu-thuẫn-chỉ-loại-browser)) | Không bỏ; gắn tín hiệu `server.origin-mismatch` ([04](04-server-signals.md)). Beacon này không góp vào các bộ đếm theo IP / IP + UA ở [04 §4](04-server-signals.md#4-tần-suất). Riêng `http://<Host>` chưa khai (site còn chạy HTTP mà quên khai): không gắn tín hiệu, `onError` nhắc một lần / site, vẫn không được miễn luật thiếu Sec-Fetch (khách trên trang đó ra `suspicious`, không phải `bot`) |
| 7. Trả lời | `204 No Content` ngay | — |
| 8. Xử lý sau | Hàng đợi trong process, tối đa `maxQueue` beacon (đầy thì bỏ beacon mới, tăng bộ đếm "bị bỏ"; không để bộ nhớ tăng vô hạn khi bị flood hoặc store chậm): tín hiệu server ([04](04-server-signals.md)) → `store.mergeSession` (cộng tín hiệu, bộ đếm) → chấm điểm ([06](06-scoring.md)) → `store.raiseType` → `onSessionChange` nếu `type` đổi | Lỗi (kể cả lỗi từ store / hook của bên dùng) thì nuốt và báo qua `onError` nếu có, không ảnh hưởng client |

**Vì sao kiểm tra site trước khi giới hạn tần suất:** khoá giới hạn có `siteId`, mà `siteId` lấy từ body do client gửi. Đếm trước khi kiểm tra thì mỗi `siteId` ngẫu nhiên là một khoá mới: không bao giờ chạm ngưỡng, không bao giờ có `rate.ip-flood`, và bộ đếm phình RAM.

**Beacon lỗi:** beacon trượt bước 3–4 (sai schema, site không hợp lệ) tính vào một bộ đếm riêng khoá `ip` (60 / phút, không có option). IP vượt ngưỡng thì beacon kế tiếp bị bỏ ngay sau bước 2, không validate và không gọi `resolveSite` nữa, cho tới hết cửa sổ.

**Từ bước 3 trở đi luôn trả `204`, kể cả khi bỏ beacon:** không cho kẻ dò biết beacon nào bị loại và vì sao. Bước 2 trả `413` vì giới hạn kích thước không tiết lộ gì về luật.

## Vì sao không có chữ ký / xác thực

Beacon đến từ trình duyệt của khách bất kỳ, nên không có bí mật nào giấu được trong script. Hệ quả:

- Ai cũng gửi được beacon giả cho một site. Bước 3–6 giới hạn thiệt hại: phải đúng schema, phải là site thật, bị giới hạn tần suất.
- Beacon giả "trông như người" chỉ làm bot đó **tránh bị đếm**, không ảnh hưởng người khác.
- Beacon giả "trông như bot" cho `visitorId` của người khác → có thể làm bẩn số liệu. Rủi ro chấp nhận ở MVP1, vì `visitorId` ngẫu nhiên và không lộ ra ngoài trình duyệt của chủ nó.
- Không làm token có ký: tải một trang là có token, nên token không bao giờ là tín hiệu quyết định ([../mvp2/02 §2](../mvp2/02-anti-forgery.md#2-token-có-ký-không-làm)). Beacon giả bằng thư viện HTTP đã bị luật header bắt ([04 §2](04-server-signals.md#2-header-thiếu--mâu-thuẫn-chỉ-loại-browser)).

## Lấy IP

- Hàm lõi nhận `ip` từ bên dùng, không tự đọc header.
- Adapter Express dùng `req.ip`. Bên dùng đứng sau load balancer / CDN thì phải cấu hình `trust proxy` đúng số hop; tài liệu package ghi rõ điều này, vì cấu hình sai thì mọi beacon có chung IP của load balancer.
- **Tự kiểm tra cấu hình:** nếu > 50% beacon **hợp lệ** trong cửa sổ gần nhất (1.000 beacon) có IP private / loopback (`10.`, `172.16–31.`, `192.168.`, `127.`, `100.64/10`, `169.254/16`, `::1`, `fc00::/7`, `fe80::/10`) thì `trust proxy` gần như chắc chắn sai: báo qua `onError` và **tắt mọi tín hiệu theo IP** (`rate.sessions-per-ip`, `rate.ip-flood`, cờ bẫy theo IP; `ip.*` ở MVP2) **và giới hạn tần suất theo IP** (bước 5 và bộ đếm beacon lỗi) cho tới khi tỷ lệ về bình thường. Không tắt thì mọi người chung một IP: cùng dính các tín hiệu này, và beacon vượt 600 / phút của cả site bị bỏ.
  - Chỉ đếm beacon qua validate (POST rác không đẩy được tỷ lệ). Đủ 1.000 beacon mà IP public chiếm đa số → **chốt**, không xét lại tới khi khởi động lại: với `trust proxy: true`, attacker giả `X-Forwarded-For: 10.x` không tắt được tín hiệu theo IP của cả site.
  - > 50% beacon từ IP datacenter (MVP2, `ip.datacenter`) → chỉ cảnh báo qua `onError`: thường là CDN / load balancer đứng trước mà thiếu `trust proxy` (IP edge của CloudFront nằm trong dải AWS).
- Chuẩn hoá `::ffff:1.2.3.4` → `1.2.3.4`.
- IP nằm trong `Session` (bên dùng lưu, gợi ý TTL 30 ngày) và cờ RAM.

## Ghi dữ liệu

Package gọi `store.mergeSession` cho mỗi beacon và `store.raiseType` khi chấm lại điểm. Việc ghi theo lô là của store:

- `memoryStore()` ghi thẳng vào RAM, không cần lô.
- Store lưu DB của bên dùng có lưu lượng lớn nên gom delta theo `sessionId` trong một khoảng ngắn (ví dụ 1 giây) rồi bulk upsert bằng toán tử nguyên tử (`$inc`, `$min`, `$max`; cách làm ở [../mvp2/07 §2](../mvp2/07-infra-scale.md#2-ghi-session-nguyên-tử)); index theo (`siteId`, `sessionId`) unique; TTL theo `firstSeen`.
- Thống kê theo ngày cập nhật trong `onSessionChange` (trừ ở loại cũ, cộng ở loại mới), để dashboard không phải quét session.

## Giới hạn MVP1

- Hàng đợi trong RAM: process chết thì mất các beacon chưa xử lý. Chấp nhận được với dữ liệu thống kê.
- Cờ tạm trong RAM theo từng instance (xem [00 §6](00-scope.md#6-dữ-liệu-lưu)).

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Beacon hợp lệ | `204`, `mergeSession` được gọi với delta đúng |
| Body > 8 KB | Bị bỏ |
| JSON lỗi / thiếu trường / ID sai dạng / `v` quá cũ | `204`, không gọi store |
| `resolveSite` trả `null` | `204`, không gọi store |
| Cùng `siteId` không hợp lệ gửi liên tục | `resolveSite` chỉ bị gọi 1 lần trong thời gian cache |
| Một IP gửi liên tục beacon với `siteId` ngẫu nhiên | Sau 60 beacon / phút: bị bỏ ngay sau bước 2, `resolveSite` không bị gọi thêm; bộ đếm giới hạn tần suất không có khoá mới |
| IP gửi quá giới hạn | Beacon thừa bị bỏ, bộ đếm "bị bỏ" tăng; `onRateLimit` gọi 1 lần / phút; beacon kế tiếp của cùng IP + UA có `rate.ip-flood` |
| Preflight `OPTIONS` từ origin hợp lệ | Trả đúng header CORS |
| Cùng domain | Không có header CORS thừa, beacon vẫn được xử lý |
| `Origin` không thuộc site | Ghi với tín hiệu `server.origin-mismatch` |
| `store.mergeSession` / hook throw | Vẫn `204`, process không sập, `onError` được gọi |
| 1000 beacon / giây với `memoryStore` (load test) | p95 < 20 ms |
| Hàng đợi đầy (`maxQueue`) | Beacon mới bị bỏ, bộ đếm "bị bỏ" tăng, bộ nhớ không tăng tiếp |
| `trust proxy` sai: mọi beacon có IP `10.0.0.1` | Có cảnh báo qua `onError`; không ai dính `rate.sessions-per-ip` / `rate.ip-flood` / cờ bẫy theo IP; beacon không bị bỏ vì giới hạn theo IP |
