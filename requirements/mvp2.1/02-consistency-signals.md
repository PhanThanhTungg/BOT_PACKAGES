# 02 — Tín hiệu mâu thuẫn & theo dõi tín hiệu đang yếu

> Package: `bot-client` (thu thêm 4 số), `bot-server` (2 luật), script số liệu trong `express-demo`.

## Mục đích

Các framework stealth hiện nay (patchright, rebrowser-patches, nodriver, selenium-driverless) **không gây ra** dấu vết CDP ngay từ đầu, thay vì che dấu vết sau khi đã có. Vì vậy các phép thử tìm chỗ khác biệt nhỏ trong API ngày càng ít tác dụng với chúng. Thứ chúng phải giả, và hay giả sai, là **giá trị**: UA, số nhân CPU, cảm ứng, màn hình. Nghiên cứu trên 507.080 request bot mua từ 20 dịch vụ "traffic thật" (nguồn ở [00 §8](00-scope.md#8-nguồn)):

- **Mâu thuẫn trong một request:** iPhone không có cảm ứng, UA trái với `maxTouchPoints`, độ phân giải màn hình không tồn tại cho thiết bị đã khai (83 độ phân giải khác nhau cho "iPhone"; 9/10 độ phân giải lọt nhiều nhất không có thật).
- **Mâu thuẫn theo thời gian:** cùng một cookie mà `platform`, `hardwareConcurrency`, `deviceMemory` đổi giữa các request. Thiết bị thật không làm vậy.
- Thêm hai nhóm luật này vào DataDome và BotD làm tỷ lệ bot lọt giảm khoảng một nửa (~53% → ~29% và ~45% → ~23%; nguồn ghi nhãn hai công cụ không nhất quán nên không gán số cho từng công cụ). Trên 2.206 request người thật, chúng đạt 96,84% true negative. Gắn nhầm chủ yếu do **extension đổi UA**, ngoài ra Brave sinh một ít mâu thuẫn theo thời gian.

Hệ thống đã có một phần: `client.platform-mismatch`, `client.uach-mismatch`, `client.worker-*`. File này thêm hai luật còn thiếu với chi phí thấp nhất. Đây chỉ là **một phần** nhóm luật của nghiên cứu: chưa có luật màn hình (§1), chưa so xuyên session (§2). Không kỳ vọng mức giảm bot lọt tương đương; mức thật đo ở T21.0 / T21.9. Gắn nhầm chủ yếu do extension đổi UA, nên luật mới nằm trong họ đã có: không cộng dồn với các luật UA hiện tại.

## 1. Cảm ứng ↔ UA (`client.touch-mismatch`)

### Thu (beacon `load`)

| Trường | Giá trị |
|---|---|
| `mtp` | `navigator.maxTouchPoints` |
| `sw`, `sh` | `screen.width`, `screen.height` |
| `dpr` | `devicePixelRatio`, làm tròn 2 chữ số |

Khoảng 60 byte gzip. Thêm `mtp`, `sw`, `sh`, `dpr` vào `NUM` của [features.js](../../packages/bot-server/src/features.js) để có trong `session.client` và `toFeatures()`.

### Luật

| id | Điều kiện | Trọng số | Nhóm | Họ |
|---|---|---|---|---|
| `client.touch-mismatch` | UA khớp `/iPhone\|iPad/` **hoặc** (`/Android/` **và** `/Mobile/`), UA **không** khớp `/KAIOS/i`, **và** `mtp === 0` | 50 | trực tiếp | `ua` |

- Chỉ xét chiều "UA mobile mà không có cảm ứng". Chiều ngược lại thì không: laptop Windows màn cảm ứng có `mtp > 0`, và iPad bản desktop khai UA Macintosh có `mtp = 5`.
- Android ở chế độ "trang cho máy tính" khai UA Linux, iPad khai UA Mac, nên cả hai không khớp điều kiện.
- Android tablet / TV không có `Mobile` trong UA nên không xét.
- **Điện thoại phím bấm** không có cảm ứng (`mtp = 0`) mà vẫn khai UA mobile. KaiOS (JioPhone, Nokia phím bấm; đông người dùng ở Ấn Độ, châu Phi) có `Mobile` và ở một số bản có cả `Android` trong UA → loại trừ bằng `/KAIOS/i` (**kiểm tra UA thật của KaiOS 2.5 / 3.x khi code**). Điện thoại gập phím bấm chạy Android (thị trường Nhật, một số dòng Kyocera / TCL) không có dấu hiệu riêng trong UA, nên sẽ dính: tối đa `suspicious`, có trong ma trận người thật, theo dõi qua nhóm `ua.os = android` ở [01 §3](01-reduce-false-positives.md).
- Ca ngách sẽ dính: WebView của ứng dụng Android chạy trên Chromebook không có màn cảm ứng (UA Android Mobile, `mtp = 0`). Tối đa `suspicious`, UA không có `CrOS` nên nằm trong nhóm `ua.os = android`, theo dõi qua nhóm đó ở [01 §3](01-reduce-false-positives.md).
- Chưa rõ, phải có trong ma trận người thật: Samsung DeX (điện thoại xuất ra màn hình ngoài, dùng chuột) và trình giả lập Android trên PC (BlueStacks) có thể khai UA Android Mobile với `mtp = 0`. Dính thì tối đa `suspicious`, nằm trong nhóm `ua.os = android`.
- Chrome DevTools giả lập thiết bị bật giả lập cảm ứng nên `mtp > 0`. Dev chỉ đổi UA trong Network conditions thì dính, tối đa `suspicious` (đã có trong ma trận MVP2).
- Họ `ua`: extension đổi UA sang iPhone trên máy desktop vốn đã dính `client.platform-mismatch` (40). Thêm luật này thì họ chỉ lên 50 (60 nếu đã dính `client.ua-mismatch`), vẫn là một họ, vẫn `suspicious`. Không vi phạm yêu cầu "extension đổi UA tối đa `suspicious`" của MVP2.
- **Giá trị thêm có giới hạn:** cũng vì chung họ `ua`, bot đã dính `client.platform-mismatch` (UA iPhone, `platform` Linux / Win32) gần như không đổi kết quả khi dính thêm luật này. Luật chỉ có ích khi bot giả `platform` đúng mà quên cảm ứng. T21.0 ghi riêng các ca UA mobile đã dính `client.platform-mismatch` để đo đúng phần luật này thêm được.

### Màn hình: chỉ thu, chưa làm luật

Luật "độ phân giải không tồn tại cho thiết bị đã khai" bắt được nhiều, nhưng cần danh sách độ phân giải theo dòng máy. Danh sách này lỗi thời mỗi khi có máy mới (iPhone mới mỗi năm, máy gập), và một danh sách sai là gắn nhầm hàng loạt. MVP2.1 chỉ thu `sw` / `sh` / `dpr` vào `features`. Sau ≥ 4 tuần số liệu thì quyết định có làm luật không, dựa trên phân bố thật của session `human` có tương tác thật theo `ua.os`.

## 2. Phần cứng đổi trong session (`client.state-changed`)

| id | Điều kiện | Trọng số | Nhóm | Họ |
|---|---|---|---|---|
| `client.state-changed` | Beacon `load` (không phải beacon đầu) của một session có `hc`, `dm` hoặc `mtp` khác giá trị trong `session.client` (giá trị của beacon `load` đầu tiên). Bỏ qua khi một trong hai bên không có giá trị. Session có `client.brave` thì không so `hc` | 50 | trực tiếp | `tamper` |

- Không tốn thêm lượt đọc store: `mergeSession` đã trả session có `client` của beacon đầu (store chỉ ghi `client` khi session chưa có). So `clientValues(raw)` của beacon hiện tại với `session.client` ngay sau `mergeSession`.
- **Chỉ so ba trường này.** Không so `renderer` (laptop hai GPU đổi GPU giữa chừng), kích thước cửa sổ / màn hình (kéo cửa sổ sang màn hình khác) hay ngôn ngữ (người dùng đổi cài đặt).
- **Brave: không so `hc`.** Brave làm nhiễu `hardwareConcurrency` theo seed của từng site trong mỗi phiên trình duyệt. Thường thì giá trị ổn định trong một session, nhưng có hai đường làm nó đổi mà `sessionId` vẫn giữ nguyên:
  - Người dùng tắt Shields khi site bị lỗi: trang tải lại với giá trị thật.
  - Brave khởi động lại (ví dụ sau khi cập nhật) và khôi phục tab: `sessionStorage` vẫn còn nhưng seed đã đổi.

  Cả hai đều là thao tác thường gặp, nên session có `client.brave` ([01 §3](01-reduce-false-positives.md)) thì bỏ `hc` khỏi phép so, vẫn so `dm` và `mtp` (**kiểm tra khi code**: Brave làm nhiễu cả `deviceMemory` thì bỏ luôn `dm`). Không cần đọc thêm gì: `client.brave` nằm sẵn trong `session.client`. Brave trên trang HTTP không có `sec-ch-ua` nên không có `client.brave`: tắt Shields giữa session vẫn dính, tối đa `suspicious`. Nghiên cứu ghi nhận Brave có sinh mâu thuẫn theo thời gian (không nói trường nào), nên vẫn **phải có trong ma trận người thật** và theo dõi nhóm `ua.browser = brave`.

  **Giới hạn:** `client.brave` lấy từ `sec-ch-ua`, mà header này script gửi tuỳ ý được. Bot thêm brand `"Brave"` vào `sec-ch-ua` thì không bị so `hc`, vẫn bị so `dm` / `mtp`. Chấp nhận: công cụ tự viết header thường đã dính `header.ch-mismatch` / `client.uach-mismatch`, còn trình duyệt anti-detect đổi `hc` giữa các trang mà vẫn giữ `dm` thì hiếm.
- Session theo tab (`sessionStorage`), nên Ctrl+click sang tab mới vẫn cùng thiết bị, cùng giá trị.
- Họ `tamper` cùng `client.tampered-api` / `client.worker-mismatch`: cùng một sự việc ("giá trị navigator bị sửa"), chỉ tính cái nặng nhất.
- **Giới hạn:** chỉ bắt công cụ đổi giá trị **giữa các lần tải trang trong cùng một tab**. Session sống theo tab (`sessionStorage`), mà phần lớn công cụ đặt fingerprint lúc tạo context / tab mới (camoufox đặt cấu hình lúc khởi chạy, `fingerprint-injector` theo context), tức là cũng sinh session mới. Thực tế tín hiệu này chủ yếu bắt script tự viết tiêm giá trị khác nhau mỗi trang. Trình duyệt anti-detect thương mại (Multilogin, GoLogin, AdsPower…) giữ fingerprint cố định trong một profile nên cũng không dính. Với các nhóm này còn `client.touch-mismatch` (nếu profile giả mobile sai) và các luật trong MVP3, MVP10.
- **Không chấm điểm theo `visitorId`** (xuyên session). Nghiên cứu gốc so theo cookie, gần với `visitorId` (`localStorage`) hơn `sessionId`, nhưng xuyên session thì nâng cấp RAM, đổi cấu hình máy ảo (VDI), Brave khởi động lại đều hợp lệ. MVP2.1 **chỉ đo**, không thêm id tín hiệu, không đổi package:
  - `featuresJob` của [features.js](../../examples/express-demo/features.js) (mỗi lượt chỉ thấy các session vừa nghỉ) giữ thêm một `Map` trong bộ nhớ: `visitorId` → `{ firstSeen, hc, dm, mtp, brave }` của session gần nhất đã xử lý, xoá mục quá 24 giờ. Với mỗi session nghỉ (kể cả session không được chọn mẫu), so với mục của cùng `visitorId` nếu mục đó bắt đầu trong vòng 24 giờ, rồi ghi đè mục. `hc`, `dm` hoặc `mtp` trong `client` khác nhau (bỏ `hc` khi có `client.brave`, như trên) thì thêm `visitorHwChanged: true` vào bản ghi đặc trưng (bên dùng được thêm trường riêng, [MVP2 06 §3](../mvp2/06-labels-and-data.md)). `visitorId` không vào bản ghi.
  - `weekly-stats.js` in tần suất `visitorHwChanged` trên nhóm đối chứng theo nhóm ([01 §3](01-reduce-false-positives.md)) và trên nhãn `synthetic` theo `tool` (§3).
  - Sau ≥ 4 tuần số liệu thì quyết định có làm luật không, cùng đợt với luật màn hình (§1).

## 3. Theo dõi `client.cdp`

Tình trạng hiện tại (nguồn ở [00 §8](00-scope.md#8-nguồn)):

- Hai commit V8 tháng 05/2025 ("Avoid error side effects in DevTools", "Apply getter guard throughout error preview") làm DevTools không gọi getter do người dùng định nghĩa khi xem trước lỗi. Cách bắt CDP kinh điển (getter `stack` trên chính `Error`) chết từ đó, kể cả với Puppeteer / Playwright mặc định.
- Cách trong [signals.js](../../packages/bot-client/src/signals.js) (getter trên prototype của **lớp con** `Error`) vẫn chạy trên Chrome 154 theo spike 13/11/2026. Đây là một trong các đường vượt bản vá đã được công bố, và V8 có thể đóng nó bất cứ lúc nào.
- patchright / rebrowser-patches chạy JS trong context cô lập, không bật `Runtime`. patchright còn tắt hẳn `Console`. nodriver không dùng các đường này. Ba công cụ đó không bao giờ dính `client.cdp`.

Không sửa luật. Thêm cảnh báo để biết ngay khi tín hiệu chết:

- [bot-matrix.js](../../examples/express-demo/bot-matrix.js) hiện chỉ có hai ca: beacon giả và Chrome headless điều khiển bằng CDP tự viết. Thêm ba ca dùng thư viện thật: `puppeteer-default`, `playwright-default`, `patchright` (thêm ba gói này vào `devDependencies` của `express-demo`, không vào package). Ca CDP tự viết giữ tên `raw-cdp`.
- Nhãn `synthetic` thêm trường `tool` (tên ca ở trên). `/internal/labels` của `express-demo` nhận thêm `tool` (chuỗi `[\w-]{1,32}`), `label()` trong `bot-matrix.js` gửi kèm.
- `weekly-stats.js` in tỷ lệ `client.cdp` theo `tool`. Tỷ lệ trên `puppeteer-default` hoặc `playwright-default` < 90% thì cảnh báo: kiểm lại trên Chrome mới. Tín hiệu đã chết thì đặt trọng số 0 qua `weights` và ghi lại trong [MVP1 06](../mvp1/06-scoring.md).
- Cùng bảng đó áp cho mọi tín hiệu client, không riêng `client.cdp`. Ví dụ `client.webdriver` trên Playwright: Playwright vẫn đặt `navigator.webdriver = true` ở cả ba chế độ (nguồn chưa kiểm chứng).

**Vẫn còn tác dụng với patchright:** patchright không giả GPU / font / canvas / audio. `client.headless-renderer` (SwiftShader / llvmpipe trên máy chủ không GPU) và `ip.datacenter` vẫn bắt được nó khi chạy trên cloud. Ma trận bot đã có ca "patchright trên AWS" ([MVP2 08 §5](../mvp2/08-scoring.md#5-ví-dụ-thành-test-case)).

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Safari iPhone thật | `mtp = 5`, không `client.touch-mismatch` |
| Chrome Android điện thoại thật | Không `client.touch-mismatch` |
| Chrome Android bật "trang cho máy tính" | UA Linux → không xét |
| iPad bản desktop (UA Macintosh) | Không xét |
| Laptop Windows màn cảm ứng | Không xét |
| Chrome desktop + extension đổi UA sang iPhone | `client.platform-mismatch` + `client.touch-mismatch`, họ `ua` ≤ 60 → `suspicious` |
| KaiOS (UA có `KAIOS`, `mtp = 0`) | Không xét |
| Điện thoại gập phím bấm chạy Android (UA Android Mobile, `mtp = 0`) | `client.touch-mismatch`; tối đa `suspicious` |
| Chrome DevTools giả lập iPhone (bật cảm ứng) | Không `client.touch-mismatch` |
| puppeteer-extra-stealth giả UA iPhone trên Linux, chỉ `setUserAgent` | `client.touch-mismatch` |
| Puppeteer `page.emulate(iPhone)` (bật giả lập cảm ứng, `mtp > 0`) | Không `client.touch-mismatch` (giới hạn đã biết) |
| Session có 2 beacon `load`, `hc` 8 rồi 4 | `client.state-changed` |
| Session có 2 beacon `load`, `hc` 8 rồi không có `hc` | Không `client.state-changed` |
| Session có 2 beacon `load`, `renderer` khác nhau (laptop hai GPU) | Không `client.state-changed` |
| Session có 2 beacon `load`, `iw` / `sw` khác nhau | Không `client.state-changed` |
| Brave, 10 trang trong cùng session | Không `client.state-changed` |
| Brave qua HTTPS, tắt Shields giữa session (`hc` 4 rồi 8) | Không `client.state-changed` (không so `hc` khi có `client.brave`) |
| Brave qua HTTPS, khởi động lại trình duyệt và khôi phục tab (`hc` đổi) | Không `client.state-changed` |
| Brave qua HTTPS, `mtp` đổi | `client.state-changed` |
| Brave qua HTTP, tắt Shields giữa session | `client.state-changed`; tối đa `suspicious` |
| Anti-detect đổi `hc` mỗi lần tải trang, UA iPhone trên desktop | `client.touch-mismatch` + `client.state-changed` → `bot` |
| `client.state-changed` cùng `client.tampered-api` | Họ `tamper` chỉ tính 60 |
| `weekly-stats.js`: `client.cdp` trên `puppeteer-default` 40% | Có cảnh báo |
| `featuresJob`: hai session cùng `visitorId` cách nhau 2 giờ, `hc` 8 rồi 4 | Bản ghi của session sau có `visitorHwChanged: true`, không có `visitorId` |
| Như trên nhưng cách nhau 30 giờ | Không có `visitorHwChanged` |
| Như trên, Brave (`client.brave`), chỉ `hc` đổi | Không có `visitorHwChanged` |
