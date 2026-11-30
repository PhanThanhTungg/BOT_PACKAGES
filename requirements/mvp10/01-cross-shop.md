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

Chạy chung lượt `requestIdleCallback` với các kiểm tra nặng hiện có, **một lần mỗi session**: `fpc` cache trong `sessionStorage` cạnh `sessionId` ([MVP1 01](../mvp1/01-storefront-script.md)). Mọi beacon `load` / `load-leave` sau đó gửi kèm `fpc` đã cache; page view sau (tải lại trang, bfcache, đổi route SPA) không tính lại. Lý do: cùng một session luôn mang một `fpc`, kể cả Safari / Brave (xem mục dưới) và các beacon chạy song song, và chỉ tốn CPU một lần. Beacon đầu tiên có thể chưa có `fpc` khi phải gửi `load-leave` trước lúc lượt rảnh chạy xong. Vì `fpc` đi trong beacon `load`, fingerprint nằm trong bản `bot-client` chính ([00 §6](00-scope.md#6-yêu-cầu-phi-chức-năng-bổ-sung)).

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

Chỉ dùng Redis, mọi khoá đều có TTL. "**Bot gốc**": session thành `bot` khi **chỉ tính tín hiệu gốc** (điểm gốc ≥ 70 và phần trực tiếp thoả luật `bot`), định nghĩa đầy đủ ở [04 §2](04-scoring.md#2-tín-hiệu-gốc-và-tín-hiệu-dẫn-xuất).

| Khoá | Kiểu | Ghi khi | TTL |
|---|---|---|---|
| `xs:fp:<fp>:<yyyymmdd>` | Hash `{ n, b }` | `n += 1` ở lượt đếm fp; `b += 1` ở bước ghi bot | 48 giờ |
| `xs:fpbs:<fp>` | Set các site | `SADD siteId` ở bước ghi bot | 24 giờ |
| `xs:ip:<xsIp>:<yyyymmdd>` | Hash `{ n, b }` | Như `xs:fp` nhưng theo `xsIp`, `n` cộng ở lượt đếm IP | 48 giờ |
| `xs:ipbs:<xsIp>` | Set các site | Như `xs:fpbs` | 24 giờ |
| `xs:hop:<fp>:<ipPrefix>` | Set các site | `SADD siteId` ở lượt đếm fp, chỉ khi session có `xsIp` | 1 giờ |
| `xs:once:<siteId>:<sessionId>` | Hash | `HSETNX` một trường cho mỗi việc chỉ được làm một lần: `nip`, `nfp` (lượt đếm), `bip`, `bfp` (ghi bot) | 1 giờ |

- **`xsIp`** = bucket IP của beacon `load` / `load-leave` đầu tiên của session (IPv4 nguyên, IPv6 gom về /64 như mọi bộ đếm theo IP hiện có), lưu vào session để bước ghi bot dùng lại (`addSignals()` không có IP). **Để trống** khi IP đó có `ip.private-relay` (như mọi bộ đếm theo IP ở [MVP2.1 01 §1](../mvp2.1/01-reduce-false-positives.md#1-icloud-private-relay): một IP relay là hàng nghìn người dùng Apple), hoặc khi server đang tắt tín hiệu theo IP vì > 50% beacon có IP private (`trust proxy` sai, [MVP1 03](../mvp1/03-ingest-api.md)). `xsIp` trống thì bỏ cả phần IP: không `xs:ip`, `xs:ipbs`, `xs:hop`, không `xshop.ip-bot`, `xshop.shop-hopping`. Phần fp vẫn chạy. Beacon sau có IP khác (người dùng tắt relay) **không** đặt lại `xsIp`: `xsCnt` đã đánh dấu lượt IP (§ Thứ tự xử lý).
- `ipPrefix`: tính từ `xsIp`, `/24` với IPv4, `/48` với IPv6.
- **`fp` của session:** chỉ băm `fpc` khi `session.fp` còn trống; `fpc` của các beacon sau bị bỏ qua. Client gửi cùng một `fpc` đã cache cho cả session (§1), nên fp được đếm và fp được lưu luôn là một. Giữ fp đầu tiên để phòng client sửa `fpc` giữa chừng.
- "24 giờ gần nhất" của `n` / `b` = cộng bucket hôm nay và hôm qua (xấp xỉ, chấp nhận được).
- **fp hiếm** = `n` của `fp` trong 24 giờ, trên mọi site, ≤ `RARE_FP_N` (điểm xuất phát 200). Ngược lại là **fp phổ biến** (ví dụ iPhone cùng đời: hàng nghìn session mỗi ngày). Cờ này cũng là giá trị lưu vào `features.fpRare` ([00 §5](00-scope.md#5-dữ-liệu-thêm--đổi)). Chọn lại `RARE_FP_N` sau shadow theo phân bố `n` thật (xem giới hạn "bot chạy khối lượng lớn" ở §3).
- Redis lỗi → không có tín hiệu `xshop.*`; lượt đếm và bước ghi bot chưa xong thì thử lại ở beacon / lần chấm lại sau (`xsCnt` / `xsBot` chưa được đặt).
- **Redis không chạy cluster mode.** Mỗi Lua script đụng nhiều khoá khác slot (`xs:once`, `xs:fp`, `xs:hop`, `xs:fpbs`…), Redis Cluster / ElastiCache cluster mode trả lỗi `CROSSSLOT`. Hash tag không gom được vì khoá theo fp, IP và session khác nhau. `crossSite` cần Redis một node hoặc primary / replica. Khởi tạo với `crossSite: true` mà `redis` là client cluster thì báo `onError` và tắt `crossSite` (phần còn lại vẫn chạy).

### Thứ tự xử lý

Mỗi session có tối đa hai **lượt đếm**, đánh dấu trong `session.xsCnt` (mảng, ví dụ `['ip', 'fp']`). Server không dựa vào "beacon thứ mấy", chỉ dựa vào `xsCnt`:

- **Lượt IP:** chạy ở beacon `load` / `load-leave` khi `xsCnt` chưa có `'ip'`. `xsIp` còn trống thì đặt từ IP của beacon này. IP là relay (hoặc server đang tắt tín hiệu theo IP) thì thêm `'ip'` vào `xsCnt` ngay, không đếm: phần IP bị bỏ cho cả session.
- **Lượt fp:** chạy ở beacon đầu tiên có `fpc` khi `xsCnt` chưa có `'fp'`; đặt `session.fp` nếu còn trống.

Thường hai lượt rơi vào cùng một beacon, khi đó gộp làm một lượt. Hai lượt tách ra khi beacon đầu là `load-leave` gửi trước lúc phần kiểm tra nặng chạy xong (chưa có `fpc`).

Ở mỗi lượt, sau khi đã có các tín hiệu khác của beacon, **một** Lua script (một round-trip) làm theo đúng thứ tự:

1. `HSETNX xs:once:<siteId>:<sessionId>` trường `nip` / `nfp`. Trường đã có (một beacon khác của cùng session chạy song song đã đếm) → dừng: lượt này không đếm, không sinh `xshop.*`.
2. Ghi `n += 1` (`xs:ip` ở lượt IP; `xs:fp` và `SADD` vào `xs:hop` ở lượt fp).
3. Đọc `n` / `b` hôm nay + hôm qua; với mỗi set của phần đang đếm (`xs:ipbs`; `xs:fpbs`, `xs:hop`) đọc `SCARD` và `SISMEMBER siteId`. **Số site khác** = `SCARD − (SISMEMBER ? 1 : 0)`. Set có thể đã chứa site hiện tại từ session trước ở chính site này, và `xs:hop` luôn chứa nó vì vừa `SADD` ở bước 2.

Script trả về (kể cả khi dừng ở bước 1) thì thêm phần đó vào `session.xsCnt`. Redis lỗi thì không thêm, beacon `load` sau chạy lại lượt đó với `xsIp` đã lưu. Khoá `xs:once` chống đếm hai lần khi các beacon chạy song song (TTL 1 giờ); `xsCnt` chống đếm lại sau đó, kể cả tab mở quá 1 giờ.

Từ kết quả đọc, server sinh `xshop.*` của phần đó (IP: `xshop.ip-bot`; fp: `xshop.fingerprint-bot`, `xshop.shop-hopping`), chấm lại session, rồi mới xét bước ghi bot. Script không ghi `b`: `xshop.shop-hopping` là tín hiệu gốc, có thể đẩy session thành bot gốc mà chỉ biết được sau khi đọc.

**Ghi bot.** Xét ở **mọi** lần chấm lại ([04 §2](04-scoring.md#2-tín-hiệu-gốc-và-tín-hiệu-dẫn-xuất)): beacon (kể cả ngay sau lượt đếm ở trên), beacon sau (ví dụ `leave` mang `bx`), `addSignals()`, tín hiệu middleware ghi vào session (`auth.multi-key-session`). Session là bot gốc và còn phần có dữ liệu mà `session.xsBot` chưa ghi (`xsIp` → phần IP, `fp` → phần fp) thì chạy một Lua script, với từng phần đó:

- `HSETNX` trường `bip` / `bfp`; trường đã có thì bỏ qua phần đó.
- `b += 1` ở bucket hôm nay, `SADD siteId` vào `xs:ipbs` / `xs:fpbs`.

Rồi thêm phần vừa ghi vào `session.xsBot` (mảng, ví dụ `['ip', 'fp']`). `xsBot` chỉ để khỏi gọi Redis lại. Việc chống ghi hai lần nằm ở `xs:once`, vì `processBeacon` không khoá theo session nên các beacon của một session có thể chạy song song. TTL 1 giờ đủ phủ khoảng chạy song song; sau đó `xsBot` trong session chặn ghi lại. Session đã ghi phần IP rồi mới có `fp` (lượt fp đến sau) thì lần chấm lại ở lượt fp ghi nốt phần fp.

Hệ quả: khi tính `xshop.*`, `n` **gồm** session hiện tại, còn `b` và các set site **chỉ gồm** session trước (session hiện tại chưa ghi). `xshop.*` của mỗi phần chỉ xét ở lượt đếm của phần đó, mỗi session một lần; không xét lại ở beacon sau. Bot có session bắt đầu trước khi site khác kịp bắt nó thì không nhận `xshop.*` trong session đó: chấp nhận.

- Session thiếu `fp` / `xsIp` (phần đó để trống, hoặc store không lưu trường đó) thì bỏ phần tương ứng. Bên dùng phải lưu nguyên object session ([../packages.md](../packages.md)); cần lưu `fp`, `xsIp`, `xsCnt`, `xsBot` ([00 §5](00-scope.md#5-dữ-liệu-thêm--đổi)).
- Site có `networkSharing = false` (trường thêm vào kết quả của `resolveSite()`): **không ghi** vào bộ đếm, **không nhận** tín hiệu `xshop.*` (không cho mà cũng không nhận).

## 3. Tín hiệu

| id | Điều kiện (trong 24 giờ, không tính site hiện tại khi đếm site) | Trọng số | Nhóm |
|---|---|---|---|
| `xshop.fingerprint-bot` | `fp` là bot gốc ở ≥ 2 site khác **và** (fp hiếm: `b / n ≥ 0,3`; fp phổ biến: `b / n ≥ 0,8`) | 60 | trực tiếp |
| `xshop.ip-bot` | IP là bot gốc ở ≥ 3 site khác **và** `b / n ≥ 0,8` | 40 | môi trường |
| `xshop.shop-hopping` | `fp` hiếm **và** cặp `fp` + `ipPrefix` xuất hiện ở ≥ 8 site khác trong 1 giờ | 40 | môi trường |

`shop-hopping` là **môi trường** vì khoá có `ipPrefix`: theo [MVP2 08 §2](../mvp2/08-scoring.md#2-quy-tắc-mới), mọi bộ đếm có IP đều là môi trường. Người thật dùng chung /24 với bot và trùng fp hiếm (đội máy công ty cùng image) vì vậy tối đa `suspicious`.

Các ngưỡng (0,3 / 0,8 / 2 site / 3 site / 8 site) là điểm xuất phát, chọn lại sau shadow như mọi tín hiệu mới.

Giữ nguyên id `xshop.*` để không đổi bảng điểm và dữ liệu đã thu.

**Vì sao cần tỷ lệ `b / n`:** iPhone cùng đời, cùng iOS có fingerprint giống nhau trên hàng triệu máy. Một bot dùng iPhone giả lập không được làm hỏng fingerprint của tất cả iPhone thật. Fingerprint phổ biến có `n` rất lớn và tỷ lệ bot nhỏ nên không bao giờ đạt 0,8. Cùng lý do với IP: CGNAT của nhà mạng di động dùng chung một IP cho hàng nghìn người.

**Vì sao fp hiếm chỉ cần 0,3:** mỗi session stealth cùng fp cộng `n` mà không cộng `b`, nên tỷ lệ bị pha loãng. Với ngưỡng 0,8 cho mọi fp, bot chỉ cần chạy 1 phiên stealth sau 3 phiên bị bắt (3/4 = 0,75) là thoát; tức là tín hiệu không bắt được đúng ca nó nhắm tới. Fp hiếm ít người thật dùng chung, nên hạ ngưỡng ở đó không làm hại số đông. **Giới hạn đã biết:** bot chạy nhiều hơn ~2,3 phiên stealth cho mỗi phiên bị bắt (tỷ lệ < 0,3) vẫn thoát.

**Giới hạn đã biết — bot chạy khối lượng lớn trên một fp:** `n` đếm cả phiên của bot. Bot chạy > `RARE_FP_N` phiên trong 24 giờ trên cùng một fp đẩy fp đó thành "phổ biến": cần `b / n ≥ 0,8` và mất luôn `shop-hopping`. Không hạ ngưỡng fp phổ biến được (iPhone cùng đời). Trong shadow, ghi theo ngày phân bố `n` và `b / n` của các fp có `b > 0`. Nhiều fp vượt `RARE_FP_N` với `b / n` trong khoảng 0,3–0,8 thì xem lại cách đo độ hiếm trước khi chọn lại `RARE_FP_N`.

**Giới hạn đã biết — bot đổi fingerprint:** trình duyệt anti-detect random canvas / audio / WebGL theo từng profile hoặc session → mỗi session một fp hiếm mới, `n = 1`, không bao giờ đạt `xshop.fingerprint-bot` / `shop-hopping`. Chỉ còn `xshop.ip-bot`. Không cố bắt bằng C4.

**Người thật trùng fp hiếm với bot:** đội máy công ty cùng image + cùng GPU có thể chung một fp với `n` < `RARE_FP_N`. Một máy trong đó chạy bot → các máy còn lại có thể nhận `xshop.fingerprint-bot` (60, một họ trực tiếp → tối đa `suspicious`, trừ khi có thêm tín hiệu trực tiếp khác họ). Trước khi bật phải qua cổng bật ([MVP3 06 §1](../mvp3/06-scoring.md#cổng-bật-trọng-số)). Không qua thì nâng ngưỡng fp hiếm trước.

**Vì sao `shop-hopping` chỉ xét fp hiếm:** CGNAT nhà mạng cho hàng nghìn người chung một /24, và iPhone cùng đời chung một fp. Trên nền tảng có hàng trăm site, cặp fp phổ biến + /24 của nhà mạng dễ dàng xuất hiện ở ≥ 8 site trong 1 giờ dù mỗi người chỉ vào một site.

**Chống đầu độc:** muốn làm hại fingerprint của nạn nhân, kẻ xấu phải biết đúng fingerprint đó và tạo đủ phiên bot gốc để chiếm ≥ 80% (fp phổ biến) hoặc ≥ 30% (fp hiếm) traffic của nó. Fingerprint phổ biến thì không làm nổi; fingerprint hiếm thì phải chạy được script trên chính máy nạn nhân mới biết, và chỉ hại được ít người. Tín hiệu dẫn xuất không góp vào bộ đếm nên không tự khuếch đại được.

## 4. Pháp lý & quyền riêng tư

- **Phải có pháp lý duyệt trước khi chạy `crossSite: true` trên traffic thật, kể cả shadow (trọng số 0)**: shadow vẫn thu fingerprint và ghi bộ đếm xuyên site, tức là đã xử lý dữ liệu (điều kiện ở [00 §2](00-scope.md#2-điều-kiện-bắt-đầu)). Vì vậy chọn lại `RARE_FP_N` và cổng bật của `xshop.*` cũng chỉ làm được sau khi pháp lý duyệt. Lý do pháp lý: xử lý dữ liệu xuyên site có thể khiến bên vận hành thành **bên kiểm soát dữ liệu** chứ không chỉ là bên xử lý. Cần cập nhật DPA và privacy policy. Với ePrivacy, cần xác định fingerprint có được miễn consent theo mục đích bảo mật / chống gian lận hay không.
- Chế độ consent của MVP1 ([01 §5](../mvp1/01-storefront-script.md#5-consent-quyền-riêng-tư)): option client `init({ fpConsent: true })` (mặc định `false`) nghĩa là fingerprint cần consent → khi `consent()` trả `false` thì không thu `fpc`. Giá trị bên vận hành đặt theo kết luận của pháp lý.
- Không lưu thành phần thô. `sessions.fp` (hash) hết hạn sau 30 ngày như session. `features` **không** lưu `fp`, chỉ lưu cờ `fpRare` (§2).
- Bên vận hành cho từng site bật / tắt `networkSharing`, có giải thích. Giá trị mặc định do pháp lý quyết định.

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Cùng một bot Playwright (có `client.webdriver`, fp hiếm) đi qua 3 site test | Ở site thứ 3, lúc đọc: `n = 3` (gồm session này), `b = 2` (chưa gồm session này), bot gốc ở 2 site khác → `xshop.fingerprint-bot`; sau bước ghi bot `b = 3` |
| Sau đó bot stealth (không tín hiệu gốc) cùng fp vào site thứ 4 | `n = 4`, `b = 3`, tỷ lệ 0,75 ≥ 0,3 → `xshop.fingerprint-bot` → điểm tăng |
| Session thành bot gốc ở beacon `leave` (nhờ `bx`) | Ghi `b` / `fpbs` / `ipbs` đúng một lần, `xsBot = ['ip', 'fp']`; beacon sau không ghi lại |
| Hai beacon của cùng một session bot gốc, chưa có `xsBot`, được xử lý song song | `b` / `fpbs` / `ipbs` chỉ ghi một lần (`xs:once`) |
| Hai beacon `load` cùng mang `fpc` của một session tới song song | `n` của `xs:fp` chỉ cộng 1 |
| Beacon đầu là `load-leave` chưa có `fpc`, beacon `load` sau có `fpc` | Lượt IP ở beacon đầu, lượt fp ở beacon sau; mỗi phần đếm đúng một lần. Session là bot gốc từ beacon đầu thì phần IP ghi ở beacon đầu, phần fp ghi ở beacon sau |
| Client: session 3 page view (tải lại trang, đổi route SPA) | Script fingerprint chạy 1 lần; cả 3 beacon `load` mang cùng `fpc` (từ `sessionStorage`) |
| Server: beacon sau mang `fpc` khác (client bị sửa) | Giữ `fp` đầu tiên, không đếm lại |
| Tab mở > 1 giờ (`xs:once` đã hết hạn), thêm beacon `load` | `xsCnt = ['ip', 'fp']` → không đếm lại |
| Beacon đầu từ IP relay, beacon sau từ IP thường (tắt relay) | `xsCnt` có `'ip'` từ beacon đầu: không đặt `xsIp`, không đếm phần IP |
| Redis lỗi ở beacon `load` đầu, beacon `load` sau Redis bình thường | Beacon sau chạy lượt đếm với `xsIp` của beacon đầu; mỗi phần đếm đúng một lần |
| `crossSite: true` với `redis` là client cluster | `onError` lúc khởi tạo, `crossSite` tắt, phần còn lại chạy bình thường |
| Session có tín hiệu gốc trực tiếp từ 2 họ, điểm gốc 60; ở lượt fp nhận `xshop.shop-hopping` (40) | Thành bot gốc → ghi bot ngay trong beacon đó; lúc đọc, `b` chưa gồm session này |
| Beacon đầu từ IP iCloud Private Relay | `xsIp` trống, `xsCnt` có `'ip'`: không `xs:ip` / `xs:ipbs` / `xs:hop`, không `xshop.ip-bot` / `xshop.shop-hopping`; phần fp vẫn chạy |
| Server đang tắt tín hiệu theo IP (> 50% beacon có IP private) | Như IP relay: không có phần IP |
| Session thành bot gốc nhờ `addSignals()` (tín hiệu khai trực tiếp, không `derived`) hoặc `auth.multi-key-session` | Ghi bước 3 như trên, đúng một lần |
| Session chỉ thành `bot` nhờ id `extraSignals` có `derived: true` | **Không** ghi `b` / `fpbs` / `ipbs` |
| Session thiếu `fp` lúc ghi bot qua `addSignals()` | Chỉ ghi phần IP (từ `xsIp`) |
| Client không bật `fingerprint`, server bật `crossSite` | Không có `fp`; vẫn có bộ đếm `xs:ip` và có thể có `xshop.ip-bot` |
| Server không bật `crossSite`, client gửi `fpc` | Bỏ `fpc`, không đọc / ghi `xs:*` |
| Fp hiếm: 3 phiên bị bắt (ở 3 site) rồi 10 phiên stealth cùng fp | Phiên stealth thứ 1–7: `3 / (3 + k) ≥ 0,3` → `xshop.fingerprint-bot`. Từ phiên thứ 8 (3/11 < 0,3): không tín hiệu (giới hạn đã biết) |
| 10.000 session iPhone thật cùng fp, 50 session bot giả lập cùng fp | Fp phổ biến, tỷ lệ < 0,8 → không ai nhận `xshop.fingerprint-bot` |
| IP CGNAT có 1 bot và nhiều người thật | Không `xshop.ip-bot` |
| Bot (fp hiếm) mở 10 site trong 1 giờ từ cùng `/24` | Site thứ 1–8: không (≤ 7 site khác); từ site thứ 9 (8 site khác): `xshop.shop-hopping` |
| Session thứ hai của cùng bot ở site A, A đã có trong `xs:fpbs` từ session trước | A không được tính là "site khác" |
| 20 người dùng iPhone cùng đời (fp phổ biến) sau cùng một /24 CGNAT, mỗi người vào 1 site khác nhau trong 1 giờ | Không `xshop.shop-hopping` |
| IPv6: bot đổi địa chỉ trong cùng /64 | Cùng một bộ đếm `xs:ip` |
| Brave: fp khác nhau ở mỗi site | Không tín hiệu, không lỗi |
| Session chỉ có `xshop.*` (không tín hiệu gốc) đạt ≥ 70 | **Không** ghi `b` / `fpbs` |
| Site có `networkSharing = false` | Không ghi `xs:*`, không nhận `xshop.*` |
| Redis lỗi | Không có `xshop.*`, vẫn `204` |
| Không bật `fingerprint` ở client (site đơn lẻ) | Không chạy script fingerprint, không có `fpc` |
| `fpConsent: true` và `consent()` trả `false` | Không thu `fpc` |
| Thu fingerprint trên máy Android tầm trung | ≤ 50 ms CPU |
