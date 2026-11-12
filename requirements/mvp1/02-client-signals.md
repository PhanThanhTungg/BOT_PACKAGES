# 02 — Tín hiệu phía client

> Package: `@tung/bot-client` thu giá trị thô; `@tung/bot-server` quy ra tín hiệu và trọng số.

## Mục đích

Bot **phải chạy JS** thì client mới thấy được, nên phần lớn là trình duyệt tự động (Puppeteer, Playwright, Selenium). Nhóm tín hiệu này nhắm vào đúng loại đó.

**Lưu ý chung:** mọi giá trị ở đây do trình duyệt tự báo, bot có thể sửa. Đây là "lời khai" có trọng số; tín hiệu server ([04](04-server-signals.md)) và bẫy ([05](05-honeypot.md)) dùng để đối chiếu.

Script gửi **giá trị thô / boolean**. Việc quy ra tín hiệu và trọng số làm ở **server**, để đổi luật mà không cần phát hành lại script.

## Dùng BotD hay tự viết

[BotD](https://github.com/fingerprintjs/BotD) (`@fingerprintjs/botd`, MIT) là thư viện mã nguồn mở phát hiện bot trong trình duyệt, phủ phần lớn C1 và C3.

1. **Việc đầu tiên khi code:** build thử script có nhúng BotD, đo kích thước gzip.
2. Vừa ngân sách 10 KB ([01 §4](01-storefront-script.md#4-hiệu-năng--an-toàn-cho-website)) → nhúng BotD cho C1 / C3, gửi kết quả chi tiết của nó (từng detector, không chỉ kết luận cuối) về server để quy ra các tín hiệu trong bảng dưới.
3. Không vừa → tự viết các kiểm tra trong bảng dưới, dùng mã nguồn BotD làm tham chiếu danh sách dấu hiệu.

C2 (CDP) và C5 (hành vi) BotD không làm → luôn tự viết.

## C1 — Cờ automation (beacon `load`)

| id | Script thu gì | Server kết luận khi | Trọng số |
|---|---|---|---|
| `client.webdriver` | `navigator.webdriver` | `=== true` | 100 |
| `client.automation-globals` | Có tồn tại không: biến bắt đầu bằng `cdc_` trên `document` / `window` (ChromeDriver), `__playwright__binding__`, `__pwInitScripts`, `_phantom`, `callPhantom`, `__nightmare`, `domAutomation`, `__selenium_unwrapped`, `__webdriver_evaluate` | Có ít nhất một | 100 |

Script trả về **tên** các biến tìm thấy (để `reasons` rõ ràng), không trả giá trị.

## C2 — Phát hiện CDP (beacon `load`)

| id | Cách thu | Trọng số |
|---|---|---|
| `client.cdp` | Tạo một object có getter (ví dụ trên thuộc tính `stack` của một `Error`), gọi `console.debug` với object đó. Khi Chrome đang bị điều khiển qua DevTools Protocol, object bị serialize nên getter bị gọi; trình duyệt thường thì không | 60 |

- Kích hoạt cả khi **người dùng mở DevTools** → trọng số 60, một mình chỉ ra `suspicious`.
- Hành vi phụ thuộc phiên bản Chrome và có thể bị vá → **kiểm tra lại trên Chrome mới nhất khi code**, giữ trong ma trận test.
- Chỉ áp dụng cho trình duyệt nhân Chromium (Firefox không dùng CDP theo cách này).
- **Đối thủ trực tiếp:** `rebrowser-patches` và `patchright` vá đúng lỗ hổng này (tránh bật domain Runtime của CDP). Bot dùng chúng sẽ không dính `client.cdp` → phải dựa vào C3, C5 và tín hiệu server. Cả hai nằm trong ma trận test ([00 §9](00-scope.md#9-kiểm-thử--definition-of-done)).

## C3 — Môi trường bất thường (beacon `load`)

| id | Script thu gì | Server kết luận khi | Trọng số |
|---|---|---|---|
| `client.ua-mismatch` | `navigator.userAgent` | Khác header `User-Agent` của chính beacon | 60 |
| `client.headless-renderer` | WebGL `UNMASKED_RENDERER_WEBGL` | Chứa `SwiftShader`, `llvmpipe`, `Software` | 40 |
| `client.zero-window` | `outerWidth`, `outerHeight` | Bằng 0 | 40 |
| `client.no-window-chrome` | `typeof window.chrome` | UA là Chrome desktop mà không có `window.chrome` | 40 |
| `client.no-languages` | `navigator.languages.length` | Bằng 0 | 30 |
| `client.no-plugins` | `navigator.plugins.length` | UA Chrome / Edge / Firefox desktop bản ≥ 100 mà bằng 0 (các bản này luôn có plugin PDF dựng sẵn) | 30 |
| `client.platform-mismatch` | `navigator.platform` | Lệch hệ điều hành trong UA (ví dụ UA Windows, platform `Linux x86_64`) | 40 |

Ngoại lệ (không áp `no-window-chrome`, `no-plugins`): trình duyệt mobile, iOS (`CriOS`, `FxiOS`, `EdgiOS`), Android WebView (`; wv)`), in-app browser. Máy ảo / VDI / Linux không có GPU có thể dính `headless-renderer` → trọng số thấp có chủ đích.

## C5 — Tóm tắt hành vi (beacon `leave`)

Script **chỉ đếm**, không lưu toạ độ hay nội dung phím.

| Script thu gì | Ghi chú |
|---|---|
| Số event `mousemove`, `touchstart`, `scroll`, `keydown`, `click` | Đếm, không lưu chi tiết |
| Số event có `isTrusted === false` | Event do JS tạo ra (`dispatchEvent`), không phải người dùng thật |
| Số `click` không có `mousemove` / `touchstart` / `pointerdown` nào trước đó trong trang | Bot hay gọi `.click()` trực tiếp |
| Thời gian trên trang (ms, chỉ tính lúc trang hiển thị) | Từ `load` đến `leave` |

| id | Server kết luận khi | Trọng số |
|---|---|---|
| `behavior.untrusted-events` | Số event `isTrusted === false` > 0 | 80 |
| `behavior.click-without-pointer` | Có click mà không có pointer / touch nào trước đó | 50 |
| `behavior.no-interaction` | **Ở cấp session:** ≥ 3 page view, mỗi trang hiển thị ≥ 2 giây, mà tổng `mousemove + touchstart + scroll + keydown` = 0 | 40 |

`no-interaction` tính ở cấp session ([06](06-scoring.md)), không tính theo từng trang: người thật có thể mở một trang rồi rời đi mà không động vào gì.

**Lưu ý trợ năng:** người dùng screen reader hoặc chỉ dùng bàn phím vẫn có `keydown` / `scroll`. Click do screen reader kích hoạt có thể không có pointer trước đó → `click-without-pointer` để trọng số 50, một mình chỉ ra `suspicious`.

## Không làm ở MVP1

- Fingerprint canvas / audio / font (C4) — cần cho so sánh xuyên site, có ràng buộc quyền riêng tư → MVP3.
- Quỹ đạo chuột, nhịp phím (C5b) → MVP3.
- Timezone so với quốc gia của IP (C3c) → MVP2 (cần DB GeoIP).

## Test case

| Môi trường | Kỳ vọng |
|---|---|
| Chrome / Edge / Firefox / Safari thật, có tương tác | Không tín hiệu client |
| Chrome thật, DevTools đang mở | Chỉ `client.cdp` → `suspicious` |
| Mobile Safari, Chrome Android, in-app browser | Không tín hiệu |
| Puppeteer / Playwright headless mặc định | `client.webdriver` (và thường cả `headless-renderer`) |
| Selenium + ChromeDriver | `client.webdriver`, `client.automation-globals` (`cdc_…`) |
| Puppeteer + `puppeteer-extra-plugin-stealth` | Mục tiêu: `client.cdp` + một tín hiệu khác. Ghi lại kết quả thực tế |
| Playwright + `rebrowser-patches`, `patchright` | Không có `client.cdp` (đã bị vá). Ghi lại tín hiệu nào còn bắt được — đây là giới hạn thật của MVP1 |
| Script gọi `element.click()` | `behavior.click-without-pointer`, `behavior.untrusted-events` |
| Bot sửa `navigator.userAgent` nhưng không sửa header | `client.ua-mismatch` |
