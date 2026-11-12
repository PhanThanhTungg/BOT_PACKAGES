# 02 — Chống giả beacon: token có ký & làm rối script

## Mục đích và giới hạn

Beacon không có xác thực ([MVP1 03](../mvp1/03-ingest-api.md#vì-sao-không-có-chữ-ký--xác-thực)): ai cũng có thể sinh beacon giả hàng loạt mà không cần đụng tới site. MVP2 nâng chi phí của việc giả:

| Làm được | Không làm được |
|---|---|
| Beacon phải mang token mà **chỉ backend của site render ra được** vào HTML (Shopify: Liquid của app embed) → muốn giả phải tải trang thật, không sinh offline được | Không gắn token với từng khách: trang có thể bị cache dùng chung (Shopify: Liquid không biết IP) |
| Đọc script không thấy ngay tên tín hiệu / cấu trúc payload; mỗi bản phát hành lại đổi tên field | Không có bí mật nào giấu được trong trình duyệt; người kiên nhẫn vẫn đọc ra |

Bot chạy trình duyệt thật có token hợp lệ là chuyện bình thường. Phần này không nhắm vào chúng; chúng bị bắt bằng các tín hiệu khác.

## 1. Token có ký

**Package:** `bot-server` ký và kiểm tra token; `bot-client` chỉ chuyển tiếp token nhận được.

### Secret theo site

- Bên dùng sinh 32 byte ngẫu nhiên (`crypto.randomBytes`) cho mỗi site và truyền vào `bot-server` qua option `getTokenSecrets(siteId) → [{ kid, secret }]`. Package không lưu secret.
- Site đơn lẻ: một secret trong biến môi trường là đủ.
- **(Shopify)** Secret lưu ở `shops.tokenSecrets` và **app-data metafield** của AppInstallation để Liquid đọc được — chi tiết ở [../shopify/00-integration.md](../shopify/00-integration.md).

### Phát token

Backend của site gọi `bot.issueToken(siteId)` khi render trang, trả về `kid.ts.sig` với `sig = HMAC-SHA256(secret, "<siteId>|<ts>")` dạng hex, rồi in vào trang: `init({ token })` hoặc thuộc tính `data-token` của thẻ script.

### (Shopify) Liquid trong app embed block

Shopify không gọi được backend lúc render trang, nên Liquid tự tính token với cùng công thức (`siteId` = `shop.permanent_domain`). In thêm một giá trị cạnh các giá trị Liquid sẵn có ([../shopify/00-integration.md](../shopify/00-integration.md)):

```liquid
{%- assign ts = 'now' | date: '%s' -%}
{%- capture msg -%}{{ shop.permanent_domain }}|{{ ts }}{%- endcapture -%}
{{ app.metafields.bot.token_kid }}.{{ ts }}.{{ msg | hmac_sha256: app.metafields.bot.token_secret }}
```

- `ts` bị "đóng băng" theo cache trang (của Shopify, hoặc CDN / page cache của site) nên token có thể cũ hàng giờ. Đây là lý do có bước đo tuổi ở dưới.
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

- Việc của bên dùng: thêm `kid` mới vào danh sách trả về từ `getTokenSecrets`, phát token bằng `kid` mới, xoá secret cũ khi quá `window + 1 ngày`. Package chấp nhận mọi `kid` còn trong danh sách.
- **(Shopify)** Job 30 ngày trong tiến trình `admin` ghi metafield + `tokenSecrets`; gỡ app → `shop/redact` xoá cả secret.

### Triển khai dần

1. **Log-only 1 tuần** (trọng số 0 qua cấu hình): ghi phân bố `now - ts` và tỷ lệ từng kết quả trên site thật.
2. Chọn `window` sao cho ≥ 99,9% token của session có tương tác thật là hợp lệ.
3. Bật trọng số khi tỷ lệ `bad-token` trên session có tương tác thật ≈ 0.

## 2. Làm rối script

Package phân phối qua registry private ([packages §3](../packages.md#3-phân-phối-private)), nhưng điều đó **chỉ giấu được mã server**. Bản build `bot-client` vẫn chạy trong mọi trình duyệt, ai cũng tải về đọc được, nên vẫn phải làm rối. Không đưa source map của client lên production.

### Keymap theo phiên bản

- Mã nguồn `bot-client` dùng tên field qua hằng số (`K.webdriver`, `K.tz`…).
- Bước build sinh **bảng ánh xạ ngẫu nhiên** tên thật → 2–3 ký tự, thay vào bundle bằng `define` của esbuild, xuất `keymaps/<v>.json` đóng vào `bot-server` cùng số phiên bản ([packages §6](../packages.md#6-phiên-bản)).
- Server: trước khi validate, đổi key của payload theo keymap của `v`, rồi validate bằng JSON Schema viết theo tên thật (schema không đổi theo phiên bản).
- `v` không có keymap → bỏ beacon, trả `204`.
- `bot-server` giữ keymap của phiên bản hiện tại và **2 bản minor trước**, và không ít hơn các bản phát hành trong 14 ngày gần nhất: trang bị cache có thể vẫn trỏ tới asset cũ (Shopify: CDN của Shopify).

### Chuỗi nhạy cảm

Tên biến automation (`cdc_`, `__playwright__binding__`, `webdriver`…) không để dạng chữ trong bundle: lúc build mã hoá bằng XOR với khoá theo phiên bản rồi base64, đến khi chạy mới giải mã.

### Không làm

- `javascript-obfuscator` hoặc công cụ tương tự: làm bundle phình gấp nhiều lần và chậm hơn, phá ngân sách 10 KB. Chỉ cân nhắc lại khi đo xong mà vẫn còn dư ngân sách.

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Beacon từ trang thật, token mới | Không tín hiệu token |
| Trang được cache 6 giờ | Token hợp lệ (trong `window`) |
| `curl` gửi payload đúng schema, không có `tk` | `server.no-token` |
| Token tự chế / sửa `ts` | `server.bad-token` |
| Token của site A dùng cho site B | `server.bad-token` |
| Ngay sau xoay khoá, trang cache còn `kid` cũ | Hợp lệ |
| Token cũ hơn `window` | `server.token-expired`, không cộng điểm |
| Bundle sau build | Không chứa chuỗi `webdriver`, `cdc_`, `__playwright`; tên field 2–3 ký tự |
| Hai bản script đang cùng chạy (v cũ + v mới) | Server đọc được cả hai |
| `v` lạ | Bỏ, `204` |
| Kích thước | ≤ 10 KB gzip |
