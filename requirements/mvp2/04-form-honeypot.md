# 04 — Bẫy trong form (B2)

## Mục đích

Bot spam form của site: form liên hệ, đăng ký nhận tin, tạo tài khoản, đăng nhập (dò mật khẩu). Package không biết form gửi về đâu (backend của site, hay Shopify với form của theme — **không qua server app**), nên mọi thứ làm ở phía `bot-client`.

| Bắt được | Không bắt được |
|---|---|
| Bot chạy JS điền mọi ô trong form | Bot POST thẳng về endpoint của form mà không chạy JS (không có script; Shopify đã có hCaptcha cho form của theme) |
| Bot điền form nhanh bất thường hoặc gán `value` bằng JS | Bot gửi form bằng `form.submit()`: không phát sinh sự kiện `submit`, mà MVP1 cấm ghi đè prototype |
| | Form AJAX không dùng thẻ `<form>` / sự kiện `submit` (ví dụ popup Klaviyo) |

## 1. Form áp dụng

`bot.protectForms(selector, { mode })` trong `bot-client`, gọi sau `init()`:

| Tham số | Mặc định | Ý nghĩa |
|---|---|---|
| `selector` | `'form'` | Form nào được cài bẫy |
| `mode` | `'detect'` | `'block'`: chặn gửi khi dính bẫy (§3) |

`formType` của mỗi form lấy từ thuộc tính `data-bot-form`, không có thì từ `name` / `id` của form. Form đăng nhập đánh dấu `data-bot-form="login"` (§4).

**(Shopify)** Nhận diện bằng `input[name="form_type"]` bên trong `<form>`, không dựa vào class của theme; `formType` = giá trị `form_type`. Cách app embed gọi `protectForms`: [../shopify/00-integration.md](../shopify/00-integration.md).

| `form_type` | Form |
|---|---|
| `contact` | Liên hệ |
| `customer` | Đăng ký nhận tin |
| `create_customer` | Tạo tài khoản |
| `customer_login` | Đăng nhập (coi như `login`) |
| `recover_customer_password` | Quên mật khẩu |

## 2. Cài bẫy

Lúc trình duyệt rảnh (cùng lúc thu tín hiệu `load`), với mỗi form phù hợp:

- Chèn một `<input type="text">` nằm trong `<div>` bị đẩy ra ngoài màn hình (cùng cách ẩn với link bẫy của MVP1): `aria-hidden="true"`, `tabindex="-1"`, `autocomplete="off"`.
- Tên field là `bd_<6 ký tự ngẫu nhiên>`. Backend của site nhận thêm field này khi form gửi đi và phải bỏ qua nó (README ghi rõ).
- **(Shopify)** Field nằm **ngoài** namespace `contact[...]` / `customer[...]` để Shopify không đưa giá trị vào email gửi chủ shop. **Spike:** xác nhận Shopify bỏ qua tham số lạ ở cấp ngoài cùng, không báo lỗi, không đưa vào email.
- Đăng ký listener (`passive`, capture) để đếm sự kiện **trusted** trong form: `keydown`, `input`, `change`, `paste`, `pointerdown`, `focusin`. Ghi lại thời điểm tương tác trusted đầu tiên. Autofill của trình duyệt và trình quản lý mật khẩu phát sinh `input` / `change` trusted nên được tính là tương tác.

## 3. Khi gửi form

Listener `submit` (capture) trên `document`:

| Trường gửi | Giá trị |
|---|---|
| `formType` | Theo §1 |
| `hp` | Ô bẫy có giá trị (`true` / `false`) |
| `fillMs` | Thời gian từ tương tác trusted đầu tiên (không có thì tính từ lúc tải trang) đến lúc submit |
| `trusted` | Số sự kiện trusted đã đếm trong form |
| `filled` | Số ô **nhìn thấy được** có giá trị |

- Gửi ngay beacon `type = "form"` bằng `sendBeacon`, vì trang sắp chuyển đi. Không gửi nội dung form.
- **Tuỳ chọn chặn** (`mode`: `detect` mặc định / `block`): khi là `block` và `hp = true` thì `preventDefault()`, không hiện thông báo. Người thật không bao giờ thấy ô bẫy nên chặn là an toàn. (Shopify: cài đặt `shops.settings.formProtection`, Liquid in giá trị này cho script.)

## 4. Tín hiệu

| id | Điều kiện | Trọng số |
|---|---|---|
| `form.honeypot` | `hp = true` | 100 |
| `form.fast-submit` | `fillMs < 1500` và `filled ≥ 2` | 40, **môi trường** |
| `form.untrusted-fill` | `filled ≥ 2` và `trusted = 0` | 50 |

- **Form đăng nhập (`formType = login`, Shopify `customer_login`) chỉ áp `form.honeypot`.** Trình quản lý mật khẩu điền và gửi ngay, có khi còn ẩn giá trị cho tới khi người dùng thao tác, nên hai luật còn lại dễ gắn nhầm.
- `fast-submit` là nhóm môi trường: Chrome autofill điền 3 ô bằng một cú click rồi bấm gửi dễ dưới 1,5 giây. Nó chỉ góp điểm khi đã có bằng chứng trực tiếp khác (`untrusted-fill`, `honeypot`).
- Tất cả tín hiệu được cộng vào session như bình thường.

## 5. Báo cáo

Package không có dashboard. Bên dùng đọc `signals` của session qua `onSessionChange` / `getVerdict()`. App Shopify thêm khối **"Form bị spam"**: số lần gửi form có tín hiệu `form.*`, chia theo `formType`; nếu bật `block` thì kèm số lượt đã chặn.

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Người thật gõ form liên hệ | Không tín hiệu; (Shopify) email gửi chủ shop không có field bẫy |
| Chrome autofill / 1Password / Bitwarden điền form tạo tài khoản | Không tín hiệu; ô bẫy vẫn rỗng |
| Đăng nhập bằng trình quản lý mật khẩu, bấm gửi ngay | Không tín hiệu |
| Dùng bàn phím (Tab) đi hết form | Không bao giờ focus vào ô bẫy |
| Screen reader | Không đọc ô bẫy |
| Puppeteer điền mọi `input` rồi submit | `form.honeypot` → `bot` |
| Bot gán `input.value = ...` rồi bấm submit | `form.untrusted-fill` |
| Bot điền 3 ô và gửi trong 300 ms | `form.fast-submit` |
| `mode = block`, ô bẫy có giá trị | Form không được gửi; beacon `form` vẫn gửi |
| Trang không có form nào | Script không lỗi |
| Form trên `express-demo` | Backend demo nhận field `bd_*` và bỏ qua; bot vẫn bị bắt như trên |
| Spike tham số lạ | Ghi kết quả vào tài liệu này |
