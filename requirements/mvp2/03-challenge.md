# 03 — Thử thách proof-of-work & clearance (B4)

> Package: `bot-client` (`bot.challenge()`), `bot-server` (adapter `h.challenge`, kiểm tra clearance trong `middleware()`). Chỉ site tự host.

## Mục đích

`middleware()` trả `unknown` / `suspicious` cho request không đủ bằng chứng ([00 §4](00-scope.md#botmiddleware)). Nếu chỉ đẩy việc này cho CAPTCHA bên thứ ba của site thì nhiều site không có, và CAPTCHA làm phiền người thật. File này thêm một lớp thử thách **tự host, không hiện UI**:

- Trình duyệt giải một bài proof-of-work (PoW) nhỏ; server cấp **clearance** gắn với session, UA, ASN.
- Bot muốn đi qua route nhạy cảm phải trả CPU cho từng session, mỗi lần clearance hết hạn.

**Khác token có ký đã bỏ ([02 §2](02-anti-forgery.md#2-token-có-ký-không-làm)):** token cũ in sẵn trong trang (cache dùng chung, ai tải trang cũng có). Clearance chỉ cấp **sau** khi client đã làm việc, cho đúng một session (hoặc đúng UA / ASN khi không có session), và chỉ dùng được với cùng UA / ASN.

**Giới hạn:** PoW chỉ tăng chi phí, không chứng minh là trình duyệt. Solver viết bằng mã native nhanh hơn JS nhiều lần. Bot giả beacon công phu ([00 §4](00-scope.md#botmiddleware)) vẫn qua được nếu chịu trả chi phí; giá trị là biến tấn công hàng loạt thành đắt.

## 1. Giao thức

Cùng kiểu với ALTCHA (MIT) để site muốn dùng widget có sẵn của ALTCHA vẫn dùng được; package tự cài bằng `node:crypto`, không thêm phụ thuộc.

1. Client: `GET <challengePath>?s=<sessionId>`, hoặc không có `s` khi không có session (§2).
2. Server (adapter `h.challenge`):
   - Có `s`: `store.getSession`. Không thấy (beacon `load` chưa xử lý xong, [MVP1 00 §7](../mvp1/00-scope.md#7-yêu-cầu-phi-chức-năng)) → `{ retryAfter: 1 }`. Session khác UA hoặc `type = bot` → vẫn trả bài bình thường nhưng **không bao giờ cấp clearance** ở bước 4 (không lộ lý do).
   - Sinh `salt` ngẫu nhiên, `number` ngẫu nhiên trong `[0, maxNumber]`, `challenge = sha256(salt + number)`, `signature = HMAC(secret, challenge + sid + exp)` (`sid` rỗng khi không session), `exp` = 5 phút. Trả `{ algorithm: 'SHA-256', challenge, salt, maxNumber, signature, exp }`.
3. Client duyệt `n = 0…maxNumber` tới khi `sha256(salt + n) === challenge`, chạy trong Web Worker bằng `crypto.subtle` (cần HTTPS). Gửi `POST <challengePath>` với `{ sessionId, salt, number, signature, exp }`.
4. Server kiểm `salt` đúng dạng server sinh (24 ký tự hex), chữ ký, hạn, và **bài** (`challenge = sha256(salt + number)`) chưa dùng (`lru-cache`; có `redis` thì `SET ch:<challenge> 1 NX EX 300`) → cấp clearance. Không khoá theo `salt`: `salt + number` là ghép chuỗi nên dời chữ số từ `number` sang `salt` ra cùng hash với `salt` "mới" — một lời giải đổi được nhiều token:
   - Token `base64url({ sid, uaHash, asn, ip?, exp })` + `.` + HMAC. Hạn `clearanceTtl`: 30 phút khi có session, 10 phút khi `sid = null`. `ip` (hash của IP, /64 với IPv6) có khi `sid = null` **hoặc IP lúc giải là `ip.datacenter`**: một ASN cloud là cả AWS / GCP, gắn ASN không giữ được token trong một máy.
   - Đặt cookie `_bdk` (`HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`) và trả token trong body để client gắn header `X-Bot-Clearance` cho API khác origin.
   - Sai / hết hạn / đã dùng → `403`, body rỗng.

Mount: `app.get('/bd/c', h.challenge)` và `app.post('/bd/c', h.challenge)`. Đặt tên trung tính như endpoint beacon ([MVP1 03](../mvp1/03-ingest-api.md#endpoint)).

### Độ khó

| Trường hợp | `maxNumber` mặc định | Thời gian giải ước tính (JS, máy tầm trung) |
|---|---|---|
| Session `human` **đã mở ≥ 10 giây** (`firstSeen`, giờ server) | 50.000 | < 0,3 giây |
| Session `suspicious`, session `human` < 10 giây, hoặc không có session | 500.000 | ~1–2 giây |

Ghi đè bằng option `challengeDifficulty: { human, suspicious }`. Số trên là điểm xuất phát; **đo trên Android tầm trung** trước khi chốt (mục tiêu người thật ≤ 2 giây).

- **Tuổi session:** một beacon `load` giả là có session `human` ([00 §4](00-scope.md#botmiddleware)); tuổi tính bằng giờ server nên client không giả được. Người thật tới thẳng trang login thì giải bài 500.000 ngầm trong lúc gõ.
- **Tăng theo IP:** mỗi 10 lời giải đúng từ cùng IP (/64 với IPv6) trong 10 phút → `maxNumber` ×2, trần 5.000.000. Người thật giải 1–2 bài / 30 phút nên không bao giờ chạm; bot giải hàng loạt từ một IP trả giá tăng theo cấp số nhân. Bot xoay proxy dân cư không bị tăng.
- **Hạn mức `/bd/c`:** `challengeRateLimitPerIp` (mặc định 120 request / IP / 10 phút), tách khỏi hạn mức beacon. NAT doanh nghiệp / CGNAT có nhiều người login cùng lúc → nâng.

## 2. `bot-client`: `bot.challenge()`

- Trả `Promise<boolean>`. Chạy bước 1–4 với `sessionId` hiện tại; nhận `retryAfter` thì thử lại tối đa 2 lần, sau đó xin bài **không session** (người dùng có ad-blocker chặn `<endpoint>` sẽ không bao giờ có session). Lời giải theo session bị `403` (session lệch ASN / UA sau khi đổi Wi-Fi ↔ 4G, [02 §1](02-anti-forgery.md)) → giải lại một lần bằng bài không session; middleware chỉ nhận token không session khi request không có session dùng được, nên session `bot` không lợi dụng được. Không hiện UI.
- Giữ token trong bộ nhớ; `bot.headers()` trả thêm `X-Bot-Clearance` khi có token.
- Solver (~1 KB) đo cùng ngân sách [00 §6](00-scope.md#6-yêu-cầu-phi-chức-năng-bổ-sung-mvp1-7); vượt thì tách file `bot-client-challenge.js`, nạp khi gọi `challenge()` lần đầu.
- Không có `crypto.subtle` / Worker (trang HTTP, CSP chặn) → trả `false`; site dùng CAPTCHA của mình nếu có.

Mẫu trong README:

```js
let res = await fetch('/api/login', { method: 'POST', headers: bot.headers(), body })
if (res.status === 401 && (await res.clone().json()).challenge && (await bot.challenge()))
  res = await fetch('/api/login', { method: 'POST', headers: bot.headers(), body })
```

## 3. `middleware()`

- Đọc `X-Bot-Clearance`, không có thì cookie `_bdk`. Hợp lệ khi: chữ ký đúng, chưa hết hạn, `uaHash` khớp UA của request, `asn` khớp (nếu có GeoIP), và:
  - `sid` = session đã dùng ở bước 3 của [00 §4](00-scope.md#botmiddleware); hoặc
  - `sid = null` và request không có session hợp lệ.
- Gắn `req.bot.cleared = true | false` và reason `challenge.passed` / `challenge.invalid`. Clearance **không đổi `type` / `score`**: nó chỉ là cổng để site cho `unknown` / `suspicious` đi qua.
- Session bị nâng thành `bot` sau khi đã có clearance → `type = bot`, site chặn như thường; clearance không cứu được.
- Không có `clearanceSecret` → tắt toàn bộ file này: route challenge trả `404`, `cleared` luôn `false`.

## 4. Tín hiệu

| id | Trọng số | Ghi chú |
|---|---|---|
| `challenge.passed` | 0 | Chỉ trong `req.bot` |
| `challenge.invalid` | 0 | Token sai chữ ký / hết hạn / lệch session, UA, ASN. Chỉ trong `req.bot`; không chấm điểm vì UA đổi giữa chừng hoặc đổi mạng cũng sinh ra |

## 5. Khoá

`clearanceSecret`: chuỗi hoặc mảng. Phần tử đầu dùng để ký, mọi phần tử dùng để kiểm, nên xoay khoá không làm mất clearance đang dùng. Nhiều instance phải dùng chung khoá.

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Chrome thật, session `human`, gọi `bot.challenge()` | Có clearance < 0,5 giây, không UI; `req.bot.cleared = true` |
| Android tầm trung, session `suspicious` | Giải ≤ 2 giây |
| Ad-blocker chặn `<endpoint>` (không có session) | `challenge()` thử lại rồi lấy bài không session; `req.bot.type = unknown`, `cleared = true` |
| Gửi lại cùng lời giải lần 2 | `403` |
| Gửi lại lời giải với chữ số đầu của `number` dời sang cuối `salt` | `403` |
| Session đổi mạng (ASN mới chưa ghi) gọi `challenge()` | Bài theo session `403` → bài không session → `cleared = true` |
| Clearance dùng từ UA khác / ASN khác | `cleared = false`, `challenge.invalid` |
| Clearance `sid = null` gửi kèm một session hợp lệ khác | `cleared = false` |
| Session vừa tạo bằng một beacon giả xin bài | `maxNumber` 500.000, không phải 50.000 |
| 10 lời giải đúng từ một IP trong 10 phút | Bài kế tiếp từ IP đó ×2; IP khác không đổi |
| Clearance theo session giải trên IP datacenter, dùng từ IP khác cùng ASN | `cleared = false` |
| Session `bot` xin challenge | Nhận bài, giải đúng vẫn `403` |
| Session thành `bot` sau khi có clearance | `type = bot`; site vẫn chặn |
| Xoay khoá: thêm khoá mới vào đầu mảng | Clearance cũ vẫn hợp lệ tới hạn |
| Trang HTTP (không `crypto.subtle`) | `challenge()` trả `false`, không lỗi |
| 2 instance, giải ở A, gửi lại lời giải ở B | Có `redis`: `403`. Không `redis`: dùng lại được trong 5 phút (ghi trong README) |
| Không truyền `clearanceSecret` | Route challenge `404`, `cleared` luôn `false` |
| `curl_cffi` + solver Python, 100 session | Ghi lại thời gian giải trung bình — chi phí thực tế bot phải trả |
