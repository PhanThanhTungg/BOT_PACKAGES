# MVP2 — Kết quả đối chiếu spec với code

> Kiểm ngày 28/11/2026 trên nhánh `refactor/bot-server-structure` (sau commit `ac2df75`). Đối chiếu [00](00-scope.md)–[08](08-scoring.md) với `packages/`, `examples/`, `test/`.
>
> Bằng chứng chạy máy hôm nay: `npm test` → 336 test, 335 pass, 0 fail, 1 skip (`mongo-store`, thiếu `MONGO_URL`; ca Redis thật cũng skip, thiếu `REDIS_URL`). `npm run build` → `bot-client.mjs` 6.098 B gzip, `bot-client.js` 6.163 B gzip.
>
> Có dùng bảng kết quả cũ `docs/mvp2-dod.md` (chạy ngày 14/11/2026, đã xoá ở commit `9ebd8a3`): load test 2 instance, lượt tắt Redis, `bot-matrix` Chrome headless. **Hôm nay không chạy lại** các lượt cần Mongo / Redis / Chrome. Kết quả cũ chỉ được giữ khi code liên quan chưa đổi hành vi.

## Tóm tắt

| Phần | Trạng thái |
|---|---|
| Code package (T2.1–T2.23) | **Xong hết.** Mọi tín hiệu trong bảng 08 §1 đều có, trọng số / nhóm / họ khớp |
| Unit test + e2e trên `express-demo` (raw HTTP) | **Xong** cho mọi phần. Ca `curl_cffi` + session giả từng trượt ngày 14/11 nay **đạt**, nhờ demo siết `/api/login` (xem [Làm khác](#làm-khác-spec)) |
| Load test 2 instance + Redis | **Đạt** ngày 14/11 trên máy local (p95 6,1 ms). Chưa chạy lại |
| Ma trận người thật | **Chủ yếu mô phỏng** (header / sự kiện giả lập). Chưa chạy trên thiết bị / mạng thật |
| Đo PoW trên Android tầm trung | **Chưa đo** |
| Log-only ≥ 1 tuần trên site thật | **Chưa làm** — chưa có site thật |
| Phát hành lên registry cùng số phiên bản | **Chưa đạt**: client `1.0.1`, server `1.0.0` |
| Nhãn từ site pilot | **Phải đợi** site pilot |

**Kết luận:** code MVP2 đã đủ, và mọi kịch bản **mô phỏng được** trong máy đều đạt. **Chưa đạt Definition of Done**: còn thiếu chạy thật (thiết bị, mạng cloud, site pilot), log-only ≥ 1 tuần và phát hành cùng phiên bản. Ngoài ra, **điều kiện bắt đầu MVP2 (00 §2) chưa từng thoả**: MVP1 chưa đạt DoD ([../mvp1/result.md](../mvp1/result.md)) và chưa chạy thật ≥ 4 tuần. MVP2 đã được code trước khi có các điều kiện này.

## Definition of Done (00 §8)

| Mục | Trạng thái | Ghi chú |
|---|---|---|
| Các ma trận đạt trên `express-demo` | Một phần | Mọi ca bot / không chặn nhầm / scraper đều đạt bằng test. Ma trận người thật phần lớn mới mô phỏng. Chưa đo Android. Puppeteer chưa chạy từ AWS / GCP thật. Xem [Ma trận](#ma-trận-00-8) |
| `bot.middleware()` chặn bot ở `/api/login`, kể cả HTTP thô; trình duyệt thật không bị chặn, kể cả form POST; route trong `skip` không bị xét | **Đạt** (phần trình duyệt thật: mô phỏng) | `test/demo-e2e.test.js`, `test/middleware.test.js`. Chưa bấm form POST trên trình duyệt có giao diện |
| `/api/login` dùng `bot.challenge()` cho `unknown` / `suspicious`; dò mật khẩu phân tán gọi `onAuthAttack` | **Đạt** | `demo-e2e`, `test/challenge.test.js`, `test/account-signals.test.js`. Demo đòi PoW với **mọi** loại chưa có clearance, kể cả `human` |
| Mọi tín hiệu mới chạy log-only ≥ 1 tuần trên site thật trước khi bật trọng số | **Chưa** | Chưa có site thật. Hơn nữa, `TABLE` trong `scoring.js` đang để **trọng số đầy đủ** cho mọi tín hiệu MVP2 (`ip.*`, `tz-*`, `form.*`, `api.*`, `auth.*`), không phải 0 như 08 §3 bước 1 yêu cầu |
| 2 instance ổn định với `redis`; tắt Redis không sập; không `redis` vẫn chạy như MVP1 | **Đạt** (14/11, máy local, Docker) | `examples/mongo-store/loadtest.js`: 600 nghìn beacon / 10 phút, p95 6,1 ms, 0 beacon bị bỏ, số liệu khớp. Tắt Redis giữa chừng: vẫn `204`, p95 6,4 ms. Sau đó `shared-state.js` chỉ đổi phần định dạng, không đổi hành vi. Chưa chạy trên hạ tầng thật |
| `bot-client` ≤ 10 KB gzip; hai package phát hành cùng số phiên bản | Một phần | ≤ 10 KB: **đạt** (6,1 KB). Phiên bản: client `1.0.1`, server `1.0.0` — **không cùng số**. Không kiểm được registry: `npm view` trả `401` vì máy không có token, và máy không có `gh` |
| `features` và `labels` đang được ghi, có nhãn từ ≥ 3 nguồn | Một phần | `express-demo`: **đạt** — `examples/express-demo/data/` có `features.jsonl`, `labels.jsonl` (`synthetic`, `internal-human`, `honeypot`), ghi lần cuối ngày 14/11. Site pilot: **chưa có** |

## Ma trận (00 §8)

Ký hiệu: **Đạt** — có test hoặc lượt chạy thật đạt. **Mô phỏng** — đạt bằng header / sự kiện giả lập, chưa chạy trên thiết bị / mạng đó. **Chưa** — chưa kiểm.

### Người thật

| Ca | Kết quả | Bằng chứng / còn thiếu |
|---|---|---|
| Người Việt Nam dùng Chrome Windows (`Asia/Bangkok`) | Mô phỏng | `test/timezone.test.js` |
| iCloud Private Relay | Mô phỏng | `test/ip-reputation.test.js`. MVP2.1 thêm `ip.private-relay` và hạn mức ×10 cho IP relay |
| VPN thương mại server nước khác → tối đa `suspicious` | Mô phỏng | `test/scoring-mvp2.test.js` (ví dụ 08 §5) |
| Tor Browser → tối đa `suspicious` | Mô phỏng | Như trên |
| VDI / cloud desktop → tối đa `suspicious` | Mô phỏng | Như trên. Chưa thử AVD / Windows 365 / Citrix / WorkSpaces thật |
| Dev mở DevTools trên VPN; extension đổi UA → tối đa `suspicious` | Mô phỏng | `test/scoring-mvp2.test.js` |
| Autofill / 1Password / Bitwarden | Mô phỏng | `test/form-browser.test.js` (Chrome headless thật, sự kiện giả lập). Chưa thử extension thật |
| Gõ tiếng Việt bằng Unikey / EVKey | Mô phỏng | IME qua CDP. Chưa thử trên Windows thật |
| Login form POST có cookie `_bds` → nhận nhãn session, không bị challenge | **Làm khác** | Middleware nhận đúng nhãn session (`middleware.test.js`). Nhưng `/api/login` của demo đòi PoW cả với `human` chưa có clearance → người thật **vẫn bị challenge** một lần mỗi 30 phút (`login.html` giải ngầm lúc tải trang) |
| Challenge giải không có UI, ≤ 2 giây trên Android tầm trung | **Chưa** (Android) | Desktop (i5-14600KF, bài 500.000): trung bình 0,57 s, chậm nhất 1,2 s. Chưa đo trên Android |
| Gõ sai mật khẩu 3 lần → không `auth.multi-key-session` | Đạt | `test/account-signals.test.js` |

### Bot

| Ca | Kết quả | Bằng chứng / còn thiếu |
|---|---|---|
| Puppeteer trên AWS / GCP → `bot` | Mô phỏng (mạng) | Chấm điểm: `scoring-mvp2.test.js`. Chrome headless qua CDP thật (`bot-matrix.js`) ra `bot` 100 từ máy local. **Chưa chạy từ AWS / GCP thật** |
| Bot điền form chạy JS | Đạt | `form-browser.test.js`, `form-signals.test.js` |
| Beacon giả bằng `curl` đúng schema | Đạt | `demo-e2e.test.js` |
| Puppeteer và `python-requests` không session gọi `/api/login` → `403` | Đạt | `demo-e2e.test.js` |
| `curl_cffi` giả đủ header Chrome, không session → `unknown` → challenge | Đạt | `demo-e2e.test.js` |
| Dùng lại `X-Bot-Session` từ UA khác → không nhận nhãn | Đạt | `middleware.test.js` (`api.session-mismatch`) |
| UA `GPTBot` từ IP ngoài dải OpenAI → `ua.fake-good-bot` | Đạt | `test/bot-ranges.test.js` |
| Bot xoay proxy dân cư → `ip.asn-hopping` | Mô phỏng | `ip-reputation.test.js`. Chưa thử với proxy dân cư thật |
| `addSignals()` làm session nâng nhãn | Đạt | `test/extra-signals.test.js` |
| `checkRequest()` trên IP cloud không session → `ip.datacenter` | Đạt | `ip-reputation.test.js` |
| `curl_cffi` + solver tạo session giả rồi gọi `/api/login` → phải giải PoW mỗi session, ghi thời gian giải | **Đạt** (từng trượt ngày 14/11) | `demo-e2e.test.js` in số lần băm và thời gian. Ngày 14/11, solver `node:crypto` mất 146 ms cho một bài không session. Ca này đạt vì demo siết login hơn bảng 00 §4, không phải vì package đổi |
| Dò 200 tài khoản từ 200 IP → `auth.route-attack` + `onAuthAttack` | Đạt | `account-signals.test.js` |
| Một session thử 10 tài khoản → `auth.multi-key-session` → `bot` | Đạt | `account-signals.test.js`, `scoring-mvp2.test.js` |

### Không chặn nhầm / scraper không chạy JS

| Ca | Kết quả | Bằng chứng |
|---|---|---|
| Webhook `Stripe/1.0` và `okhttp` trên route trong `skip` → `skipped` | Đạt | `demo-e2e.test.js` |
| Autocomplete 40 request / phút → không `api.burst-*` | Mô phỏng | `demo-e2e.test.js`, `middleware.test.js` |
| `wget -r` / `python-requests` 30 trang HTML → `onNoScriptTraffic`, không chặn | Đạt | `demo-e2e.test.js` (`wget -r` thật), `html-middleware.test.js` |

### Load test

| Ca | Kết quả |
|---|---|
| 2 instance + Redis, 1.000 beacon / giây, 10 phút | Đạt ngày 14/11 (máy local). p95 6,1 ms, mọi request `204`, Σ `pageviews` = số beacon `load`, `dailyStats` khớp |
| Tắt Redis giữa chừng | Đạt ngày 14/11 sau khi sửa (bỏ qua Redis 5 giây sau ≥ 3 lỗi / 1 giây) |
| Hạn mức IP tính trên tổng 2 instance | Đạt (`test/redis.test.js`, cần `REDIS_URL`; hôm nay bị skip) |
| SIGTERM khi đang có lô chờ | Đạt (`mongo-store.test.js`, `close.test.js`) |

## Đã làm đúng spec

### 01 — Uy tín IP & timezone (`signals/ip-reputation.js`)

- GeoLite2 qua `geoip: { asnPath, countryPath }`. Không truyền `geoip` thì tự tải DB-IP Lite theo tháng về `cacheDir`. Kiểm `mtime` mỗi giờ rồi đổi reader; thiếu file thì cảnh báo, không có tín hiệu `ip.*`.
- `data/hosting-asn.json` có đúng 17 ASN của danh sách khởi đầu. Không có 15169, Cloudflare, Akamai, Fastly.
- Dải IP cloud: AWS, GCP, Oracle, DigitalOcean, Linode. Tor exit list (30 phút). Dải IP bot của Google, Bing, Apple, OpenAI (3 loại), Perplexity (2 loại), mỗi 24 giờ, dùng `net.BlockList`.
- `lists` cho đổi URL hoặc tắt (`lists: false`); có `cacheDir`.
- `ip.datacenter`, `ip.tor`, `ip.asn-hopping` (`asns` tối đa 5). `client.tz-utc` / `client.tz-mismatch` so theo offset, tính lại mỗi giờ theo DST. Có `ip.tor` thì bỏ `tz-*`.
- Thứ tự xác thực: chữ ký Web Bot Auth → dải IP → DNS. Chỉ xét agent trong `data/signature-agents.json`, không fetch URL lấy từ header. Middleware không gọi mạng trong đường nóng (`waitDns: false`).

### 02 — Gắn session (`core/sessions.js`, `store/memory.js`)

- `mergeSession` trả `null` khi UA lệch; tăng `stats.sessionMismatch`; beacon bị bỏ.
- `usable()` so UA và ASN (khi có GeoIP) cho middleware, `getVerdict({ ua, ip })` và challenge.
- T2.9: `build.js` mã hoá chuỗi automation bằng XOR theo phiên bản + base64. `client-strings.test.js` xác nhận bundle không còn `webdriver`, `cdc_`, `__playwright`.

### 03 — PoW & clearance (`core/challenge.js`, `adapters/express.js`, client `challenge.js`)

- Giao thức kiểu ALTCHA, dùng `node:crypto`. Salt 24 ký tự hex. Chống dùng lại theo `challenge` (có Redis thì `SET NX`). Bài hết hạn sau 5 phút.
- Token `{ sid, ua, asn, ip?, exp }` + HMAC. Gắn IP khi không có session **hoặc** khi IP là datacenter. TTL 30 / 10 phút. Có cookie `_bdk` và header `X-Bot-Clearance`.
- Độ khó 50.000 / 500.000; bài `human` chỉ cho session `human` đã mở ≥ 10 giây (giờ server).
- `clearanceSecret` nhận mảng để xoay khoá; không có khoá thì route trả `404` và `cleared` luôn `false`.
- Client: `bot.challenge()` thử lại khi gặp `retryAfter` (2 lần), rồi xin bài không session; bị `403` thì giải lại một lần không session. Giải trong Worker; không có `crypto.subtle` / Worker thì trả `false`.

### 04 — Bẫy form (client `form.js`, server `formSignals`)

- `protectForms(selector, { mode })`, `formType` lấy từ `data-bot-form` / `name` / `id`. Ô bẫy `bd_xxxxxx` ẩn ngoài màn hình, `tabindex=-1`, `autocomplete=off`, kèm thuộc tính để 1Password / LastPass / Bitwarden bỏ qua.
- Beacon `form` gồm `formType`, `hp`, `fillMs`, `trusted`, `filled`. `mode: 'block'` thì `preventDefault`.
- Server: `form.honeypot`; `form.untrusted-fill`; `form.fast-submit` chỉ khi đã có một trong hai tín hiệu trên. Form `login` chỉ xét honeypot.
- Demo `/signup` bỏ request có `bd_*` mang giá trị (trả `204`).

### 05 — Tín hiệu tài khoản (`core/auth-attack.js`)

- `reportOutcome(req, { ok, key })` không throw, không chờ. Không có `req.bot` thì báo `onError` một lần.
- Chỉ giữ `sha256(siteId + key viết thường)`; có Redis thì `SADD` + `EXPIRE` + `SCARD` bằng một script Lua.
- Đủ 4 tín hiệu với đúng ngưỡng, cửa sổ và nhóm; `authThresholds`, `authKey`; `onAuthAttack` tối đa 1 lần / route / 15 phút.

### 06 — Nhãn & đặc trưng (`features.js`, demo `features.js`, `labels.js`)

- `toFeatures()` là hàm thuần, không trả IP, `visitorId`, `path`, `referrer`. Có `featureVersion`, `headerBits`, `headerSig` (chỉ header do trình duyệt sinh ra).
- Job mẫu: session nghỉ 30 phút → đúng 1 bản ghi; lấy 100% session `≠ human` hoặc có nhãn, 10% `human` còn lại; ghi `sampleRate`.
- Nhãn `synthetic` (`bot-matrix.js`), `internal-human` (`/qa.html`, theo `visitorId`), `honeypot` (tự động).
- `weekly-stats.js` in đủ 4 số liệu của 06 §4.

### 07 — Hạ tầng (`store/shared-state.js`, `examples/mongo-store`)

- Option `redis` (peer dependency `ioredis`): bộ đếm `RateLimiterRedis`; cờ bẫy / flood / chống dùng lại bằng `SET PX`. Không truyền `redis` thì chạy như MVP1.
- Mọi lệnh Redis tối đa 50 ms. Lỗi thì dùng RAM / coi như không có cờ.
- `bot.close()` xả hàng đợi; demo gọi khi nhận SIGTERM.
- `examples/mongo-store`: `bulkWrite` không thứ tự với `$inc` / `$min` / `$max`, giới hạn `asns`, nâng nhãn bằng `findOneAndUpdate` với `typeRank: { $lt }`, `dailyStats` theo ngày `firstSeen`.

### 08 — Chấm điểm (`scoring.js`)

- Mọi id ở 08 §1 có trong `TABLE`, đúng trọng số và nhóm. Có họ `tz`; có `ip.tor` thì bỏ `tz-*`.
- `extraSignals` + `addSignals()` + `checkRequest({ signals })`. Id chưa khai hoặc trùng id của package thì bị bỏ và báo `onError`.
- Toàn bộ ví dụ 08 §5 là test (`scoring-mvp2.test.js`).

### 00 §4 — `middleware()` (`core/requests.js`)

- `skip` → `skipped`; `checkRequest` → luật trên request; `api.burst-session` / `api.burst-ip` (120 / 600, `apiRateLimit` nhận object, hàm hoặc `null`); session lấy từ `X-Bot-Session` hoặc `_bds`; `unknown` + `api.no-session`; `cleared`. Tín hiệu request không ghi vào session. `req.bot` không bao giờ `null`, kể cả khi lỗi.
- `html: true`: chỉ xét `GET` có Accept HTML; ≥ 20 trang / 10 phút mà không có beacon → `onNoScriptTraffic` + `html.no-beacon`. `html: { cookie: true }` → cookie `_bdc` + `html.no-cookie`.

## Làm khác spec

| Spec | Code | Đánh giá |
|---|---|---|
| 01 §6: chữ ký Web Bot Auth sai / hết hạn → `ua.fake-good-bot` | `agent.signature-invalid` (trọng số 0), rồi xét tiếp như không ký. Site không khai `origins` thì không xét chữ ký | Đổi theo spec **MVP2.1** (03 §2); README ghi ở mục "Thay đổi hành vi". Spec MVP2 01 §6 chưa được sửa theo |
| 00 §4: `human` được qua `/api/login` không cần clearance | Demo đòi clearance với **mọi** loại chưa cleared, kể cả `human` (`server.js`, hàm `guard`). `login.html` giải PoW ngầm lúc tải trang | Có chủ đích: session `human` tạo được bằng beacon giả, nên không đòi PoW thì bot vào thẳng. Đánh đổi: người thật luôn giải một bài mỗi 30 phút. Nên đưa vào README / spec làm khuyến nghị cho route login |
| 03 §1: mỗi 10 lời giải đúng từ một IP → ×2, trần 5.000.000 | ×2 theo `⌊a/10⌋ + ⌊b/50⌋` (a = lời giải không phải session `human`, b = lời giải của session `human`), trần **1.000.000**. IP relay không đếm | Nhẹ tay hơn với người thật sau CGNAT. Đã ghi `shortcut:` "chưa đo trên Android thật, đo rồi chỉnh" |
| 03 §1: hạn mức `/bd/c` 120 / IP / 10 phút | Hai lớp: lớp chung ×5 (600) cho mọi lượt, lớp gốc 120 cho lượt không phải session `human` cùng UA. Relay ×10 | Theo MVP2.1 01 §2 |
| 03 §3: clearance không session dùng được tới hết hạn | Thêm: tối đa 20 lượt dùng mỗi token (`ANON_USES`); token gắn cả `siteId` | Chặt hơn spec. Đã ghi `ponytail:` |
| 07 §1: dùng `insuranceLimiter` của `rate-limiter-flexible` | Tự fallback sang bản memory trong `limiter()`, timeout 50 ms ngay trong package, ngắt Redis 5 giây sau ≥ 3 lỗi / giây | Có lý do ghi ở đầu `shared-state.js`: insurance đếm đôi khi lỗi tới muộn. Load test đầu tiên trượt (p95 177 ms) nên mới thêm phần ngắt |
| 01 §1: dải IP cloud gồm Azure Service Tags | Không có Azure mặc định (URL đổi mỗi tuần); bên dùng tự mirror qua `lists.cloudRanges.azure` | Giới hạn có ghi lý do. Azure vẫn bị bắt qua ASN 8075 |
| 02 §1: bộ đếm "bị bỏ" theo lý do `session-mismatch` | `stats.sessionMismatch` riêng, cạnh `stats.dropped` | Đúng ý |
| 05 §2: TTL bộ đếm theo key ≤ 1 giờ | 10–15 phút | Ngắn hơn, đúng ý |
| 00 §6: phụ thuộc mới chỉ `@maxmind/geoip2-node`, `ioredis` | Đúng. Demo thêm dev dependency `puppeteer-core`, `playwright-core`, `patchright-core` cho ma trận bot | Không ảnh hưởng package |
| Ngoài MVP2 | Đã có code MVP2.1 (Private Relay, `touch-mismatch`, `state-changed`, `click-teleport`, agent) và MVP3 shadow (`bx`). Các tín hiệu này để trọng số 0 | Không đổi nhãn của các ca MVP2 |

## Chưa làm

- [ ] **Log-only ≥ 1 tuần trên site thật** (DoD). Cần thêm: cấu hình hoặc khuyến nghị đặt trọng số 0 cho tín hiệu MVP2 lúc triển khai đầu. Hiện package bật sẵn trọng số đầy đủ (08 §3 bước 1).
- [ ] **Phát hành hai package cùng số phiên bản** (client `1.0.1` ≠ server `1.0.0`). Kiểm lại registry bằng token GitHub.
- [ ] **Đo PoW trên Android tầm trung** (mục tiêu ≤ 2 giây với bài 500.000). Kết quả có thể buộc hạ `challengeDifficulty.suspicious`.
- [ ] **Ma trận người thật trên thiết bị / mạng thật**: NordVPN / Proton, Tor Browser, iCloud Private Relay, một VDI (AVD / Windows 365 / Citrix / WorkSpaces), 1Password / Bitwarden, Unikey / EVKey trên Windows, form POST trên trình duyệt có giao diện.
- [ ] **Puppeteer chạy từ AWS / GCP thật** (hiện mới chạy từ máy local). Chạy `bot-matrix.js` theo lịch **qua nhiều mạng** (06 §1, chống rò nhãn qua ASN). Hiện chỉ có lượt chạy ngày 14/11 từ một máy.
- [ ] **Proxy dân cư xoay IP thật** → `ip.asn-hopping`.
- [ ] **06 §2 phản hồi của chủ site** ("Đúng là bot" / "Không phải bot"): demo không có màn hình đơn / form bị gắn cờ, nên không có nhãn `merchant`. `weekly-stats.js` đã đọc được nhãn này nếu có.
- [ ] **06 GDPR**: demo chưa có ví dụ xoá `features` / `labels` theo người yêu cầu (test case 06).
- [ ] Nhãn `cancel-fraud` / `completed-order`: demo không có hệ thống đơn hàng. Đây là việc của bên dùng.
- [ ] **Lỗi nhỏ phát hiện khi kiểm**: `form.js` gọi thẳng `crypto.randomUUID()`, vốn chỉ có trên HTTPS. Trên trang HTTP, lệnh này ném lỗi bên trong `try` → **`protectForms()` âm thầm không cài bẫy**. `index.js` đã có hàm UUID dự phòng nhưng `form.js` không dùng.
- [ ] Ghi vào ma trận bot: beacon giả gửi bằng `fetch()` của Node chỉ ra `suspicious` (undici tự thêm `sec-fetch-mode` và `accept-language: *`), không phải `bot` như `curl` (phát hiện ngày 14/11, chưa có ca kiểm).
- [ ] Bảng kết quả DoD từng có ở `docs/mvp2-dod.md` đã bị xoá. File này thay cho bảng đó.

## Phải đợi

| Việc | Đợi gì |
|---|---|
| Log-only ≥ 1 tuần, rồi bật trọng số theo 08 §3 | Site thật |
| `features` / `labels` từ site pilot, nhãn `merchant` | Site pilot có màn hình đơn / form bị gắn cờ |
| Điều kiện bắt đầu MVP2 (00 §2): MVP1 đạt DoD, chạy thật ≥ 4 tuần | Xem [../mvp1/result.md](../mvp1/result.md) |
| Đo PoW trên Android, ma trận người thật trên thiết bị | Thiết bị Android tầm trung, máy Windows có Unikey / EVKey, tài khoản VPN / VDI |
| Chạy `bot-matrix.js` từ AWS / GCP, proxy dân cư | Tài khoản cloud, proxy dân cư |
| Phát hành registry | Token GitHub Packages |
| Loại `type` riêng cho AI agent mua hộ (00 §11) | Quyết định sản phẩm. Hiện dùng `good-bot` + `agent: true` (MVP2.1) |
| CrowdSec / dịch vụ phát hiện proxy dân cư (00 §11) | Số liệu `ip.*` thật để đánh giá chi phí |
| Gợi ý `thresholds` theo site (00 §11) | Số liệu gắn nhầm thật |

## Không kiểm trong lần này

- Không chạy lại load test, lượt tắt Redis, test Mongo / Redis thật (thiếu `MONGO_URL` / `REDIS_URL`), và `bot-matrix.js`. Các kết quả đó lấy từ bảng cũ ngày 14/11.
- Không kiểm được registry (thiếu token).
- Không đọc từng dòng `web-bot-auth.js` và phần tải danh sách trong `ip-reputation.js`. Chỉ dựa vào test (`web-bot-auth.test.js`, `ip-reputation.test.js`, `bot-ranges.test.js`, `cloud-geo.test.js`) đều pass.
