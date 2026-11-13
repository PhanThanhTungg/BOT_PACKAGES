# 02 — Hành vi chi tiết: chuột, phím, cuộn (C5b)

## Mục đích

Bot stealth qua mặt được các kiểm tra môi trường, nhưng **di chuyển chuột, gõ phím, cuộn trang** giống người thì vẫn tốn công. MVP1 (C5a) chỉ đếm "có / không tương tác". MVP3 đo **cách** tương tác.

Nguyên tắc riêng tư giữ nguyên MVP1: **không gửi toạ độ, không gửi phím đã gõ**. Script chỉ tính thống kê tổng hợp ngay trong trình duyệt.

**Package:** thu đặc trưng (§1) nằm trong `bot-client`; luật và ngưỡng (§2) nằm trong `bot-server`.

## 1. Script thu đặc trưng (beacon `leave`)

Mọi số liệu cộng dồn online (thuật toán Welford cho trung bình / phương sai), bộ nhớ O(1), listener `passive`. Gửi trong object `bx`.

### Chuột (chỉ `pointerType = "mouse"`)

| Trường | Cách tính |
|---|---|
| `mN` | Số sự kiện `pointermove` |
| `segN` | Số đoạn di chuyển (một đoạn kết thúc khi dừng > 100 ms) có độ dài ≥ 100 px |
| `segStraight` | Tỷ lệ đoạn có (khoảng cách thẳng / độ dài đường đi) > 0,99 |
| `speedCv` | Hệ số biến thiên (độ lệch chuẩn / trung bình) của tốc độ giữa các sự kiện liên tiếp |
| `jumpN` | Số lần nhảy > 300 px giữa hai sự kiện liên tiếp |
| `clickNoApproach` | Số click mà trong 200 ms trước đó có < 3 sự kiện move trong bán kính 50 px quanh điểm click |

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

| id | Điều kiện (gộp cả session) | Trọng số |
|---|---|---|
| `behavior.robotic-mouse` | `segN ≥ 5` và `segStraight ≥ 0,8` và `speedCv < 0,1` | 50 |
| `behavior.teleport-click` | `mN > 0` và `clickNoApproach ≥ 3` | 40 |
| `behavior.robotic-typing` | `kN ≥ 10` và (`kIntStd < 10 ms` hoặc `kHoldStd < 2 ms`) | 60 |
| `behavior.uniform-scroll` | `sN ≥ 20` và `sUniform ≥ 0,9` | 40 |
| `behavior.synthetic-input` | `mN ≥ 50` và (`scrEq / mN ≥ 0,9` hoặc `movZero / mN ≥ 0,9`); chỉ dùng trường đã qua spike | 50 |

- Mọi trọng số đều < 70 → một mình chỉ ra `suspicious`. Hai tín hiệu hành vi cùng lúc mới thành `bot`.
- Ngưỡng ở trên là **điểm xuất phát**. Sau 2 tuần shadow, chọn lại ngưỡng sao cho tỷ lệ dính trên `internal-human` < 0,5% và ghi lại ngưỡng đã chọn.
- `teleport-click` yêu cầu `mN > 0`: người chỉ dùng bàn phím / màn hình cảm ứng không có move nên không bị xét.

## 3. Nhóm người dùng dễ bị gắn nhầm

| Nhóm | Ảnh hưởng | Xử lý |
|---|---|---|
| Gõ tiếng Việt bằng Unikey / EVKey (Telex, VNI) | Bộ gõ chèn backspace + ký tự bằng phím giả lập, khoảng cách ~0 ms xen giữa nhịp gõ của người → độ lệch chuẩn **cao**, không thấp | Có trong ma trận test; nếu vẫn dính thì bỏ khoảng < 5 ms khỏi thống kê |
| Giữ phím (lặp phím tự động) | Khoảng cách đều tuyệt đối | Đã bỏ `event.repeat` |
| Điều khiển bằng giọng nói, switch access, công cụ trợ năng | Click không có chuột tiến tới | Trọng số 40 |
| Remote desktop / VNC | Chuột nhảy | Chỉ `jumpN` (không phải tín hiệu); `teleport-click` 40 |
| Chuột có tính năng "snap to button" | Click không có chuột tiến tới | Như trên |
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
| Puppeteer `page.mouse.move(x, y, { steps: 20 })` + click | `robotic-mouse` |
| Puppeteer `page.click()` (không di chuột trước) sau một ít move | `teleport-click` |
| Puppeteer `page.type()` không delay | `robotic-typing` |
| Bot cuộn bằng `mouse.wheel` đều đặn | `uniform-scroll` |
| Puppeteer + `ghost-cursor` | Ghi lại kết quả thực tế: đây là giới hạn |
| Puppeteer + `ghost-cursor` (C5c, nếu spike đạt) | `behavior.synthetic-input` |
| Chrome thật bật F11 / kiosk | Không xét `scrEq` |
| Remote desktop / VNC, chuột thật | Không `behavior.synthetic-input` |
| Thiết bị cảm ứng | Không xét tín hiệu chuột |
| Payload `bx` | Không có toạ độ, không có ký tự |
