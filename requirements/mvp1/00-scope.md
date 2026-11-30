# MVP1 — Phạm vi & kiến trúc

> Tài liệu mô tả cách triển khai, chưa có code. Các file 01–06 đi vào chi tiết từng phần. API của package: [../packages.md](../packages.md). Danh sách kỹ thuật: [../overview.md](../overview.md). Tích hợp Shopify triển khai sau, đặc tả riêng ở [../shopify/](../shopify/01-roadmap.md); không thuộc phạm vi và DoD của MVP này.

## 1. Mục tiêu

Hai package `@phanthanhtungg/bot-client` và `@phanthanhtungg/bot-server` phát hiện bot truy cập **một website bất kỳ** và trả nhãn cho chủ website — chưa chặn.

MVP1 coi là thành công khi:

- Một site Express bất kỳ cài hai package, mount 2 route, và nhận được nhãn bot trong vài phút ([§8](#8-cấu-trúc-code-đề-xuất), `examples/express-demo`).
- Bắt được (`bot`): Selenium / Puppeteer / Playwright mặc định, bot giả Googlebot, crawler đi theo link (kể cả không chạy JS), bot chạy JS với tần suất cao. Bản stealth (`puppeteer-extra-plugin-stealth`): mục tiêu tối thiểu `suspicious`, phụ thuộc kết quả spike C2 và C3d ([02 C2](02-client-signals.md#c2--phát-hiện-cdp-beacon-load), [02 C3d](02-client-signals.md#c3d--api-bị-sửa--lệch-ngữ-cảnh-beacon-load)); `rebrowser-patches`, `patchright` và các công cụ chống phát hiện khác thì ghi lại kết quả thực tế, chưa đặt mục tiêu.
- Trình duyệt thật phổ biến **không** bị gắn `bot` (ma trận ở mục 9).
- Script không làm chậm website đo được.

## 2. Phạm vi

| Trong MVP1 | Package | File |
|---|---|---|
| Script: nạp, ID, gửi beacon | client | [01-storefront-script.md](01-storefront-script.md) |
| Tín hiệu phía client | client | [02-client-signals.md](02-client-signals.md) |
| Nhận beacon (ingest) | server | [03-ingest-api.md](03-ingest-api.md) |
| Tín hiệu phía server: UA, header, xác thực DNS, tần suất | server | [04-server-signals.md](04-server-signals.md) |
| Link bẫy | client + server | [05-honeypot.md](05-honeypot.md) |
| Chấm điểm & phân loại theo session | server | [06-scoring.md](06-scoring.md) |

**Ngoài phạm vi:** tích hợp nền tảng cụ thể (Shopify triển khai sau: [../shopify/](../shopify/01-roadmap.md)); chặn bot dưới mọi hình thức (middleware chặn → MVP2), uy tín IP / ASN, fingerprint xuyên site, adapter cho framework khác Express, Redis.

## 3. Kiến trúc

```
Trình duyệt
 ├─ bot-client ─── beacon load/leave ──► POST <endpoint>   ┐
 └─ link bẫy ẩn ───────────────────────► GET  <trapPath>/… ┤  Backend của site
                                                            │   └─ bot-server
                                                            │       ├─ tín hiệu server (04)
                                                            │       ├─ chấm điểm session (06)
                                                            │       ├─ store ◄── bên dùng cung cấp
                                                            │       └─ onSessionChange / onTrapHit ──► DB, dashboard của bên dùng
                                                            └─ getVerdict(sessionId | visitorId) ──► đơn hàng, form… của bên dùng
```

**Quyết định: beacon gửi thẳng tới `bot-server`, không qua proxy trung gian nào làm mất header.** Server phải thấy header gốc và IP thật thì các luật ở 04 mới chạy. Thường mount endpoint cùng domain (không cần CORS); `bot-server` đặt ở domain khác thì nhận beacon cross-origin (cần CORS).

## 4. Ranh giới package

| Package lo | Bên dùng lo |
|---|---|
| Thu tín hiệu, gửi beacon, chèn link bẫy | Nạp script, cấu hình `endpoint` / `siteId` / `trapPath` |
| Validate, rate limit, tín hiệu server, chấm điểm | Mount route, cấu hình `trust proxy` |
| Cờ tạm trong RAM (bộ đếm, cờ bẫy, cache DNS) | Store lưu session (interface 4 hàm, ghi nguyên tử, [../packages.md §5](../packages.md#store)) |
| Gọi hook khi session đổi nhãn / có lượt vào bẫy | Thống kê, dashboard, cờ đơn hàng, GDPR |

Package không import SDK của nền tảng nào (`@shopify/*`…) và không biết DB nào.

## 5. Luồng chính

1. Site cài hai package, mount `<endpoint>` và `<trapPath>`, nạp `bot-client`.
2. Khách mở trang → client tạo / đọc `visitorId`, `sessionId`, thu tín hiệu, gửi beacon `load` (01, 02).
3. Server validate payload, chạy tín hiệu server (03, 04), cộng vào session bằng `store.mergeSession`, chấm lại điểm (06), nâng nhãn bằng `store.raiseType`. Nhãn đổi → `onSessionChange`.
4. Khách rời trang → client gửi beacon `leave` với tóm tắt hành vi → chấm lại điểm.
5. Crawler đi theo link bẫy → `trapHit` gắn cờ cho đúng session đã bấm (link do JS chèn mang `sessionId`) và cờ yếu cho IP + UA, gọi `onTrapHit` (05).
6. Site cần biết một đơn / form có phải bot không → gọi `getVerdict({ sessionId })` hoặc `getVerdict({ visitorId })`. Không có session (đơn tạo qua API, khách chặn script) → `checkRequest({ siteId, ip, ua })` chạy luật UA và xác thực bot tốt ngay trên IP / UA của đơn ([../packages.md §5](../packages.md#5-phanthanhtunggbot-server)).

## 6. Dữ liệu lưu

**Package không sở hữu DB.** Package chỉ định nghĩa object `Session` ([../packages.md §5](../packages.md#session)) và gọi store do bên dùng truyền vào. `memoryStore()` có sẵn cho dev / site nhỏ.

Gợi ý cho bên dùng lưu bền:

| Dữ liệu | Nguồn | Giữ trong |
|---|---|---|
| Session | `store.mergeSession` / `store.raiseType` | 30 ngày (TTL) |
| Lượt vào bẫy | `onTrapHit` | 30 ngày (TTL) |
| Thống kê theo ngày, theo `type` | `onSessionChange`: lần phân loại đầu (`prevType = null`) chỉ cộng ở loại mới; về sau trừ ở loại cũ, cộng ở loại mới. Ghi theo ngày `firstSeen` của session (không theo ngày đổi nhãn, tránh lệch khi session vắt qua nửa đêm) | 13 tháng |

Cờ tạm để trong RAM của process. Dùng thư viện, không tự viết store:

- **Bộ đếm tần suất** ([03](03-ingest-api.md), [04 §4](04-server-signals.md#4-tần-suất)): `rate-limiter-flexible` bản memory. Khi scale ngang, đổi sang bản Redis cùng API, không sửa logic.
- **Cờ bẫy** ([05](05-honeypot.md)) và **cache DNS** ([04 §3](04-server-signals.md#3-xác-thực-bot-tốt-bằng-dns)): `lru-cache`, có TTL và giới hạn số entry.

**Giới hạn:** chạy nhiều instance thì mỗi instance có cờ riêng; chuyển sang Redis khi scale ngang (MVP2).

## 7. Yêu cầu phi chức năng

| Yêu cầu | Chi tiết |
|---|---|
| Client | ≤ 10 KB gzip, nạp `defer`, thu tín hiệu lúc trình duyệt rảnh, mọi lỗi bị nuốt im lặng. Không đổi DOM nhìn thấy được, không ảnh hưởng Core Web Vitals. Build ESM + IIFE |
| Server | Trả `204` ngay, xử lý sau trong process qua hàng đợi có giới hạn (`maxQueue`, đầy thì bỏ beacon mới). p95 < 20 ms cho response. **Độ trễ verdict** (nhận beacon → `getVerdict` thấy kết quả) p95 < 2 giây, cộng khoảng gom lô nếu store ghi theo lô; `middleware()` (MVP2) và cờ đơn hàng phụ thuộc con số này. `collect()` không bao giờ throw ra ngoài |
| Lưu lượng | Mỗi page view ~2 beacon. Bên dùng vận hành nhiều site nhận beacon của **mọi site** → store phải ghi lô, index đúng, TTL |
| Runtime | Node ≥ 22. Adapter Express 5 |
| Phụ thuộc server | `isbot`, `rate-limiter-flexible`, `lru-cache`, `ajv`. Không dùng `ua-parser-js` 2.x (AGPL-3.0) |
| Phụ thuộc client | Không có, trừ BotD nếu vừa ngân sách ([02](02-client-signals.md#dùng-botd-hay-tự-viết)) |
| Phân phối | Registry private, `UNLICENSED`. Không đưa source map client lên production ([../packages.md §3](../packages.md#3-phân-phối-private)) |
| Độ an toàn | Payload từ trình duyệt là không đáng tin: validate schema, giới hạn kích thước, giới hạn tần suất theo IP |
| Cấu hình IP | Phần lớn beacon có IP private / loopback → `trust proxy` sai: cảnh báo qua `onError` và tắt mọi tín hiệu theo IP ([03](03-ingest-api.md#lấy-ip)) |
| Quyền riêng tư | Thu dữ liệu cá nhân **tối thiểu**: theo GDPR, IP và `visitorId` là dữ liệu cá nhân; chỉ dùng để phát hiện bot / chống gian lận (cơ sở pháp lý dự kiến: lợi ích chính đáng, chờ pháp lý xác nhận ở §11). Không thu tên, email, nội dung form, query string. Thời hạn lưu do bên dùng quyết định, gợi ý ở §6 |

## 8. Cấu trúc code đề xuất

```
packages/
  bot-client/
    src/index.js            init, ID, beacon (01)
    src/signals.js          C1, C2, C3 (02)
    src/behavior.js         C5a (02)
    src/trap.js             link bẫy (05)
  bot-server/
    src/index.js            createBotServer, collect, trapHit, getVerdict (03)
    src/schema.js           JSON Schema payload (03)
    src/signals.js          UA, header, DNS, tần suất (04)
    src/scoring.js          (06)
    src/store-memory.js     memoryStore
    src/express.js          adapter Express
examples/
  express-demo/             HTML tĩnh + Express, dùng cho ma trận test
test/
```

## 9. Kiểm thử & Definition of Done

- **Unit test** (`node:test`): từng tín hiệu server, chấm điểm, validate payload, `memoryStore`.
- **Script trên trình duyệt thật**, chạy trên **`express-demo`** ở hai cấu hình endpoint: cùng domain và khác domain (CORS). Phải ra `human`: Chrome, Edge, Firefox, Safari desktop; **Cốc Cốc**, Samsung Internet, Opera, Brave; Chrome Android; Safari iOS; Chrome iOS; in-app browser Facebook / Instagram / Zalo; Chrome bật "tải PDF thay vì mở"; **screen reader** NVDA (Windows, browse mode) và VoiceOver (iOS) đi ≥ 3 trang; site có app / thư viện tự `dispatchEvent` (app "trì hoãn JS tới khi có tương tác", accessibility overlay) — dựng 1–2 trang demo có thư viện loại này; trên trang đó có cả ca người thật **chỉ đọc, không tương tác** (không được là `bot`; dính `behavior.untrusted-events` thì hạ trọng số trước pilot, [02](02-client-signals.md#c5--tóm-tắt-hành-vi-beacon-leave)). Mở ≥ 30 tab nền bằng Ctrl+click trong 1 phút rồi xem vài tab: `human`. Brave, Firefox bật `resistFingerprinting`, Safari: không có `client.tampered-api` / `client.worker-mismatch`. Chrome có DevTools mở, trình duyệt có extension đổi UA: `suspicious` hoặc `human`, không được là `bot`.
- **Ma trận bot** (chạy script tự động trên `express-demo`). Phải ra `bot`: Puppeteer và Playwright mặc định; Selenium + ChromeDriver; Puppeteer + `puppeteer-extra-plugin-stealth`, Playwright + `rebrowser-patches`, `patchright` (ba loại này ghi lại kết quả thực tế — mục tiêu là `bot` hoặc `suspicious`); `curl` vào link bẫy và URL bẫy robots.txt; UA Googlebot từ máy thường. Ghi lại kết quả thực tế (chưa đặt mục tiêu): `nodriver`, SeleniumBase UC, `undetected-chromedriver`, Camoufox, AI agent (Browser Use), anti-detect browser nếu có tài khoản thử. Bot đóng trang < 1 giây sau khi tải: vẫn có beacon. Bot chặn script / chặn `<endpoint>`: không có session — giới hạn của MVP1 (chỉ link bẫy còn thấy), MVP2 xử lý ở `middleware()` bằng `type: 'unknown'`.
- **SPA** (`express-demo` có một trang đổi route bằng `pushState`): người thật đi ≥ 5 route ra `human`; Playwright đi > 90 route / phút có `rate.pageviews-high` (đổi route SPA không gắn `rate.pageviews-very-high`, [04 §4](04-server-signals.md#4-tần-suất)).
- **Đo hiệu năng:** Lighthouse trang chủ khi bật và tắt client, chênh lệch không đáng kể.
- **Chạy thử trước khi gắn cờ thật:** ≥ 2 tuần trên site pilot, chỉ tính và lưu nhãn, bên dùng chưa hành động theo nhãn (chưa gắn cờ đơn / form). **Chỉ số báo động gắn nhầm** (không cần nhãn): trong các session có tương tác trusted (`mousemove` / `touchstart` / `wheel` / `keydown`), tỷ lệ thành `bot` mà không có tín hiệu trọng số 100 nào. Vượt 0,1% thì chưa bật cờ, xem lại luật.

**Definition of Done**

- [ ] `express-demo`: cài 2 package từ registry private, mount 2 route, beacon về đều, `getVerdict()` trả nhãn đúng.
- [ ] Hai ma trận trên đạt trên `express-demo`.
- [ ] Hai package không import SDK của nền tảng nào (`@shopify/*`…); kiểm bằng test hoặc lint.
- [ ] Client ≤ 10 KB gzip, có cả bản ESM lẫn IIFE.
- [ ] Chạy thử ≥ 2 tuần trên site pilot; chỉ số báo động gắn nhầm ≤ 0,1%.

## 10. Quyết định đã chốt trong tài liệu này

- MVP1 chỉ phát hiện và báo cáo, không chặn.
- Hai package private, mô hình tự host, Node ≥ 22.
- Package không sở hữu DB: store + hook do bên dùng cung cấp.
- Beacon gửi thẳng tới `bot-server`, không qua proxy làm mất header.
- Một session = một `sessionId` trong `sessionStorage` (một tab, tới khi đóng tab).
- Page view gồm cả lần đổi `pathname` trong SPA, phát hiện bằng Navigation API, không ghi đè `history` ([01 §3](01-storefront-script.md#3-thời-điểm-thu--gửi)).
- Cờ tạm để trong RAM; dữ liệu bền vững do bên dùng lưu.
- Muốn thành `bot` thì tổng trọng số tín hiệu trực tiếp phải ≥ 40 **và** đến từ ≥ 2 họ trực tiếp (hoặc một tín hiệu trực tiếp ≥ 70); tín hiệu môi trường / mạng không bao giờ là thứ mở khoá `bot` ([06](06-scoring.md#nhóm-tín-hiệu)). Tín hiệu cùng một sự việc (họ) chỉ tính tín hiệu nặng nhất ([06](06-scoring.md#họ-tín-hiệu)).
- `behavior.no-leave` chỉ xét khi beacon `load` cuối đã cũ ≥ 60 giây, vì Ctrl+click sao chép `sessionStorage` sang tab mới ([02](02-client-signals.md#c5--tóm-tắt-hành-vi-beacon-leave)).
- Tab mở ở nền chỉ gửi beacon `load` khi hiện lên lần đầu ([01 §3](01-storefront-script.md#3-thời-điểm-thu--gửi)).
- `rate.single-page-sessions` là ngoại lệ có chủ đích của quy tắc "bộ đếm theo IP là môi trường" ([04 §4](04-server-signals.md#4-tần-suất)).
- Store ghi nguyên tử ngay từ MVP1: một interface cho cả một lẫn nhiều instance.
- Gợi ý cho bên dùng ở MVP1: chỉ gắn cờ đơn / form cho `bot`; `suspicious` chỉ để theo dõi ([06](06-scoring.md#phân-loại-type)).

## 11. Còn để ngỏ

- **Consent:** mặc định của `consent` / `requireConsent` (xem [01 §5](01-storefront-script.md#5-consent-quyền-riêng-tư)). Cần ý kiến pháp lý.
- ~~Thay thế cho C2 nếu spike không đạt~~ — đã đưa vào bảng tín hiệu: C3d, kiểm tra API bị sửa và lệch window / Worker ([02](02-client-signals.md#c3d--api-bị-sửa--lệch-ngữ-cảnh-beacon-load)).
- JavaScript hay TypeScript (nếu JS thì vẫn nên xuất file `.d.ts` cho bên dùng).
- Chọn registry private: GitHub Packages hay npm org.
- Mục tiêu ưu tiên của bên dùng: lọc analytics, chống cào dữ liệu, chống bot gom hàng hay chống đơn giả — ảnh hưởng thứ tự làm MVP2.
