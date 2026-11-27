# 01 — Bớt chặn nhầm: IP dùng chung & đo theo nhóm

> Package: `bot-server` (danh sách Private Relay, bộ đếm theo IP, `toFeatures()`), script số liệu mẫu trong `express-demo`.

## Mục đích

Thiết kế MVP1–2 đã đúng hướng: mọi tín hiệu theo IP thuộc nhóm môi trường, nên một mình chúng không bao giờ thành `bot` ([MVP2 08 §2](../mvp2/08-scoring.md#2-quy-tắc-mới)). Số liệu của Cloudflare xác nhận hướng này: IP CGNAT bị rate-limit nhiều gấp ~3 lần IP thường dù tỷ lệ bot gần như bằng nhau (trung vị 4,8% so với 4,7%), và ~4/5 request từ IP proxy dân cư là request sạch.

Còn ba lỗ:

1. **Hành động theo IP vẫn phạt người dùng chung IP.** Tín hiệu là môi trường, nhưng bộ đếm theo IP vẫn đẩy `rate.sessions-per-ip`, cờ `rate.ip-flood`, cờ bẫy `honeypot.ip-ua`, bỏ beacon ở ingest, từ chối `/bd/c` khi vượt `challengeRateLimitPerIp` và tăng độ khó PoW. Ba nhóm IP dùng chung lớn nhất là CGNAT nhà mạng, NAT văn phòng và iCloud Private Relay. Riêng Private Relay thì nhận diện được chính xác vì Apple công bố dải IP (§1). CGNAT / NAT văn phòng không có danh sách công khai, và đoán theo hành vi IP (nhiều UA, nhiều session) thì bot dùng proxy dân cư cũng khớp. MVP2.1 chưa miễn cho họ: chỉ nới PoW (§2) và đo theo ASN (§3). Nếu số liệu cho thấy `rate.sessions-per-ip` > 1% trên nhóm đối chứng của một ASN nhà mạng thì xử lý ở bản sau.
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
- File cỡ hơn 10 MB, nạp lại mỗi ngày. Parse + sắp xếp vài trăm nghìn dòng liền một mạch có thể chặn event loop hàng trăm ms, làm p95 của beacon / `middleware()` vọt lên đúng lúc nạp. Parse theo từng khối (ví dụ 10 nghìn dòng rồi nhường event loop bằng `setImmediate`), dựng mảng mới xong mới thay mảng cũ; trong lúc nạp vẫn tra trên mảng cũ. (**Đo khi code**: nếu parse một mạch < 20 ms thì không cần chia khối.)

### Tín hiệu và hành vi

| id | Điều kiện | Trọng số |
|---|---|---|
| `ip.private-relay` | IP của beacon / request nằm trong danh sách | 0, môi trường. Chỉ để báo cáo và tách nhóm ở §3 |

IP relay không mang danh tính một người, Apple khuyến nghị xử lý như CGNAT. Với IP có `ip.private-relay`:

| Chỗ | MVP2 | MVP2.1 |
|---|---|---|
| `rate.sessions-per-ip`, `rate.single-page-sessions` | Đếm | **Không đếm** |
| Giới hạn ingest (`rateLimitPerIp`, theo IP + site) | Bỏ beacon thừa | **Nới ×10** (vẫn có trần để bảo vệ server). Giữ nguyên trần thì người dùng relay mất beacon và thành `unknown` |
| Hạn mức beacon hỏng (`BAD_PER_MIN`, beacon trượt schema / phiên bản / `siteId` lạ, cả lượt vào bẫy với `siteId` lạ) | Vượt 60 / phút → bỏ mọi beacon của IP | **Nới ×10**. Giữ nguyên thì một bot gửi rác qua IP relay làm mất beacon của mọi người dùng Apple cùng IP |
| Cờ `rate.ip-flood` | Ghi khi vượt giới hạn ingest | **Không ghi** |
| `challengeRateLimitPerIp` (`/bd/c`) | 403 khi vượt | **Nới ×10**. Giữ nguyên thì nhiều người login cùng lúc qua một IP relay bị 403 khi giải challenge |
| Cờ bẫy theo IP (`honeypot.ip-ua`) | Ghi cờ IP + UA khi dính bẫy, gắn cho mọi session cùng IP + UA trong 1 ngày | **Không ghi, không gắn**. Một crawler đi qua IP relay dính bẫy sẽ gắn cờ mọi người dùng Safari iPhone (cùng UA) trên IP đó. `honeypot.link` theo session vẫn chạy |
| `api.burst-ip`, `auth.multi-key-ip` | Đếm | **Không đếm**. `api.burst-session` / `auth.multi-key-session` vẫn chạy bình thường |
| Tăng độ khó PoW theo IP | Đếm | **Không đếm** |
| `ip.datacenter` | — | Không bao giờ gắn cùng `ip.private-relay` (lối ra của relay nằm trên Akamai / Cloudflare / Fastly, các ASN này đã bị loại khỏi danh sách hosting, nhưng vẫn kiểm để chắc) |
| `ip.asn-hopping`, `client.tz-mismatch` | Xét | **Giữ nguyên.** Theo Apple, IP relay ổn định trong một lượt duyệt và giữ vùng / thành phố của người dùng (nguồn ○ chưa kiểm chứng). Lối ra relay thuộc 3 nhà cung cấp (3 ASN), nên nếu Apple đổi nhà cung cấp giữa chừng thì người thật đủ điều kiện `ip.asn-hopping`. **Phải theo dõi** hai tín hiệu này trên nhóm `privateRelay` ở §3 trong thời gian log-only; > 1% thì miễn cho IP relay |
| Ràng buộc ASN của session ([MVP2 02 §1](../mvp2/02-anti-forgery.md), `usable()` trong [index.js](../../packages/bot-server/src/index.js)) và của clearance (`clearanceOk`) | Lệch ASN → không dùng session (`api.session-mismatch`) / clearance không hợp lệ | **Không so ASN** khi IP hiện tại là relay **và**: session đã có tín hiệu `ip.private-relay` (từ bất kỳ beacon nào của session, không chỉ beacon tạo session; đọc từ `session.signals`, không lưu thêm trường), hoặc clearance được cấp cho IP relay (thêm `relay: true` vào payload lúc `redeemChallenge`). Vẫn so UA như cũ. Lý do: lối ra relay thuộc 3 ASN, Apple đổi nhà cung cấp giữa chừng thì người thật mất session → `unknown` + challenge lại. Không chờ đo được: `api.session-mismatch` chỉ nằm trong `req.bot`, không vào session nên số liệu tuần không thấy. Kẻ dùng lại `sessionId` / clearance lấy cắp vẫn phải cùng UA và cũng phải đi qua Private Relay (thiết bị Apple thật + iCloud+) |

**Vì sao không trừ điểm:** Apple có kiểm tra thiết bị thật + iCloud+ ở phía họ, nhưng bot vẫn có thể chạy trên một máy Mac thật có Private Relay. Không có tín hiệu âm trong bảng điểm, và MVP2.1 không thêm loại này.

**Giới hạn:** bot thuê nhiều Mac thật bật Private Relay sẽ không bị đếm theo IP. Đây là chi phí cao hơn hẳn proxy dân cư, chấp nhận được.

## 2. PoW theo IP: tách lời giải của session `human` (độ khó và hạn mức `/bd/c`)

[MVP2 03 §1](../mvp2/03-challenge.md#độ-khó): cứ mỗi 10 lời giải đúng từ cùng IP trong 10 phút thì `maxNumber` nhân đôi. Bộ đếm này đếm cả lời giải của người thật: một IP CGNAT lớn có > 10 người login trong 10 phút là chuyện bình thường.

**Không miễn hẳn** cho session `human`. Có session `human` chỉ cần **một beacon `load` sạch**: bot làm song song hàng loạt được gần như miễn phí (ca `fake-beacon` trong [bot-matrix.js](../../examples/express-demo/bot-matrix.js) đã làm đúng như vậy). Miễn hẳn thì bot nào gửi beacon sạch cũng tắt được cơ chế tăng độ khó theo IP.

Đổi thành hai bộ đếm theo IP, cùng cửa sổ 10 phút:

| Bộ đếm | Đếm lời giải của | Bước |
|---|---|---|
| `solvedPerIp` (như MVP2) | Không session, session khác `human` (`typeRank !== 0`), session khác UA | ×2 mỗi 10 lời giải |
| `solvedHumanPerIp` (mới) | Session `human` (`typeRank === 0`), cùng UA, **mọi tuổi** | ×2 mỗi 50 lời giải |

Độ khó = bài gốc × 2^(⌊a / 10⌋ + ⌊b / 50⌋), trần `CH_MAX` như cũ. IP relay không đếm cả hai (§1). Lời giải vào bộ đếm nào được xét lúc `redeemChallenge` (lúc đó mới có lời giải để đếm), theo session tại thời điểm đó.

**Không xét tuổi 10 giây (`MATURE_MS`) ở bộ đếm và hạn mức.** Tuổi chỉ dùng để chọn bài gốc (`human` 50.000 hay `suspicious` 500.000) trong `issueChallenge`, như MVP2. Lý do: [login.html](../../examples/express-demo/public/login.html) giải PoW ngay lúc `DOMContentLoaded` (đây cũng là cách nên làm để người dùng không phải chờ lúc bấm), nên `redeemChallenge` chạy 1–3 giây sau khi tải trang, lúc session luôn < 10 giây. Xét tuổi thì mọi lời giải của người thật rơi vào bước 10 và hạn mức gốc, tức là tách bộ đếm không giúp gì cho người dùng CGNAT. Bỏ tuổi gần như không mất gì: như trên, bot có session `human` chỉ bằng một beacon sạch, chờ thêm 10 giây cũng gần như miễn phí.

**Hạn mức `/bd/c` cũng phải tách, không thì bước 50 vô tác dụng.** `challengeRateLimitPerIp` (mặc định 120 lượt / 10 phút) tính cả `issueChallenge` lẫn `redeemChallenge`, tức là ~60 lời giải / IP / 10 phút. IP CGNAT thường sẽ bị 403 ngay sau ngưỡng 50, trước khi bước mới kịp có ích. Đổi thành hai lớp:

| Hạn mức | Áp cho | Mức | Xét lúc |
|---|---|---|---|
| Chung (mới) | Mọi lượt gọi | `challengeRateLimitPerIp` × 5 | Trước khi đọc store, như `chOver` hiện tại: vẫn bảo vệ store |
| Gốc (như MVP2) | Lượt **không** phải session `human` cùng UA (không session, `typeRank !== 0`, khác UA) | `challengeRateLimitPerIp` | Sau khi đã đọc session (`issueChallenge` / `redeemChallenge` vốn đã đọc, không thêm lượt đọc store) |

IP relay: cả hai mức ×10 (§1).

**Lượt `issueChallenge` trả `retryAfter`** (có `sessionId` nhưng session chưa có trong store) chỉ tính hạn mức chung, không tính hạn mức gốc. Lý do: [login.html](../../examples/express-demo/public/login.html) xin bài lúc `DOMContentLoaded`, thường trước khi beacon `load` tới server, nên lượt đầu của người thật luôn rơi vào trường hợp này. Tính vào hạn mức gốc thì 150 người CGNAT login cùng lúc tiêu ~300 lượt gốc cho `retryAfter` và bị 403 trước khi giải được bài nào. Lượt này không phát bài nên không mua được clearance. Kẻ gửi `sessionId` ngẫu nhiên để né hạn mức gốc vẫn tốn một lượt đọc store mỗi lần, và vẫn bị hạn mức chung chặn (đó là việc của hạn mức chung).

**Đánh đổi:** người thật trên CGNAT phải tới > 50 lượt login / 10 phút cùng IP mới bị tăng độ khó (thay vì > 10), và tới ~300 lượt mới bị 403 (thay vì ~60). Bot gửi beacon sạch để có session `human` vẫn bị tăng độ khó, nhưng chậm hơn 5 lần, và một IP mua được tối đa gấp 5 lần số clearance so với MVP2. Tới lúc đó độ khó đã ×2⁶ (bài `human` 50.000 → 3,2 triệu, gần trần `CH_MAX` 5 triệu). Đây là giới hạn đã biết của PoW theo IP ([MVP2 03](../mvp2/03-challenge.md)): PoW chỉ tăng chi phí, không phải bằng chứng.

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

### Nhóm đối chứng

Mẫu số của mọi cảnh báo dưới đây là **nhóm đối chứng**, không phải mọi session `human` có tương tác thật như [MVP2 06 §4](../mvp2/06-labels-and-data.md#4-số-liệu-nội-bộ). Nhóm đối chứng là session có tương tác thật (`behavior.interactions > 0`), **mọi `type`**, và có bằng chứng là người thật:

- tín hiệu đối chứng: ở `express-demo` là `demo.login-ok`, khai trong `extraSignals` (trọng số 0, môi trường) và gọi `addSignals()` khi `/api/login` thành công. Site thật dùng tín hiệu tương đương: đăng nhập thành công, đã có đơn hàng (T21.11). Id này là **tham số** của `featuresJob` và `weekly-stats.js` (mặc định `demo.login-ok`), không gắn cứng; hoặc
- nhãn `human` (`internal-human`, `merchant`) của [MVP2 06 §1](../mvp2/06-labels-and-data.md).

**Loại khỏi nhóm đối chứng** mọi session có nhãn `bot` (`synthetic`, `honeypot`) hoặc tín hiệu `honeypot.*` / `form.honeypot`, kể cả khi có `demo.login-ok`. Mật khẩu demo công khai (`"demo"`), nên ca agent và `bot-matrix.js` cũng đăng nhập thành công; site thật cũng có bot đăng nhập được (credential stuffing trúng mật khẩu).

Vì sao:

- **Không lọc theo `human`:** trong log-only, agent và trình duyệt anti-detect thật vẫn là `human` và có sự kiện trusted (CDP sinh sự kiện trusted). Tần suất trên mọi `human` vì vậy lẫn cả bot bị bắt đúng, nên `behavior.click-teleport` / `client.state-changed` có thể vượt 1% dù không gắn nhầm ai.
- **Mọi `type`:** sau khi bật trọng số, người thật dính tín hiệu chuyển sang `suspicious`. Lọc theo `human` thì chính họ rơi khỏi mẫu số và cảnh báo trôi theo tuần (dưới đây) không thấy họ nữa.

Giới hạn: agent chạy trong tab của người dùng đã đăng nhập (Claude for Chrome, Comet) vẫn lẫn vào nhóm đối chứng, nhưng ít hơn nhiều so với traffic vô danh. Tín hiệu nào vượt ngưỡng thì xem tay `ck` / `tp` / `tr` và `ua` của các session đó trước khi kết luận là gắn nhầm. Toàn site chưa có ≥ 200 session đối chứng thì kéo dài log-only.

### `weekly-stats.js`

- [weekly-stats.js](../../examples/express-demo/weekly-stats.js) đã có vòng lặp theo nhóm (trình duyệt, hệ điều hành, in-app), nhưng chỉ in tỷ lệ `human`. Đổi vòng lặp đó thành **bảng tần suất tín hiệu trên nhóm đối chứng, theo từng nhóm**: `ua.browser`, `ua.os`, in-app / không, `asnKind` (hosting / không), `privateRelay`, `asn` (20 ASN có nhiều session nhất; nhóm này giúp thấy CGNAT nhà mạng, xem lỗ 1 ở trên). Bảng trên mọi `human` có tương tác thật (đã có) giữ lại để tham khảo, không dùng làm cổng.
- **Lấy mẫu:** `featuresJob` của [features.js](../../examples/express-demo/features.js) hiện chỉ ghi ~10% session `human` (`humanRate`), nên 200 session "sau hiệu chỉnh" chỉ là ~20 bản ghi thật, và ngưỡng 5 session chỉ còn ~0,5 bản ghi. Đổi: session có `demo.login-ok` luôn ghi (`keep()` trả `true`, `sampleRate = 1`, như session đã có nhãn). Session có nhãn `merchant` gắn sau khi đã ghi bản ghi đặc trưng thì vẫn có `sampleRate = 0.1`: không nhân lên khi đếm.
- Mọi ngưỡng dưới đây (200 session, 5 session) tính trên **số bản ghi thật** của nhóm đối chứng, không nhân `1 / sampleRate`.
- Chỉ in nhóm có ≥ 200 session đối chứng. Nhóm nhỏ hơn quá nhiễu.
- Cảnh báo khi một tín hiệu > 1% **và** ≥ 5 session trên nhóm đối chứng **của một nhóm**, kể cả khi trên toàn site < 1%. Với nhóm 200 session thì 1% chỉ là 2 session, nên cần thêm ngưỡng số tuyệt đối. Đây là điều kiện chặn bật trọng số ở [00 §3](00-scope.md#3-tín-hiệu-mới).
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
| IP relay gửi 60 beacon hỏng / phút, rồi một người khác cùng IP gửi beacon hợp lệ | Beacon hợp lệ vẫn được nhận (hạn mức beacon hỏng ×10); IP thường thì bị bỏ (như MVP2) |
| 150 người CGNAT cùng IP, mỗi người 2 lượt `retryAfter` trước khi có session rồi giải bài | Không ai bị 403 (`retryAfter` chỉ tính hạn mức chung) |
| Crawler qua IP relay dính bẫy, rồi một session Safari iPhone khác cùng IP gửi beacon | Session đó không có `honeypot.ip-ua`; session crawler vẫn có `honeypot.link` |
| `middleware()`: IP relay gọi một route 700 lần / phút | Không `api.burst-ip` |
| Danh sách relay tải lỗi lúc khởi động | Không lỗi, không `ip.private-relay`, hành vi như MVP2 |
| Session tạo qua IP relay ASN A, `middleware()` nhận request cùng UA từ IP relay ASN B | Dùng được session, không `api.session-mismatch` |
| Session tạo từ IP thường ASN A, request cùng UA từ IP relay ASN B | `api.session-mismatch` (như MVP2) |
| Session tạo qua IP relay ASN A, request cùng UA từ IP thường ASN B | `api.session-mismatch` (như MVP2) |
| Session tạo từ IP thường ASN A, sau đó có beacon qua IP relay (session có `ip.private-relay`), request cùng UA từ IP relay ASN B | Dùng được session, không `api.session-mismatch` |
| Clearance cấp cho IP relay ASN A, dùng ở IP relay ASN B, cùng UA | `cleared = true` |
| Clearance cấp cho IP relay, dùng ở IP relay nhưng UA khác | `cleared = false` |
| Tra 1 IP với 300 nghìn dải đã nạp | < 0,05 ms |
| Nạp lại danh sách 300 nghìn dải trong lúc có tải beacon | Không đoạn chặn event loop nào > 20 ms; IP relay vẫn có `ip.private-relay` trong suốt lúc nạp |
| 20 session `human` cùng IP giải PoW trong 10 phút | Bài kế tiếp từ IP đó vẫn 50.000 / 500.000 như ban đầu |
| 60 session `human` cùng IP giải PoW trong 10 phút | Bài kế tiếp ×2 |
| `login.html`: 30 người cùng IP CGNAT giải PoW lúc tải trang (session `human` 2 giây tuổi lúc `redeem`) trong 10 phút | Cả 30 lời giải vào `solvedHumanPerIp`; bài kế tiếp không tăng; không 403. Bài gốc vẫn 500.000 (session < 10 giây, như MVP2) |
| 20 lời giải không session từ cùng IP trong 10 phút | Bài kế tiếp ×4 (như MVP2) |
| 20 lời giải không session + 50 lời giải session `human`, cùng IP | Bài kế tiếp ×8 |
| 20 lời giải của session `suspicious` cùng IP | Bài kế tiếp ×4 (vào `solvedPerIp`) |
| IP thường, 70 session `human` cùng IP, mỗi session gọi đủ issue + redeem (140 lượt / 10 phút) | Không 403; bài kế tiếp ×2 |
| IP thường, 70 lời giải không session (140 lượt / 10 phút) | 403 từ lượt thứ 121 (hạn mức gốc, như MVP2) |
| IP thường, 601 lượt / 10 phút từ session `human` | 403 (hạn mức chung) |
| `toFeatures()` của session Brave qua HTTPS | `ua.browser = 'brave'` |
| `toFeatures()` của session Chrome | `ua.browser = 'chrome'`, không có `client.brave` |
| `weekly-stats.js`: tín hiệu 3% trên nhóm Brave (500 session), 0,2% toàn site | Có cảnh báo cho nhóm Brave |
| `weekly-stats.js`: tín hiệu 1,5% trên nhóm 200 session (3 session) | Không cảnh báo (< 5 session) |
| Nhóm có 150 session | Không in |
| `weekly-stats.js`: tín hiệu 4% trên `human` vô danh (không `demo.login-ok`, không nhãn), 0% trên nhóm đối chứng | Không cảnh báo |
| Session có `demo.login-ok`, đã thành `suspicious` vì tín hiệu mới | Vẫn nằm trong mẫu số và tử số của nhóm đối chứng |
| Session có `demo.login-ok` và nhãn `synthetic` (ca agent / `bot-matrix.js` đăng nhập bằng mật khẩu demo) | Không nằm trong nhóm đối chứng |
| Session có `demo.login-ok` và `honeypot.link` | Không nằm trong nhóm đối chứng |
| `express-demo`: login thành công qua `/api/login` | Session có `demo.login-ok` |
| `featuresJob`: 100 session `human` có `demo.login-ok` | Ghi đủ 100 bản ghi, `sampleRate = 1` |
| `weekly-stats.js`: nhóm có 150 bản ghi đối chứng `sampleRate = 1` và 100 bản ghi `sampleRate = 0.1` | 250 bản ghi ≥ 200 → có in (không tính thành 1.150) |
