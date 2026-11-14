# MVP2 — Kết quả ma trận test & Definition of Done

Đối chiếu [requirements/mvp2/00-scope.md §8](../requirements/mvp2/00-scope.md#8-kiểm-thử--definition-of-done). Ngày chạy: 2026-11-14, Node 22.22, Chrome headless (Linux), Mongo 7.0.14 + Redis 7 (docker, cùng máy).

Ký hiệu: **ĐẠT** — có test / lượt chạy đạt; **ĐẠT (mô phỏng)** — đạt bằng header / sự kiện giả lập đúng hành vi client, chưa chạy trên thiết bị / mạng thật đó; **CHƯA ĐẠT** — chạy ra kết quả khác kỳ vọng; **CHƯA KIỂM** — chưa có điều kiện chạy.

Test `node:test` ở `test/`. Lệnh: `npm test` (thêm `MONGO_URL=… REDIS_URL=…` để chạy test Mongo / Redis thật). Lượt cuối có Mongo + Redis thật: 204 test, 203 pass, 0 fail, 1 todo (ca CHƯA ĐẠT bên dưới); chạy 5 lần liền đều xanh.

## Ma trận người thật (kỳ vọng `human`, trừ ca ghi chú)

| Ca | Kết quả | Bằng chứng |
|---|---|---|
| Người Việt Nam dùng Chrome Windows | ĐẠT (mô phỏng) | `timezone.test.js` "Windows VN dùng Asia/Bangkok không bị tz-mismatch"; `server-signals.test.js` "trình duyệt thật … không tín hiệu UA / header"; `client-signals.test.js` "trình duyệt thật: không tín hiệu client" |
| iCloud Private Relay | ĐẠT (mô phỏng) | `ip-reputation.test.js` "ASN hosting → ip.datacenter; Private Relay / Google 15169 / ISP / IP lạ → không" |
| VPN thương mại (NordVPN / Proton) server nước khác — tối đa `suspicious` | ĐẠT (mô phỏng) | `scoring-mvp2.test.js` 08 §5 (60, `suspicious`); `timezone.test.js` "NordVPN DE" |
| Tor Browser — tối đa `suspicious` | ĐẠT (mô phỏng) | `scoring-mvp2.test.js` 08 §5 (40, `suspicious`); `timezone.test.js` "Tor + UTC" |
| VDI / cloud desktop (AVD, Windows 365, Citrix, WorkSpaces) — tối đa `suspicious` | ĐẠT (mô phỏng) | `scoring-mvp2.test.js` 08 §5 VDI (80, `suspicious`); test bắt buộc 08 §2 (mọi tổ hợp môi trường + 1 trực tiếp 30) |
| Dev mở DevTools trên VPN — tối đa `suspicious` | ĐẠT (mô phỏng) | `scoring-mvp2.test.js` "extension đổi UA / dev mở DevTools trên VPN" |
| Extension đổi UA — tối đa `suspicious` | ĐẠT (mô phỏng) | như trên (họ `ua` chỉ tính một: 60, `suspicious`) |
| Autofill / 1Password / Bitwarden | ĐẠT (mô phỏng) | `form-browser.test.js` (Chrome headless thật) "trình quản lý mật khẩu điền (sự kiện untrusted) rồi Enter …"; chưa thử extension 1Password / Bitwarden thật |
| Gõ tiếng Việt bằng Unikey / EVKey | ĐẠT (mô phỏng) | `form-browser.test.js` "người thật gõ form liên hệ (có IME tiếng Việt)" — IME qua CDP, chưa thử Unikey / EVKey thật trên Windows |
| (`express-demo`) login form POST có cookie `_bds` → nhãn session, không challenge | ĐẠT (mô phỏng) | `middleware.test.js` "session hợp lệ qua X-Bot-Session hoặc cookie _bds → nhãn session (human)", "mount Express: req.ip, cookie…". Chưa bấm form trên trình duyệt có giao diện |
| Trình duyệt thật bị đòi challenge → giải xong không thấy UI, ≤ 2 giây trên Android tầm trung | CHƯA KIỂM (Android) | Desktop: Chrome 156, i5-14600KF, bài 500.000 — TB 0,57 s, chậm nhất 1,2 s (README bot-server). `challenge.test.js`, `client-beacon.test.js` "bot.challenge() … giải trong Worker". **Chưa đo trên Android tầm trung** |
| Gõ sai mật khẩu của mình 3 lần → không `auth.multi-key-session` | ĐẠT | `account-signals.test.js` "người thật gõ sai mật khẩu 3 lần …" |

## Ma trận bot (kỳ vọng `bot`, trừ ca ghi chú)

| Ca | Kết quả | Bằng chứng |
|---|---|---|
| Puppeteer trên AWS / GCP | ĐẠT (mô phỏng mạng) | `scoring-mvp2.test.js` 08 §5 (100, `bot`). Chrome headless qua CDP thật trên `express-demo` (`bot-matrix.js`, 4 kích thước cửa sổ): cả 4 session `bot` 100 (`ua.headless`, `client.webdriver`, `client.headless-renderer`) — chạy từ máy local, chưa chạy từ AWS / GCP |
| Bot điền form chạy JS | ĐẠT | `form-browser.test.js` "Puppeteer điền mọi input (kể cả ô bẫy) rồi submit → hp true"; `form-signals.test.js` → `bot` |
| Beacon giả bằng `curl`, payload đúng schema | ĐẠT | `demo-e2e.test.js` "beacon giả bằng curl (đúng schema, UA Chrome) → session bot" |
| (`express-demo`) Puppeteer và `python-requests` không session gọi `/api/login` → `403` | ĐẠT | `demo-e2e.test.js` "python-requests (UA Chrome) và Puppeteer headless … → 403" |
| `curl_cffi` giả đủ header Chrome, không session → `unknown` → challenge | ĐẠT | `demo-e2e.test.js` "curl_cffi giả đủ header Chrome, không session → 401 { challenge }"; `scoring-mvp2.test.js` (middleware thật: `unknown`, 0) |
| Dùng lại `X-Bot-Session` của trình duyệt thật từ UA khác → không nhận nhãn | ĐẠT | `demo-e2e.test.js`; `middleware.test.js` "session từ UA khác → … api.session-mismatch" |
| UA `GPTBot` từ IP ngoài dải OpenAI → `ua.fake-good-bot` | ĐẠT | `bot-ranges.test.js` "GPTBot từ dải OpenAI → verified …; từ VPS → ua.fake-good-bot" |
| Bot xoay proxy dân cư theo request → `ip.asn-hopping` | ĐẠT (mô phỏng) | `ip-reputation.test.js` "3 ASN trong một session → ip.asn-hopping" |
| Tín hiệu bên dùng qua `addSignals()` làm session nâng nhãn | ĐẠT | `extra-signals.test.js` "addSignals sau beacon → chấm lại, nâng nhãn, onSessionChange đúng 1 lần" |
| `checkRequest()` trên IP cloud không session → `ip.datacenter` | ĐẠT | `ip-reputation.test.js` "… checkRequest cũng có ip.*" |
| (`express-demo`) `curl_cffi` + solver tạo session giả rồi gọi `/api/login` → phải giải PoW mỗi session, ghi thời gian giải | **CHƯA ĐẠT** | `demo-e2e.test.js` (todo): beacon giả đủ header Chrome, không gửi giá trị client → session `human` → `/api/login` cho qua **không cần PoW** (bảng 00 §4: `human` được qua). Khi bị đòi PoW (không session, bài 500.000), solver `node:crypto` (≈ native) giải trong 146 ms (280.803 lần băm) |
| Dò 200 tài khoản từ 200 IP → `auth.route-attack` + `onAuthAttack` | ĐẠT | `account-signals.test.js` "200 tài khoản từ 200 IP, sai 95% …" |
| Một session thử 10 tài khoản → `auth.multi-key-session` → `bot` | ĐẠT | `account-signals.test.js` "một session thử 10 tài khoản …"; `scoring-mvp2.test.js` (70, `bot`) |

## Không chặn nhầm

| Ca | Kết quả | Bằng chứng |
|---|---|---|
| Webhook giả lập (UA `Stripe/1.0`) và client mobile (`okhttp`) trên route trong `skip` → `skipped` | ĐẠT | `demo-e2e.test.js` |
| Trình duyệt thật gõ autocomplete 40 request / phút vào `/api/search` → không `api.burst-*` | ĐẠT (mô phỏng) | `demo-e2e.test.js`; `middleware.test.js` "autocomplete 40 req/phút không dính api.burst-*" |

## Scraper không chạy JS

| Ca | Kết quả | Bằng chứng |
|---|---|---|
| `wget -r` / `python-requests` tải 30 trang HTML → `onNoScriptTraffic`, không request nào bị chặn | ĐẠT | `demo-e2e.test.js` (`wget -r` thật trên `express-demo`); `html-middleware.test.js` |

## Load test

| Ca | Kết quả | Bằng chứng |
|---|---|---|
| 2 instance + Redis, 1000 beacon/giây, 10 phút: p95 < 20 ms, không mất tín hiệu, `dailyStats` khớp | ĐẠT | `examples/mongo-store/loadtest.js`, 2 process + Mongo + Redis cùng một máy: 599.990 beacon / 600 s, 180.435 session; p95 ở server 6,1 ms (p50 3,0, p99 18,0); mọi request `204`; 0 beacon bị bỏ; Σ `pageviews` 389.794 = số beacon `load`; Σ `client.webdriver` 19.406 = số beacon mang webdriver; `dailyStats` khớp `sessions` (human 161.862, bot 18.573) |
| Tắt Redis giữa load test → vẫn `204`, rate limit sang bản memory | ĐẠT (sau khi sửa) | `MID_CMD="docker pause bd-redis"`, 60 s: mọi request `204`, số liệu khớp; p95 6,4 ms, p99 52 ms. Lượt đầu **trượt** (p95 177 ms: mỗi lệnh Redis chờ đủ 50 ms, `collect` gọi 3 lệnh nối tiếp) → sửa ở `shared-state.js`: ≥ 3 lỗi / 1 giây thì bỏ qua Redis 5 giây (commit `f4499ef`, `1ef61a6`) |
| Rate limit theo IP khi traffic chia đều 2 instance → ngưỡng tính trên tổng | ĐẠT | `redis.test.js` "Redis thật: hạn mức và cờ dùng chung giữa 2 instance…" (`REDIS_URL`) |
| SIGTERM khi đang có lô chờ → xử lý hết rồi mới thoát | ĐẠT | `mongo-store.test.js` "đóng khi còn lô chờ (SIGTERM)…"; `close.test.js`; load test gửi SIGTERM cho cả 2 instance trước khi kiểm số |

## Definition of Done

| Mục | Kết quả |
|---|---|
| Các ma trận trên đạt trên `express-demo` | **CHƯA ĐẠT** — còn ca `curl_cffi` + session giả (CHƯA ĐẠT), Android (CHƯA KIỂM); nhiều ca chỉ mới đạt mức mô phỏng |
| `express-demo` dùng `bot.middleware()` chặn bot ở `/api/login`, kể cả HTTP thô không session; trình duyệt thật không bị chặn, kể cả form POST; route trong `skip` không bị xét | ĐẠT (phần trình duyệt thật: mô phỏng) |
| `/api/login` dùng `bot.challenge()` cho `unknown` / `suspicious`, không CAPTCHA bên thứ ba; dò mật khẩu phân tán gọi `onAuthAttack` | ĐẠT |
| Mọi tín hiệu mới đã chạy log-only ≥ 1 tuần trên site thật trước khi bật trọng số | **CHƯA ĐẠT** — chưa có site thật |
| `bot-server` chạy 2 instance ổn định với `redis`; tắt Redis không sập; không `redis` vẫn chạy như MVP1 | ĐẠT (máy local, Mongo / Redis docker) — load test 10 phút + lượt tắt Redis ở trên; `npm test` không `REDIS_URL` vẫn xanh |
| `bot-client` ≤ 10 KB gzip; hai package phát hành lên registry private cùng số phiên bản | ≤ 10 KB: **ĐẠT** (`bot-client.js` 4.426 B, `bot-client.mjs` 4.376 B gzip; `client-strings.test.js`). Phát hành registry: **CHƯA ĐẠT** — chưa publish |
| `features` và `labels` đang được ghi trên `express-demo` / site pilot, có nhãn từ ≥ 3 nguồn | `express-demo`: **ĐẠT** (lượt chạy 2026-11-14: `synthetic` ×5, `internal-human` ×1, `honeypot` ×1; 7 bản ghi features). Site pilot: **CHƯA ĐẠT** — chưa có site pilot |

## Ngoài §8

- T2.9 mã hoá chuỗi automation: bundle không còn `webdriver`, `cdc_`, `__playwright`… (`client-strings.test.js`), vẫn phát hiện đúng sau khi giải mã.
- Phát hiện khi chạy: beacon giả gửi bằng `fetch()` của Node (undici tự thêm `sec-fetch-mode: cors`, `accept-language: *`) chỉ ra `suspicious` 40 (`header.no-client-hints`), không phải `bot` như `curl`. Không thuộc ca nào của §8; ghi lại để thêm vào ma trận bot.
