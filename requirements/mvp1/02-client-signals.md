# 02 — Tín hiệu phía client

> Package: `@phanthanhtungg/bot-client` thu giá trị thô; `@phanthanhtungg/bot-server` quy ra tín hiệu và trọng số.

## Mục đích

Bot **phải chạy JS** thì client mới thấy được, nên phần lớn là trình duyệt tự động (Puppeteer, Playwright, Selenium). Nhóm tín hiệu này nhắm vào đúng loại đó.

**Lưu ý chung:** mọi giá trị ở đây do trình duyệt tự báo, bot có thể sửa. Đây là "lời khai" có trọng số; tín hiệu server ([04](04-server-signals.md)) và bẫy ([05](05-honeypot.md)) dùng để đối chiếu.

Script gửi **giá trị thô / boolean**. Việc quy ra tín hiệu và trọng số làm ở **server**, để đổi luật mà không cần phát hành lại script.

## Dùng BotD hay tự viết

**Đã chốt (13/11/2026): tự viết**, dùng mã nguồn [BotD](https://github.com/fingerprintjs/BotD) (`@fingerprintjs/botd`, MIT) làm tham chiếu danh sách dấu hiệu.

Đo BotD 2.0.0: 4,2 KB gzip, vừa ngân sách 10 KB ([01 §4](01-storefront-script.md#4-hiệu-năng--an-toàn-cho-website)), nhưng không phủ được phần lớn C1 / C3 như dự kiến:

- WebGL đọc `RENDERER` (Chromium luôn trả `WebKit WebGL`), không đọc `UNMASKED_RENDERER_WEBGL` → không bắt được `SwiftShader` / `llvmpipe`.
- Biến automation chỉ trả loại bot, không trả **tên** biến; danh sách có `window.emit`, `window.spawn`, `window.webdriver` mà site thật có thể tự định nghĩa (trọng số 100 → gắn nhầm); thiếu `__playwright__binding__`, `__pwInitScripts`.
- Không có `platform`, `window.chrome`, `userAgentData`, C3d.

Phần dùng được (webdriver, kích thước cửa sổ, languages, plugins, notification) tự viết khoảng 300 B. Toàn bộ client (C1–C3d, C5, beacon) hiện ~2,3 KB gzip.

## C1 — Cờ automation (beacon `load`)

| id | Script thu gì | Server kết luận khi | Trọng số |
|---|---|---|---|
| `client.webdriver` | `navigator.webdriver` | `=== true` | 100 |
| `client.automation-globals` | Có tồn tại không: biến bắt đầu bằng `cdc_` trên `document` / `window` (ChromeDriver), `__playwright__binding__`, `__pwInitScripts`, `_phantom`, `callPhantom`, `__nightmare`, `domAutomation`, `__selenium_unwrapped`, `__webdriver_evaluate` | Có ít nhất một | 100 |

Script trả về **tên** các biến tìm thấy (để `reasons` rõ ràng), không trả giá trị.

## C2 — Phát hiện CDP (beacon `load`)

| id | Cách thu | Trọng số |
|---|---|---|
| `client.cdp` | Tạo một object có getter, gọi `console.debug` với object đó (biến thể cụ thể chọn theo spike bên dưới). Khi Chrome đang bị điều khiển qua DevTools Protocol, object bị serialize nên getter bị gọi; trình duyệt thường thì không | 60 |

- Kích hoạt cả khi **người dùng mở DevTools** → trọng số 60, một mình chỉ ra `suspicious`.
- **Cách kinh điển đã bị vá:** getter đặt trên thuộc tính `stack` của chính object `Error` không còn bị gọi từ sau hai commit V8 tháng 5/2025 (preview của error không chạy getter do trang định nghĩa). Vài biến thể được báo là còn chạy (getter đặt trên prototype; Proxy + `console.groupEnd`) nhưng có thể bị vá tiếp.
- **Spike trước khi code:** thử các biến thể trên Chrome stable hiện hành với Puppeteer / Playwright mặc định. Không biến thể nào ổn định thì vẫn thu, đặt trọng số 0 (chỉ làm dữ liệu) và sửa các ví dụ có `client.cdp` ở [06](06-scoring.md#ví-dụ). Giữ trong ma trận test để biết ngay khi Chrome vá.
- **Kết quả spike (13/11/2026, Chrome 154):** đạt, giữ trọng số 60. Biến thể dùng: lớp con `class E extends Error { get stack() {…} }`, `delete` thuộc tính `stack` riêng của instance, rồi `console.debug(instance)`. Getter chạy dưới Puppeteer và Playwright mặc định (headless lẫn có giao diện), không chạy khi Chrome không có CDP. Getter trên chính `Error`, getter `message` trên prototype, Proxy + `console.debug` / `console.groupEnd`: không chạy.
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

## C3d — API bị sửa & lệch ngữ cảnh (beacon `load`)

Stealth plugin (`puppeteer-extra-plugin-stealth`, script init của bot) xoá dấu vết bằng cách ghi đè thuộc tính `navigator` trong JS. Việc ghi đè để lại dấu: hàm không còn là native, và thường chỉ vá window chính chứ không vá Web Worker. Đây là chỗ C2 mất tác dụng: `rebrowser-patches`, `patchright` vá lỗ CDP nhưng bot vẫn hay kèm script vá `navigator`. Tham chiếu: CreepJS (MIT), BotD.

| id | Script thu gì | Server kết luận khi | Trọng số |
|---|---|---|---|
| `client.tampered-api` | Với `navigator.webdriver`, `plugins`, `mimeTypes`, `languages`, `hardwareConcurrency`, `deviceMemory` và `Permissions.prototype.query`: getter / hàm bị phát hiện là không native bằng **bộ phép thử kiểu CreepJS** (`toString`, descriptor, gọi bằng `new`, chuỗi prototype, thông báo lỗi ném ra), hoặc thuộc tính nằm trên instance `navigator` thay vì `Navigator.prototype`. Trả về **tên** thuộc tính bị sửa | Có ít nhất một | 60 |
| `client.worker-mismatch` | Tạo một Web Worker từ Blob, đọc `hardwareConcurrency`, `languages`, `deviceMemory`, WebGL renderer (`OffscreenCanvas`, nếu có) | Khác giá trị ở window chính | 60 |
| `client.worker-ua-mismatch` | `userAgent`, `platform` trong Worker | Khác window chính | 50 |
| `client.tampered-render` | Như `tampered-api` nhưng cho `HTMLCanvasElement.prototype.toDataURL`, `getImageData`, `WebGLRenderingContext.prototype.getParameter`, `AudioBuffer.prototype.getChannelData` | Có ít nhất một | 0 — chỉ làm dữ liệu |

- Chỉ một phép thử `toString` là không đủ: stealth plugin vá luôn `Function.prototype.toString` để che. Bộ phép thử phải gồm nhiều cách độc lập.
- **Không** xét `userAgent`, `appVersion`, `platform`, `userAgentData` trong `tampered-api`: extension đổi UA ghi đè đúng các thuộc tính này. Lệch UA giữa window và Worker cũng do extension đổi UA (chỉ vá window) → `worker-ua-mismatch` thuộc **họ `ua`**, tối đa `suspicious` như các tín hiệu UA khác.
- `tampered-render` trọng số 0: Brave, JShelter, Canvas Blocker và các extension chống fingerprint sửa đúng các hàm này. Giữ làm đầu vào ML (MVP11).
- `tampered-api` và `worker-mismatch` cùng sinh ra từ một sự việc (script vá `navigator`) → **họ `tamper`** ([06](06-scoring.md#họ-tín-hiệu)), chỉ tính tín hiệu nặng nhất. Cả hai **trực tiếp**: trình duyệt thật và extension phổ biến không vá các thuộc tính này. Trọng số 60 (< 70) có chủ đích: một mình chỉ `suspicious`, cần thêm bằng chứng trực tiếp họ khác.
- Brave làm nhiễu `hardwareConcurrency` / `plugins` bằng mã native: getter vẫn native, nhưng **phải kiểm chứng giá trị trong Worker có khớp window không**. Brave, Firefox `resistFingerprinting`, Safari có Advanced Fingerprinting Protection nằm trong ma trận người thật ([00 §9](00-scope.md#9-kiểm-thử--definition-of-done)); lệch thì loại thuộc tính đó khỏi danh sách so sánh, không hạ cả tín hiệu.
- CSP của site chặn `worker-src blob:` hoặc tạo Worker lỗi → không có giá trị, không tín hiệu (fail open). Worker chạy trong `requestIdleCallback` cùng phần WebGL, timeout 500 ms, huỷ ngay sau khi trả lời.
- Đo kích thước cùng BotD ([§Dùng BotD hay tự viết](#dùng-botd-hay-tự-viết)); ước tính ~1 KB gzip.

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
| `behavior.untrusted-events` | Số event giả ở trên > 0 **và** page view không có tương tác trusted nào | 60 |
| `behavior.click-without-pointer` | Page view có `click` không trusted mà **cả page view** không có tương tác nào | 50 |
| `behavior.no-interaction` | **Ở cấp session:** ≥ 3 page view, mỗi trang hiển thị ≥ 2 giây, mà tổng tương tác = 0 | 40 |
| `behavior.no-leave` | **Ở cấp session:** ≥ 3 beacon `load` mà 0 beacon `leave` / `load-leave`, **và** beacon `load` cuối đã cũ ≥ 60 giây. Trình duyệt thật gần như luôn bắn `pagehide` / `visibilitychange` khi rời trang; bot đóng context thẳng thì không. Điều kiện 60 giây vì Chrome và Firefox sao chép `sessionStorage` sang tab mở bằng Ctrl+click: khách mở 3 tab sản phẩm từ trang collection là 3 `load` cùng `sessionId` và 0 `leave` ngay lúc đó (kiểm chứng thêm trên Safari). Xét lại ở beacon kế tiếp và ở `getVerdict()` ([06](06-scoring.md#tổng-hợp-điểm)) | 40 |

`no-interaction`, `no-leave` tính ở cấp session ([06](06-scoring.md)), không tính theo từng trang: người thật có thể mở một trang rồi rời đi mà không động vào gì.

`click-without-pointer` xét cả page view chứ không xét "trước click": theme tự gọi `el.click()` lúc tải trang (chọn variant, mở tab) mà sau đó người dùng có di chuột / chạm thì không dính.

`untrusted-events` chỉ xét page view **không có tương tác trusted**: site có thư viện tự `dispatchEvent` (app "trì hoãn JS tới khi có tương tác" rồi phát lại sự kiện, accessibility overlay, carousel…) sẽ sinh event giả trên trang của người thật đang di chuột / chạm. Không mất bot nào: bot dùng `dispatchEvent` không có tương tác trusted, còn bot dùng CDP (Puppeteer / Playwright `mouse`, `keyboard`) thì sự kiện vốn đã trusted.

Ca còn hở: người thật **không** tương tác trên trang có thư viện tự bắn `mousemove` / `keydown` lúc tải (accessibility overlay) → một mình 80 là `bot`. Kiểm bằng trang demo ở ma trận người thật ([00 §9](00-scope.md#9-kiểm-thử--definition-of-done)); dính thì hạ trọng số xuống 60 (cần thêm họ trực tiếp khác) trước khi chạy pilot.

**Lưu ý trợ năng:** người dùng chỉ dùng bàn phím vẫn có `keydown`. Screen reader và điều khiển bằng giọng nói kích hoạt link bằng click trusted → được tính là tương tác, không dính `no-interaction` lẫn `click-without-pointer`. Có trong ma trận người thật ([00 §9](00-scope.md#9-kiểm-thử--definition-of-done)).

## Không làm ở MVP1

- Fingerprint canvas / audio / font (C4) — cần cho so sánh xuyên site, có ràng buộc quyền riêng tư → MVP10.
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
| Puppeteer + `puppeteer-extra-plugin-stealth` | Mục tiêu: `client.cdp` (nếu spike C2 đạt) + một tín hiệu khác. Ghi lại kết quả thực tế |
| Puppeteer + `puppeteer-extra-plugin-stealth` (C3d) | `client.tampered-api` hoặc `client.worker-mismatch` (họ `tamper`). Thực tế (Chrome 154 headless): `tampered-api` (`permissions.query`), `worker-mismatch` (`hardwareConcurrency`, renderer), `worker-ua-mismatch` (platform), `cdp` |
| Brave, Firefox `resistFingerprinting`, Safari | Không `client.tampered-api` / `client.worker-mismatch` |
| Extension đổi UA chỉ vá window | Có thể `client.worker-ua-mismatch` (họ `ua`), không `client.tampered-api` |
| Extension chống fingerprint canvas | Chỉ `client.tampered-render` (0) |
| Site có CSP chặn worker `blob:` | Không lỗi, không `client.worker-*` |
| Playwright + `rebrowser-patches`, `patchright` | Không có `client.cdp` (đã bị vá). Ghi lại tín hiệu nào còn bắt được — đây là giới hạn thật của MVP1 |
| Script gọi `element.click()`, trang không có tương tác nào | `behavior.click-without-pointer` |
| Script bắn `dispatchEvent(new MouseEvent('mousemove'))` để giả tương tác | `behavior.untrusted-events` |
| Theme tự gọi `el.click()` / jQuery `.trigger('click')` / bắn `scroll` lúc tải, người thật có di chuột | Không tín hiệu hành vi |
| Site có thư viện tự `dispatchEvent` `mousemove` / `keydown`, người thật có di chuột / chạm | Không `behavior.untrusted-events` |
| Trang có accessibility overlay tự bắn `mousemove` / `keydown` lúc tải, người thật chỉ đọc, không tương tác | Ghi lại kết quả thực tế; Có `behavior.untrusted-events` → `suspicious`, không `bot` (đã hạ trọng số xuống 60) |
| Screen reader (NVDA browse mode, VoiceOver iOS) đi ≥ 3 trang, kích hoạt link | Không tín hiệu hành vi |
| Puppeteer `page.click()` (di chuột trusted trước khi click) | Không `click-without-pointer` — ghi lại để không kỳ vọng sai |
| Bot cuộn bằng `window.scrollTo`, không chuột / phím, ≥ 3 trang | `behavior.no-interaction` |
| Bot mở ≥ 3 trang, đóng context thẳng không bắn `pagehide`, rồi ≥ 60 giây sau gọi `getVerdict()` | `behavior.no-leave` |
| Người thật Ctrl+click mở 3 tab sản phẩm, gọi `getVerdict()` ngay | Không `behavior.no-leave` |
| Chrome `--headless=new` hoặc `patchright` headless, UA desktop | `client.no-browser-ui`. Thực tế: Puppeteer / Chrome 154 headless mặc định có `outerHeight` ≠ `innerHeight` (578 / 493) → **không** dính; Playwright headless thì dính |
| Chrome thật bật F11 | `client.no-browser-ui` → tối đa `suspicious` |
| `page.setUserAgent()` đổi UA JS, header `sec-ch-ua` vẫn bản gốc | `client.uach-mismatch` (họ `ua`) |
| Bot sửa `navigator.userAgent` nhưng không sửa header | `client.ua-mismatch` |
| Camoufox, `nodriver`, SeleniumBase UC | Ghi lại tín hiệu còn bắt được |
