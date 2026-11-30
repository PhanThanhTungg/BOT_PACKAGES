# 06 — Thu nhãn & dữ liệu đặc trưng (chuẩn bị cho MVP10–11)

## Mục đích

MVP10 (hiệu chỉnh trọng số) và MVP11 (ML) cần **dữ liệu thật đã gắn nhãn**. Dữ liệu này cần thời gian để tích luỹ, nên thu ngay từ giai đoạn 2.0 ([00 §7](00-scope.md#7-kế-hoạch-triển-khai)).

Hai thứ cần có: **nhãn** (session này đúng là bot / người) và **đặc trưng** (các giá trị thô của session, lưu lâu hơn TTL 30 ngày của `sessions`).

**Phân chia:** `bot-server` lo phần gắn với session — ghi chữ ký thứ tự header vào session (§3.1) và hàm thuần `toFeatures(session)` trả về bản ghi đặc trưng (§3). Lưu `labels` / `features`, lấy mẫu, job, số liệu nội bộ là việc của **bên dùng**. Dữ liệu cho MVP3 tích ở `express-demo` và các site pilot; bên dùng ngoài muốn đóng góp dữ liệu thì phải tự gửi về (chưa làm).

## 1. Nguồn nhãn

Collection `labels` (của bên dùng): `{ siteId, sessionId, orderId?, label: "bot" | "human" | "fraud", source, weight, createdAt }`.

| `source` | Nhãn | Độ tin | Cách thu |
|---|---|---|---|
| `synthetic` | bot | Cao | Ma trận bot (MVP1 §9 + MVP2 §8) chạy theo lịch hằng ngày trên `express-demo` và site pilot, **qua nhiều mạng** (vài region cloud, proxy dân cư, mạng di động) và nhiều kích thước cửa sổ / hệ điều hành; runner đọc `sessionId` ngay trong trang (`page.evaluate`) và ghi nhãn theo `sessionId`, không theo IP |
| `internal-human` | human | Cao | Team QA duyệt `express-demo` / site pilot bằng ma trận trình duyệt thật; mỗi máy QA khai báo `visitorId` của mình một lần, nhãn ghi theo `visitorId` (không theo IP văn phòng) |
| `merchant` | bot / human | Trung bình – cao | Chủ site phản hồi trên đơn / form bị gắn cờ (§2) |
| `honeypot` | bot | Cao | Session có `honeypot.link` hoặc `form.honeypot` |
| `cancel-fraud` | fraud | Thấp | Đơn bị huỷ với lý do gian lận (bên dùng có hệ thống đơn hàng). Gian lận không đồng nghĩa với bot nên để nhãn riêng |
| `completed-order` | human | **Yếu** | Đơn sau 30 ngày không bị huỷ / hoàn tiền / tranh chấp. Bot gom hàng vẫn trả tiền thật → `weight = 0.3` và loại các site có dấu hiệu bị gom hàng |

**Lưu ý thiên lệch:** nhãn `honeypot` là sản phẩm của luật hiện tại. Mô hình học từ đó sẽ học lại luật. MVP11 xử lý bằng cách **không** cho tín hiệu dùng làm nhãn vào làm đầu vào ([MVP11 01](../mvp11/01-ml-model.md)).
**Lưu ý rò nhãn qua môi trường chạy:** nếu ma trận bot chạy từ một dải IP cố định và QA ngồi một văn phòng, thì `asn`, `country`, `tzo`, kích thước cửa sổ… gắn chặt với nguồn nhãn. Mô hình sẽ học "ASN máy test = bot, ASN văn phòng = người" thay vì học bot. Vì vậy ma trận phải chạy qua nhiều mạng / cấu hình như bảng trên, và MVP11 không đưa đặc trưng mạng vào mô hình ([MVP11 01 §1](../mvp11/01-ml-model.md#1-dữ-liệu)).

## 2. Phản hồi của chủ site

Package không có UI. Bên dùng có màn hình đơn / form bị gắn cờ thì thêm hai lựa chọn **"Đúng là bot"** / **"Không phải bot"** và ghi `labels` (`merchant`). Có thể đổi lựa chọn; bản ghi cuối cùng là bản có hiệu lực.

- "Không phải bot" **không** sửa `type` của session (giữ lịch sử). Số liệu này là thước đo **tỷ lệ gắn nhầm** chính của sản phẩm.
- Không làm màn hình gắn nhãn session (không có đơn / form): chủ site không đủ ngữ cảnh để đánh giá.

## 3. Nhật ký đặc trưng (`features`)

### Khi nào ghi

Job của bên dùng, chạy mỗi phút: lấy các session có `lastSeen < now − 30 phút` và chưa có `featuresLoggedAt`, gọi `toFeatures(session)`, ghi bản ghi trả về, đặt `featuresLoggedAt`. Cần index `(featuresLoggedAt, lastSeen)`.

### Lấy mẫu

| Session | Tỷ lệ ghi |
|---|---|
| `type ≠ human` | 100% |
| Có đơn hàng hoặc có nhãn | 100% |
| `human` còn lại | 10% (cấu hình được) |

Lưu `sampleRate` trong mỗi bản ghi để khi train có thể hiệu chỉnh lại trọng số.

### Nội dung

| Nhóm | Trường |
|---|---|
| Định danh | `siteId`, `sessionId`, `createdAt`, `scriptVersion`, `featureVersion`, `sampleRate` |
| UA | Họ trình duyệt, phiên bản chính, hệ điều hành, mobile (tách bằng regex của MVP1) |
| Mạng | `asn`, `asnKind` (hosting / không), `country` — **không lưu IP** |
| Client | Các giá trị thô đã thu theo MVP1 02 và `tzo` (số / boolean, không chuỗi tự do) |
| Hành vi | Tổng bộ đếm C5a, số page view, thời gian hiển thị |
| Bên dùng | Bộ đếm riêng bên dùng tự thêm vào bản ghi (ví dụ sự kiện giỏ hàng / thanh toán, có đơn hay không) |
| Header | Bitmap header có / không; **chữ ký thứ tự header** (§3.1) |
| Kết quả | `signals` (map id → count), `score`, `type` |

Không lưu: IP, `visitorId`, `path`, `referrer`.

### 3.1 Chữ ký thứ tự header (chuẩn bị A4)

`bot-server` lấy từ raw headers của beacon `load` đầu tiên (adapter Express truyền `req.rawHeaders`; hàm lõi `collect()` nhận thêm `rawHeaders`) rồi lưu vào `session.headerSig`: tên header viết thường, **chỉ giữ** các header do trình duyệt sinh ra (`host`, `connection`, `content-length`, `sec-ch-ua`, `sec-ch-ua-mobile`, `sec-ch-ua-platform`, `user-agent`, `content-type`, `accept`, `origin`, `sec-fetch-site`, `sec-fetch-mode`, `sec-fetch-dest`, `referer`, `accept-encoding`, `accept-language`, `priority`), giữ nguyên thứ tự, nối bằng `,`. Bỏ mọi header của hạ tầng (`x-forwarded-*`, `via`, `cf-*`, `x-amzn-*`…).
A4 không làm thành luật ([MVP3 03](../mvp3/03-header-order.md)); chữ ký vẫn ghi vì rẻ và có ích khi phân tích / làm đầu vào ML.

### Giữ và xoá

- TTL 13 tháng.
- Yêu cầu xoá dữ liệu (GDPR): bên dùng xoá `features` và `labels` theo site, hoặc theo các session nối với người yêu cầu.

## 4. Số liệu nội bộ

Script của bên dùng chạy các truy vấn aggregate trên DB của mình rồi in bảng. Không làm dashboard nội bộ.

| Số liệu | Dùng để |
|---|---|
| Tỷ lệ "Không phải bot" / đơn bị gắn cờ, chia theo mức rủi ro | Thước đo gắn nhầm chính |
| Tần suất từng tín hiệu trên session `human` có tương tác thật | Phát hiện luật gắn nhầm |
| Tỷ lệ `human` theo họ trình duyệt / hệ điều hành / in-app browser | Phát hiện nhóm người dùng bị đối xử sai |
| Số nhãn theo `source` và theo tuần | Theo dõi điều kiện bắt đầu hiệu chỉnh trọng số ([MVP10 00 §2](../mvp10/00-scope.md#2-điều-kiện-bắt-đầu)) |

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| `toFeatures(session)` | Hàm thuần: cùng session → cùng kết quả |
| Session không hoạt động 30 phút | Có đúng 1 bản ghi `features` |
| Session `human` không có đơn | Khoảng 10% được ghi, `sampleRate = 0.1` |
| Bản ghi `features` | Không có IP, `visitorId`, `path` |
| Ma trận bot chạy theo lịch | `labels` có `synthetic` |
| Chủ site đánh dấu "Không phải bot" | Có `labels` (`human`, `merchant`), `type` của session không đổi |
| Chủ site đổi từ "Không phải bot" sang "Đúng là bot" | Nhãn có hiệu lực là nhãn mới nhất |
| Đơn bị huỷ với lý do gian lận | `labels` có `fraud`, `cancel-fraud` |
| Yêu cầu xoá dữ liệu của một người | `features` và `labels` của các session nối với người đó bị xoá |
| Chữ ký header của beacon Chrome thật đi qua load balancer | Không chứa header của hạ tầng |
