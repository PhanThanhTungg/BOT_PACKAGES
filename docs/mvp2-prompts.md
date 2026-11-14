# MVP2 — prompt theo từng bước

Dán từng prompt vào một phiên Claude Code mới, **theo đúng thứ tự**. Xong prompt nào (test xanh, đã commit) mới sang prompt sau. Prompt có đánh dấu ∥ thì chen vào lúc nào cũng được.

Mỗi prompt đã kèm khối **Luật chung** ở cuối; không cần dán lại.

---

## P1 — T2.8 Gắn session với UA

```
Làm T2.8 phần UA của MVP2: gắn session với trình duyệt tạo ra nó.
Spec: requirements/mvp2/02-anti-forgery.md §1 và §Test case; tham chiếu requirements/mvp2/07-infra-scale.md §2 (filter theo { _id, ua }).

Phạm vi:
- Beacon mang sessionId đã tồn tại nhưng UA khác → store trả null cho beacon đó, bot-server bỏ beacon (không lỗi, vẫn 204).
- Sửa interface store (packages.md §store) và memoryStore() cho khớp.
- CHƯA làm phần ASN (chưa có GeoIP) — để lại ở P3. CHƯA làm middleware().

Xong khi: test "beacon dùng sessionId với UA khác bị bỏ" pass; test cũ vẫn pass.
```

## P2 — T2.6 Uy tín IP: GeoIP, ASN hosting, Tor, asn-hopping

```
Làm T2.6 của MVP2.
Spec: requirements/mvp2/01-ip-reputation.md §1 (trừ dải IP cloud và DB-IP Lite — để P5), §2, §3, §Test case; requirements/mvp2/08-scoring.md §1–2.

Phạm vi:
- Option geoip: { asnPath, countryPath }, đọc bằng @maxmind/geoip2-node (dependency mới duy nhất được phép), kiểm mtime mỗi giờ, đổi tham chiếu Reader.
- data/hosting-asn.json (danh sách khởi đầu trong spec; kiểm lại số ASN).
- Tor exit list: fetch 30 phút, Set, lưu bản tốt gần nhất vào cacheDir.
- Session thêm asn, asnOrg, country, asns (tối đa 5). Tín hiệu ip.datacenter, ip.tor, ip.asn-hopping — nhóm môi trường.
- Test không dùng file .mmdb thật: cho phép tiêm hàm tra cứu / reader giả.

Xong khi: test case 01 phần §1–3 pass; thiếu file mmdb hoặc tải Tor lỗi → không tín hiệu ip.*, server vẫn chạy.
```

## P3 — T2.8 phần ASN + T2.7 Timezone

```
Hai việc, cùng nền GeoIP vừa làm ở P2:

1. T2.8 phần ASN: session chỉ dùng được khi cùng UA VÀ cùng ASN (nếu có GeoIP). Spec: requirements/mvp2/02-anti-forgery.md §1. Không có GeoIP → chỉ xét UA như P1.

2. T2.7: requirements/mvp2/01-ip-reputation.md §4 + §Test case; requirements/mvp2/08-scoring.md §2 (họ tz, có ip.tor thì bỏ client.tz-*).
   - bot-client thu tz trong beacon load (giữ bundle ≤ 10 KB gzip).
   - scripts/build-country-zones.js sinh data/country-zones.json từ zone.tab; so OFFSET, không so tên múi giờ.
   - Tín hiệu client.tz-mismatch, client.tz-utc (họ tz, nhóm môi trường).

Xong khi: test case 01 §4 pass, có ca Windows VN dùng Asia/Bangkok không bị tz-mismatch; Tor + UTC không bị tính tz.
```

## P4 — T2.18 Dải IP bot công bố (AI crawler)

```
Làm T2.18 của MVP2.
Spec: requirements/mvp2/01-ip-reputation.md §5 + §Test case; MVP1 04 phần xác thực bot tốt (đang dùng DNS) để biết chỗ nối vào.

Phạm vi: tải JSON dải IP của Google, Bing, Apple, OpenAI, Perplexity mỗi ngày (như Tor list, lưu cacheDir), net.BlockList, xác thực không cần DNS; UA GPTBot từ IP ngoài dải OpenAI → ua.fake-good-bot. Kiểm lại URL nguồn khi code.

Xong khi: test case 01 §5 pass; mất mạng lúc tải → dùng bản cache / không tín hiệu, không lỗi.
```

## P5 — T2.22 Dải IP cloud, DB-IP Lite mặc định, Web Bot Auth

```
Làm T2.22 của MVP2.
Spec: requirements/mvp2/01-ip-reputation.md §1 (dải IP cloud, DB-IP Lite, lists.*), §6 Web Bot Auth, §Test case.

Phạm vi:
- lists.cloudRanges: AWS, GCP, Azure, Oracle, DigitalOcean, Linode… (kiểm URL) → ip.datacenter chính xác hơn ASN.
- Không truyền geoip → tự tải DB-IP Lite qua lists.geo vào cacheDir; lists: false mà không có file → không tín hiệu theo ASN.
- Web Bot Auth: data/signature-agents.json, xác thực chữ ký HTTP bằng node:crypto (không thêm dependency).

Xong khi: toàn bộ test case 01 pass.
```

## P6 — T2.1 Redis tuỳ chọn

```
Làm T2.1 của MVP2.
Spec: requirements/mvp2/07-infra-scale.md §1 + §Test case.

Phạm vi: option redis (instance ioredis do bên dùng truyền, ioredis là peerDependency tuỳ chọn). Có redis → RateLimiterRedis với insuranceLimiter bản memory; cờ bẫy và cờ rate.ip-flood lưu Redis (SET … EX). Giữ RAM cho cache DNS, GeoIP, Tor, dải IP.
Gom việc tạo limiter vào MỘT chỗ để P7 dùng lại cho api.burst-*.

Xong khi: test tắt Redis giữa chừng vẫn trả 204; không truyền redis chạy y như trước.
```

## P7 — T2.17 `bot.middleware()` + `bot.headers()` + cookie `_bds`

```
Làm T2.17 của MVP2 — task lõi, cần nhất.
Spec: requirements/mvp2/00-scope.md §4 "bot.middleware()" (đọc kỹ từng bước 0–5) và §8 các ca liên quan; requirements/packages.md §5 (checkRequest).

Phạm vi:
- bot-server: middleware({ skip, apiRateLimit }) theo đúng các bước 0–4 của §4 (bước 5 clearance để P8, tạm cleared = false). checkRequest() dùng chung luật UA + header + uy tín IP. api.burst-session (trực tiếp) / api.burst-ip (môi trường), mặc định 120 / 600 mỗi phút mỗi route, apiRateLimit nhận hàm theo req hoặc null. Session đọc từ X-Bot-Session rồi cookie _bds, chỉ dùng khi cùng UA/ASN, lệch → api.session-mismatch. req.bot không bao giờ null. Tín hiệu request KHÔNG ghi vào session.
- bot-client: bot.headers() → { 'X-Bot-Session': sessionId }; init({ cookie: true }) ghi cookie _bds (cookie phiên, Path=/, SameSite=Lax, Secure, theo cùng consent với localStorage).
- express-demo: /api/login dùng middleware theo bảng gợi ý trong §4; một route webhook giả lập trong skip; login bằng form POST.
- README: ví dụ mount, nhắc ngay cạnh đó về apiRateLimit và việc không mount lên webhook / app mobile.

Xong khi: express-demo /api/login trả 403 cho Puppeteer và python-requests; không session → challenge (401); trình duyệt thật 200 cả khi login form POST; webhook trong skip → type 'skipped'; autocomplete 40 req/phút vào /api/search không dính api.burst-*.
```

## P8 — T2.20 Proof-of-work + clearance

```
Làm T2.20 của MVP2.
Spec: requirements/mvp2/03-challenge.md toàn bộ (§1 giao thức + độ khó, §2 bot.challenge(), §3 middleware, §4 tín hiệu, §5 khoá, §Test case); 00-scope §4 bước 5.

Phạm vi: adapter h.challenge, bot.challenge() trong client (giữ ≤ 10 KB gzip), clearanceSecret có xoay khoá, cookie _bdk / header X-Bot-Clearance, req.bot.cleared, chống dùng lại lời giải, bài không có session. Chỉ node:crypto. Clearance không đổi type / score.
express-demo: /api/login trả 401 { challenge: true } → client gọi bot.challenge() rồi gửi lại.

Xong khi: test case 03 pass; đo thời gian giải và ghi lại (mục tiêu ≤ 2 giây trên Android tầm trung).
```

## P9 — T2.21 `reportOutcome()` + tín hiệu theo tài khoản

```
Làm T2.21 của MVP2.
Spec: requirements/mvp2/05-account-signals.md toàn bộ; 00-scope §4 bảng gợi ý (auth.key-targeted / auth.route-attack → đòi cleared).

Phạm vi: bot.reportOutcome(), bộ đếm theo key / session / IP / route (dùng chỗ tạo limiter của P6), hook onAuthAttack, các tín hiệu auth.*. Tín hiệu về mục tiêu (key, route) trọng số 0, chỉ để đòi clearance.
express-demo: /api/login gọi reportOutcome.

Xong khi: test case 05 pass; người gõ sai mật khẩu của mình 3 lần không bị auth.multi-key-session; 1 session thử 10 tài khoản → bot; 200 tài khoản từ 200 IP → auth.route-attack + onAuthAttack.
```

## P10 — T2.19 + T2.23 middleware trên route HTML

```
Làm T2.19 rồi T2.23 của MVP2.
Spec: requirements/mvp2/00-scope.md §4 "middleware() trên route HTML".

Phạm vi:
- middleware({ html: true }): chỉ GET có Accept text/html; bộ đếm html:<ip>:<uaHash> và beacon:<ip>:<uaHash> (cửa sổ 10 phút); ≥ 20 trang mà beacon = 0 → onNoScriptTraffic tối đa 1 lần / IP+UA / 10 phút, reason html.no-beacon (trọng số 0). Request có _bds hợp lệ không tính. Không ghi session, không chặn.
- html: { cookie: true }: cookie _bdc HttpOnly; ≥ 90% request không mang cookie → noCookie: true + html.no-cookie. README cảnh báo CDN cache.

Xong khi: express-demo — wget -r 30 trang → hook gọi 1 lần, noCookie: true; trình duyệt thật 30 trang → không gọi; trình duyệt tắt JS → gọi, noCookie: false, không bị chặn.
```

## P11 ∥ — T2.10 `bot.addSignals()` + `extraSignals`

```
Làm T2.10 của MVP2.
Spec: requirements/mvp2/08-scoring.md §2 (đoạn "Tín hiệu của bên dùng").

Phạm vi: option extraSignals { [id]: { weight, group: 'direct'|'env', family? } }, bot.addSignals({ siteId, sessionId, signals }) và checkRequest({ signals }). Id chưa khai hoặc trùng id của package → bỏ qua, báo onError. Áp cùng luật họ / nhóm / ngưỡng; weights ghi đè được. Nạp sau beacon → chấm lại, có thể nâng nhãn (qua raiseType, gọi onSessionChange đúng 1 lần).

Xong khi: tín hiệu nạp vào session được chấm lại và nâng nhãn; id chưa khai bị bỏ, có onError.
```

## P12 ∥ — T2.14 Bẫy form

```
Làm T2.14 của MVP2.
Spec: requirements/mvp2/04-form-honeypot.md toàn bộ.

Phạm vi: protectForms() trong client (giữ ≤ 10 KB gzip), beacon form, tín hiệu §4, tuỳ chọn chặn gửi, báo cáo §5. Không được bắt nhầm autofill của trình duyệt / 1Password / Bitwarden, gõ Unikey / EVKey.
express-demo: một form đăng ký có protectForms().

Xong khi: test case 04 pass trên express-demo, kể cả autofill.
```

## P13 — T2.4 `headerSig` + `toFeatures()`

```
Làm T2.4 của MVP2.
Spec: requirements/mvp2/06-labels-and-data.md §3 (gồm 3.1 chữ ký thứ tự header, lấy mẫu, nội dung, giữ / xoá); 00-scope §5, §6 (quyền riêng tư).

Phạm vi:
- Package: session thêm headerSig; bot.toFeatures(session) — KHÔNG trả IP, KHÔNG visitorId; bao gồm mọi tín hiệu đã làm ở P1–P12.
- express-demo: job mẫu đóng session sau 30 phút không hoạt động, ghi 1 bản ghi features (có lấy mẫu), đánh dấu featuresLoggedAt để không ghi trùng.

Xong khi: session hết hoạt động 30 phút có đúng 1 bản ghi features; test toFeatures không lộ IP / visitorId.
```

## P14 — T2.5 Nhãn

```
Làm T2.5 của MVP2.
Spec: requirements/mvp2/06-labels-and-data.md §1, §2, §Test case.

Phạm vi (trên express-demo): ma trận bot chạy theo lịch → nhãn synthetic; QA khai visitorId → internal-human; nhãn honeypot tự động khi dính bẫy. Collection labels là của bên dùng (express-demo), package không sở hữu.

Xong khi: labels có bản ghi từ cả 3 nguồn trên express-demo.
```

## P15 — T2.2 Mongo store + T2.3 `bot.close()`

```
Làm T2.2 và T2.3 của MVP2.
Spec: requirements/mvp2/07-infra-scale.md §2 (cách làm 2 bước, bulkWrite, findOneAndUpdate với typeRank $lt), §3, §4, §Test case.

Phạm vi:
- examples/mongo-store: store tham chiếu đúng interface hiện tại, ghi nguyên tử ($inc, $min/$max, update pipeline giới hạn asns 5 phần tử, filter { _id, ua }), dailyStats qua onSessionChange.
- bot.close(): ngừng nhận beacon, xả hàng đợi rồi mới resolve.

Xong khi: load test 2 instance + Redis — không mất tín hiệu, dailyStats khớp sessions; SIGTERM khi đang có hàng đợi → xử lý hết rồi mới thoát.
```

## P16 — T2.15 Bảng điểm + script số liệu

```
Làm T2.15 của MVP2.
Spec: requirements/mvp2/08-scoring.md toàn bộ (§1 bảng, §4 câu mô tả cho chủ site, §5 ví dụ); 06-labels-and-data.md §4 số liệu nội bộ.

Phạm vi: rà lại TABLE trong scoring.js cho khớp 08 §1 (trọng số, nhóm, họ) cho MỌI tín hiệu MVP2; câu mô tả §4; mọi ví dụ §5 thành test; script số liệu hằng tuần mẫu (tần suất từng tín hiệu trên human có tương tác thật và trên synthetic).
Test bắt buộc: chỉ tín hiệu môi trường (ip.*, tz-*) + 1 tín hiệu trực tiếp 30 → tối đa suspicious.

Xong khi: mọi ví dụ 08 §5 là test và pass.
```

## P17 — T2.16 Ma trận test + DoD, T2.9 nếu còn thời gian

```
Chạy DoD MVP2.
Spec: requirements/mvp2/00-scope.md §8 (ma trận người thật, ma trận bot, không chặn nhầm, scraper không JS, load test) và Definition of Done.

Việc: bổ sung test / script còn thiếu cho từng ca trong §8, chạy hết, lập bảng ca nào đạt / chưa đạt kèm bằng chứng. Không sửa spec để ca đó đạt. Kiểm bot-client ≤ 10 KB gzip.
Còn thời gian: T2.9 mã hoá chuỗi automation lúc build (02-anti-forgery.md §3) — bundle không còn chuỗi webdriver, cdc_, __playwright.

Ô "log-only ≥ 1 tuần trên site thật" và "features/labels trên site pilot" sẽ chưa đạt khi chưa có site thật — ghi rõ là chưa đạt, không đánh dấu xong.
```

---

## Luật chung (áp cho mọi prompt)

```
- Đọc requirements/mvp2/00-scope.md §6 và §9 trước khi code. Mọi quyết định MVP1 giữ nguyên trừ khi MVP2 ghi rõ là đổi.
- Quy trình như MVP1: design ngắn → plan → TDD (node:test) → commit theo kiểu feat(server)/feat(client)/test(...).
- Tín hiệu mới: thêm vào TABLE trong packages/bot-server/src/scoring.js với ĐÚNG trọng số / nhóm / họ ở 08 §1. Việc chạy log-only là việc của cấu hình lúc triển khai (weights: { id: 0 }), không hạ trọng số trong code.
- Fail open: thiếu dữ liệu (GeoIP, Redis, danh sách IP) → không sinh tín hiệu, không lỗi, không chặn, beacon vẫn 204.
- Không gọi mạng trong đường xử lý nóng; p95 < 20 ms.
- Không thêm dependency ngoài @maxmind/geoip2-node và ioredis (peer, tuỳ chọn). PoW, clearance, Web Bot Auth dùng node:crypto.
- bot-client ≤ 10 KB gzip sau mỗi thay đổi ở client — kiểm bằng npm run build rồi gzip -9c dist/* | wc -c.
- Không import SDK của nền tảng nào (@shopify/*…).
- Chỗ spec ghi "kiểm tra khi code" (số ASN, URL nguồn, EULA) thì kiểm thật và ghi kết quả vào commit message.
```
