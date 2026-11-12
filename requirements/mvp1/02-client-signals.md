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
- Chỉ áp dụng cho trình duyệt nhân Chromium (Firefox không dùng CDP theo cách này) — Camoufox (anti-detect nhân Firefox) vì vậy không dính C2.
- **Đối thủ trực tiếp:** `rebrowser-patches` và `patchright` vá đúng lỗ hổng này (tránh bật domain Runtime của CDP). Bot dùng chúng sẽ không dính `client.cdp` → phải dựa vào C3, C5 và tín hiệu server. Cả hai nằm trong ma trận test ([00 §9](00-scope.md#9-kiểm-thử--definition-of-done)).
- Vì kích hoạt cả khi mở DevTools, `client.cdp` thuộc **nhóm môi trường** ([06](06-scoring.md#nhóm-tín-hiệu)): một mình hoặc cùng tín hiệu môi trường / mạng khác (ví dụ dev mở DevTools trên VPN) tối đa là `suspicious`.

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
| `client.no-browser-ui` | `innerWidth`, `innerHeight` (cùng `outerWidth`, `outerHeight` ở trên) | UA desktop mà `outerWidth === innerWidth` **và** `outerHeight === innerHeight`: không có thanh địa chỉ / tab. Headless mới và `patchright` headless đều như vậy; người thật chỉ dính khi F11 / kiosk | 30 |
| `client.uach-mismatch` | `navigator.userAgentData` (`brands`, `platform`, `mobile`), nếu có | Lệch header `sec-ch-ua*` của chính beacon: bot ghi đè UA ở JS mà không đổi header, hoặc ngược lại (đối xứng với `ua-mismatch`) | 50 |
| `client.notification-mismatch` | `Notification.permission` và kết quả `permissions.query({ name: 'notifications' })` | `permission === 'denied'` mà query trả `prompt` — dấu vết headless kinh điển | 30 |

Ngoại lệ (không áp `no-window-chrome`, `no-plugins`, `no-browser-ui`): trình duyệt mobile, iOS (`CriOS`, `FxiOS`, `EdgiOS`), Android WebView (`; wv)`), in-app browser. Ba kiểm tra mới đều có trong BotD; thêm vì `rebrowser-patches` / `patchright` chỉ vá lỗ CDP chứ không đổi hình dạng cửa sổ hay quyền. Máy ảo / VDI / Linux không có GPU có thể dính `headless-renderer`; Chrome bật "tải PDF thay vì mở" có `plugins` rỗng → trọng số thấp có chủ đích, và mọi tín hiệu C3 trừ `ua-mismatch` / `platform-mismatch` thuộc **nhóm môi trường** ([06](06-scoring.md#nhóm-tín-hiệu)).

`ua-mismatch`, `platform-mismatch` và `uach-mismatch` thuộc **họ `ua`** cùng `header.ch-*` ([06](06-scoring.md#họ-tín-hiệu)): extension đổi UA sinh ra vài tín hiệu này cùng lúc nhưng chỉ tính tín hiệu nặng nhất → tối đa `suspicious`.

## C5 — Tóm tắt hành vi (beacon `leave`)

Script **chỉ đếm**, không lưu toạ độ hay nội dung phím.

| Script thu gì | Ghi chú |
|---|---|
| Số event **trusted** `mousemove`, `touchstart`, `wheel`, `keydown`, `click` | Đếm, không lưu chi tiết. **Tương tác** = `mousemove + touchstart + wheel + keydown + click` trusted. Tính `click` trusted vì screen reader (NVDA, VoiceOver) và điều khiển bằng giọng nói kích hoạt link bằng click trusted mà không có chuột / phím / chạm đi kèm (screen reader giữ lại phím). Không mất bot nào: lệnh click của Puppeteer / Playwright luôn di chuột (trusted) trước khi click. Không tính `scroll`: cuộn bằng `window.scrollTo` cũng sinh event `scroll` trusted |
| Số event `mousemove`, `pointerdown`, `keydown`, `touchstart` có `isTrusted === false` | Bot tự tạo tương tác bằng `dispatchEvent`. **Không** đếm `click`, `scroll`, `change`, `input`: theme / site hay tự bắn các event này (`el.click()`, jQuery `.trigger()`, lazy-load bắn `scroll`) |
| Số `click` có `isTrusted === false` | Để xét `click-without-pointer` (click do JS trong trang gọi `el.click()`) |
| Thời gian trên trang (ms, chỉ tính lúc trang hiển thị) | Từ `load` đến `leave` |

| id | Server kết luận khi | Trọng số |
|---|---|---|
| `behavior.untrusted-events` | Số event giả ở trên > 0 **và** page view không có tương tác trusted nào | 80 |
| `behavior.click-without-pointer` | Page view có `click` không trusted mà **cả page view** không có tương tác nào | 50 |
| `behavior.no-interaction` | **Ở cấp session:** ≥ 3 page view, mỗi trang hiển thị ≥ 2 giây, mà tổng tương tác = 0 | 40 |
| `behavior.no-leave` | **Ở cấp session:** ≥ 3 beacon `load` mà 0 beacon `leave` / `load-leave`, **và** beacon `load` cuối đã cũ ≥ 60 giây. Trình duyệt thật gần như luôn bắn `pagehide` / `visibilitychange` khi rời trang; bot đóng context thẳng thì không. Điều kiện 60 giây vì Chrome và Firefox sao chép `sessionStorage` sang tab mở bằng Ctrl+click: khách mở 3 tab sản phẩm từ trang collection là 3 `load` cùng `sessionId` và 0 `leave` ngay lúc đó (kiểm chứng thêm trên Safari). Xét lại ở beacon kế tiếp và ở `getVerdict()` ([06](06-scoring.md#tổng-hợp-điểm)) | 40 |

`no-interaction`, `no-leave` tính ở cấp session ([06](06-scoring.md)), không tính theo từng trang: người thật có thể mở một trang rồi rời đi mà không động vào gì.

`click-without-pointer` xét cả page view chứ không xét "trước click": theme tự gọi `el.click()` lúc tải trang (chọn variant, mở tab) mà sau đó người dùng có di chuột / chạm thì không dính.

`untrusted-events` chỉ xét page view **không có tương tác trusted**: site có thư viện tự `dispatchEvent` (app "trì hoãn JS tới khi có tương tác" rồi phát lại sự kiện, accessibility overlay, carousel…) sẽ sinh event giả trên trang của người thật đang di chuột / chạm. Không mất bot nào: bot dùng `dispatchEvent` không có tương tác trusted, còn bot dùng CDP (Puppeteer / Playwright `mouse`, `keyboard`) thì sự kiện vốn đã trusted.

**Lưu ý trợ năng:** người dùng chỉ dùng bàn phím vẫn có `keydown`. Screen reader và điều khiển bằng giọng nói kích hoạt link bằng click trusted → được tính là tương tác, không dính `no-interaction` lẫn `click-without-pointer`. Có trong ma trận người thật ([00 §9](00-scope.md#9-kiểm-thử--definition-of-done)).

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
| Script gọi `element.click()`, trang không có tương tác nào | `behavior.click-without-pointer` |
| Script bắn `dispatchEvent(new MouseEvent('mousemove'))` để giả tương tác | `behavior.untrusted-events` |
| Theme tự gọi `el.click()` / jQuery `.trigger('click')` / bắn `scroll` lúc tải, người thật có di chuột | Không tín hiệu hành vi |
| Site có thư viện tự `dispatchEvent` `mousemove` / `keydown`, người thật có di chuột / chạm | Không `behavior.untrusted-events` |
| Screen reader (NVDA browse mode, VoiceOver iOS) đi ≥ 3 trang, kích hoạt link | Không tín hiệu hành vi |
| Puppeteer `page.click()` (di chuột trusted trước khi click) | Không `click-without-pointer` — ghi lại để không kỳ vọng sai |
| Bot cuộn bằng `window.scrollTo`, không chuột / phím, ≥ 3 trang | `behavior.no-interaction` |
| Bot mở ≥ 3 trang, đóng context thẳng không bắn `pagehide`, rồi ≥ 60 giây sau gọi `getVerdict()` | `behavior.no-leave` |
| Người thật Ctrl+click mở 3 tab sản phẩm, gọi `getVerdict()` ngay | Không `behavior.no-leave` |
| Chrome `--headless=new` hoặc `patchright` headless, UA desktop | `client.no-browser-ui` |
| Chrome thật bật F11 | `client.no-browser-ui` → tối đa `suspicious` |
| `page.setUserAgent()` đổi UA JS, header `sec-ch-ua` vẫn bản gốc | `client.uach-mismatch` (họ `ua`) |
| Bot sửa `navigator.userAgent` nhưng không sửa header | `client.ua-mismatch` |
| Camoufox, `nodriver`, SeleniumBase UC | Ghi lại tín hiệu còn bắt được |
