# MVP3 (Shopify) — Chặn ở checkout bằng Shopify Function (E4)

> Phần riêng của app Shopify, dùng `bot-server` qua hook / `getVerdict()` — xem [00-integration.md](00-integration.md).

## Bản chất và giới hạn

App không chặn được việc tải trang, nhưng **Cart & Checkout Validation Function** chặn được việc hoàn tất checkout. Function có các ràng buộc sau:

- Chạy trong hạ tầng của Shopify (WebAssembly), **không gọi mạng** ra server app (network access chỉ có ở một số API / gói nhất định: kiểm tra khi code, không dựa vào nó).
- Chỉ đọc được dữ liệu của cart. Muốn Function biết "session này là bot", script phải ghi **cờ vào cart**.
- **Bot điều khiển được cart của chính nó** → bot gỡ cờ là né được (overview đã ghi rủi ro này).
- `require-human` tin verdict `h`, mà session "sạch" thì bot đủ công phu tạo được bằng beacon giả (giá trị client và bộ đếm hành vi đều do client tự khai). `/v1/verdict` chỉ cấp token khi request cùng UA / ASN với session ([../mvp2/02 §1](../mvp2/02-anti-forgery.md#1-gắn-session-với-trình-duyệt-tạo-ra-nó)) và chạy luật header trên chính request — nâng chi phí, không loại bỏ.

Vì vậy E4 phải **đánh giá trước**, và chỉ có giá trị ở hai chế độ hẹp (§2).

## 1. Spike đánh giá (go / no-go)

Dùng dữ liệu MVP2 và một prototype Function trên dev store.

| # | Câu hỏi | Cách trả lời | Ngưỡng go |
|---|---|---|---|
| Q1 | Bao nhiêu % đơn `HIGH` có session **đã là `bot` trước** `checkout_started`? (chế độ `block-flagged` chặn được những đơn này) | Truy vấn `orderRisks` + `sessions` + mốc thời gian beacon / pixel, 30 ngày | ≥ 30% |
| Q2 | Trong số đơn ở Q1, bao nhiêu % bị merchant đánh dấu "Không phải bot"? | `labels` | ≤ 1% |
| Q3 | Merchant có cần chặn không (bán hàng drop số lượng giới hạn, bị thử thẻ)? | Phỏng vấn ≥ 5 merchant đang dùng app | ≥ 2 merchant muốn bật |
| Q4 | Input của Function có đọc được: cart attribute, tag sản phẩm (`hasAnyTag`), `buyerJourney.step`, metafield cấu hình của validation, **ngày hiện tại** (`localTime` hoặc tương đương), **id / token của cart**? HMAC-SHA256 có nằm trong giới hạn instruction không? | Prototype Rust trên dev store | Đọc được tất cả. Không đọc được id / token cart → **no-go cho `require-human`** (một token `h` lấy từ trình duyệt thật dùng được cho cart của cả đàn bot tới hết ngày hôm sau); `block-flagged` vẫn go được |

Ghi kết quả vào tài liệu này. Không đạt → dừng E4, ghi lý do.

## 2. Thiết kế

### Chế độ (`shops.settings.checkoutProtection`)

| Chế độ | Chặn khi | Dành cho |
|---|---|---|
| `off` (mặc định) | Không chặn | Mọi shop |
| `block-flagged` | Cart có verdict **hợp lệ** ghi `bot` | Chặn bot ngây thơ (không gỡ cờ) |
| `require-human` | Cart có sản phẩm gắn tag `bot-protected` mà **không có** verdict `human` hợp lệ | Hàng drop / số lượng giới hạn, merchant chấp nhận đánh đổi |

Chỉ thực thi ở bước `CHECKOUT_COMPLETION` (kiểm tra tên enum khi code), không chặn ở bước thao tác giỏ.

### Verdict token

- `POST /v1/verdict` (ingest, CORS) với body `{ shop, sessionId, cartToken }`. Server đọc session hiện tại và trả `{ t }`:
  - `payload = base64url(JSON { s: shopId, v: "h" | "b", d: yyyymmdd, c: cartToken? })`
  - `t = kid + "." + payload + "." + hex(HMAC-SHA256(fnSecret, payload))`
  - `v = "b"` khi `type = bot`; `v = "h"` khi `type ∈ {human, good-bot}` và session có ≥ 1 beacon `leave` (đã có dữ liệu hành vi); các trường hợp khác không trả token.
  - `c` **bắt buộc** với `require-human` (Q4): token không dùng lại được cho cart khác. Với `block-flagged` thì `c` không bắt buộc — bot không có lợi gì khi dùng lại token `b`.
- `fnSecret` lưu ở `shops.fnSecrets[]` và ở metafield của validation (§3); xoay mỗi 30 ngày, giữ 2 `kid`.
- Rate limit `/v1/verdict`: 30 / phút / IP.

### Script ghi cờ vào cart

Chỉ chạy khi Liquid in ra chế độ ≠ `off`:

1. Sau beacon `load` 2 giây, `GET /cart.js`. Cart rỗng thì dừng.
2. Gọi `/v1/verdict` → có `t` thì `POST /cart/update.js` với `{ attributes: { _bdv: t } }`. Attribute bắt đầu bằng `_` thường bị ẩn ở checkout.
3. Lặp lại mỗi 10 phút khi tab còn mở và cart không rỗng.

## 3. Function

Thư mục `extensions/bot-checkout-validation/`, viết bằng Rust, API Cart & Checkout Validation (kiểm tra tên target theo phiên bản API khi code).

**Input query** (khung):

```graphql
query Input {
  cart {
    attribute(key: "_bdv") { value }
    lines { merchandise { ... on ProductVariant { product { hasAnyTag(tags: ["bot-protected"]) } } } }
  }
  buyerJourney { step }
  validation { metafield(namespace: "$app:bot", key: "fn_config") { value } }
  # + ngày hiện tại và id cart theo kết quả Q4
}
```

`fn_config` = `{ mode, secrets: [{ kid, secret }] }`, do app ghi bằng `metafieldsSet` khi merchant đổi chế độ hoặc khi xoay khoá.

**Logic:**

1. `step ≠ CHECKOUT_COMPLETION` hoặc `mode = off` → không lỗi.
2. Tách `_bdv`, kiểm tra `kid`, HMAC, `d` ∈ {hôm nay, hôm qua}, `s`, `c` (bắt buộc khớp cart hiện tại ở `require-human`; có thì kiểm ở `block-flagged`).
3. `block-flagged`: token hợp lệ và `v = "b"` → trả lỗi.
4. `require-human`: có dòng `bot-protected` và (không có token hợp lệ **hoặc** `v ≠ "h"`) → trả lỗi.
5. Thông báo lỗi: "Không thể hoàn tất đơn hàng lúc này. Vui lòng tải lại trang cửa hàng và thử lại." Merchant sửa được nội dung trong Cài đặt.

**Bật / tắt:** `validationCreate` / `validationUpdate` với `blockOnFailure: false`, để khi Function lỗi (vượt giới hạn, bug) checkout **vẫn đi tiếp**. Kiểm tra tham số khi code.

**Vector test dùng chung:** `test/fixtures/verdict-vectors.json` (secret, payload, chữ ký mong đợi, kết quả mong đợi) được dùng cho cả test Node (`/v1/verdict`) và test Rust (`cargo test`).

## 4. Trang cài đặt

- Chọn chế độ; với `require-human` thì hướng dẫn gắn tag `bot-protected` cho sản phẩm.
- **Ước tính "sẽ chặn"** trước khi bật: "Trong 7 ngày qua, chế độ này sẽ chặn N đơn (M đơn trong số đó bạn đã đánh dấu là khách thật)". Tính ở server từ `orderRisks` + `sessions` theo đúng logic §3.
- Cảnh báo bắt buộc cho `require-human`:
  - Nút thanh toán nhanh (Shop Pay / Apple Pay / Google Pay) ở trang sản phẩm có thể tạo checkout **không qua cart** → không có `_bdv` → khách thật bị chặn. Khuyên ẩn các nút này ở sản phẩm `bot-protected`.
  - Khách tắt JS / chặn script / chưa đồng ý consent (tuỳ chế độ consent) sẽ bị chặn.
- Kiểm tra Function có áp lên đơn nháp, POS, gia hạn subscription, B2B hay không. Nếu có thì Function chỉ thực thi khi xác định được là checkout online.

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| `off` | Không chặn gì |
| `block-flagged`, Puppeteer mặc định đặt hàng | Bị chặn ở bước hoàn tất |
| `block-flagged`, bot gỡ `_bdv` | Không chặn (giới hạn đã biết, ghi vào kết quả đánh giá) |
| `block-flagged`, người thật | Không chặn |
| `require-human`, người thật duyệt ≥ 1 trang rồi mua sản phẩm `bot-protected` | Không chặn |
| `require-human`, bot không có token mua sản phẩm `bot-protected` | Bị chặn |
| `require-human`, cart chỉ có sản phẩm không gắn tag | Không chặn |
| Token của shop A dùng ở shop B | Không hợp lệ |
| `require-human`, token `h` của cart A gắn vào cart B | Không hợp lệ → bị chặn |
| Token cũ hơn hôm qua | Không hợp lệ |
| Sửa `v` trong payload | Sai chữ ký → không hợp lệ |
| Function panic / vượt giới hạn | Checkout vẫn hoàn tất (`blockOnFailure: false`) |
| Vector test chung | Node và Rust cho cùng kết quả |
| Ước tính "sẽ chặn" trên dữ liệu fixture | Đúng số đơn theo logic §3 |
| Đổi chế độ trong Cài đặt | `fn_config` được cập nhật; có hiệu lực ở checkout kế tiếp |
