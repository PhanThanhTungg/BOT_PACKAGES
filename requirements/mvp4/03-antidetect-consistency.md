# 03 — Nhất quán của anti-detect browser (C3e)

## Mục đích

Anti-detect browser (GoLogin, AdsPower, Multilogin, Camoufox) không để lộ dấu vết automation: chúng **giả** cả bộ fingerprint sao cho nhất quán với UA, và vá ở tầng native nên `client.tampered-api` (C3d) không thấy. Hai chỗ chúng hay sai:

1. **GPU thật lộ ra dưới UA giả:** hồ sơ khai Windows nhưng WebGL vẫn báo GPU của máy Mac đang chạy nó, hoặc ngược lại.
2. **Nhiễu canvas thay đổi mỗi lần đọc:** cách phổ biến để có fingerprint canvas "mới" cho mỗi hồ sơ là cộng nhiễu ngẫu nhiên vào dữ liệu đọc ra.

Không dò font, audio: xem [00 §9](00-scope.md#9-quyết-định-đã-chốt-trong-tài-liệu-này).

## 1. GPU lệch nền tảng (`client.gpu-mismatch`)

**Chỉ server**, dùng `renderer` client đã gửi từ MVP1 (đọc trong Worker khi có, [MVP1 02](../mvp1/02-client-signals.md)).

Bảng luật xuất phát, **chỉ cặp chắc chắn mâu thuẫn**, chọn lại bằng dữ liệu ở T4.5:

| UA khai | Renderer chứa | Vì sao mâu thuẫn |
|---|---|---|
| Windows | `Apple M`, `Apple GPU`, `Metal` | Windows không chạy GPU Apple trực tiếp; Windows trong Parallels báo `Parallels Display Adapter` |
| macOS | `Direct3D`, `D3D11` | ANGLE trên macOS dùng Metal / OpenGL |
| Android | `Direct3D`, `Metal`, `Apple` | |
| iOS / iPadOS | Mọi giá trị khác `Apple GPU` / `Apple` | Safari trên iOS chỉ báo GPU Apple |
| Desktop (Windows / macOS / Linux) | `Adreno`, `Mali`, `PowerVR` (trừ khi có `ANGLE` + `Direct3D` của chip ARM Windows) | GPU di động trên UA máy bàn |

- Renderer phần mềm (`SwiftShader`, `llvmpipe`, `Software`) và ảo hoá (`VMware`, `VirtualBox`, `Parallels`, `Microsoft Basic Render`) **không** xét: đã có `client.headless-renderer`, và VDI là người thật.
- iPad "chế độ máy tính" khai UA Macintosh và báo `Apple GPU`: nhất quán, không dính.
- Viết thành hàm thuần export, nhận UA đã phân tích và `renderer`.

**T4.5:** chạy bảng trên `features` sẵn có của `express-demo` (nhóm `internal-human` và nhóm đối chứng), in mọi cặp dính để xem tay trước khi giữ dòng luật.

## 2. Canvas có nhiễu (`client.canvas-noise`, cần spike)

> **Hoãn khỏi MVP4** (28/11/2026, [00 §9](00-scope.md#9-quyết-định-đã-chốt-trong-tài-liệu-này)): nhóm môi trường nên không góp vào `bot`; anti-detect cộng nhiễu theo seed cố định thì không bắt được. Thiết kế dưới đây giữ lại cho lần làm sau.

Client vẽ cùng một cảnh nhỏ (chữ + gradient, 64 × 16) lên hai canvas riêng, đọc `getImageData` của cả hai, so từng byte. Khác nhau → `true`. Chỉ gửi bit này, **không** gửi hash canvas. Lỗi / bị chặn → không gửi (fail open). Chạy trong `heavy` cùng các kiểm tra hiện có.

**Spike (T4.6)**, ghi bảng kết quả vào đây:

| Môi trường | Cần biết |
|---|---|
| GoLogin, AdsPower, Camoufox (bật / tắt chống canvas) | Có dính không: đây là lý do làm |
| Brave (khiên chuẩn / mạnh) | Nhiễu theo phiên + site, dự kiến hai lần vẽ giống nhau → không dính |
| Firefox `resistFingerprinting` / `fingerprintingProtection` | Dính hay không |
| Safari riêng tư (chống fingerprint nâng cao), Tor Browser | Dính hay không |
| Extension CanvasBlocker, Canvas Fingerprint Defender | Dự kiến dính (người thật) → lý do để nhóm môi trường |
| Chrome / Edge / Safari thường trên GPU khác nhau | **Không được dính**. Vẽ hai lần trên cùng GPU phải ra cùng byte; dính ở đây thì bỏ tín hiệu |
| Chi phí | Thời gian chạy trên điện thoại tầm thấp; kích thước gzip |

Kết luận spike: anti-detect phổ biến không dính, hoặc trình duyệt thường dính → **bỏ**, ghi lý do. Không ảnh hưởng §1.

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| UA Windows Chrome, renderer `ANGLE (Apple, ANGLE Metal Renderer: Apple M2, ...)` | `client.gpu-mismatch` |
| UA macOS Chrome, renderer `ANGLE (Apple, ANGLE Metal Renderer: Apple M2, ...)` | Không dính |
| UA Windows, renderer `ANGLE (Parallels, Parallels Display Adapter (WDDM) Direct3D11 ...)` | Không dính |
| UA Windows, renderer `Google SwiftShader` | Không dính luật này (chỉ `client.headless-renderer`) |
| UA iPhone Safari, renderer `Apple GPU` | Không dính |
| UA Windows on ARM, renderer `ANGLE (Qualcomm, Adreno ... Direct3D11 ...)` | Không dính |
| `client.gpu-mismatch` cùng `client.platform-mismatch` | Chỉ tính một lần (họ `ua`) |
| Canvas: hai lần vẽ cùng byte | Không gửi cờ / `false` |
| Canvas: `getImageData` ném lỗi | Không gửi; beacon vẫn đi |
