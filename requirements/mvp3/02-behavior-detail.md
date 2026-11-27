# 02 — Hành vi chi tiết: chuột, phím, cuộn (C5b)

## Mục đích

Bot stealth qua mặt được các kiểm tra môi trường, nhưng **di chuyển chuột, gõ phím, cuộn trang** giống người thì vẫn tốn công. MVP1 (C5a) chỉ đếm "có / không tương tác". MVP3 đo **cách** tương tác.

Nguyên tắc riêng tư giữ nguyên MVP1: **không gửi toạ độ, không gửi phím đã gõ**. Script chỉ tính thống kê tổng hợp ngay trong trình duyệt.

**Package:** thu đặc trưng (§1) nằm trong `bot-client`; luật và ngưỡng (§2) nằm trong `bot-server`.

## 1. Script thu đặc trưng (beacon `leave`)

Mọi số liệu cộng dồn online (thuật toán Welford cho trung bình / phương sai), bộ nhớ O(1), listener `passive`. Gửi trong object `bx` của beacon `leave` / `load-leave`.

**Đơn vị là page view**, như các bộ đếm C5 hiện có: `bx` đặt về 0 khi bắt đầu page view mới (kể cả đổi route SPA), mỗi page view gửi một `bx`. Server **không gộp** `bx` giữa các page view:

- Luật §2 xét trên **từng** `bx`. Một page view thoả → tín hiệu dính cho session (mỗi tín hiệu tối đa một lần, như mọi tín hiệu).
- `sessions.bx` / `features.bx`: mảng các `bx` theo thứ tự nhận, bỏ `bx` rỗng (không sự kiện nào), giữ tối đa 10 phần tử đầu. Dùng để chọn lại ngưỡng sau shadow.

### Chuột (chỉ `pointerType = "mouse"`)

| Trường | Cách tính |
|---|---|
| `mN` | Số sự kiện `pointermove` |
| `segN` | Số đoạn di chuyển (một đoạn kết thúc khi dừng > 100 ms) có độ dài ≥ 100 px **và** ≥ 5 sự kiện. Đoạn ít sự kiện hơn (vẩy chuột nhanh, trình duyệt gộp `pointermove` theo khung hình) luôn gần thẳng nên không tính |
| `segStraight` | Tỷ lệ đoạn (trong số `segN`) có (khoảng cách thẳng / độ dài đường đi) > 0,99 |
| `speedCv` | Trung bình, trên các đoạn đã tính vào `segN`, của hệ số biến thiên (độ lệch chuẩn / trung bình) tốc độ giữa các sự kiện liên tiếp **trong đoạn**. Bỏ mẫu có khoảng thời gian < 1 ms (tránh chia cho ~0). Tính trong từng đoạn chứ không tính chung cả trang: bot đi các đoạn dài ngắn khác nhau với cùng số `steps` có tốc độ khác nhau giữa các đoạn, CV chung sẽ cao dù từng đoạn đều tăm tắp. Người thật tăng / giảm tốc trong một đoạn nên CV trong đoạn cao |
| `jumpN` | Số lần nhảy > 300 px giữa hai sự kiện liên tiếp (chỉ làm dữ liệu) |

Click không có chuột tiến tới **không** đo lại ở đây: đã có `behavior.click-teleport` ([MVP2.1 03 §1](../mvp2.1/03-ai-agents.md#1-click-dịch-chuyển-tức-thời-behaviorclick-teleport)). Thêm một tín hiệu thứ hai cho cùng sự việc sẽ thành hai họ trực tiếp và đẩy nhóm hỗ trợ tiếp cận / Remote Desktop từ `suspicious` lên `bot`, ngược với quyết định của MVP2.1.

**Kiểm tra khi làm T3.3:** Puppeteer `mouse.move(x, y, { steps: 20 })` cho ra bao nhiêu `pointermove` sau khi trình duyệt gộp theo khung hình, và khoảng thời gian giữa chúng. Ít hơn 5 sự kiện mỗi đoạn thì thử tính hình học (`segN`, `segStraight`, `speedCv`) trên `getCoalescedEvents()` thay vì trên `pointermove` (sự kiện bị gộp vẫn giữ đủ điểm và `timeStamp`); vẫn ít thì hạ ngưỡng sự kiện tối thiểu trước khi bật `robotic-mouse`. Ghi lại cách đã chọn.

### Bàn phím (không lưu phím)

| Trường | Cách tính |
|---|---|
| `kN` | Số `keydown`, **bỏ** `event.repeat === true` (giữ phím) và `isComposing` / `keyCode 229` (IME) |
| `kIntMean`, `kIntStd` | Trung bình / độ lệch chuẩn khoảng cách giữa hai `keydown` liên tiếp, chỉ tính khoảng < 2 giây |
| `kHoldStd` | Độ lệch chuẩn thời gian giữ phím (`keydown` → `keyup` cùng `code`) |

### Cuộn

| Trường | Cách tính |
|---|---|
| `sN` | Số sự kiện `wheel` |
| `sUniform` | Tỷ lệ sự kiện có `deltaY` bằng sự kiện trước **và** khoảng thời gian lệch ≤ 2 ms so với khoảng trước |

### Dấu vết input do CDP (C5c, cần spike)

Puppeteer / Playwright / `ghost-cursor` tạo sự kiện chuột bằng `Input.dispatchMouseEvent` của CDP. `ghost-cursor` vẽ quỹ đạo giống người nên qua được `robotic-mouse`, nhưng sự kiện vẫn sinh ra qua đường CDP và có thể để lại dấu ở các trường mà quỹ đạo không che được. **Spike trước trên Chrome stable** với Puppeteer, `patchright`, `ghost-cursor`; trường nào không ổn định thì chỉ thu làm dữ liệu.

| Trường | Cách tính |
|---|---|
| `scrEq` | Số `pointermove` có `screenX === clientX` **và** `screenY === clientY`, chỉ đếm khi cửa sổ có thanh trình duyệt (`outerHeight > innerHeight`): khi đó trình duyệt thật luôn có `screenY > clientY` |
| `movZero` | Số `pointermove` có `movementX === 0 && movementY === 0` mà toạ độ đổi so với sự kiện trước |
| `coalMax` | Số lớn nhất của `getCoalescedEvents().length` — chỉ làm dữ liệu (chuột 60 Hz của người thật cũng thường là 1) |

### Kích thước & phát hành

- Ước tính ~1,5 KB gzip. Đo cùng fingerprint ([00 §6](00-scope.md#6-yêu-cầu-phi-chức-năng-bổ-sung)).
- Phát hành ở chế độ **shadow**: thu và lưu `sessions.bx`, `features.bx`, tín hiệu có trọng số 0.

## 2. Tín hiệu

| id | Điều kiện (trên một `bx`, §1) | Trọng số | Họ |
|---|---|---|---|
| `behavior.robotic-mouse` | `segN ≥ 5` và `segStraight ≥ 0,8` và `speedCv < 0,1` | 50 | `mouse` |
| `behavior.synthetic-input` | `mN ≥ 50` và (`scrEq / mN ≥ 0,9` hoặc `movZero / mN ≥ 0,9`); chỉ dùng trường đã qua spike | 50 | `mouse` |
| `behavior.robotic-typing` | `kN ≥ 10` và (`kIntStd < 10 ms` hoặc (`mN > 0` và `kHoldStd < 2 ms`)) | 60 | riêng |
| `behavior.uniform-scroll` | `sN ≥ 20` và `sUniform ≥ 0,9` | 40 | riêng |

- Mọi trọng số đều < 70 → một mình chỉ ra `suspicious`. Hai tín hiệu hành vi **khác họ** cùng lúc mới thành `bot`.
- Họ `mouse`: `robotic-mouse` và `synthetic-input` cùng đo một luồng `pointermove`. Puppeteer `mouse.move` có `steps` có thể dính cả hai; tính hai lần là đếm một sự việc hai lần ([MVP1 06 §Họ](../mvp1/06-scoring.md#họ-tín-hiệu)).
- Nhánh `kHoldStd` chỉ xét khi có chuột (`mN > 0`): bàn phím ảo trên điện thoại (đặc biệt iOS Safari) có thể bắn `keydown` / `keyup` gần như cùng lúc nên thời gian giữ phím gần 0 và đều. **Kiểm chứng khi làm T3.3** trên iPhone và Android thật; nếu bàn phím ảo không bị ảnh hưởng thì bỏ điều kiện `mN > 0`.
- Ngưỡng ở trên là **điểm xuất phát**. Sau 2 tuần shadow, chọn lại ngưỡng sao cho tỷ lệ dính trên `internal-human` < 0,5% và ghi lại ngưỡng đã chọn.

## 3. Nhóm người dùng dễ bị gắn nhầm

| Nhóm | Ảnh hưởng | Xử lý |
|---|---|---|
| Gõ tiếng Việt bằng Unikey / EVKey (Telex, VNI) | Bộ gõ chèn backspace + ký tự bằng phím giả lập, khoảng cách ~0 ms xen giữa nhịp gõ của người → độ lệch chuẩn **cao**, không thấp | Có trong ma trận test; nếu vẫn dính thì bỏ khoảng < 5 ms khỏi thống kê |
| Giữ phím (lặp phím tự động) | Khoảng cách đều tuyệt đối | Đã bỏ `event.repeat` |
| Gõ trên bàn phím ảo của điện thoại (iOS, Android) | Thời gian giữ phím có thể gần 0 và đều | Nhánh `kHoldStd` chỉ xét khi có chuột (`mN > 0`); Android IME gửi `keyCode 229` đã bị bỏ |
| Điều khiển bằng giọng nói, switch access, công cụ trợ năng, chuột "snap to button" | Click không có chuột tiến tới | Không có tín hiệu MVP3 nào xét việc này; đã xử lý ở `behavior.click-teleport` (MVP2.1) |
| Password manager tự gõ (KeePass auto-type, mặc định cách đều ~10 ms), text expander / AutoHotkey, máy quét mã vạch dạng bàn phím | Phím giả lập ở mức hệ điều hành, khoảng cách đều → `kIntStd` thấp, sự kiện vẫn trusted | Có trong ma trận người thật. Nếu dính: chỉ tính `kIntStd` khi có ≥ 2 cụm gõ tách nhau > 2 giây (auto-type thường là một cụm liền), hoặc hạ trọng số `robotic-typing` xuống ≤ 40 |
| Remote desktop / VNC | Chuột nhảy | Chỉ `jumpN` (không phải tín hiệu) |
| Trackpad / chuột cuộn mượt | `deltaY` thay đổi liên tục → `sUniform` thấp | Không cần xử lý |
| Bàn phím cơ cuộn từng nấc | `deltaY` giống nhau nhưng thời gian không đều | Điều kiện thời gian loại ra |

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Unit: chuỗi move thẳng tuyệt đối, tốc độ đều | `segStraight ≈ 1`, `speedCv ≈ 0` |
| Unit: chuỗi move của người (fixture ghi từ QA) | `segStraight < 0,8` |
| Người thật dùng chuột / trackpad, gõ form | Không tín hiệu hành vi |
| Gõ tiếng Việt bằng Unikey Telex, EVKey VNI | Không `robotic-typing` |
| Giữ phím mũi tên để cuộn | Không `robotic-typing` |
| Đăng nhập bằng KeePass auto-type / text expander | Ghi kết quả; tối đa `suspicious` (một họ trực tiếp) |
| Unit: bot đi 5 đoạn dài 100 / 300 / 800 px, mỗi đoạn 20 bước đều | `speedCv ≈ 0` (CV trong từng đoạn), dù tốc độ giữa các đoạn khác nhau |
| Session 3 page view, chỉ page view thứ 2 có `page.type()` không delay | `robotic-typing`; `sessions.bx` có 3 phần tử (hoặc ít hơn nếu có page view rỗng) |
| Gõ form trên iPhone / Android bằng bàn phím ảo | Không `robotic-typing` |
| Vẩy chuột nhanh qua màn hình (đoạn < 5 sự kiện) | Không tính vào `segN` |
| Puppeteer `page.mouse.move(x, y, { steps: 20 })` + click | `robotic-mouse` |
| Puppeteer `mouse.move` có `steps` dính cả `robotic-mouse` lẫn `synthetic-input` | Điểm 50 (cùng họ `mouse`), `suspicious` |
| Người dùng giọng nói / Remote Desktop click nhiều nút | Không tín hiệu MVP3 nào (chỉ có thể có `behavior.click-teleport` của MVP2.1) |
| Puppeteer `page.type()` không delay | `robotic-typing` |
| Bot cuộn bằng `mouse.wheel` đều đặn | `uniform-scroll` |
| Puppeteer + `ghost-cursor` | Ghi lại kết quả thực tế: đây là giới hạn |
| Puppeteer + `ghost-cursor` (C5c, nếu spike đạt) | `behavior.synthetic-input` |
| Chrome thật bật F11 / kiosk | Không xét `scrEq` |
| Remote desktop / VNC, chuột thật | Không `behavior.synthetic-input` |
| Thiết bị cảm ứng | Không xét tín hiệu chuột |
| Payload `bx` | Không có toạ độ, không có ký tự |
