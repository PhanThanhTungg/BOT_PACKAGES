# 02 — Chống giả beacon: gắn session, token có ký & mã hoá chuỗi

## Mục đích và giới hạn

Beacon không có xác thực ([MVP1 03](../mvp1/03-ingest-api.md#vì-sao-không-có-chữ-ký--xác-thực)) và `sessionId` do client tự chọn. Hệ quả:

- Ai biết `sessionId` của người khác thì gửi beacon xấu cho session đó. Nhãn chỉ nâng không hạ → nạn nhân bị gắn `bot`.
- Bot tạo một session "sạch" rồi dùng `X-Bot-Session` đó cho request API từ nơi khác ([00 §4](00-scope.md#botmiddleware)).
- Ai cũng sinh được beacon giả hàng loạt mà không cần đụng tới site.

MVP2 làm ba việc, xếp theo hiệu quả trên chi phí:

| Việc | Làm được | Không làm được |
|---|---|---|
| Gắn session với trình duyệt tạo ra nó (§1) | Dùng lại `sessionId` từ UA / mạng khác không có tác dụng | Bot tự tạo session của chính nó thì vẫn "sạch" nếu giả đủ |
| Token có ký, chỉ site tự host (§2) | Muốn giả beacon phải tải trang thật, không sinh offline được | Không gắn token với từng khách vì trang có thể bị cache dùng chung: tải một trang là có token dùng được trong cả cửa sổ chấp nhận |
| Mã hoá chuỗi automation trong bundle (§3) | Đọc bundle không thấy ngay danh sách dấu hiệu | Không có bí mật nào giấu được trong trình duyệt |

Bot chạy trình duyệt thật có session hợp lệ là chuyện bình thường; phần này không nhắm vào chúng, chúng bị bắt bằng các tín hiệu khác.

## 1. Gắn session với trình duyệt tạo ra nó

**Package:** chỉ `bot-server`. Không cần thêm trường: `Session` đã có `ua`, `ip`, `asn`.

- **Beacon:** `sessionId` đã tồn tại mà header `User-Agent` khác `session.ua` → bỏ beacon, trả `204`, tăng bộ đếm "bị bỏ" theo lý do `session-mismatch`. Store làm nguyên tử: `mergeSession` lọc theo cả `ua`, không khớp thì không ghi và trả `null` ([packages §5](../packages.md#store)).
- **`middleware()`:** session chỉ được dùng khi cùng UA với request, và cùng ASN nếu có GeoIP ([01](01-ip-reputation.md)). Lệch → coi như không có session, reason `api.session-mismatch`.
- Không so IP chính xác: người dùng di động đổi Wi-Fi ↔ 4G giữa chừng. So ASN đủ để chặn việc dùng lại session từ một mạng khác; người đổi nhà mạng giữa chừng chỉ bị challenge.
- Chrome mobile bật "trang web cho máy tính" đổi UA giữa session → các beacon sau bị bỏ. Đây là fail open (mất tín hiệu, không gắn nhầm), chấp nhận.

## 2. Token có ký (site tự host)

**Package:** `bot-server` ký và kiểm tra token; `bot-client` chỉ chuyển tiếp token nhận được.

**Shopify: hoãn.** Trên Shopify, Liquid phải tự tính token (secret ở app-data metafield, job xoay khoá), trong khi token chung cho mọi khách nên tải một trang là có token cho mọi bot trong 48 giờ. Chi phí cao, lợi ích thấp. Chỉ làm khi dữ liệu thật cho thấy beacon giả đáng kể (tỷ lệ `ua.http-library` / `header.*` trên beacon tăng). Thiết kế giữ ở [phụ lục](#phụ-lục--token-cho-shopify-hoãn).

### Secret theo site

- Bên dùng sinh 32 byte ngẫu nhiên (`crypto.randomBytes`) cho mỗi site và truyền vào `bot-server` qua option `getTokenSecrets(siteId) → [{ kid, secret }]`. Package không lưu secret.
- Site đơn lẻ: một secret trong biến môi trường là đủ.
- Không truyền `getTokenSecrets` (ví dụ app Shopify) → không xét token, không có tín hiệu `server.*-token`.

### Phát token

Backend của site gọi `bot.issueToken(siteId)` khi render trang, trả về `kid.ts.sig` với `sig = HMAC-SHA256(secret, "<siteId>|<ts>")` dạng hex, rồi in vào trang: `init({ token })` hoặc thuộc tính `data-token` của thẻ script.

- `ts` bị "đóng băng" theo cache trang (CDN / page cache của site) nên token có thể cũ hàng giờ. Đây là lý do có bước đo tuổi ở dưới.
- Script gửi token trong trường `tk` của mọi beacon `load` / `leave` / `form`. Thêm `tk` vào JSON Schema (chuỗi ≤ 128 ký tự).

### Server kiểm tra

1. Tách `kid.ts.sig`; tìm secret theo `kid` trong `getTokenSecrets(siteId)`.
2. Tính lại `HMAC-SHA256(secret, "<siteId>|<ts>")` dạng hex; so bằng `crypto.timingSafeEqual`.
3. Kiểm tra `now - ts ≤ window` (mặc định đề xuất 48 giờ, chốt sau bước đo) và `ts ≤ now + 300`.

| Kết quả | Tín hiệu | Trọng số |
|---|---|---|
| Hợp lệ | — | — |
| Thiếu `tk` | `server.no-token` | 30 |
| Sai định dạng / `kid` lạ / sai chữ ký | `server.bad-token` | 60 |
| Đúng chữ ký nhưng quá hạn | `server.token-expired` | 0 |

Trọng số `bad-token` là 60 chứ không phải 100: nếu có bug xoay khoá, cả site chỉ thành `suspicious`, không thành `bot`.

### Xoay khoá

Việc của bên dùng: thêm `kid` mới vào danh sách trả về từ `getTokenSecrets`, phát token bằng `kid` mới, xoá secret cũ khi quá `window + 1 ngày`. Package chấp nhận mọi `kid` còn trong danh sách.

### Triển khai dần

1. **Log-only 1 tuần** (trọng số 0 qua cấu hình): ghi phân bố `now - ts` và tỷ lệ từng kết quả trên site thật.
2. Chọn `window` sao cho ≥ 99,9% token của session có tương tác thật là hợp lệ.
3. Bật trọng số khi tỷ lệ `bad-token` trên session có tương tác thật ≈ 0.

## 3. Mã hoá chuỗi automation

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
| Beacon từ trang thật, token mới | Không tín hiệu token |
| Trang được cache 6 giờ | Token hợp lệ (trong `window`) |
| `curl` gửi payload đúng schema, không có `tk` | `server.no-token` |
| Token tự chế / sửa `ts` | `server.bad-token` |
| Token của site A dùng cho site B | `server.bad-token` |
| Ngay sau xoay khoá, trang cache còn `kid` cũ | Hợp lệ |
| Token cũ hơn `window` | `server.token-expired`, không cộng điểm |
| Không truyền `getTokenSecrets` | Không có tín hiệu token |
| Bundle sau build | Không chứa chuỗi `webdriver`, `cdc_`, `__playwright` |
| Kích thước | ≤ 10 KB gzip |

## Phụ lục — Token cho Shopify (hoãn)

Shopify không gọi backend lúc render trang, nên Liquid của app embed tự tính token với cùng công thức (`siteId` = `shop.permanent_domain`) rồi in vào `data-token`:

```liquid
{%- assign ts = 'now' | date: '%s' -%}
{%- capture msg -%}{{ shop.permanent_domain }}|{{ ts }}{%- endcapture -%}
{{ app.metafields.bot.token_kid }}.{{ ts }}.{{ msg | hmac_sha256: app.metafields.bot.token_secret }}
```

- Secret lưu ở `shops.tokenSecrets` và app-data metafield của AppInstallation để Liquid đọc được. App truyền `getTokenSecrets(shop)` đọc từ `shops`.
- Job 30 ngày trong tiến trình `admin` ghi metafield + `tokenSecrets`; gỡ app → `shop/redact` xoá cả secret.
- `ts` bị đóng băng theo cache trang của Shopify → bắt buộc bước đo tuổi token như §2.
