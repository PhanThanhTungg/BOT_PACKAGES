# 02 — Chống giả beacon: gắn session & mã hoá chuỗi

## Mục đích và giới hạn

Beacon không có xác thực ([MVP1 03](../mvp1/03-ingest-api.md#vì-sao-không-có-chữ-ký--xác-thực)) và `sessionId` do client tự chọn. Hệ quả:

- Ai biết `sessionId` của người khác thì gửi beacon xấu cho session đó. Nhãn chỉ nâng không hạ → nạn nhân bị gắn `bot`.
- Bot tạo một session "sạch" rồi dùng `X-Bot-Session` đó cho request API từ nơi khác ([00 §4](00-scope.md#botmiddleware)).
- Ai cũng sinh được beacon giả hàng loạt mà không cần đụng tới site.

| Việc | Làm được | Không làm được |
|---|---|---|
| Gắn session với trình duyệt tạo ra nó (§1) | Dùng lại `sessionId` từ UA / mạng khác không có tác dụng | Bot tự tạo session của chính nó thì vẫn "sạch" nếu giả đủ |
| Token có ký (§2) | — **Không làm** | |
| Mã hoá chuỗi automation trong bundle (§3), ưu tiên thấp | Đọc bundle không thấy ngay danh sách dấu hiệu | Không có bí mật nào giấu được trong trình duyệt |

Beacon giả hàng loạt bằng thư viện HTTP bị luật header ([MVP1 04 §2](../mvp1/04-server-signals.md#2-header-thiếu--mâu-thuẫn-chỉ-loại-browser)) và giới hạn tần suất ([MVP1 03](../mvp1/03-ingest-api.md#endpoint)) xử lý. Bot chạy trình duyệt thật có session hợp lệ là chuyện bình thường; phần này không nhắm vào chúng, chúng bị bắt bằng các tín hiệu khác.

## 1. Gắn session với trình duyệt tạo ra nó

**Package:** chỉ `bot-server`. Không cần thêm trường: `Session` đã có `ua`, `ip`, `asn`.

- **Beacon:** `sessionId` đã tồn tại mà header `User-Agent` khác `session.ua` → bỏ beacon, trả `204`, tăng bộ đếm "bị bỏ" theo lý do `session-mismatch`. Store làm nguyên tử: `mergeSession` lọc theo cả `ua`, không khớp thì không ghi và trả `null` ([packages §5](../packages.md#store)).
- **`middleware()`:** session chỉ được dùng khi cùng UA với request, và cùng ASN nếu có GeoIP ([01](01-ip-reputation.md)). Lệch → coi như không có session, reason `api.session-mismatch`.
- Không so IP chính xác: người dùng di động đổi Wi-Fi ↔ 4G giữa chừng. So ASN đủ để chặn việc dùng lại session từ một mạng khác; người đổi nhà mạng giữa chừng chỉ bị challenge.
- Chrome mobile bật "trang web cho máy tính" đổi UA giữa session → các beacon sau bị bỏ. Đây là fail open (mất tín hiệu, không gắn nhầm), chấp nhận.

## 2. Token có ký: không làm

Thiết kế cũ: backend của site in vào trang một token `HMAC(secret, siteId|ts)`, beacon thiếu token / sai chữ ký thì cộng điểm. Bỏ vì token **không bao giờ là tín hiệu quyết định**:

- Token không gắn được với từng khách (trang bị cache dùng chung), nên tải một trang là có token dùng được trong cả cửa sổ chấp nhận (~48 giờ).
- Client giả ngây thơ (`curl`, `python-requests`) đã đủ điểm `bot` nhờ luật header, không cần token ([08 §5](08-scoring.md#5-ví-dụ-thành-test-case)).
- Client giả công phu (`curl_cffi`, `curl-impersonate`) giả đủ header thì cũng tải được một trang để lấy token.
- Chi phí thật: `issueToken()`, `getTokenSecrets`, xoay khoá, đo tuổi token theo cache trang, log-only.

Xem lại khi dữ liệu cho thấy nhiều beacon giả qua được luật header (tỷ lệ beacon `human` không có `leave`, không có tương tác, từ cùng IP / ASN tăng bất thường).

Thay thế đã làm: **clearance** cấp sau proof-of-work, gắn session / UA / ASN ([03](03-challenge.md)). Khác token này ở chỗ không lấy được chỉ bằng cách tải trang.

## 3. Mã hoá chuỗi automation

**Ưu tiên thấp**, làm cuối MVP2 nếu còn thời gian: BotD đã công khai đúng danh sách dấu hiệu này, nên lợi ích chỉ là chặn mức `grep` bundle.

Package phân phối qua registry private ([packages §3](../packages.md#3-phân-phối-private)), nhưng điều đó **chỉ giấu được mã server**. Luật và trọng số đã nằm ở server; client chỉ gửi giá trị thô. Việc duy nhất đáng làm ở client: tên biến automation (`cdc_`, `__playwright__binding__`, `webdriver`…) không để dạng chữ trong bundle — lúc build mã hoá bằng XOR với khoá theo phiên bản rồi base64, đến khi chạy mới giải mã. Không đưa source map của client lên production.

### Không làm

- **Keymap đổi tên field theo phiên bản:** đọc client chỉ biết "thu gì", vốn đã công khai qua BotD. Đổi lại thêm một điểm hỏng: server thiếu keymap cho phiên bản client mới (asset trên CDN cập nhật trước server) thì **bỏ toàn bộ beacon mà không báo**.
- `javascript-obfuscator` hoặc công cụ tương tự: làm bundle phình gấp nhiều lần và chậm hơn, phá ngân sách 10 KB.

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Beacon cùng `sessionId`, UA khác `session.ua` | Bị bỏ, `204`, bộ đếm `session-mismatch` tăng; session gốc không đổi |
| `middleware()`: `X-Bot-Session` của trình duyệt thật, gửi từ `curl` với UA khác | `api.session-mismatch`, không nhận nhãn của session đó |
| `middleware()`: cùng UA, khác ASN | Như trên |
| Người dùng di động đổi Wi-Fi → 4G cùng nhà mạng (cùng ASN) | Session vẫn dùng được |
| Bundle sau build (nếu làm §3) | Không chứa chuỗi `webdriver`, `cdc_`, `__playwright` |
| Kích thước | ≤ 10 KB gzip |
