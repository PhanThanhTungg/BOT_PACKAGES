# 02 — Hành vi chi tiết: chuột, phím, cuộn (C5b)

## Mục đích

Bot stealth qua mặt được các kiểm tra môi trường, nhưng **di chuyển chuột, gõ phím, cuộn trang** giống người thì vẫn tốn công. MVP1 (C5a) chỉ đếm "có / không tương tác". MVP3 đo **cách** tương tác.

Nguyên tắc riêng tư giữ nguyên MVP1: **không gửi toạ độ, không gửi phím đã gõ**. Script chỉ tính thống kê tổng hợp ngay trong trình duyệt.

**Package:** thu đặc trưng (§1) nằm trong `bot-client`; luật và ngưỡng (§2) nằm trong `bot-server`.

## 1. Script thu đặc trưng (beacon `leave`)

**Bật bằng option client** `init({ behaviorDetail: true })`, mặc định `false`. Không có option thì không gắn listener nào của phần này và không gửi `bx`; bộ đếm C5a của MVP1 vẫn chạy như cũ. Tắt mặc định vì thống kê nhịp gõ phím có thể bị coi là sinh trắc hành vi: bên dùng bật khi pháp lý của mình đồng ý ([00 §2](00-scope.md#2-điều-kiện-bắt-đầu)). Server không cần option: có `bx` thì chấm, không có thì bỏ qua luật §2.

**Theo consent của khách.** Chỉ thu `bx` khi có option **và** `consent()` không trả `false` ([MVP1 01 §5](../mvp1/01-storefront-script.md#5-consent-quyền-riêng-tư)). Với `requireConsent: false` (mặc định), khách từ chối thì client vẫn chạy và gửi beacon như MVP1 (bộ đếm C5a vẫn có), nhưng không gắn listener của phần này, không gửi `bx`. Option của site là "pháp lý của site cho phép thu", consent là "khách này cho phép": thiếu một trong hai thì không thu. Hệ quả: bot không bấm đồng ý trên site có banner thì không có `bx`, cùng loại với giới hạn "bot gỡ `bx`" bên dưới.

**Giới hạn đã biết: bot gỡ `bx`.** Server không phân biệt được "site không bật `behaviorDetail`" với "bot đã bỏ `bx` khỏi beacon". Bot stealth chặn request beacon (ví dụ `page.route`) và xoá `bx` là né được cả C5b lẫn C5c, rẻ hơn nhiều so với giả chuột / phím. Cùng loại với giới hạn beacon giả của [MVP2 00 §4](../mvp2/00-scope.md#botmiddleware); C5b chỉ bắt bot không can thiệp vào beacon. Xem lại khi số liệu cho thấy nhiều session có tương tác mà thiếu `bx` trên site đã bật option; cách sửa khi đó là option server theo site (`behaviorDetail: true`) để beacon `leave` có tương tác mà thiếu `bx` thành dữ liệu / tín hiệu shadow.

Mọi số liệu cộng dồn online (thuật toán Welford cho trung bình / phương sai), bộ nhớ O(1), listener `passive`. Gửi trong trường `bx` ở **cấp ngoài cùng** của beacon `leave` / `load-leave` (ngang hàng `signals`, không nằm trong `signals`).

**Kiểm tra ở server (ranh giới tin cậy).** `bx` được lưu 13 tháng và dùng để chọn ngưỡng, nên không để tự do như `signals`. Kiểm tra hai bước:

1. **Schema chính của beacon** chỉ khai `bx: {}` (nhận mọi giá trị). **Không** đưa ràng buộc của `bx` vào schema chính: schema chính là một Ajv `compile` duy nhất, sai một trường là bỏ cả beacon ([index.js](../../packages/bot-server/src/index.js)), trái với yêu cầu bên dưới.
2. **Validator riêng cho `bx`**, chạy sau khi beacon đã qua schema chính: object; chỉ nhận các khoá trong các bảng của §1, khoá lạ bị bỏ (`removeAdditional`); mọi khoá đều tuỳ chọn; trường đếm (`mN`, `segN`, `jumpN`, `kN`, `kIntN`, `kHoldN`, `sN`, `scrEq`, `movZero`, `coalMax`) là số nguyên ≥ 0; trường còn lại là số hữu hạn ≥ 0; `segStraight`, `sUniform` trong [0, 1]. `bx` không phải object, có giá trị sai kiểu hoặc ngoài khoảng (kể cả `null`) thì bỏ **cả `bx`** của beacon đó (không xét luật §2, không lưu), phần còn lại của beacon vẫn xử lý như thường. Thiếu khoá thì luật §2 cần khoá đó không xét trên `bx` này.

**Giá trị khi không đủ mẫu (client).** Trường thống kê (`segStraight`, `stepCv`, `kIntMean`, `kIntStd`, `kHoldStd`, `sUniform`) khi số mẫu tương ứng (`segN`, `kIntN`, `kHoldN`, `sN`) bằng 0 thì gửi **0**, không bao giờ gửi `NaN` / `Infinity` (qua JSON thành `null`, validator bỏ cả `bx`, mất luôn dữ liệu của các trường khác). An toàn vì mọi luật §2 đều có điều kiện số mẫu tối thiểu. Độ lệch chuẩn là độ lệch chuẩn **quần thể** (Welford, chia n): n = 1 cho 0, không chia cho 0.

Bản `bot-server` chưa biết `bx` tự bỏ trường này nhờ `removeAdditional` của schema chính.

**Thời điểm gửi.** `bx` đi cùng beacon `leave`, nên theo vòng đời beacon của MVP1: gửi ở lần đầu tab bị ẩn (hoặc `pagehide`, đổi route SPA). Tương tác sau khi người dùng quay lại tab (ví dụ sang email lấy OTP rồi quay lại gõ) **không** được gửi. Chấp nhận: việc này chỉ làm giảm số session xét được, không gây gắn nhầm. Xem lại khi shadow không đủ 600 session xét được ([06 §1](06-scoring.md#cổng-bật-trọng-số)) vì lý do này; cách sửa khi đó là gửi `bx` ở mỗi lần ẩn tab và server gộp theo `pageviewId`.

**Đơn vị là page view**, như các bộ đếm C5 hiện có: `bx` đặt về 0 khi bắt đầu page view mới (kể cả đổi route SPA), mỗi page view gửi một `bx`. Server **không gộp** `bx` giữa các page view:

- Luật §2 xét trên **từng** `bx`. Một page view thoả → tín hiệu dính cho session (mỗi tín hiệu tối đa một lần, như mọi tín hiệu).
- `sessions.bx` / `features.bx`: mảng các `bx` theo thứ tự nhận, giữ tối đa 10 phần tử đầu. Dùng để chọn lại ngưỡng sau shadow. **Server** bỏ `bx` rỗng (`mN = kN = sN = 0`) trước khi gọi `mergeSession`, nên store chỉ việc nối và cắt (store mẫu MongoDB dùng pipeline update, không có `$push`: viết `bx: { $slice: [{ $concatArrays: [{ $ifNull: ['$bx', []] }, [<bx của delta>]] }, 10] }`, cùng kiểu với `asns`). Việc nối mảng do store làm trong `mergeSession` ([packages.md §5](../packages.md)), như `asns`: store tự viết của bên dùng chưa xử lý `bx` thì mất `bx`, không lỗi.

### Chuột (chỉ `pointerType = "mouse"`)

| Trường | Cách tính |
|---|---|
| `mN` | Số sự kiện `pointermove` |
| `segN` | Số đoạn di chuyển có độ dài ≥ 100 px **và** ≥ 5 điểm. Một đoạn kết thúc khi dừng > 100 ms **hoặc** tại `pointerdown` / `pointerup` (bot thường đi một đoạn rồi click; không cắt ở click thì các lần di chuyển liền nhau gộp thành một đường gấp khúc). **Điểm** lấy cùng nguồn với `stepCv`: từ `getCoalescedEvents()` khi có API này, nếu không thì mỗi `pointermove` là một điểm. Đoạn ít điểm hơn (vẩy chuột nhanh) luôn gần thẳng nên không tính |
| `segStraight` | Tỷ lệ đoạn (trong số `segN`) có (khoảng cách thẳng / độ dài đường đi) > 0,99 |
| `stepCv` | Trung bình, trên các đoạn đã tính vào `segN`, của hệ số biến thiên (độ lệch chuẩn / trung bình) **độ dài bước** (khoảng cách giữa hai điểm liên tiếp) **trong đoạn**. Điểm lấy từ `getCoalescedEvents()` khi trình duyệt có API này, nếu không thì từ `pointermove`. **Không dùng thời gian:** `steps` của Puppeteer / Playwright nội suy tuyến tính nên các bước cách đều nhau, nhưng khoảng thời gian giữa các bước là độ trễ của từng lượt CDP cộng việc gộp theo khung hình, nên dao động. CV tốc độ vì vậy có thể cao dù quỹ đạo tăm tắp. Người thật tăng / giảm tốc trong một đoạn; chuột lấy mẫu theo tần số cố định nên độ dài bước đổi theo tốc độ, CV cao. Tính trong từng đoạn chứ không tính chung cả trang: bot đi các đoạn dài ngắn khác nhau với cùng số `steps` có độ dài bước khác nhau giữa các đoạn, nên CV chung sẽ cao dù từng đoạn đều tăm tắp |
| `jumpN` | Số lần nhảy > 300 px giữa hai sự kiện liên tiếp (chỉ làm dữ liệu) |

Click không có chuột tiến tới **không** đo lại ở đây: đã có `behavior.click-teleport` ([MVP2.1 03 §1](../mvp2.1/03-ai-agents.md#1-click-dịch-chuyển-tức-thời-behaviorclick-teleport)). Thêm một tín hiệu thứ hai cho cùng sự việc sẽ thành hai họ trực tiếp và đẩy nhóm hỗ trợ tiếp cận / Remote Desktop từ `suspicious` lên `bot`, ngược với quyết định của MVP2.1.

**Giới hạn đã biết:** bot gọi `mouse.move` liên tiếp không nghỉ và không click (A → B → C) vẫn bị gộp thành một đoạn gấp khúc, `segStraight` thấp, nên không dính `robotic-mouse`. Không cắt đoạn theo góc đổi hướng: quỹ đạo cong của người sẽ bị cắt thành nhiều đoạn gần thẳng, tăng gắn nhầm.

**Kiểm tra khi làm T3.2:** Puppeteer `mouse.move(x, y, { steps: 20 })` cho ra bao nhiêu `pointermove` và bao nhiêu điểm (`getCoalescedEvents()`) sau khi trình duyệt gộp theo khung hình, và khoảng thời gian giữa chúng. Vẫn ít hơn 5 điểm mỗi đoạn thì hạ ngưỡng điểm tối thiểu trước khi bật `robotic-mouse`. Đo thêm `stepCv` của Puppeteer `steps` trên đoạn ngắn (100 px / 20 bước = 5 px mỗi bước, toạ độ bị làm tròn có thể đẩy CV lên khoảng 0,1) và của người thật. Chọn lại ngưỡng `stepCv` theo kết quả. Ghi lại cách đã chọn.

### Bàn phím (không lưu phím)

| Trường | Cách tính |
|---|---|
| `kN` | Số `keydown`, **bỏ** `event.repeat === true` (giữ phím) và `isComposing` / `keyCode 229` (IME) |
| `kIntN` | Số khoảng đã tính vào `kIntMean` / `kIntStd` |
| `kIntMean`, `kIntStd` | Trung bình / độ lệch chuẩn khoảng cách giữa hai `keydown` liên tiếp, chỉ tính khoảng < 2 giây |
| `kHoldN` | Số lần giữ phím đã tính vào `kHoldStd` |
| `kHoldStd` | Độ lệch chuẩn thời gian giữ phím (`keydown` → `keyup` cùng `code`) |

Gửi kèm số mẫu vì `kN` không đủ: `kN ≥ 10` mà người gõ ngắt quãng > 2 giây có thể chỉ còn 2–3 khoảng, độ lệch chuẩn của 2–3 số có thể < 10 ms do ngẫu nhiên (180 ms và 185 ms → 2,5 ms).

**Đồng hồ thô.** Tor Browser, Mullvad Browser, Firefox bật `resistFingerprinting` làm tròn `event.timeStamp` (16–100 ms tuỳ phiên bản, **kiểm chứng khi làm T3.2**). Làm tròn 100 ms thì thời gian giữ phím của người (~80–150 ms) rơi gần hết vào cùng một nấc → `kHoldStd` ≈ 0. Client không tính thống kê thời gian phím khi **mọi** `timeStamp` của `keydown` / `keyup` trong page view đều là bội số của 10 ms: gửi `kIntN = kHoldN = 0` (đồng hồ chính xác cho ra ≥ 10 giá trị như vậy với xác suất gần 0). Cách này **không** nhận ra mức làm tròn 16,67 ms (1/60 giây, không phải bội số của 10 ms). Chấp nhận: nấc 16,67 ms chia thời gian giữ phím ~80–150 ms của người ra nhiều nấc, `kHoldStd` không về gần 0. Khi kiểm chứng ở T3.2, ghi mức làm tròn đo được của từng trình duyệt; có trình duyệt làm tròn ≥ 30 ms mà không phải bội số của 10 ms thì đổi cách nhận ra (ví dụ: mọi khoảng `keydown` / `keyup` là bội số của cùng một nấc ≥ 10 ms).

### Cuộn

| Trường | Cách tính |
|---|---|
| `sN` | Số sự kiện `wheel` |
| `sUniform` | **Đợt cuộn** là chuỗi `wheel` liên tiếp có cùng `deltaY` và cách nhau < 500 ms. Đợt **đều** khi có ≥ 5 sự kiện và độ lệch chuẩn khoảng thời gian trong đợt ≤ max(2 ms, 5% trung bình), tính bằng Welford theo từng đợt, O(1). `sUniform` = tỷ lệ sự kiện (trong `sN`) thuộc đợt đều. Xét cả đợt chứ không so từng cặp khoảng liền nhau: bánh cuộn tự do giảm tốc dần, mỗi khoảng chỉ lệch vài ms so với khoảng trước nhưng cả đợt thì dao động lớn |

**Kiểm tra khi làm T3.2:** Chrome có thể gộp các `wheel` đến dồn dập (cộng dồn `deltaY`, căn theo khung hình). Đo Puppeteer / `patchright` `mouse.wheel` trong vòng lặp **không nghỉ** và **nghỉ cố định** (ví dụ 50 ms): số `wheel` trang nhận được, `deltaY` có giữ nguyên không, độ lệch chuẩn khoảng thời gian. Vòng lặp không nghỉ mà `deltaY` bị cộng dồn thì ca đó là giới hạn đã biết, không chỉnh luật cho nó. Ghi lại kết quả.

### Dấu vết input do CDP (C5c, cần spike)

Puppeteer / Playwright / `ghost-cursor` tạo sự kiện chuột bằng `Input.dispatchMouseEvent` của CDP. `ghost-cursor` vẽ quỹ đạo giống người nên qua được `robotic-mouse`, nhưng sự kiện vẫn sinh ra qua đường CDP và có thể để lại dấu ở các trường mà quỹ đạo không che được. **Spike trước trên Chrome stable** với Puppeteer, `patchright`, `ghost-cursor`; trường nào không ổn định thì chỉ thu làm dữ liệu.

Ba trường ở bảng dưới **thu ngay từ T3.2** (cùng listener `pointermove` với phần chuột, gần như không tốn thêm), để shadow của `synthetic-input` chạy cùng đợt 2 tuần với C5b và không cần thêm một bản client. Spike T3.3 chỉ quyết định trường nào và họ trình duyệt nào được dùng làm luật.

Spike cả chiều người thật, chuột thật: Windows với `devicePixelRatio` 1,25 / 1,5 (toạ độ lẻ, `movementX` có thể bị làm tròn về 0 khi di chậm); thiết bị trỏ tuyệt đối (máy ảo dùng tablet input, bút Wacom ở chế độ chuột, Remote Desktop / VNC); cửa sổ trên màn hình phụ có toạ độ âm; Firefox và Safari. Luật chỉ áp cho **họ trình duyệt đã spike và đạt**; họ khác chỉ thu làm dữ liệu.

Spike ghi thêm `outerHeight` / `innerHeight` của Chrome headless (mới và cũ) và của `patchright` / Puppeteer có giao diện. `scrEq` chỉ đếm khi `outerHeight > innerHeight`; headless thường có hai giá trị bằng nhau, khi đó `scrEq` không bao giờ được đếm và `synthetic-input` trên headless chỉ còn dựa vào `movZero`. Ghi rõ điều này vào bảng kết quả spike.

| Trường | Cách tính |
|---|---|
| `scrEq` | Số `pointermove` có `screenX === clientX` **và** `screenY === clientY`, chỉ đếm khi cửa sổ có thanh trình duyệt (`outerHeight > innerHeight`): khi đó trình duyệt thật luôn có `screenY > clientY` |
| `movZero` | Số `pointermove` có `movementX === 0 && movementY === 0` mà toạ độ đổi so với sự kiện trước |
| `coalMax` | Số lớn nhất của `getCoalescedEvents().length` — chỉ làm dữ liệu (chuột 60 Hz của người thật cũng thường là 1) |

### Kích thước & phát hành

- Ước tính ~1,5 KB gzip, đo khi làm T3.2 ([00 §6](00-scope.md#6-yêu-cầu-phi-chức-năng-bổ-sung)).
- Phát hành ở chế độ **shadow**: thu và lưu `sessions.bx`, `features.bx`, tín hiệu có trọng số 0.

## 2. Tín hiệu

| id | Điều kiện (trên một `bx`, §1) | Trọng số | Họ |
|---|---|---|---|
| `behavior.robotic-mouse` | `segN ≥ 5` và `segStraight ≥ 0,8` và `stepCv < 0,1` | 50 | `mouse` |
| `behavior.synthetic-input` | `mN ≥ 50` và (`scrEq / mN ≥ 0,9` hoặc `movZero / mN ≥ 0,9`); chỉ dùng trường đã qua spike, chỉ trên họ trình duyệt đã qua spike (§1) | 50 | `mouse` |
| `behavior.robotic-typing` | (`kIntN ≥ 9` và `kIntStd < 10 ms`) hoặc (`mN > 0` và `kHoldN ≥ 9` và `kHoldStd < 2 ms`) | 60 | riêng |
| `behavior.uniform-scroll` | `sN ≥ 20` và `sUniform ≥ 0,9` | 40 | riêng |

- Mọi trọng số đều < 70 → một mình chỉ ra `suspicious`. Hai tín hiệu hành vi **khác họ** cùng lúc mới thành `bot`.
- Họ `mouse`: `robotic-mouse` và `synthetic-input` cùng đo một luồng `pointermove`. Puppeteer `mouse.move` có `steps` có thể dính cả hai; tính hai lần là đếm một sự việc hai lần ([MVP1 06 §Họ](../mvp1/06-scoring.md#họ-tín-hiệu)).
- Nhánh `kHoldStd` chỉ xét khi có chuột (`mN > 0`): bàn phím ảo trên điện thoại (đặc biệt iOS Safari) có thể bắn `keydown` / `keyup` gần như cùng lúc nên thời gian giữ phím gần 0 và đều. **Kiểm chứng khi làm T3.2** trên iPhone và Android thật; nếu bàn phím ảo không bị ảnh hưởng thì bỏ điều kiện `mN > 0`.
- `synthetic-input` trong shadow (T3.2b → T3.4): xét trên **mọi** họ trình duyệt và cả hai trường `scrEq`, `movZero`, để số liệu shadow có tỷ lệ dính theo từng họ / trường. Bộ lọc "chỉ trường / họ đã qua spike" thêm ở T3.4, trước khi bật trọng số.
- Ngưỡng ở trên là **điểm xuất phát**. Sau ≥ 2 tuần shadow, chọn lại ngưỡng sao cho tín hiệu qua cổng bật ([06 §1](06-scoring.md#cổng-bật-trọng-số)), rồi ghi lại ngưỡng đã chọn.

## 3. Nhóm người dùng dễ bị gắn nhầm

| Nhóm | Ảnh hưởng | Xử lý |
|---|---|---|
| Gõ tiếng Việt bằng Unikey / EVKey (Telex, VNI) | Bộ gõ chèn backspace + ký tự bằng phím giả lập, khoảng cách ~0 ms xen giữa nhịp gõ của người → độ lệch chuẩn **cao**, không thấp | Có trong ma trận test; nếu vẫn dính thì bỏ khoảng < 5 ms khỏi thống kê |
| Gõ tiếng Việt trên macOS: OpenKey / GoTiếngViệt (chèn phím giả lập như Unikey), bộ gõ tiếng Việt có sẵn của macOS (IME, `isComposing`) | OpenKey / GoTiếngViệt như dòng trên; bộ gõ có sẵn phần lớn là `keyCode 229` nên bị bỏ khỏi `kN`, ít khi đủ mẫu | Có trong ma trận test, xử lý như dòng trên |
| Giữ phím (lặp phím tự động) | Khoảng cách đều tuyệt đối | Đã bỏ `event.repeat` |
| Gõ trên bàn phím ảo của điện thoại (iOS, Android) | Thời gian giữ phím có thể gần 0 và đều | Nhánh `kHoldStd` chỉ xét khi có chuột (`mN > 0`); Android IME gửi `keyCode 229` đã bị bỏ |
| Điều khiển bằng giọng nói, switch access, công cụ trợ năng, chuột "snap to button" | Click không có chuột tiến tới | Không có tín hiệu MVP3 nào xét việc này; đã xử lý ở `behavior.click-teleport` (MVP2.1) |
| Password manager tự gõ (KeePass auto-type, mặc định cách đều ~10 ms), text expander / AutoHotkey, máy quét mã vạch dạng bàn phím | Phím giả lập ở mức hệ điều hành, khoảng cách đều → `kIntStd` thấp, sự kiện vẫn trusted | Có trong ma trận người thật, kể cả ca ghép bên dưới. Nếu dính: chỉ tính `kIntStd` khi có ≥ 2 cụm gõ tách nhau > 2 giây (auto-type thường là một cụm liền). **Không** dùng cách hạ trọng số: `robotic-typing` 40 + `behavior.click-teleport` 50 vẫn là hai họ trực tiếp, tổng 90 → `bot` |
| Tor Browser, Mullvad Browser, Firefox bật `resistFingerprinting` | `event.timeStamp` bị làm tròn → thời gian giữ phím rơi vào cùng một nấc, `kHoldStd` ≈ 0 | Client gửi `kIntN = kHoldN = 0` khi đồng hồ thô (§1); có trong ma trận người thật |
| Remote desktop / VNC | Chuột nhảy | Chỉ `jumpN` (không phải tín hiệu) |
| Trackpad / chuột cuộn mượt | `deltaY` thay đổi liên tục → `sUniform` thấp | Không cần xử lý |
| Bàn phím cơ cuộn từng nấc | `deltaY` giống nhau nhưng thời gian không đều | Điều kiện thời gian loại ra |
| Chuột có bánh cuộn tự do (Logitech MX MagSpeed…) | Quay một lần ra hàng chục `wheel` cùng `deltaY`, khoảng thời gian tăng dần khi bánh chậm lại | Xét độ lệch chuẩn cả đợt nên bị loại ra. Có trong ma trận người thật |

**Ca ghép (người thuộc hai nhóm rủi ro).** Nhân viên làm việc qua Remote Desktop / VDI (rủi ro `behavior.click-teleport` của MVP2.1) và đăng nhập bằng KeePass auto-type (rủi ro `robotic-typing`) có hai họ trực tiếp: dính cả hai là `bot`. Tổ hợp này phổ biến ở doanh nghiệp, nên là ca bắt buộc của ma trận người thật ([00 §8](00-scope.md#8-kiểm-thử--definition-of-done)), kỳ vọng tối đa `suspicious`. Không đạt thì áp điều kiện "≥ 2 cụm gõ" ở trên trước khi bật `robotic-typing`. T21.9 đã chuyển `click-teleport` sang nhóm môi trường thì ca này tự an toàn, vẫn chạy để xác nhận. T21.9 chưa làm (MVP2.1 hoãn, [00 §2](00-scope.md#2-điều-kiện-bắt-đầu)) thì chấm ca này với `click-teleport` = 50 trực tiếp.

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Unit: chuỗi move thẳng tuyệt đối, bước cách đều, khoảng thời gian dao động ngẫu nhiên 1–8 ms | `segStraight ≈ 1`, `stepCv ≈ 0` |
| Unit: chuỗi move của người (fixture ghi từ QA) | `segStraight < 0,8` |
| Người thật dùng chuột / trackpad, gõ form | Không tín hiệu hành vi |
| Gõ tiếng Việt bằng Unikey Telex, EVKey VNI | Không `robotic-typing` |
| Gõ tiếng Việt trên macOS bằng OpenKey / GoTiếngViệt và bằng bộ gõ có sẵn của macOS | Không `robotic-typing` |
| Giữ phím mũi tên để cuộn | Không `robotic-typing` |
| Đăng nhập bằng KeePass auto-type / text expander | Ghi kết quả; tối đa `suspicious` (một họ trực tiếp) |
| Ca ghép: đăng nhập bằng KeePass auto-type qua Remote Desktop / VDI, rồi click 5 nút | Tối đa `suspicious` |
| Unit: bot đi 5 đoạn dài 100 / 300 / 800 px, mỗi đoạn 20 bước đều | `stepCv ≈ 0` (CV trong từng đoạn), dù độ dài bước giữa các đoạn khác nhau |
| Session 3 page view, chỉ page view thứ 2 có `page.type()` không delay | `robotic-typing`; `sessions.bx` có 3 phần tử (hoặc ít hơn nếu có page view rỗng) |
| Gõ form trên iPhone / Android bằng bàn phím ảo | Không `robotic-typing` |
| Vẩy chuột nhanh qua màn hình (đoạn < 5 điểm) | Không tính vào `segN` |
| `patchright`: 5 lần `page.mouse.move(x, y, { steps: 20 })` tới các nút cách nhau ≥ 100 px, mỗi lần kèm click | `robotic-mouse` (5 đoạn, cắt tại `pointerdown`) |
| Unit: hai đoạn thẳng nối liền không nghỉ, có `pointerdown` ở giữa | 2 đoạn, mỗi đoạn `segStraight` = 1 |
| `patchright`: 5 lần `mouse.move` có `steps` nối liền, không nghỉ, không click | Ghi kết quả: giới hạn đã biết (§1, gộp thành một đoạn gấp khúc) |
| `patchright` `mouse.move` có `steps` dính cả `robotic-mouse` lẫn `synthetic-input`, không gõ phím | Điểm 50 (cùng họ `mouse`), `suspicious`. Dùng `patchright` vì Puppeteer mặc định đã dính `client.webdriver` (100) từ MVP1 |
| Người dùng giọng nói / Remote Desktop click nhiều nút | Không tín hiệu MVP3 nào (chỉ có thể có `behavior.click-teleport` của MVP2.1) |
| Puppeteer `page.type()` không delay | `robotic-typing` |
| Bot cuộn bằng `mouse.wheel` đều đặn, vòng lặp nghỉ cố định | `uniform-scroll` |
| Bot cuộn bằng `mouse.wheel` trong vòng lặp không nghỉ | Ghi kết quả (§1, kiểm tra cuộn khi làm T3.2): kỳ vọng `uniform-scroll` nếu Chrome không gộp `wheel`, ngược lại là giới hạn đã biết |
| Unit: một đợt 30 `wheel` cùng `deltaY`, khoảng thời gian tăng dần từ 8 lên 60 ms (bánh cuộn tự do) | Đợt không đều, `sUniform` thấp |
| Người thật quay bánh cuộn tự do (MX MagSpeed) | Không `uniform-scroll` |
| Playwright `keyboard.type(text, { delay })`, có click vào ô (`mN > 0`) | Ghi kết quả. Kỳ vọng: delay cố định mỗi lần gọi thì giữ phím và nhịp gõ đều → `robotic-typing`; delay ngẫu nhiên theo từng phím → giới hạn đã biết |
| Puppeteer + `ghost-cursor` | Ghi lại kết quả thực tế: đây là giới hạn |
| Puppeteer + `ghost-cursor` (C5c, nếu spike đạt) | `behavior.synthetic-input` |
| Chrome thật bật F11 / kiosk | Không xét `scrEq` |
| Windows DPR 1,25, chuột thật di chậm; bút Wacom chế độ chuột; máy ảo dùng tablet input | Không `behavior.synthetic-input` |
| Họ trình duyệt chưa qua spike (ví dụ Firefox nếu spike chỉ đạt trên Chromium) | Thu `scrEq` / `movZero`, không xét `behavior.synthetic-input` |
| Remote desktop / VNC, chuột thật | Không `behavior.synthetic-input` |
| Thiết bị cảm ứng | Không xét tín hiệu chuột |
| Payload `bx` | Không có toạ độ, không có ký tự |
| Beacon có `bx` chứa khoá lạ | Khoá lạ bị bỏ, phần còn lại của `bx` được xét |
| Beacon có `bx.kIntStd = "abc"`, hoặc `segStraight = 2`, hoặc `mN = -1`, hoặc `mN = 1,5` | Bỏ cả `bx` (không luật §2, không lưu); beacon vẫn được xử lý, tín hiệu và bộ đếm C5a của beacon vẫn ghi |
| Beacon có `bx = "abc"` hoặc `bx = [1, 2]` | Như trên: bỏ `bx`, beacon vẫn được xử lý |
| Page view chỉ cuộn, không có đoạn chuột, không gõ phím (`segN = kIntN = kHoldN = 0`, `sN > 0`) | Client gửi `segStraight = stepCv = kIntMean = kIntStd = kHoldStd = 0`; `bx` qua validator và được lưu |
| Beacon có `bx.stepCv = null` | Bỏ cả `bx` (client đúng không bao giờ gửi giá trị này) |
| Beacon có `bx` chỉ có `mN`, `kN`, `sN` (thiếu các khoá khác) | `bx` hợp lệ, được lưu; luật §2 cần khoá thiếu không xét |
| `kN = 12`, chỉ 2 khoảng < 2 giây (180 ms, 185 ms), gõ bằng chuột thật | `kIntN = 2` → không `robotic-typing` |
| Gõ form bằng Tor Browser (hoặc Firefox bật `resistFingerprinting`), có chuột | `kIntN = kHoldN = 0`, không `robotic-typing` |
| Session có 12 page view có `bx` khác rỗng, xen 1 page view có `bx` rỗng | Server không chuyển `bx` rỗng cho store; `sessions.bx` có 10 phần tử đầu, không có phần tử rỗng (`memoryStore` và store mẫu MongoDB) |
| Người dùng gõ một nửa form, chuyển tab, quay lại gõ tiếp rồi gửi | `bx` chỉ có phần trước khi chuyển tab (§1, thời điểm gửi) |
| Chrome headless (Puppeteer) có `outerHeight === innerHeight` | Không đếm `scrEq` |
| `init()` không có `behaviorDetail` | Không gắn listener `pointermove` / `keydown` / `wheel` của phần này, beacon không có `bx`; bộ đếm C5a vẫn gửi |
| `init({ behaviorDetail: true, consent: () => false })` (`requireConsent` mặc định `false`) | Vẫn gửi beacon như MVP1, bộ đếm C5a vẫn gửi; không gắn listener của phần này, beacon không có `bx` |
| `init({ behaviorDetail: true, consent })`, `consent()` ném lỗi | Như `consent()` trả `false` (cùng cách xử lý của MVP1): không có `bx` |
| Beacon không có `bx` (client cũ, hoặc không bật option) | Không xét luật §2, không lỗi |
