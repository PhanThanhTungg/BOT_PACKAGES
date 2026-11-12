# 01 — Fingerprint & uy tín xuyên site (C4)

## Mục đích

Lợi thế riêng của bên vận hành **một `bot-server` cho nhiều site**: một thiết bị / IP đã bị bắt là bot ở site A là bằng chứng cho site B. Bot đi càn nhiều site thì càng chạy càng lộ.

**Chỉ có ý nghĩa với bên vận hành nhiều site** — thực tế là app Shopify (mỗi shop một `siteId`, chung Redis). Site tự host đơn lẻ không có dữ liệu xuyên site, nên bỏ qua file này. Logic vẫn nằm trong package (không có gì riêng của Shopify): fingerprint thu ở `bot-client`, bộ đếm và tín hiệu ở `bot-server`, bật khi có option `redis` và `crossSite: true`.

`visitorId` nằm trong `localStorage` của **domain từng site**, nên không nối được giữa các site. Để nối, chỉ còn **fingerprint thiết bị** và **IP**.

## 1. Fingerprint

### Script thu (beacon `load`, lúc rảnh, ≤ 50 ms CPU)

| Thành phần | Cách thu |
|---|---|
| Canvas | Vẽ chữ + emoji + gradient lên canvas 2D 240×60 không gắn vào DOM, lấy `toDataURL()` |
| WebGL | `UNMASKED_VENDOR/RENDERER`, `MAX_TEXTURE_SIZE`, `MAX_VIEWPORT_DIMS`, danh sách extension đã sắp xếp |
| Audio | `OfflineAudioContext`: oscillator → compressor, cộng tổng mẫu. Bỏ qua nếu API không có |
| Màn hình | `screen.width/height`, `colorDepth`, `devicePixelRatio` |
| Phần cứng | `hardwareConcurrency`, `deviceMemory` |
| Môi trường | `tz`, `navigator.languages`, `navigator.platform` (đã thu từ MVP1–2) |

- Script **không gửi giá trị thô**: mỗi thành phần băm bằng hàm băm 53-bit nhanh (cyrb53), gửi mảng `fpc` gồm các hash.
- Server: `fp = sha256(pepper + fpc.join("|"))`, lấy 16 byte đầu dạng hex. `pepper` là secret toàn hệ thống, đổi mỗi năm (đổi thì mất liên tục 48 giờ, chấp nhận được).
- `pepper` do bên vận hành truyền vào option `fpPepper`; package không giữ secret.
- Không dùng `@fingerprintjs/fingerprintjs`: quá ngân sách kích thước, và license từng đổi giữa các bản lớn. Tự viết các thành phần trên (~1,5 KB gzip), dùng mã nguồn của thư viện đó làm tham chiếu.

### Không ổn định là bình thường

Safari (Advanced Fingerprinting Protection), Brave (farbling theo từng site), Firefox `resistFingerprinting` cố ý làm nhiễu canvas / audio. Hệ quả: fingerprint của các trình duyệt này **khác nhau giữa các site** hoặc giữa các lần tải. Thiết kế chịu được điều này vì fingerprint **chỉ được dùng để cộng điểm khi có bằng chứng bot**. Fingerprint lạ hoặc thay đổi không bao giờ là tín hiệu.

## 2. Bộ đếm xuyên site

Chỉ dùng Redis, mọi khoá đều có TTL. Định nghĩa "**bot gốc**": session có điểm ≥ 70 tính **chỉ từ tín hiệu gốc** ([06 §2](06-scoring.md#2-tín-hiệu-gốc-và-tín-hiệu-dẫn-xuất)).

| Khoá | Kiểu | Ghi khi | TTL |
|---|---|---|---|
| `xs:fp:<fp>:<yyyymmdd>` | Hash `{ n, b }` | `n += 1` ở beacon `load` đầu tiên của session; `b += 1` khi session **lần đầu** thành bot gốc | 48 giờ |
| `xs:fpbs:<fp>` | Set các site | `SADD siteId` khi session thành bot gốc | 24 giờ |
| `xs:ip:<ip>:<yyyymmdd>` | Hash `{ n, b }` | Như `xs:fp` nhưng theo IP | 48 giờ |
| `xs:ipbs:<ip>` | Set các site | Như `xs:fpbs` | 24 giờ |
| `xs:hop:<fp>:<ipPrefix>` | Set các site | `SADD siteId` ở beacon `load` đầu tiên của session | 1 giờ |

- `ipPrefix`: `/24` với IPv4, `/48` với IPv6.
- "24 giờ gần nhất" của `n` / `b` = cộng bucket hôm nay và hôm qua (xấp xỉ, chấp nhận được).
- Đọc / ghi tất cả khoá của một beacon trong **một** Redis pipeline. Redis lỗi → không có tín hiệu `xshop.*`.
- Site có `networkSharing = false` (trường thêm vào kết quả của `resolveSite()`): **không ghi** vào bộ đếm, **không nhận** tín hiệu `xshop.*` (không cho mà cũng không nhận). (Shopify) Giá trị lấy từ `shops.settings.networkSharing`.

## 3. Tín hiệu

| id | Điều kiện (trong 24 giờ, không tính site hiện tại khi đếm site) | Trọng số |
|---|---|---|
| `xshop.fingerprint-bot` | `fp` là bot gốc ở ≥ 2 site khác **và** `b / n ≥ 0,8` **và** `n ≥ 5` | 60 |
| `xshop.ip-bot` | IP là bot gốc ở ≥ 3 site khác **và** `b / n ≥ 0,8` | 40 |
| `xshop.shop-hopping` | Cặp `fp` + `ipPrefix` xuất hiện ở ≥ 8 site trong 1 giờ | 40 |

Giữ nguyên id `xshop.*` để không đổi bảng điểm và dữ liệu đã thu.

**Vì sao cần tỷ lệ `b / n`:** iPhone cùng đời, cùng iOS có fingerprint giống nhau trên hàng triệu máy. Một bot dùng iPhone giả lập không được làm hỏng fingerprint của tất cả iPhone thật. Fingerprint phổ biến có `n` rất lớn và tỷ lệ bot nhỏ nên không bao giờ đạt 0,8. Cùng lý do với IP: CGNAT của nhà mạng di động dùng chung một IP cho hàng nghìn người.

**Chống đầu độc:** muốn làm hại fingerprint của nạn nhân, kẻ xấu phải biết đúng fingerprint đó và tạo đủ phiên bot gốc để chiếm ≥ 80% traffic của nó. Fingerprint phổ biến thì không làm nổi, fingerprint hiếm thì khó biết. Tín hiệu dẫn xuất không góp vào bộ đếm nên không tự khuếch đại được.

## 4. Pháp lý & quyền riêng tư

- **Phải có pháp lý duyệt trước khi bật** (điều kiện ở [00 §2](00-scope.md#2-điều-kiện-bắt-đầu)): xử lý dữ liệu xuyên site có thể khiến bên vận hành (app Shopify) thành **bên kiểm soát dữ liệu** chứ không chỉ là bên xử lý. Cần cập nhật DPA và privacy policy. Với ePrivacy, cần xác định fingerprint có được miễn consent theo mục đích bảo mật / chống gian lận hay không.
- Chế độ consent của MVP1 ([01 §5](../mvp1/01-storefront-script.md#5-consent-quyền-riêng-tư)): khi `consent()` trả `false` và pháp lý yêu cầu consent cho fingerprint → không thu `fpc`.
- Không lưu thành phần thô. `sessions.fp` (hash) hết hạn sau 30 ngày như session. `features` **không** lưu `fp`, chỉ lưu cờ hiếm / phổ biến.
- (Shopify) Cài đặt `networkSharing` trong trang Cài đặt, có giải thích. Giá trị mặc định do pháp lý quyết định.

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Cùng một bot Playwright (có `client.webdriver`) đi qua 3 site test | Ở site thứ 3: `xshop.fingerprint-bot` |
| Bot stealth (không tín hiệu gốc) đi cùng IP / fp với bot ở trên | Nhận `xshop.*` → điểm tăng |
| 10.000 session iPhone thật cùng fp, 50 session bot giả lập cùng fp | Không ai nhận `xshop.fingerprint-bot` (tỷ lệ < 0,8) |
| IP CGNAT có 1 bot và nhiều người thật | Không `xshop.ip-bot` |
| Bot mở 10 site trong 1 giờ từ cùng `/24` | `xshop.shop-hopping` |
| Brave: fp khác nhau ở mỗi site | Không tín hiệu, không lỗi |
| Session chỉ có `xshop.*` + `ml.*` (không tín hiệu gốc) đạt ≥ 70 | **Không** ghi `b` / `fpbs` |
| Site có `networkSharing = false` | Không ghi `xs:*`, không nhận `xshop.*` |
| Redis lỗi | Không có `xshop.*`, vẫn `204` |
| Không bật `crossSite` (site tự host) | Không thu `fpc`, không có `xshop.*` |
| Thu fingerprint trên máy Android tầm trung | ≤ 50 ms CPU |
