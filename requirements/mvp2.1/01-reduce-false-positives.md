# 01 — Bớt chặn nhầm: IP dùng chung & đo theo nhóm

> Package: `bot-server` (danh sách Private Relay, bộ đếm theo IP, `toFeatures()`), script số liệu mẫu trong `express-demo`.

## Mục đích

Thiết kế MVP1–2 đã đúng hướng: mọi tín hiệu theo IP thuộc nhóm môi trường, nên một mình chúng không bao giờ thành `bot` ([MVP2 08 §2](../mvp2/08-scoring.md#2-quy-tắc-mới)). Số liệu của Cloudflare xác nhận hướng này: IP CGNAT bị rate-limit nhiều gấp ~3 lần IP thường dù tỷ lệ bot gần như bằng nhau (trung vị 4,8% so với 4,7%), và ~4/5 request từ IP proxy dân cư là request sạch.

Còn ba lỗ:

1. **Hành động theo IP vẫn phạt người dùng chung IP.** Tín hiệu là môi trường, nhưng bộ đếm theo IP vẫn đẩy `rate.sessions-per-ip`, cờ `rate.ip-flood`, bỏ beacon ở ingest và tăng độ khó PoW. Ba nhóm IP dùng chung lớn nhất là CGNAT nhà mạng, NAT văn phòng và iCloud Private Relay. Riêng Private Relay thì nhận diện được chính xác vì Apple công bố dải IP (§1).
2. **Tăng độ khó PoW theo IP** ([MVP2 03 §1](../mvp2/03-challenge.md#độ-khó)) đếm cả lời giải của người thật. Một IP CGNAT lớn có > 10 người login trong 10 phút là chuyện bình thường (§2).
3. **Chỉ đo gắn nhầm trên toàn site.** Một luật có tỷ lệ thấp trên toàn site vẫn có thể gắn nhầm nặng một nhóm nhỏ như Brave, in-app Zalo hay iPad dùng chuột. Tỷ lệ gắn nhầm cũng trôi theo thời gian khi trình duyệt ra bản mới (§3).

## 1. iCloud Private Relay

### Nguồn

| Nguồn | Cập nhật | Cách tải |
|---|---|---|
| `https://mask-api.icloud.com/egress-ip-ranges.csv` (Apple, công khai) | Mỗi ngày | Như Tor list ([MVP2 01 §1](../mvp2/01-ip-reputation.md#1-nguồn-dữ-liệu)): `bot-server` tự `fetch`, lưu bản tốt gần nhất vào `cacheDir`, option `lists.privateRelay` (URL hoặc `false`) |

Mỗi dòng có dạng `prefix,country,region,city,` (**kiểm tra định dạng khi code**). Chỉ dùng cột `prefix`. Danh sách có cỡ vài trăm nghìn dải IPv4 + IPv6, nên:

- Lúc nạp: đổi mỗi dải thành khoảng `[start, end]` (BigInt cho IPv6, số cho IPv4), sắp xếp, gộp khoảng chồng nhau. Hai mảng riêng cho IPv4 / IPv6.
- Lúc tra: tìm nhị phân. **Không** dùng `net.BlockList` vì nó quét tuyến tính.
- Nạp lỗi / chưa nạp → coi như không phải relay, không lỗi.

### Tín hiệu và hành vi

| id | Điều kiện | Trọng số |
|---|---|---|
| `ip.private-relay` | IP của beacon / request nằm trong danh sách | 0, môi trường. Chỉ để báo cáo và tách nhóm ở §3 |

IP relay không mang danh tính một người, Apple khuyến nghị xử lý như CGNAT. Với IP có `ip.private-relay`:

| Chỗ | MVP2 | MVP2.1 |
|---|---|---|
| `rate.sessions-per-ip`, `rate.single-page-sessions` | Đếm | **Không đếm** |
| Cờ `rate.ip-flood` | Ghi khi vượt giới hạn ingest | **Không ghi** (vẫn bỏ beacon thừa như cũ, để bảo vệ server) |
| `api.burst-ip`, `auth.multi-key-ip` | Đếm | **Không đếm**. `api.burst-session` / `auth.multi-key-session` vẫn chạy bình thường |
| Tăng độ khó PoW theo IP | Đếm | **Không đếm** |
| `ip.datacenter` | — | Không bao giờ gắn cùng `ip.private-relay` (lối ra của relay nằm trên Akamai / Cloudflare / Fastly, các ASN này đã bị loại khỏi danh sách hosting, nhưng vẫn kiểm để chắc) |
| `ip.asn-hopping`, `client.tz-mismatch` | Xét | **Giữ nguyên.** Apple giữ IP relay ổn định trong một lượt duyệt và giữ vùng / thành phố của người dùng, nên người thật không sinh hai tín hiệu này |

**Vì sao không trừ điểm:** Apple có kiểm tra thiết bị thật + iCloud+ ở phía họ, nhưng bot vẫn có thể chạy trên một máy Mac thật có Private Relay. Không có tín hiệu âm trong bảng điểm, và MVP2.1 không thêm loại này.

**Giới hạn:** bot thuê nhiều Mac thật bật Private Relay sẽ không bị đếm theo IP. Đây là chi phí cao hơn hẳn proxy dân cư, chấp nhận được.

## 2. Tăng độ khó PoW: chỉ đếm lời giải đáng ngờ

[MVP2 03 §1](../mvp2/03-challenge.md#độ-khó): cứ mỗi 10 lời giải đúng từ cùng IP trong 10 phút thì `maxNumber` nhân đôi. Đổi thành chỉ đếm lời giải **không** thuộc session `human` đã trưởng thành, tức là đúng nhóm đang được bài 500.000:

- Có đếm: lời giải không session, lời giải của session `suspicious`, lời giải của session `human` < 10 giây.
- Không đếm: lời giải của session `human` ≥ 10 giây, cùng UA (đúng điều kiện bài `human` hiện có trong `issueChallenge`).

Bot tạo session mới hàng loạt vẫn bị tăng độ khó như cũ. Người thật trên CGNAT, đã duyệt trang ≥ 10 giây rồi mới login, không đẩy độ khó lên cho người khác cùng IP. Sửa chừng một dòng ở `redeemChallenge`: chỉ `solvedPerIp.penalty()` khi session không thuộc nhóm `human` trưởng thành.

## 3. Đo gắn nhầm theo nhóm

[MVP2 06 §4](../mvp2/06-labels-and-data.md#4-số-liệu-nội-bộ) đã đo tần suất tín hiệu trên session `human` có tương tác thật, nhưng gộp chung mọi nhóm. Thêm:

### `toFeatures()` thêm trường

| Trường | Lấy từ | Ghi chú |
|---|---|---|
| `ua.brand` | Brand trong `sec-ch-ua` của beacon `load` đầu tiên (`Brave`, `Microsoft Edge`, `Opera`, `Google Chrome`…) hoặc họ trình duyệt từ UA khi không có Client Hints | Brave tự khai trong `sec-ch-ua`, **không** cần đọc `navigator.brave` ở client |
| `net.privateRelay` | §1 | boolean |
| `client.mtp`, `client.sw`, `client.sh`, `client.dpr` | [02 §1](02-consistency-signals.md) | Số |

### `weekly-stats.js`

- Bảng tần suất tín hiệu hiện có, **lặp lại cho từng nhóm**: `ua.brand`, `ua.os`, in-app / không, `asnKind` (hosting / không), `privateRelay`.
- Chỉ in nhóm có ≥ 200 session `human` có tương tác thật (sau hiệu chỉnh `sampleRate`). Nhóm nhỏ hơn quá nhiễu.
- Cảnh báo khi một tín hiệu > 1% trên `human` có tương tác thật **của một nhóm**, kể cả khi trên toàn site < 1%. Đây là điều kiện chặn bật trọng số ở [00 §3](00-scope.md#3-tín-hiệu-mới).
- Thêm cột so với tuần trước: tín hiệu nào tăng > 2 lần trong một nhóm thì cảnh báo. Bản trình duyệt mới hay đổi hành vi, ví dụ một bản Chrome đổi Client Hints làm `header.ch-mismatch` bật lên.

## 4. Hướng dẫn trong README (không cần code)

Thêm vào phần `middleware()` của README `bot-server`:

- **Automation hợp lệ của chính site** (uptime monitor, test E2E, công cụ marketing): đưa vào `skip` theo điều kiện **hẹp nhất có thể** (route + header bí mật, hoặc route + IP riêng của máy monitor). Không allowlist cả một ASN hay một IP dùng chung (CGNAT, VPN, Private Relay).
- **Ad-blocker chặn `<endpoint>`**: người thật thành `unknown`. Không bao giờ chặn `unknown`, chỉ challenge (nhắc lại [MVP2 §4](../mvp2/00-scope.md#botmiddleware)).
- **Tor / Mullvad Browser**: luôn lệch múi giờ hoặc để UTC, luôn có IP môi trường → tối đa `suspicious` → challenge, không chặn.

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| IP nằm trong một dải Private Relay IPv4 (đầu dải, cuối dải, giữa dải) | `ip.private-relay` |
| IP ngay ngoài biên dải | Không `ip.private-relay` |
| IPv6 nằm trong một dải IPv6 của relay | `ip.private-relay` |
| 60 session mới / 10 phút từ một IP relay | Không `rate.sessions-per-ip` |
| 60 session mới / 10 phút từ một IP thường | `rate.sessions-per-ip` (như MVP2) |
| IP relay vượt giới hạn ingest | Beacon thừa bị bỏ; không ghi cờ `rate.ip-flood` |
| `middleware()`: IP relay gọi một route 700 lần / phút | Không `api.burst-ip` |
| Danh sách relay tải lỗi lúc khởi động | Không lỗi, không `ip.private-relay`, hành vi như MVP2 |
| Tra 1 IP với 300 nghìn dải đã nạp | < 0,05 ms |
| 20 session `human` ≥ 10 giây cùng IP giải PoW trong 10 phút | Bài kế tiếp từ IP đó vẫn 50.000 / 500.000 như ban đầu |
| 20 lời giải không session từ cùng IP trong 10 phút | Bài kế tiếp ×4 (như MVP2) |
| `toFeatures()` của session Brave | `ua.brand = 'Brave'` |
| `weekly-stats.js`: tín hiệu 3% trên nhóm Brave (500 session), 0,2% toàn site | Có cảnh báo cho nhóm Brave |
| Nhóm có 150 session | Không in |
