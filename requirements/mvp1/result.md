# MVP1 — Kết quả đối chiếu spec với code

> Kiểm ngày 28/11/2026 trên nhánh `refactor/bot-server-structure` (commit `7223293`). Đối chiếu [00](00-scope.md)–[06](06-scoring.md) với `packages/`, `examples/express-demo`, `test/`.
> Bằng chứng chạy máy: `npm run build` → `bot-client.mjs` 6.098 B gzip, `bot-client.js` 6.163 B gzip; `npm test` → 336 test, 335 pass, 0 fail, 1 skip (`mongo-store`, thiếu `MONGO_URL`; ca Redis thật cũng skip vì thiếu `REDIS_URL`).

## Tóm tắt

| Phần | Trạng thái |
|---|---|
| Code cả hai package (01–06) | **Xong.** Mọi tín hiệu trong bảng 06 đều có, trọng số / nhóm / họ khớp. Code đã đi xa hơn MVP1 (MVP2, 2.1, 3 shadow) |
| Unit test (`node:test`) | **Xong** cho tín hiệu server, scoring, validate payload, `memoryStore`, bẫy, beacon client |
| Ma trận người thật trên trình duyệt / thiết bị thật | **Chưa có bằng chứng** — chưa có bản ghi kết quả nào |
| Ma trận bot | **Một phần** — `bot-matrix.js` chạy được 5 ca, thiếu nhiều ca spec yêu cầu, và chưa tự kiểm ra `bot` |
| Trang demo SPA / trang có thư viện `dispatchEvent` | **Chưa làm** |
| Lighthouse bật / tắt client | **Chưa có bản ghi** |
| Pilot ≥ 2 tuần + chỉ số báo động gắn nhầm | **Phải đợi** site pilot; chưa có script tính đúng chỉ số này |

**Kết luận:** phần code của MVP1 đã đủ. **Chưa đạt Definition of Done**: các mục còn lại đều là kiểm thử trên trình duyệt / thiết bị thật và chạy pilot, chưa có bằng chứng nào được ghi lại.

## Definition of Done (00 §9)

| Mục | Trạng thái | Ghi chú |
|---|---|---|
| `express-demo`: cài 2 package từ registry private, mount 2 route, beacon về đều, `getVerdict()` trả nhãn đúng | Một phần | Mount route, beacon và `getVerdict` đều chạy (`test/demo-e2e.test.js`). Nhưng demo lấy package qua **npm workspace** (link source trong repo), không cài từ GitHub Packages. Cần thử một lần cài từ registry trong một thư mục ngoài workspace |
| Hai ma trận đạt trên `express-demo` | Chưa | Xem [Ma trận người thật](#ma-trận-người-thật) và [Ma trận bot](#ma-trận-bot) |
| Không import SDK nền tảng | **Đạt** | `test/no-platform-sdk.test.js` chặn `@shopify/`, `@woocommerce/`, `@bigcommerce/` |
| Client ≤ 10 KB gzip, có cả ESM lẫn IIFE | **Đạt** | ~6,1 KB gzip mỗi bản, kể cả phần MVP2/3. `build.js` báo lỗi nếu vượt 10 KB. Không xuất source map |
| Pilot ≥ 2 tuần, chỉ số báo động ≤ 0,1% | Phải đợi | Cần site pilot. Xem [Pilot](#pilot--chỉ-số-báo-động) |

## Đã làm đúng spec

### 01 — Script client (`packages/bot-client/src/index.js`)

- Nạp được bằng ESM `init()` và IIFE đọc `data-*` của thẻ script (`iife.js`). Thiếu `endpoint` / `siteId` thì không làm gì.
- `visitorId` (localStorage), `sessionId` (sessionStorage) có prefix `_bd_`, storage lỗi thì dùng ID tạm. Có fallback UUID v4 khi trình duyệt không có `crypto.randomUUID` (trang HTTP, trình duyệt cũ).
- Beacon `load` / `leave` / `load-leave`; `sendBeacon` rồi fallback `fetch keepalive`; gửi `text/plain`, không retry.
- Prerender, tab nền, bfcache, SPA (Navigation API `currententrychange` + `popstate` + `bot.pageview()`), bỏ qua khi chỉ đổi hash / query.
- `path` không có query string. Chặn chạy hai lần bằng cờ `self.__bd`. Mọi lỗi bị nuốt.
- Consent: `consent()` false → không ghi localStorage; `requireConsent` → không chạy.

### 02 — Tín hiệu client (`signals.js`, `behavior.js`, server `signals/client.js`)

- Có đủ C1, C2 (biến thể theo spike 13/11/2026), C3 (10 tín hiệu), C3d (`tampered-api`, `worker-mismatch`, `worker-ua-mismatch`, `tampered-render` = 0), C5 (4 tín hiệu hành vi).
- Ngoại lệ mobile / iOS / WebView / in-app (FB, Instagram, Zalo, Line) đã áp cho `no-window-chrome`, `no-plugins`, `no-browser-ui`.
- Worker chạy trong idle, có timeout 500 ms, lỗi / CSP chặn thì không có tín hiệu (fail open).
- `no-leave` chỉ xét khi `lastSeen` đã cũ ≥ 60 giây, và được xét lại trong `getVerdict()`.

### 03 — Ingest (`core/beacons.js`, `core/payload.js`, `adapters/express.js`)

- Có đủ 8 bước, đúng thứ tự (kiểm site **trước** giới hạn tần suất). CORS và preflight; body tối đa 8 KB → `413`; ajv với `removeAdditional`; `resolveSite` cache cả `null` bằng LRU; giới hạn khoá theo `ip + siteId`; đếm riêng beacon lỗi (60/phút/IP); `server.origin-mismatch`; trả `204` ngay; hàng đợi `maxQueue` (mặc định 10.000).
- `onRateLimit` tối đa 1 lần / IP / phút, cờ `rate.ip-flood` lưu 1 giờ. Beacon lệch Origin không ghi cờ.
- Tự kiểm `trust proxy` (`core/proxy-trust.js`): > 50% IP private → `onError` và tắt mọi thứ theo IP; đủ 1.000 mẫu bình thường thì chốt. Chuẩn hoá `::ffff:`, gom IPv6 về /64.
- `collect()` không bao giờ throw. Lỗi từ store / hook đi qua `onError`.
- Load test 1.000 beacon với `memoryStore`: p95 < 20 ms (`test/server.test.js:263`).

### 04 — Tín hiệu server (`signals/server.js`)

- UA xét theo đúng thứ tự spec; dùng `isbot`; danh sách AI crawler sinh từ `ai-robots.json` (`scripts/ai-robots.js`); loại trừ Electron.
- Có đủ 7 luật header và `server.origin-mismatch`, cùng ngoại lệ iOS / WebView và trang HTTP có khai trong `origins`.
- Xác thực DNS: reverse rồi forward, timeout 1.500 ms, cache 24 giờ / 1 phút, gộp các lượt tra trùng đang chạy, không nhận `googleusercontent.com`.
- Có đủ 5 tín hiệu tần suất, gồm `single-page-sessions` theo IP + UA với điều kiện không có `leave`.

### 05 — Link bẫy (`trap.js`, `trapHit`, adapter `trap`)

- Link do JS chèn trỏ tới `<trapPath>/<siteId>/<sessionId>`, ẩn ngẫu nhiên 1 trong 3 cách, có `aria-hidden` và `tabindex=-1`.
- Adapter bỏ qua prefetch, preview, `cross-site` và `Sec-Fetch-Dest` khác `document`. Luôn trả `404` rỗng kèm `no-store`.
- Cờ session (UUID, phải khớp UA) và cờ IP + UA (TTL 24 giờ; không có UA thì 1 giờ). Bot tốt đã xác thực có `verified: true`, không bị gắn cờ. `source` ∈ `js` / `static` / `robots`.
- `express-demo` có link tĩnh trong `index.html` và bẫy robots.txt (`/bd/t/demo/r`). README hướng dẫn cả hai.

### 06 — Chấm điểm (`scoring.js`, `core/sessions.js`)

- `TABLE` khớp bảng 06 về trọng số và nhóm. Họ `ua`, `tamper`, `pageviews` khớp.
- Luật `bot`: `score ≥ 70` **và** `directScore ≥ 40` **và** (≥ 2 họ trực tiếp, hoặc một tín hiệu trực tiếp ≥ 70). Ghi đè được bằng `weights` và `thresholds` (cả `directFamilies`).
- Nhãn chỉ được nâng (`raiseType`). Lần phân loại đầu gọi `onSessionChange(session, null)`.

## Làm khác spec

| Spec | Code | Đánh giá |
|---|---|---|
| 00 §8: `src/schema.js`, `src/signals.js`, `src/store-memory.js`, `src/express.js` | Server chia thành `core/` (beacons, payload, sessions, proxy-trust, net), `signals/`, `store/`, `adapters/express.js` | Chỉ khác cách xếp thư mục, không đổi hành vi |
| 03 bước 1: CORS cho `Origin` thuộc `origins` **của site đó** | Chấp nhận `Origin` của **bất kỳ site nào** đã tra gần đây (`corsAllowed`), vì preflight không có body nên không biết `siteId` | Lỏng hơn spec, chỉ ảnh hưởng bên dùng nhiều site. `server.origin-mismatch` vẫn xét đúng theo từng site. Đã ghi `ponytail:` trong `adapters/express.js` |
| 03 bước 3: validate đủ các trường trong 01 §6 | `signals` để tự do (`type: object`); server tự kiểm kiểu từng khoá khi đọc | Chấp nhận được (body ≤ 8 KB). Đã ghi `ponytail:` trong `core/payload.js` |
| 03: tự kiểm `trust proxy` trên cửa sổ 1.000 beacon | Phải đủ 100 mẫu mới được tắt; đổi hạ tầng mà không restart thì không xét lại | Thêm biện pháp chống tắt nhầm lúc khởi động. Đã ghi `ponytail:` |
| 04 §3: mọi beacon có UA bot tốt đều chờ DNS | Tối đa 4 lượt chờ DNS cùng lúc. Lượt vượt mức nhận `verify.unknown` ngay, DNS tra ngầm, và beacon đó **không được chấm lại** khi DNS xong | Chống bot giữ hết worker. Giới hạn: Googlebot thật gửi dồn có thể bị gắn `declared-bot` cho tới beacon kế tiếp |
| 05: chưa nói tới giới hạn tần suất trên route bẫy | Có hạn mức riêng `rl-trap` (600/phút/IP/site), và chặn IP gửi dồn `siteId` lạ | Thêm, không trái spec |
| 01 §3: bfcache / SPA chỉ gửi phần tín hiệu rẻ | Gửi lại `env` đã có, gồm cả kết quả tín hiệu nặng đã đo (không đo lại WebGL) | Tốt hơn spec: page view mới vẫn mang tín hiệu nặng |
| 05: link bẫy ngẫu nhiên mỗi page view | Chỉ chèn ở page view đầu của lần tải trang; đổi route SPA không chèn lại | Với site nhiều trang (MPA) thì đúng spec. Với SPA thì cả session chỉ có một link |
| 00 §7: phụ thuộc server gồm `isbot`, `rate-limiter-flexible`, `lru-cache`, `ajv` | Thêm `@maxmind/geoip2-node` và peer dependency tuỳ chọn `ioredis`, `express` | Thuộc MVP2, không ảnh hưởng MVP1 |
| Payload `type` | Thêm `form`, trường `bx`, và API `headers()`, `challenge()`, `protectForms()` | Thuộc MVP2 / 3 |
| `scoring.js` | Có thêm tín hiệu MVP2 / 2.1 / 3; tín hiệu MVP2.1 và MVP3 để trọng số 0 (shadow) | Không đổi nhãn của các ca MVP1 |

## Chưa làm

### Ma trận bot

`examples/express-demo/bot-matrix.js` hiện chạy: beacon giả kiểu curl, CDP tự viết (headless), Puppeteer mặc định, Playwright mặc định, patchright, cùng các ca của MVP2.1. Script chỉ **gắn nhãn synthetic**, không kiểm kết quả có ra `bot` không (chỉ các ca MVP2.1 có in ĐẠT / TRƯỢT).

Còn thiếu so với 00 §9:

- [ ] In ĐẠT / TRƯỢT cho các ca phải ra `bot`: Puppeteer, Playwright, beacon giả.
- [ ] Selenium + ChromeDriver (phải ra `bot`, kèm `automation-globals` `cdc_…`).
- [ ] Puppeteer + `puppeteer-extra-plugin-stealth` (mục tiêu `bot` hoặc `suspicious`, ghi kết quả thực tế).
- [ ] Playwright + `rebrowser-patches` (như trên).
- [ ] `curl` vào link bẫy và URL bẫy robots.txt **trên demo** (mới có unit test ở `test/honeypot.test.js`).
- [ ] UA Googlebot từ máy thường → `ua.fake-good-bot` **trên demo** (mới có unit test).
- [ ] Bot đóng trang < 1 giây sau khi tải → vẫn có beacon `load-leave` (mới có unit test ở `client-beacon.test.js`).
- [ ] Ghi kết quả thực tế (chưa đặt mục tiêu): `nodriver`, SeleniumBase UC, `undetected-chromedriver`, Camoufox, Browser Use, anti-detect browser.
- [ ] Ghi lại giới hạn: bot chặn script / chặn endpoint thì không có session.

### Ma trận người thật

Chưa có bản ghi nào. Cần chạy tay trên thiết bị thật, ở **cả hai** cấu hình endpoint (cùng domain và khác domain, CORS):

- [ ] Chrome, Edge, Firefox, Safari desktop; Cốc Cốc, Samsung Internet, Opera, Brave; Chrome Android; Safari iOS; Chrome iOS.
- [ ] In-app browser Facebook / Instagram / Zalo.
- [ ] Chrome bật "tải PDF thay vì mở" (không bị `bot`, dù có `no-plugins`).
- [ ] NVDA (browse mode) và VoiceOver iOS, đi ≥ 3 trang.
- [ ] Mở ≥ 30 tab nền bằng Ctrl+click trong 1 phút rồi xem vài tab → `human`.
- [ ] Brave, Firefox `resistFingerprinting`, Safari → không có `client.tampered-api` / `client.worker-mismatch`. Kết quả quyết định có phải bỏ khoá nào khỏi `WORKER_KEYS` trong `signals/client.js` không.
- [ ] Chrome mở DevTools, trình duyệt có extension đổi UA → `suspicious` hoặc `human`.

### `express-demo` còn thiếu trang

- [ ] **Trang SPA** đổi route bằng `pushState`: người thật đi ≥ 5 route ra `human`; Playwright đi > 90 route / phút có `rate.pageviews-high` (đổi route SPA không gắn `rate.pageviews-very-high`). Hiện `public/` không có trang nào dùng `pushState`.
- [ ] **1–2 trang có thư viện tự `dispatchEvent`** (kiểu app trì hoãn JS, accessibility overlay), gồm cả ca người thật chỉ đọc, không tương tác. Hiện chưa có.
- [ ] Link bẫy tĩnh mới có ở `index.html`; các trang `/p/:n` (dùng để thử `wget -r`) chưa có.

### Fixture header thật (04 §2)

- [ ] Thu header thật từ beacon trên `express-demo` (cùng domain và cross-origin, **sau lớp CDN**), gồm cả Cốc Cốc, Brave, Opera, Samsung Internet, Edge. Hiện fixture trong `test/server-signals.test.js` là **viết tay** (ghi `ponytail:` ở dòng 9). Spec yêu cầu xác nhận bằng fixture thật trước khi bật luật header; luật nào không ổn định thì đặt trọng số 0. Hiện mọi luật header **đang bật với trọng số đầy đủ** mà chưa qua bước này.

### Hiệu năng

- [ ] Lighthouse trang chủ khi bật và tắt client, ghi lại chênh lệch.

### Pilot & chỉ số báo động

- [ ] Script tính **đúng** chỉ số báo động của MVP1: trong các session có tương tác trusted, tỷ lệ thành `bot` mà **không có tín hiệu trọng số 100 nào**. `weekly-stats.js` hiện có bảng "nhóm đối chứng" và cảnh báo "tín hiệu > 1% trên human" (của MVP2 / 2.1), nhưng không tính chỉ số này với ngưỡng 0,1%.

### Khác

- [ ] Thử cài cả hai package từ GitHub Packages trong một project ngoài workspace (DoD mục 1).
- [ ] File `.d.ts` cho bên dùng (00 §11 gợi ý nếu chọn JS). Hiện chưa có.
- [ ] `bot-client` chưa có README riêng. Hướng dẫn nạp script hiện chỉ nằm rải rác trong README của `bot-server` và trong `express-demo`.

## Phải đợi

| Việc | Đợi gì |
|---|---|
| Pilot ≥ 2 tuần, chỉ số báo động ≤ 0,1% | Site pilot thật |
| Mặc định `requireConsent` | Ý kiến pháp lý (00 §11). Hiện để `false` theo 01 §5. Cơ sở pháp lý "lợi ích chính đáng" cũng chờ xác nhận |
| Ma trận người thật trên thiết bị | Thiết bị / tài khoản: Mac + iPhone (Safari, VoiceOver), Android (Samsung Internet), Windows (NVDA, Cốc Cốc), app FB / Instagram / Zalo |
| Anti-detect browser trong ma trận bot | Tài khoản dùng thử |
| Ưu tiên của bên dùng (lọc analytics, chống cào, chống gom hàng, chống đơn giả) | Quyết định sản phẩm, ảnh hưởng thứ tự MVP2 |
| `client.cdp` còn chạy không | Mỗi bản Chrome mới. Spike đạt trên Chrome 154; `weekly-stats.js` có cảnh báo khi tín hiệu này chết |

## Câu hỏi để ngỏ đã chốt trong code (00 §11)

- **JavaScript hay TypeScript:** chọn JavaScript (ESM). Chưa xuất `.d.ts`.
- **Registry private:** GitHub Packages (`publishConfig.registry = https://npm.pkg.github.com`, có script `publish:*` ở README gốc).
- **Thay thế cho C2:** đã có C3d, và spike C2 đã đạt.

## Không kiểm trong lần này

- Không chạy `bot-matrix.js` (cần Chrome và `LABEL_TOKEN`), không chạy trình duyệt thật, không chạy Lighthouse.
- Không chạy test Mongo / Redis thật (thiếu `MONGO_URL` / `REDIS_URL`).
- Không đọc kỹ từng dòng phần MVP2 / 2.1 / 3 (`requests.js`, `challenge.js`, `ip-reputation.js`…). Chỉ kiểm rằng chúng không đổi nhãn của các ca MVP1: trọng số shadow bằng 0, toàn bộ test pass.
