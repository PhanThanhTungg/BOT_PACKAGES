# Packages — `bot-client` & `bot-server`

> Đặc tả API công khai của hai package. Kỹ thuật phát hiện chi tiết nằm ở [mvp1/](mvp1/00-scope.md), [mvp2/](mvp2/00-scope.md), [mvp3/](mvp3/00-scope.md), [mvp10/](mvp10/00-scope.md), [mvp11/](mvp11/00-scope.md). Tích hợp Shopify (triển khai sau): [shopify/](shopify/01-roadmap.md).

## 1. Mục đích

Hai package npm cho **mọi website**:

| Package | Chạy ở | Làm gì |
|---|---|---|
| `@phanthanhtungg/bot-client` | Trình duyệt | Thu tín hiệu client, sinh ID, gửi beacon về backend của site, chèn link bẫy |
| `@phanthanhtungg/bot-server` | Backend Node của site | Nhận beacon, chạy tín hiệu server, chấm điểm session, trả nhãn bot |

Mọi nền tảng (Shopify, WooCommerce…) chỉ là **bên dùng** hai package này; logic phát hiện không nằm trong lớp tích hợp.

## 2. Mô hình triển khai: tự host

```
Trình duyệt ─ bot-client ─ POST <endpoint> (cùng domain hoặc CORS) ─► Backend của site
             └ link bẫy ẩn ─ GET <trapPath> ───────────────────────►   └ bot-server
                                                                         ├ signals → score
                                                                         ├ store (bên dùng cung cấp)
                                                                         └ hook → DB / dashboard của bên dùng
```

- Mỗi site tự chạy `bot-server` trong backend của mình. Không có server trung tâm.
- Hỗ trợ **Node ≥ 22**. Backend viết bằng ngôn ngữ khác thì chạy `bot-server` thành một service nhỏ bên cạnh, backend reverse-proxy `<endpoint>` và `<trapPath>` sang.
- Không chạy trên edge runtime (Cloudflare Workers, Vercel Edge): xác thực DNS ([mvp1/04 §3](mvp1/04-server-signals.md#3-xác-thực-bot-tốt-bằng-dns)) cần `node:dns`.

## 3. Phân phối: private

- Publish lên **registry private** (GitHub Packages hoặc npm org private). `package.json`: `"license": "UNLICENSED"`, `publishConfig.registry` trỏ về registry private.
- Bên dùng cần token đọc, khai trong `.npmrc`:
  ```
  @phanthanhtungg:registry=https://npm.pkg.github.com
  //npm.pkg.github.com/:_authToken=${NPM_TOKEN}
  ```
  Cấp token theo từng bên dùng để thu hồi được.
- **Private chỉ giấu được mã server**: luật, trọng số, ngưỡng, hồ sơ header, mô hình ML. Mã client sau khi build chạy trong trình duyệt nên ai cũng tải về đọc được. Vì vậy:
  - Client chỉ gửi **giá trị thô**, server mới quy ra tín hiệu và trọng số ([mvp1/02](mvp1/02-client-signals.md)). Đọc client không biết luật.
  - Bản build client vẫn minify; tên biến automation được mã hoá lúc build ([mvp2/02](mvp2/02-anti-forgery.md)). Không đưa source map của client lên production.
- License phụ thuộc đều cho phép đóng gói thương mại ([overview §6](overview.md#6-thư-viện--dịch-vụ-tham-khảo)).

## 4. `@phanthanhtungg/bot-client`

### Nạp

Qua bundler:

```js
import { init } from '@phanthanhtungg/bot-client'

const bot = init({ endpoint: '/bd/e', siteId: 'site_123', trapPath: '/bd/t' })
```

Qua thẻ script (bản IIFE, site tự host file trong `dist/`):

```html
<script src="/assets/bot-client.js" data-endpoint="/bd/e" data-site="site_123" data-trap="/bd/t" defer></script>
```

### Tuỳ chọn

| Tuỳ chọn | Bắt buộc | Mặc định | Ý nghĩa |
|---|---|---|---|
| `endpoint` | ✅ | — | URL nhận beacon. Khác domain thì server phải bật CORS. Đặt tên trung tính, tránh `collect` / `track` / `pixel` / `beacon` (ad-blocker chặn) ([mvp1/03](mvp1/03-ingest-api.md#endpoint)) |
| `siteId` | ✅ | — | Định danh site, gửi trong payload |
| `trapPath` | | không chèn bẫy | Đường dẫn gốc của link bẫy ([mvp1/05](mvp1/05-honeypot.md)) |
| `consent` | | `() => true` | Trả `false` thì không lưu ID bền ([mvp1/01 §5](mvp1/01-storefront-script.md#5-consent-quyền-riêng-tư)) |
| `requireConsent` | | `false` | `true`: chỉ chạy khi `consent()` trả `true` |
| `behaviorDetail` | | `false` | MVP3 — thu thống kê chuột / phím / cuộn `bx` gửi kèm beacon `leave`; `consent()` trả `false` thì không thu (`data-behavior-detail` với bản IIFE) ([mvp3/02](mvp3/02-behavior-detail.md)) |
| `cookie` | | `false` | MVP2 — ghi thêm `sessionId` vào cookie first-party `_bds` để `bot.middleware()` đọc được ở request không gắn được header (form POST, điều hướng). Chỉ cho site tự host; theo cùng chế độ consent với `localStorage` (`data-cookie` với bản IIFE) ([mvp2/00](mvp2/00-scope.md#botmiddleware)) |

### Trả về

| Thuộc tính | Ý nghĩa |
|---|---|
| `bot.sessionId`, `bot.visitorId` | ID hiện tại, để site gắn vào đơn hàng / form của mình rồi hỏi `getVerdict()` |
| `bot.pageview()` | Báo một page view mới trong SPA khi trình duyệt chưa có Navigation API; bình thường client tự phát hiện ([mvp1/01 §3](mvp1/01-storefront-script.md#3-thời-điểm-thu--gửi)) |
| `bot.headers()` | MVP2 — `{ 'X-Bot-Session': sessionId }` (thêm `X-Bot-Clearance` khi đã có clearance) để gắn vào `fetch` tới API của site ([§7](#7-lộ-trình-package)) |
| `bot.challenge()` | MVP2 — giải proof-of-work, nhận clearance cho route nhạy cảm; trả `Promise<boolean>` ([mvp2/03](mvp2/03-challenge.md)) |

### Build

- Hai bản: ESM (`import`) và IIFE (thẻ script). Không phụ thuộc runtime.
- ≤ 10 KB gzip. Hành vi, hiệu năng, test case: [mvp1/01](mvp1/01-storefront-script.md), [mvp1/02](mvp1/02-client-signals.md).

## 5. `@phanthanhtungg/bot-server`

### Lõi (không phụ thuộc framework)

```js
import { createBotServer, memoryStore } from '@phanthanhtungg/bot-server'

const bot = createBotServer({
  store: memoryStore(),
  resolveSite: async (siteId) => ({ origins: ['https://example.com'] }), // null = bỏ beacon
  onSessionChange: (session, prevType) => {},
  onTrapHit: (hit) => {},
})

await bot.collect({ body, headers, ip })            // body là chuỗi thô; luôn resolve, không throw
await bot.trapHit({ siteId, ip, ua, token })      // token: sessionId (link do JS chèn) hoặc 's' (link tĩnh)
await bot.getVerdict({ siteId, sessionId })         // hoặc { siteId, visitorId } → { type, score, reasons } | null
await bot.checkRequest({ siteId, ip, ua, headers, signals })  // không trạng thái → { type, score, reasons }
```

`checkRequest` chạy luật UA, xác thực bot tốt (MVP1), luật header khi có `headers`, uy tín IP khi có GeoIP (MVP2) trên **một request / một đơn**, cộng thêm `signals` bên dùng truyền vào, rồi phân loại như [mvp1/06](mvp1/06-scoring.md). Không đọc / ghi store. `signals` là chỗ nạp dữ liệu mà package cố ý không làm: site đứng sau Cloudflare đưa `cf-bot-score` / JA4 vào đây với id, trọng số, nhóm khai trong `extraSignals` (MVP2; README có ví dụ), thay cho A4 / A10 ở [overview](overview.md#4-các-kỹ-thuật-và-chỗ-chạy). Dùng khi không có session: đơn hàng không gắn được session (bên dùng truyền IP / UA đã lưu cùng đơn), và là bước 1 của `middleware()` (MVP2).

### Adapter Express

```js
import { expressHandlers } from '@phanthanhtungg/bot-server/express'

const h = expressHandlers(bot)                       // dùng req.ip → bên dùng tự cấu hình `trust proxy`
app.post('/bd/e', h.collect)                         // tự đọc body text ≤ 8 KB, trả 204, CORS theo resolveSite
app.get('/bd/t/:siteId/:token', h.trap)              // ghi bẫy, trả 404 rỗng
app.get('/bd/c', h.challenge); app.post('/bd/c', h.challenge)  // MVP2 (mvp2/03)
```

Framework khác tự gọi các hàm lõi, adapter chỉ khoảng chục dòng. Chưa làm adapter cho framework khác cho tới khi có bên dùng cần.

### Tuỳ chọn

| Tuỳ chọn | Mặc định | Ý nghĩa |
|---|---|---|
| `store` | — (bắt buộc) | Nơi lưu session, xem dưới |
| `resolveSite(siteId)` | — (bắt buộc) | Trả `{ origins }` nếu site hợp lệ, `null` thì bỏ beacon. Site đơn lẻ trả cố định. Bên dùng nhiều site nên tra trong RAM ([mvp1/03](mvp1/03-ingest-api.md#endpoint)) |
| `onSessionChange(session, prevType)` | — | Gọi khi `type` của session đổi, **kể cả lần phân loại đầu** (`prevType = null`). Bên dùng cập nhật thống kê, gắn cờ đơn… ở đây |
| `onTrapHit({ siteId, ip, ua, source, verified, verifiedBot })` | — | Gọi mỗi lượt vào bẫy; `source` ∈ `js` · `static` · `robots` ([mvp1/05](mvp1/05-honeypot.md)). Bên dùng lưu lại để báo cáo crawler |
| `onRateLimit({ ip, ua })` | — | Gọi khi một IP vượt `rateLimitPerIp`, tối đa 1 lần / IP / phút ([mvp1/03](mvp1/03-ingest-api.md#endpoint)) |
| `onError(err)` | — | Lỗi trong xử lý sau, kể cả lỗi từ store / hook của bên dùng. Package nuốt lỗi, không làm sập process |
| `weights` | bảng ở [mvp1/06](mvp1/06-scoring.md) | Ghi đè trọng số theo id tín hiệu |
| `thresholds` | `{ bot: 70, suspicious: 40, direct: 40, directFamilies: 2 }` | Ngưỡng phân loại; `direct` là tổng trọng số tín hiệu trực tiếp tối thiểu để thành `bot`, `directFamilies` là số họ trực tiếp tối thiểu (một tín hiệu trực tiếp ≥ 70 luôn đủ) ([mvp1/06](mvp1/06-scoring.md#nhóm-tín-hiệu)) |
| `maxBodyBytes` | `8192` | |
| `rateLimitPerIp` | `600` / phút / site | Khoá `ip + siteId`; quá thì bỏ beacon ([mvp1/03](mvp1/03-ingest-api.md)) |
| `maxQueue` | `10000` | Số beacon chờ xử lý tối đa; đầy thì bỏ beacon mới, tăng bộ đếm "bị bỏ" ([mvp1/03](mvp1/03-ingest-api.md)) |

### Store

Package **không sở hữu DB**. Bên dùng truyền vào một object có 4 hàm. Ghi theo kiểu **nguyên tử** ngay từ đầu, nên cùng một interface chạy được cả một lẫn nhiều instance ([mvp2/07 §2](mvp2/07-infra-scale.md#2-ghi-session-nguyên-tử)):

| Hàm | Ý nghĩa |
|---|---|
| `getSession(siteId, sessionId)` | Trả `Session` hoặc `null` (dùng cho `getVerdict`, `middleware()`) |
| `mergeSession(delta)` | Upsert cộng dồn: `signals.<id>` và các bộ đếm cộng thêm, `firstSeen` lấy min, `lastSeen` lấy max, trường định danh (`visitorId`, `ip`, `ua`…) chỉ ghi khi tạo mới; tạo mới thì `typeRank = -1` (chưa phân loại). Trả session sau khi cộng. Từ MVP2: `sessionId` đã có mà khác `ua` thì không ghi, trả `null` ([mvp2/02 §1](mvp2/02-anti-forgery.md#1-gắn-session-với-trình-duyệt-tạo-ra-nó)); thêm ASN của beacon vào tập `asns`, giữ tối đa 5 phần tử ([mvp2/01 §3](mvp2/01-ip-reputation.md#3-tín-hiệu-uy-tín-ip-a6)). Từ MVP3: nối `delta.bx` vào mảng `bx`, giữ tối đa 10 phần tử đầu (server đã bỏ `bx` rỗng trước khi gọi) ([mvp3/02 §1](mvp3/02-behavior-detail.md#1-script-thu-đặc-trưng-beacon-leave)); store chưa xử lý `bx` thì mất `bx`, không lỗi. Từ MVP4: `navLoads`, `directLoads` cộng dồn như `pageviews` ([mvp4/02 §2](mvp4/02-navigation-pattern.md#2-server)); store chưa xử lý thì mất hai trường, luật `nav.direct-entry` không chạy, không lỗi. Muốn ghi theo lô thì store tự gom |
| `raiseType(session, newType, newRank, newScore)` | Nâng nhãn nếu `newRank` lớn hơn hạng hiện tại (session mới: -1, nên lần phân loại đầu luôn nâng được); trả `{ prevType }` khi lần này nâng được (`prevType = null` nếu là lần đầu), không thì `null`. Luôn giữ `score` lớn nhất |
| `findLatestByVisitor(siteId, visitorId, sinceMs)` | Session gần nhất của visitor, dùng cho `getVerdict({ visitorId })` |

Logic chấm điểm nằm trong package; store chỉ lo ghi nguyên tử. `memoryStore()` có sẵn: `lru-cache` giới hạn số entry, TTL 24 giờ. Chỉ hợp cho dev / site nhỏ một instance; restart là mất.

Cờ tạm (bộ đếm tần suất, cờ bẫy, cache DNS) nằm trong RAM của package, không qua store ([mvp1/00 §6](mvp1/00-scope.md#6-dữ-liệu-lưu)). Nhiều instance thì truyền Redis vào ([mvp2/07](mvp2/07-infra-scale.md)).

### `Session`

```
{ siteId, sessionId, visitorId, ip, ua, signals: { [id]: count }, score, type, typeRank,
  verifiedBot?, pageviews, leaves, navLoads, directLoads, counters: { [name]: number }, firstSeen, lastSeen }
```

`type` ∈ `human` · `suspicious` · `declared-bot` · `good-bot` · `bot` ([mvp1/06](mvp1/06-scoring.md)).

`counters` là bộ đếm hành vi C5a cộng dồn cả session ([mvp1/02](mvp1/02-client-signals.md#c5--tóm-tắt-hành-vi-beacon-leave)); `leaves` là số beacon `leave`; `navLoads` / `directLoads` (MVP4) là số load có `nav` / số load vào thẳng ([mvp4/02](mvp4/02-navigation-pattern.md)); `typeRank` là thứ hạng của `type`, dùng cho `raiseType`.

MVP2–3, MVP10–11 thêm trường: `asn`, `asns`, `asnOrg`, `country`, `tz`, `headerSig`, `fp`, `xsIp`, `xsBot`, `bx`, `ml`, `baseScore`, `rtcAsn`, `xsCnt`. Bên dùng lưu nguyên object, không cần hiểu từng trường.

### Bổ sung ở MVP2–3, MVP10–11

Đặc tả chi tiết nằm ở file được trỏ tới; bảng này chỉ để tra API.

| API / tuỳ chọn | Giai đoạn | Ý nghĩa | Chi tiết |
|---|---|---|---|
| `bot.middleware({ skip })` | MVP2 | Luôn gắn `req.bot = { type, score, reasons, cleared }` cho request API: nhãn session từ header `X-Bot-Session` hoặc cookie `_bds` (chỉ khi cùng UA / ASN) cộng `checkRequest()` và tần suất trên chính request. Không có session hợp lệ → `type: 'unknown'`. `skip(req)` trả `true` (webhook, app mobile có xác thực riêng) → `type: 'skipped'`. Chỉ gắn nhãn, site tự quyết chặn | [mvp2/00](mvp2/00-scope.md#botmiddleware) |
| `apiRateLimit` | MVP2 | Ngưỡng `api.burst-session` / `api.burst-ip` của `middleware()`: object `{ session, ip }` hoặc hàm `(req) => ({ session, ip }) \| null` theo route; mặc định 120 / phút / route / session, 600 / phút / route / IP; `null` = không đếm route đó | [mvp2/00](mvp2/00-scope.md#botmiddleware) |
| `bot.middleware({ html: true })` | MVP2 | Gắn lên route HTML của site tự host: đếm trang tải mà không có beacon theo IP + UA, báo qua `onNoScriptTraffic`, không chặn | [mvp2/00](mvp2/00-scope.md#middleware-trên-route-html) |
| `lists: { tor, botRanges, cloudRanges, geo, signatureAgents } \| false` | MVP2 | URL danh sách Tor / dải IP bot / dải IP cloud / DB GeoIP mặc định (DB-IP Lite) / thư mục khoá Web Bot Auth mà `bot-server` tự tải; `false` tắt mọi lượt gọi mạng ra ngoài (môi trường chặn egress), chỉ dùng file trong `cacheDir` | [mvp2/01](mvp2/01-ip-reputation.md) |
| `bot.addSignals({ siteId, sessionId, signals })`, `extraSignals` | MVP2 | Bên dùng nạp tín hiệu tự tính từ nguồn ngoài package (`signals`: mảng id), chấm lại điểm như beacon. Mỗi id khai trước trong option `extraSignals: { [id]: { weight, group: 'direct' \| 'env', family? } }`; package không chứa tín hiệu riêng của nền tảng nào | [mvp2/08 §2](mvp2/08-scoring.md#2-quy-tắc-mới) |
| `clearanceSecret`, `challengeDifficulty`, `clearanceTtl`; adapter `h.challenge` | MVP2 | Proof-of-work + clearance tự host; `middleware()` gắn `req.bot.cleared` | [mvp2/03](mvp2/03-challenge.md) |
| `bot.reportOutcome(req, { ok, key })`, `authKey(req)`, `authThresholds`, `onAuthAttack` | MVP2 | Site báo kết quả login → tín hiệu theo tài khoản, phát hiện dò mật khẩu phân tán | [mvp2/05](mvp2/05-account-signals.md) |
| Client `bot.protectForms(selector, { mode })` | MVP2 | Bẫy trong form | [mvp2/04](mvp2/04-form-honeypot.md) |
| `geoip: { asnPath, countryPath }`, `cacheDir` | MVP2 | File GeoLite2 do bên dùng tải (không truyền thì `bot-server` tự tải DB-IP Lite qua `lists.geo`); thư mục cache danh sách Tor và dải IP bot công bố | [mvp2/01](mvp2/01-ip-reputation.md) |
| `redis` | MVP2 | Bộ đếm và cờ dùng chung giữa nhiều instance; `ioredis` là peer dependency tuỳ chọn | [mvp2/07](mvp2/07-infra-scale.md) |
| `bot.close()` | MVP2 | Xả hàng đợi khi tắt process (SIGTERM) | [mvp2/07](mvp2/07-infra-scale.md) |
| `toFeatures(session)` | MVP2 | Hàm thuần trích đặc trưng không PII cho dữ liệu train. Bên dùng tự gọi khi coi session đã kết thúc | [mvp2/06](mvp2/06-labels-and-data.md) |
| `collect({ ..., rawHeaders })` | MVP2 | Header theo thứ tự gốc, để ghi `headerSig` (chỉ làm dữ liệu) | [mvp2/06](mvp2/06-labels-and-data.md) |
| Client `init({ behaviorDetail })` | MVP3 | Thu đặc trưng hành vi chi tiết `bx` (chuột, phím, cuộn); tắt mặc định; `consent()` trả `false` thì không thu | [mvp3/02](mvp3/02-behavior-detail.md) |
| `assetPath` (mặc định `/_s/site.css`); adapter `h.asset`, `bot.assetHit({ ip, ua })`; `req.bot.assetTag` | MVP4 | CSS mồi trên route `middleware({ html })`: IP + UA ≥ 20 trang không tải CSS mồi → `html.no-assets`; `onNoScriptTraffic` thêm `noAssets`, `noBeacon` | [mvp4/01](mvp4/01-asset-beacon.md) |
| `bot.middleware({ anonymousClearance })` | MVP4 | `false`: clearance không session không tính là `cleared` trên route đó (route dữ liệu quý) | [mvp4/00 T4.7](mvp4/00-scope.md#task) |
| Beacon `load` + `nav`; `navDirectEntry(session, thresholds)`, `NAV_THRESHOLDS` | MVP4 | Loại điều hướng → `navLoads` / `directLoads` của session → `nav.direct-entry` | [mvp4/02](mvp4/02-navigation-pattern.md) |
| `crossSite`, `fpPepper`; `resolveSite()` trả thêm `networkSharing`; client `init({ fingerprint, fpConsent })` | MVP10 | Chỉ cho bên vận hành nhiều site. Bật ở cả hai phía: client `fingerprint: true` để gửi `fpc`, server `crossSite: true` + `redis` để dùng; Redis không được chạy cluster mode | [mvp10/01](mvp10/01-cross-shop.md) |
| `extraSignals: { [id]: { ..., derived? } }` | MVP10 | Khai id của bên dùng là tín hiệu dẫn xuất (lấy từ kết luận của hệ thống phát hiện khác): không góp vào bộ đếm xuyên site, không tạo nhãn | [mvp10/04 §2](mvp10/04-scoring.md#2-tín-hiệu-gốc-và-tín-hiệu-dẫn-xuất) |
| `mlModel`, `mlModelVersion` | MVP11 | Ghi đè mô hình mặc định kèm package | [mvp11/01](mvp11/01-ml-model.md) |
| Client `init({ webrtc: { stun } })` | MVP10 | Lộ IP thật qua WebRTC; tắt mặc định, cần pháp lý | [mvp10/02](mvp10/02-webrtc-proxy.md) |

## 6. Phiên bản

- Hai package phát hành **cùng số phiên bản** từ một monorepo.
- Payload có `v`. Server đọc được phiên bản client hiện tại và **2 bản minor trước**, vì script client thường bị cache lâu.
- Đổi payload không tương thích = tăng major cả hai.

## 7. Lộ trình package

| Giai đoạn | Thêm vào package |
|---|---|
| MVP1 | Client ([mvp1/01](mvp1/01-storefront-script.md), [02](mvp1/02-client-signals.md)), server lõi + adapter Express + `memoryStore` ([03](mvp1/03-ingest-api.md)–[06](mvp1/06-scoring.md)), site demo `express-demo` |
| MVP2 | `bot.middleware()` + `bot.headers()` + option `cookie`: middleware gắn `req.bot` cho mọi request API của site, kể cả khi không có session, để site **chặn** ở login / đăng ký / thêm giỏ · gắn session với UA / ASN ([mvp2/02](mvp2/02-anti-forgery.md)) · Redis ([mvp2/07](mvp2/07-infra-scale.md)) · `protectForms()` ([mvp2/04](mvp2/04-form-honeypot.md)) · GeoIP, dải IP bot công bố ([mvp2/01](mvp2/01-ip-reputation.md)) · `addSignals()` + `extraSignals` · `toFeatures()` ([mvp2/06](mvp2/06-labels-and-data.md)) · `bot.challenge()` + clearance ([mvp2/03](mvp2/03-challenge.md)) · `reportOutcome()` ([mvp2/05](mvp2/05-account-signals.md)) |
| MVP3 | Hành vi chi tiết, dấu vết input CDP ([mvp3/](mvp3/00-scope.md)) |
| MVP10 | Fingerprint + bộ đếm xuyên site, WebRTC, bảng trọng số hiệu chỉnh từ nhãn ([mvp10/](mvp10/00-scope.md)) |
| MVP11 | Mô hình ML ([mvp11/](mvp11/00-scope.md)) |

## 8. Ngoài package

Bên dùng tự làm, package chỉ cung cấp hook và `getVerdict()`:

- DB, schema, thống kê theo ngày, dashboard.
- Gắn cờ đơn hàng, chặn request, quy trình xử lý bot.
- Quản lý nhiều site (`siteId`, danh sách domain), quyền riêng tư / GDPR.
- Tích hợp nền tảng cụ thể. Shopify (triển khai sau): [shopify/](shopify/01-roadmap.md).

## 9. Cấu trúc repo

```
packages/
  bot-client/        src/, dist/ (esm + iife)
  bot-server/        src/ (core, signals/, scoring, schema, store/memory, express)
examples/
  express-demo/      site demo HTML + Express, dùng cho ma trận test
```

Dùng npm workspaces. Build client bằng `esbuild`. Lớp tích hợp nền tảng (app Shopify…) nằm ở repo riêng, cài hai package như mọi bên dùng khác.
