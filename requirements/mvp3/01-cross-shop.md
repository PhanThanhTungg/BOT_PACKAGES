# 01 — Fingerprint & uy tín xuyên site (C4)

## Mục đích

Lợi thế riêng của bên vận hành **một `bot-server` cho nhiều site**: một thiết bị / IP đã bị bắt là bot ở site A là bằng chứng cho site B. Bot đi càn nhiều site thì càng chạy càng lộ.

**Chỉ có ý nghĩa với bên vận hành nhiều site** — ví dụ một nền tảng / SaaS phục vụ nhiều website (mỗi website một `siteId`, chung Redis). Site đơn lẻ không có dữ liệu xuyên site, nên bỏ qua file này. Logic nằm trong package: fingerprint thu ở `bot-client`, bộ đếm và tín hiệu ở `bot-server`.

**Bật ở cả hai phía** (client không biết cấu hình của server):

- Client: `init({ fingerprint: true })` (mặc định `false`) → thu và gửi `fpc`. Không có option → không chạy script fingerprint.
- Server: option `redis` **và** `crossSite: true`. Thiếu một trong hai → bỏ qua `fpc` nếu có, không đọc / ghi `xs:*`, không sinh `xshop.*`.
- Server bật mà client không gửi `fpc` (chưa bật `fingerprint`, hoặc `fpConsent` chặn): vẫn chạy phần theo IP (`xs:ip`, `xs:ipbs`, `xshop.ip-bot`); bỏ phần theo fp (`xs:fp`, `xs:fpbs`, `xs:hop`, `xshop.fingerprint-bot`, `xshop.shop-hopping`).

`visitorId` nằm trong `localStorage` của **domain từng site**, nên không nối được giữa các site. Để nối, chỉ còn **fingerprint thiết bị** và **IP**.

## 1. Fingerprint

### Script thu (beacon `load`, lúc rảnh, ≤ 50 ms CPU)

Chạy chung lượt `requestIdleCallback` với các kiểm tra nặng hiện có, nên `fpc` **luôn đi trong beacon `load`** (hoặc `load-leave`) của page view đầu tiên trong session. Page view sau không thu lại. Vì vậy fingerprint luôn nằm trong bản `bot-client` chính, kể cả khi phải tách `bot-client-x` ([00 §6](00-scope.md#6-yêu-cầu-phi-chức-năng-bổ-sung)).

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

Chỉ dùng Redis, mọi khoá đều có TTL. "**Bot gốc**": session thành `bot` khi **chỉ tính tín hiệu gốc** (điểm gốc ≥ 70 và phần trực tiếp thoả luật `bot`), định nghĩa đầy đủ ở [06 §2](06-scoring.md#2-tín-hiệu-gốc-và-tín-hiệu-dẫn-xuất).

| Khoá | Kiểu | Ghi khi | TTL |
|---|---|---|---|
| `xs:fp:<fp>:<yyyymmdd>` | Hash `{ n, b }` | `n += 1` ở beacon đầu tiên của session có `fpc`; `b += 1` khi session **lần đầu** thành bot gốc | 48 giờ |
| `xs:fpbs:<fp>` | Set các site | `SADD siteId` khi session thành bot gốc | 24 giờ |
| `xs:ip:<ip>:<yyyymmdd>` | Hash `{ n, b }` | Như `xs:fp` nhưng theo IP, `n` cộng ở beacon `load` / `load-leave` đầu tiên của session (IPv6 gom về /64 như mọi bộ đếm theo IP hiện có) | 48 giờ |
| `xs:ipbs:<ip>` | Set các site | Như `xs:fpbs` | 24 giờ |
| `xs:hop:<fp>:<ipPrefix>` | Set các site | `SADD siteId` ở beacon đầu tiên của session có `fpc` | 1 giờ |

- `ipPrefix`: `/24` với IPv4, `/48` với IPv6.
- "24 giờ gần nhất" của `n` / `b` = cộng bucket hôm nay và hôm qua (xấp xỉ, chấp nhận được).
- **fp hiếm** = `n` của `fp` trong 24 giờ, trên mọi site, ≤ `RARE_FP_N` (điểm xuất phát 200). Ngược lại là **fp phổ biến** (ví dụ iPhone cùng đời: hàng nghìn session mỗi ngày). Cờ này cũng là giá trị lưu vào `features.fpRare` ([00 §5](00-scope.md#5-dữ-liệu-thêm--đổi)). Chọn lại `RARE_FP_N` sau shadow theo phân bố `n` thật.
- Redis lỗi → không có tín hiệu `xshop.*`.

### Thứ tự xử lý

Ở beacon `load` / `load-leave` đầu tiên của session (beacon mang `fpc`), sau khi đã có các tín hiệu khác của beacon và tính được điểm gốc ([06 §2](06-scoring.md#2-tín-hiệu-gốc-và-tín-hiệu-dẫn-xuất)), gửi **một** Redis pipeline theo đúng thứ tự:

1. Ghi `n += 1` (`xs:fp`, `xs:ip`) và `SADD` vào `xs:hop`.
2. Đọc `n` / `b` hôm nay + hôm qua, `xs:fpbs`, `xs:ipbs`, số phần tử của `xs:hop`.
3. Nếu session **đã** là bot gốc ở beacon này: ghi `b += 1`, `SADD` vào `xs:fpbs` / `xs:ipbs`, rồi đặt `session.xsBot = true`.

Hệ quả: khi tính `xshop.*`, `n` **gồm** session hiện tại, còn `b` và các set site **chỉ gồm** session trước (session hiện tại chưa ghi). `xshop.*` chỉ xét ở beacon này, mỗi session một lần; không xét lại ở beacon sau. Bot có session bắt đầu trước khi site khác kịp bắt nó thì không nhận `xshop.*` trong session đó: chấp nhận.

Session thành bot gốc ở beacon **sau** (ví dụ `leave` mang `bx`) và chưa có `xsBot`: một pipeline riêng ghi bước 3 với `session.fp` và IP của session, rồi đặt `xsBot`. Cần lưu `fp` và `xsBot` trong session ([00 §5](00-scope.md#5-dữ-liệu-thêm--đổi)).
- Site có `networkSharing = false` (trường thêm vào kết quả của `resolveSite()`): **không ghi** vào bộ đếm, **không nhận** tín hiệu `xshop.*` (không cho mà cũng không nhận).

## 3. Tín hiệu

| id | Điều kiện (trong 24 giờ, không tính site hiện tại khi đếm site) | Trọng số | Nhóm |
|---|---|---|---|
| `xshop.fingerprint-bot` | `fp` là bot gốc ở ≥ 2 site khác **và** (fp hiếm: `b / n ≥ 0,3`; fp phổ biến: `b / n ≥ 0,8`) | 60 | trực tiếp |
| `xshop.ip-bot` | IP là bot gốc ở ≥ 3 site khác **và** `b / n ≥ 0,8` | 40 | môi trường |
| `xshop.shop-hopping` | `fp` hiếm **và** cặp `fp` + `ipPrefix` xuất hiện ở ≥ 8 site trong 1 giờ | 40 | môi trường |

`shop-hopping` là **môi trường** vì khoá có `ipPrefix`: theo [MVP2 08 §2](../mvp2/08-scoring.md#2-quy-tắc-mới), mọi bộ đếm có IP đều là môi trường. Người thật dùng chung /24 với bot và trùng fp hiếm (đội máy công ty cùng image) vì vậy tối đa `suspicious`.

Các ngưỡng (0,3 / 0,8 / 2 site / 3 site / 8 site) là điểm xuất phát, chọn lại sau shadow như mọi tín hiệu mới.

Giữ nguyên id `xshop.*` để không đổi bảng điểm và dữ liệu đã thu.

**Vì sao cần tỷ lệ `b / n`:** iPhone cùng đời, cùng iOS có fingerprint giống nhau trên hàng triệu máy. Một bot dùng iPhone giả lập không được làm hỏng fingerprint của tất cả iPhone thật. Fingerprint phổ biến có `n` rất lớn và tỷ lệ bot nhỏ nên không bao giờ đạt 0,8. Cùng lý do với IP: CGNAT của nhà mạng di động dùng chung một IP cho hàng nghìn người.

**Vì sao fp hiếm chỉ cần 0,3:** mỗi session stealth cùng fp cộng `n` mà không cộng `b`, nên tỷ lệ bị pha loãng. Với ngưỡng 0,8 cho mọi fp, bot chỉ cần chạy 1 phiên stealth sau 3 phiên bị bắt (3/4 = 0,75) là thoát; tức là tín hiệu không bắt được đúng ca nó nhắm tới. Fp hiếm ít người thật dùng chung, nên hạ ngưỡng ở đó không làm hại số đông. **Giới hạn đã biết:** bot chạy nhiều hơn ~2 phiên stealth cho mỗi phiên bị bắt (tỷ lệ < 0,3) vẫn thoát.

**Giới hạn đã biết — bot đổi fingerprint:** trình duyệt anti-detect random canvas / audio / WebGL theo từng profile hoặc session → mỗi session một fp hiếm mới, `n = 1`, không bao giờ đạt `xshop.fingerprint-bot` / `shop-hopping`. Chỉ còn `xshop.ip-bot`. Không cố bắt bằng C4.

**Người thật trùng fp hiếm với bot:** đội máy công ty cùng image + cùng GPU có thể chung một fp với `n` < `RARE_FP_N`. Một máy trong đó chạy bot → các máy còn lại có thể nhận `xshop.fingerprint-bot` (60, một họ trực tiếp → tối đa `suspicious`, trừ khi có thêm tín hiệu trực tiếp khác họ). Đo trong shadow: tỷ lệ `xshop.fingerprint-bot` trên `internal-human`; > 0,5% thì nâng ngưỡng fp hiếm trước khi bật.

**Vì sao `shop-hopping` chỉ xét fp hiếm:** CGNAT nhà mạng cho hàng nghìn người chung một /24, và iPhone cùng đời chung một fp. Trên nền tảng có hàng trăm site, cặp fp phổ biến + /24 của nhà mạng dễ dàng xuất hiện ở ≥ 8 site trong 1 giờ dù mỗi người chỉ vào một site.

**Chống đầu độc:** muốn làm hại fingerprint của nạn nhân, kẻ xấu phải biết đúng fingerprint đó và tạo đủ phiên bot gốc để chiếm ≥ 80% (fp phổ biến) hoặc ≥ 30% (fp hiếm) traffic của nó. Fingerprint phổ biến thì không làm nổi; fingerprint hiếm thì phải chạy được script trên chính máy nạn nhân mới biết, và chỉ hại được ít người. Tín hiệu dẫn xuất không góp vào bộ đếm nên không tự khuếch đại được.

## 4. Pháp lý & quyền riêng tư

- **Phải có pháp lý duyệt trước khi bật** (điều kiện ở [00 §2](00-scope.md#2-điều-kiện-bắt-đầu)): xử lý dữ liệu xuyên site có thể khiến bên vận hành thành **bên kiểm soát dữ liệu** chứ không chỉ là bên xử lý. Cần cập nhật DPA và privacy policy. Với ePrivacy, cần xác định fingerprint có được miễn consent theo mục đích bảo mật / chống gian lận hay không.
- Chế độ consent của MVP1 ([01 §5](../mvp1/01-storefront-script.md#5-consent-quyền-riêng-tư)): option client `init({ fpConsent: true })` (mặc định `false`) nghĩa là fingerprint cần consent → khi `consent()` trả `false` thì không thu `fpc`. Giá trị bên vận hành đặt theo kết luận của pháp lý.
- Không lưu thành phần thô. `sessions.fp` (hash) hết hạn sau 30 ngày như session. `features` **không** lưu `fp`, chỉ lưu cờ `fpRare` (§2).
- Bên vận hành cho từng site bật / tắt `networkSharing`, có giải thích. Giá trị mặc định do pháp lý quyết định.

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Cùng một bot Playwright (có `client.webdriver`, fp hiếm) đi qua 3 site test | Ở site thứ 3, lúc đọc: `n = 3` (gồm session này), `b = 2` (chưa gồm session này), bot gốc ở 2 site khác → `xshop.fingerprint-bot`; sau pipeline `b = 3` |
| Sau đó bot stealth (không tín hiệu gốc) cùng fp vào site thứ 4 | `n = 4`, `b = 3`, tỷ lệ 0,75 ≥ 0,3 → `xshop.fingerprint-bot` → điểm tăng |
| Session thành bot gốc ở beacon `leave` (nhờ `bx`) | Ghi `b` / `fpbs` / `ipbs` đúng một lần, `xsBot = true`; beacon sau không ghi lại |
| Client không bật `fingerprint`, server bật `crossSite` | Không có `fp`; vẫn có bộ đếm `xs:ip` và có thể có `xshop.ip-bot` |
| Server không bật `crossSite`, client gửi `fpc` | Bỏ `fpc`, không đọc / ghi `xs:*` |
| Fp hiếm: 3 phiên bị bắt + 10 phiên stealth | Tỷ lệ 3/13 < 0,3 → không tín hiệu (giới hạn đã biết) |
| 10.000 session iPhone thật cùng fp, 50 session bot giả lập cùng fp | Fp phổ biến, tỷ lệ < 0,8 → không ai nhận `xshop.fingerprint-bot` |
| IP CGNAT có 1 bot và nhiều người thật | Không `xshop.ip-bot` |
| Bot (fp hiếm) mở 10 site trong 1 giờ từ cùng `/24` | `xshop.shop-hopping` |
| 20 người dùng iPhone cùng đời (fp phổ biến) sau cùng một /24 CGNAT, mỗi người vào 1 site khác nhau trong 1 giờ | Không `xshop.shop-hopping` |
| IPv6: bot đổi địa chỉ trong cùng /64 | Cùng một bộ đếm `xs:ip` |
| Brave: fp khác nhau ở mỗi site | Không tín hiệu, không lỗi |
| Session chỉ có `xshop.*` (không tín hiệu gốc) đạt ≥ 70 | **Không** ghi `b` / `fpbs` |
| Site có `networkSharing = false` | Không ghi `xs:*`, không nhận `xshop.*` |
| Redis lỗi | Không có `xshop.*`, vẫn `204` |
| Không bật `fingerprint` ở client (site đơn lẻ) | Không chạy script fingerprint, không có `fpc` |
| `fpConsent: true` và `consent()` trả `false` | Không thu `fpc` |
| Thu fingerprint trên máy Android tầm trung | ≤ 50 ms CPU |
