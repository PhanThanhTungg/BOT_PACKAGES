# 01 — Bớt chặn nhầm: IP dùng chung & đo theo nhóm

> Package: `bot-server` (danh sách Private Relay, bộ đếm theo IP, `toFeatures()`), script số liệu mẫu trong `express-demo`.

## Mục đích

Thiết kế MVP1–2 đã đúng hướng: mọi tín hiệu theo IP thuộc nhóm môi trường, nên một mình chúng không bao giờ thành `bot` ([MVP2 08 §2](../mvp2/08-scoring.md#2-quy-tắc-mới)). Số liệu của Cloudflare xác nhận hướng này: IP CGNAT bị rate-limit nhiều gấp ~3 lần IP thường dù tỷ lệ bot gần như bằng nhau (trung vị 4,8% so với 4,7%), và ~4/5 request từ IP proxy dân cư là request sạch.

Còn ba lỗ:

1. **Hành động theo IP vẫn phạt người dùng chung IP.** Tín hiệu là môi trường, nhưng bộ đếm theo IP vẫn đẩy `rate.sessions-per-ip`, cờ `rate.ip-flood`, cờ bẫy `honeypot.ip-ua`, bỏ beacon ở ingest, từ chối `/bd/c` khi vượt `challengeRateLimitPerIp` và tăng độ khó PoW. Ba nhóm IP dùng chung lớn nhất là CGNAT nhà mạng, NAT văn phòng và iCloud Private Relay. Riêng Private Relay thì nhận diện được chính xác vì Apple công bố dải IP (§1).
2. **Tăng độ khó PoW theo IP** ([MVP2 03 §1](../mvp2/03-challenge.md#độ-khó)) đếm cả lời giải của người thật. Một IP CGNAT lớn có > 10 người login trong 10 phút là chuyện bình thường (§2).
3. **Chỉ đo gắn nhầm trên toàn site.** Một luật có tỷ lệ thấp trên toàn site vẫn có thể gắn nhầm nặng một nhóm nhỏ như Brave, in-app Zalo hay iPad dùng chuột. Tỷ lệ gắn nhầm cũng trôi theo thời gian khi trình duyệt ra bản mới (§3).

## 1. iCloud Private Relay

### Nguồn

| Nguồn | Cập nhật | Cách tải |
|---|---|---|
| `https://mask-api.icloud.com/egress-ip-ranges.csv` (Apple, công khai) | Mỗi ngày | Như Tor list ([MVP2 01 §1](../mvp2/01-ip-reputation.md#1-nguồn-dữ-liệu)): `bot-server` tự `fetch`, lưu bản tốt gần nhất vào `cacheDir`, option `lists.privateRelay` (URL hoặc `false`) |

Mỗi dòng có dạng `prefix,country,region,city,` (**kiểm tra định dạng khi code**). Chỉ dùng cột `prefix`. Danh sách có cỡ vài trăm nghìn dải IPv4 + IPv6, nên:

- Lúc nạp: đổi mỗi dải thành khoảng `[start, end]`, sắp xếp, gộp khoảng chồng nhau. Hai mảng riêng cho IPv4 (số 32 bit, `Uint32Array`) / IPv6. Dải IPv6 của relay không hẹp hơn /64 nên chỉ cần 64 bit cao (`BigUint64Array`), không cần BigInt 128 bit cho từng phần tử (**kiểm tra khi code**: dải nào hẹp hơn /64 thì làm tròn ra /64).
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
| Giới hạn ingest (`rateLimitPerIp`, theo IP + site) | Bỏ beacon thừa | **Nới ×10** (vẫn có trần để bảo vệ server). Giữ nguyên trần thì người dùng relay mất beacon và thành `unknown` |
| Cờ `rate.ip-flood` | Ghi khi vượt giới hạn ingest | **Không ghi** |
| `challengeRateLimitPerIp` (`/bd/c`) | 403 khi vượt | **Nới ×10**. Giữ nguyên thì nhiều người login cùng lúc qua một IP relay bị 403 khi giải challenge |
| Cờ bẫy theo IP (`honeypot.ip-ua`) | Ghi cờ IP + UA khi dính bẫy, gắn cho mọi session cùng IP + UA trong 1 ngày | **Không ghi, không gắn**. Một crawler đi qua IP relay dính bẫy sẽ gắn cờ mọi người dùng Safari iPhone (cùng UA) trên IP đó. `honeypot.link` theo session vẫn chạy |
| `api.burst-ip`, `auth.multi-key-ip` | Đếm | **Không đếm**. `api.burst-session` / `auth.multi-key-session` vẫn chạy bình thường |
| Tăng độ khó PoW theo IP | Đếm | **Không đếm** |
| `ip.datacenter` | — | Không bao giờ gắn cùng `ip.private-relay` (lối ra của relay nằm trên Akamai / Cloudflare / Fastly, các ASN này đã bị loại khỏi danh sách hosting, nhưng vẫn kiểm để chắc) |
| `ip.asn-hopping`, `client.tz-mismatch` | Xét | **Giữ nguyên.** Theo Apple, IP relay ổn định trong một lượt duyệt và giữ vùng / thành phố của người dùng (nguồn ○ chưa kiểm chứng). Lối ra relay thuộc 3 nhà cung cấp (3 ASN), nên nếu Apple đổi nhà cung cấp giữa chừng thì người thật đủ điều kiện `ip.asn-hopping`. **Phải theo dõi** hai tín hiệu này trên nhóm `privateRelay` ở §3 trong thời gian log-only; > 1% thì miễn cho IP relay |

**Vì sao không trừ điểm:** Apple có kiểm tra thiết bị thật + iCloud+ ở phía họ, nhưng bot vẫn có thể chạy trên một máy Mac thật có Private Relay. Không có tín hiệu âm trong bảng điểm, và MVP2.1 không thêm loại này.

**Giới hạn:** bot thuê nhiều Mac thật bật Private Relay sẽ không bị đếm theo IP. Đây là chi phí cao hơn hẳn proxy dân cư, chấp nhận được.

## 2. Tăng độ khó PoW: bước riêng cho session trưởng thành

[MVP2 03 §1](../mvp2/03-challenge.md#độ-khó): cứ mỗi 10 lời giải đúng từ cùng IP trong 10 phút thì `maxNumber` nhân đôi. Bộ đếm này đếm cả lời giải của người thật: một IP CGNAT lớn có > 10 người login trong 10 phút là chuyện bình thường.

**Không miễn hẳn** cho session `human` trưởng thành. Điều kiện "trưởng thành" (`typeRank === 0`, cùng UA, ≥ 10 giây) chỉ cần **một beacon `load` sạch rồi chờ 10 giây**: bot làm song song hàng loạt được gần như miễn phí (ca `fake-beacon` trong [bot-matrix.js](../../examples/express-demo/bot-matrix.js) đã làm đúng như vậy). Miễn hẳn thì bot nào chịu chờ 10 giây cũng tắt được cơ chế tăng độ khó theo IP.

Đổi thành hai bộ đếm theo IP, cùng cửa sổ 10 phút:

| Bộ đếm | Đếm lời giải của | Bước |
|---|---|---|
| `solvedPerIp` (như MVP2) | Không session, session `suspicious`, session `human` < 10 giây | ×2 mỗi 10 lời giải |
| `solvedMaturePerIp` (mới) | Session `human` ≥ 10 giây, cùng UA (đúng điều kiện bài `human` trong `issueChallenge`) | ×2 mỗi 50 lời giải |

Độ khó = bài gốc × 2^(⌊a / 10⌋ + ⌊b / 50⌋), trần `CH_MAX` như cũ. IP relay không đếm cả hai (§1).

**Đánh đổi:** người thật trên CGNAT phải tới > 50 lượt login / 10 phút cùng IP mới bị tăng độ khó (thay vì > 10). Bot giả session trưởng thành vẫn bị tăng, nhưng chậm hơn 5 lần so với MVP2. Đây là giới hạn đã biết của PoW theo IP ([MVP2 03](../mvp2/03-challenge.md)): PoW chỉ tăng chi phí, không phải bằng chứng.

## 3. Đo gắn nhầm theo nhóm

[MVP2 06 §4](../mvp2/06-labels-and-data.md#4-số-liệu-nội-bộ) đã đo tần suất tín hiệu trên session `human` có tương tác thật, nhưng gộp chung mọi nhóm. Thêm:

### `toFeatures()` thêm trường

| Trường | Lấy từ | Ghi chú |
|---|---|---|
| `ua.browser = 'brave'` | `client.brave` (dưới đây) | Brave có UA giống hệt Chrome nên regex UA hiện tại xếp nó vào `chrome`. Edge / Opera / Samsung đã tách được từ UA, không cần thêm |
| `privateRelay` | `signals['ip.private-relay']` | boolean, suy ra từ tín hiệu như cách tính `asnKind`, không lưu thêm trường |
| `client.mtp`, `client.sw`, `client.sh`, `client.dpr` | [02 §1](02-consistency-signals.md) | Số |

**`client.brave`:** lúc ghi `client` của beacon `load` đầu, server thêm `brave: true` khi `sec-ch-ua` có brand `"Brave"`. Brave tự khai trong `sec-ch-ua`, **không** cần đọc `navigator.brave` ở client. Ghi vào `session.client` (đã lưu theo beacon đầu) thay vì thêm trường session mới, nên store do bên dùng tự viết không phải đổi. Chỉ là boolean, đúng quy tắc "không chuỗi tự do" của [MVP2 06 §3](../mvp2/06-labels-and-data.md). `sec-ch-ua` chỉ có qua HTTPS: trang HTTP thì Brave vẫn là `chrome`.

Tăng `FEATURE_VERSION` lên 2.

### `weekly-stats.js`

- [weekly-stats.js](../../examples/express-demo/weekly-stats.js) đã có vòng lặp theo nhóm (trình duyệt, hệ điều hành, in-app), nhưng chỉ in tỷ lệ `human`. Đổi vòng lặp đó thành **bảng tần suất tín hiệu trên `human` có tương tác thật, theo từng nhóm**: `ua.browser`, `ua.os`, in-app / không, `asnKind` (hosting / không), `privateRelay`.
- Chỉ in nhóm có ≥ 200 session `human` có tương tác thật (sau hiệu chỉnh `sampleRate`). Nhóm nhỏ hơn quá nhiễu.
- Cảnh báo khi một tín hiệu > 1% **và** ≥ 5 session trên `human` có tương tác thật **của một nhóm**, kể cả khi trên toàn site < 1%. Với nhóm 200 session thì 1% chỉ là 2 session, nên cần thêm ngưỡng số tuyệt đối. Đây là điều kiện chặn bật trọng số ở [00 §3](00-scope.md#3-tín-hiệu-mới).
- Thêm cột so với tuần trước: tín hiệu nào tăng > 2 lần trong một nhóm (và tuần này ≥ 5 session) thì cảnh báo. Bản trình duyệt mới hay đổi hành vi, ví dụ một bản Chrome đổi Client Hints làm `header.ch-mismatch` bật lên.
- Nhóm hỗ trợ tiếp cận (bàn phím, trình đọc màn hình, điều khiển bằng giọng nói) **không tách được** qua UA, nên bảng này không bảo vệ họ. Với họ chỉ có ma trận người thật ([00 §6](00-scope.md#6-kiểm-thử--definition-of-done)).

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
| IP relay gửi 1.000 beacon / phút (vượt `rateLimitPerIp` mặc định 600) | Không bỏ beacon (trần ×10); không ghi cờ `rate.ip-flood` |
| IP relay vượt trần ×10 | Beacon thừa bị bỏ; vẫn không ghi `rate.ip-flood` |
| IP relay gọi `/bd/c` 200 lần / 10 phút | Không 403 (trần ×10) |
| Crawler qua IP relay dính bẫy, rồi một session Safari iPhone khác cùng IP gửi beacon | Session đó không có `honeypot.ip-ua`; session crawler vẫn có `honeypot.link` |
| `middleware()`: IP relay gọi một route 700 lần / phút | Không `api.burst-ip` |
| Danh sách relay tải lỗi lúc khởi động | Không lỗi, không `ip.private-relay`, hành vi như MVP2 |
| Tra 1 IP với 300 nghìn dải đã nạp | < 0,05 ms |
| 20 session `human` ≥ 10 giây cùng IP giải PoW trong 10 phút | Bài kế tiếp từ IP đó vẫn 50.000 / 500.000 như ban đầu |
| 60 session `human` ≥ 10 giây cùng IP giải PoW trong 10 phút | Bài kế tiếp ×2 |
| 20 lời giải không session từ cùng IP trong 10 phút | Bài kế tiếp ×4 (như MVP2) |
| 20 lời giải không session + 50 lời giải session trưởng thành, cùng IP | Bài kế tiếp ×8 |
| `toFeatures()` của session Brave qua HTTPS | `ua.browser = 'brave'` |
| `toFeatures()` của session Chrome | `ua.browser = 'chrome'`, không có `client.brave` |
| `weekly-stats.js`: tín hiệu 3% trên nhóm Brave (500 session), 0,2% toàn site | Có cảnh báo cho nhóm Brave |
| `weekly-stats.js`: tín hiệu 1,5% trên nhóm 200 session (3 session) | Không cảnh báo (< 5 session) |
| Nhóm có 150 session | Không in |
