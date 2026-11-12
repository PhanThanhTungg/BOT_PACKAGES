# 03 — Thứ tự header (A4)

## Mục đích

Mỗi trình duyệt gửi header theo một thứ tự đặc trưng, còn thư viện HTTP (`python-requests`, `axios`, `undici`…) gửi theo thứ tự khác. Kẻ giả beacon bằng script sửa UA và thêm đủ header thì dễ, nhưng **sắp đúng thứ tự** của từng phiên bản trình duyệt thì khó hơn. Tín hiệu này bổ sung cho [MVP1 04 §2](../mvp1/04-server-signals.md#2-header-thiếu--mâu-thuẫn-chỉ-loại-browser).

Chỉ có ý nghĩa với beacon do **client giả** gửi. Trình duyệt automation thật gửi header đúng thứ tự của trình duyệt đó.

**Package:** luật nằm trong `bot-server`. `bot-server` kèm sẵn **bộ hồ sơ mặc định** (dựng từ dữ liệu của app Shopify), bên dùng ghi đè bằng option `headerProfiles`. Luật **tắt mặc định** (`headerOrder: false`): thứ tự header phụ thuộc load balancer / CDN của từng bên dùng, nên mỗi bên phải tự chạy spike §1 rồi mới bật.

## 1. Spike: load balancer có giữ thứ tự header không

Đây là điều kiện tiên quyết, **mỗi bên dùng chạy một lần trên hạ tầng của mình** (README có hướng dẫn). Load balancer / CDN đứng trước `bot-server` có thể sắp xếp lại, viết thường hoặc gộp header (đặc biệt khi chuyển HTTP/2 → HTTP/1.1).

1. Gửi request tới `<endpoint>` từ `curl` với thứ tự header tự đặt, và từ Chrome / Firefox / Safari thật.
2. So `req.rawHeaders` nhận được ở Node với thứ tự đã gửi (với trình duyệt, so với bản ghi trong DevTools).
3. **Go** nếu thứ tự các header trong danh sách lọc ([MVP2 06 §3.1](../mvp2/06-labels-and-data.md#31-chữ-ký-thứ-tự-header-chuẩn-bị-a4)) được giữ nguyên. **No-go** → ghi kết quả vào tài liệu này, dừng A4 (hoặc đổi cấu hình load balancer nếu làm được).

## 2. Hồ sơ thứ tự header

### Chữ ký

Đã ghi trong `session.headerSig` / `features.headerSig` từ MVP2 ([06 §3.1](../mvp2/06-labels-and-data.md#31-chữ-ký-thứ-tự-header-chuẩn-bị-a4)). Luật dùng đúng hàm đó: dùng chung một hàm, không viết hai lần.

### Nhóm

`group = <họ trình duyệt>:<bucket phiên bản>:<hệ điều hành>:<kiểu gửi>`

- Bucket phiên bản: `floor(major / 5) * 5` (ví dụ Chrome 125–129 → `125`).
- Kiểu gửi: `beacon` (`sendBeacon`) hoặc `fetch` (dự phòng `keepalive`). Hai cách này có thứ tự header khác nhau. Script ghi kiểu gửi vào payload (`sm`).

### Dựng hồ sơ

`bot-server` kèm script `build-header-profiles` đọc file export `features` (JSONL) và xuất `headerProfiles.json`. Bộ mặc định trong package được dựng lại mỗi bản phát hành từ dữ liệu app Shopify; bên dùng có đủ dữ liệu thì tự dựng và truyền vào `headerProfiles`. (Shopify) App chạy job hằng tuần trong tiến trình `admin`:

1. Lấy `features` 28 ngày gần nhất của session "người chắc chắn": `type = human`, có tương tác trusted, không có tín hiệu nào, hoặc có nhãn `human` mạnh.
2. Gom theo `group`. Nhóm có < 500 session → không dựng hồ sơ.
3. Lấy các chữ ký phổ biến nhất, cộng dồn đến khi phủ **99,5%** session của nhóm, ghi `headerProfiles { group, signatures, n, builtAt }`.
4. `bot-server` nạp `headerProfiles` vào RAM lúc khởi động; (Shopify) app nạp lại mỗi giờ.

## 3. Tín hiệu

| id | Điều kiện | Trọng số |
|---|---|---|
| `header.order-mismatch` | `group` có hồ sơ và chữ ký **không** nằm trong `signatures` | 40 |

- Nhóm không có hồ sơ (trình duyệt mới, hiếm) → không xét (fail open).
- 40 → một mình chỉ ra `suspicious`. Thường đi cùng các tín hiệu header của MVP1 khi là client giả.

## 4. Cầu dao tự ngắt

Trình duyệt phát hành bản mới có thể đổi thứ tự header, nhưng bản mới đó vẫn rơi vào bucket đã có hồ sơ cũ → **gắn nhầm hàng loạt** cho tới lần dựng hồ sơ kế tiếp.

- Đếm theo `group` mỗi giờ (trên Redis nếu có option `redis`, không thì RAM của từng instance): tổng số beacon và số beacon dính `order-mismatch`.
- Tỷ lệ dính > 5% và tổng ≥ 200 → **tắt luật cho nhóm đó** tới lần dựng hồ sơ kế tiếp, ghi log cảnh báo.
- Có thể dựng lại hồ sơ thủ công bằng script `build-header-profiles` của package.

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Spike load balancer | Có kết luận go / no-go trong tài liệu này (app Shopify) và trong README (cách tự chạy) |
| `headerOrder` không bật | Không xét luật |
| Beacon Chrome / Firefox / Safari thật (fixture) | Không tín hiệu |
| `python-requests` với UA Chrome và đủ header nhưng sai thứ tự | `header.order-mismatch` |
| Beacon gửi bằng `fetch` (khi `sendBeacon` không có) | So với hồ sơ của kiểu `fetch`, không dính |
| UA của phiên bản trình duyệt chưa có hồ sơ | Không xét |
| Giả lập trình duyệt bản mới đổi thứ tự: 10% beacon trong nhóm dính | Cầu dao tắt luật cho nhóm, có log |
| Nhóm có < 500 session | Không dựng hồ sơ |
| Job dựng hồ sơ trên fixture | Hồ sơ phủ 99,5% |
