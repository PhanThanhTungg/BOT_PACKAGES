# MVP4 — Kết quả triển khai đợt 1 (29/11/2026)

> Nhánh `feat/mvp4`, tách từ `main` tại `7f864df`. Mỗi task có mục **Khác requirement** ở cuối, ghi những chỗ code làm khác hoặc chưa làm so với [00-scope.md](00-scope.md) và các file 01–03.

## Tóm tắt

**MVP4 chưa đạt DoD.** Phần **code** làm được ngay trên `express-demo`, không cần site public hay tài khoản ngoài, đã xong:

- **T4.7 (a), (b), (c):** công thức chặn cào nội dung.
- **T4.2:** CSS mồi (A9).
- **T4.3 + T4.4:** mẫu điều hướng (A12).
- **T4.5:** luật GPU lệch nền tảng (C3e), chỉ phần luật.
- **T4.8:** tài liệu.

Mọi tín hiệu MVP4 có **trọng số 0** (shadow). Chưa phát hành npm, nên chưa có ngày bắt đầu 2 tuần shadow. T4.1, T4.9, T4.10 **phải đợi**: `express-demo` public, tài khoản anti-detect browser, proxy dân cư, thiết bị, và dữ liệu shadow.

Kiểm tra:

- `npm test`: 359 test, 358 đạt, 0 lỗi, 1 bỏ qua (test Mongo khi không có `MONGO_URL`).
- Test Mongo chạy riêng với `mongo:7` trong docker: 9/9 đạt.
- Build `bot-client`: **6153 B gzip** (ESM), **6215 B gzip** (IIFE). Trước MVP4 là 6098 / 6163 B: `nav` tốn +55 B, dưới mức 100 B.
- Bản `bot-server` cũ nhận beacon có `nav`: chạy schema của `main` trên beacon có `nav` thì beacon hợp lệ, `nav` bị bỏ.

| Task | Trạng thái | Commit |
|---|---|---|
| T4.1 Đo nền ma trận crawler | **Chưa làm, phải đợi** | — |
| T4.2 CSS mồi (A9) | **Xong phần code** | `cc3e95a` |
| T4.3 `nav` ở client | **Xong** | `68c9d1f` |
| T4.4 `nav.direct-entry` ở server | **Xong phần code** | `95346cb`, `a600c61` |
| T4.5 `client.gpu-mismatch` | **Xong phần luật**; phân tích offline không làm được | `dd886ec` |
| T4.6 Canvas | Hoãn theo spec (§9) | — |
| T4.7 Công thức chặn cào | **Xong phần code + README**; số liệu ma trận phải đợi | `41b7b5b`, `031d7a8`, `b1f14ab`, `87fed58` |
| T4.8 Phát hành shadow | **Xong tài liệu**, chưa phát hành npm | `2ad1caf` và README / CHANGELOG trong từng commit |
| T4.9 Bật trọng số | **Chưa làm, phải đợi** (≥ 2 tuần shadow) | — |
| T4.10 Ma trận + DoD | **Chưa làm, phải đợi** | — |

## T4.7 (a) — `middleware({ anonymousClearance })`

- `clearanceOk()` nhận thêm `anonymous`. Token không session hợp lệ trên route `false` → `cleared = false`, **không** thêm `challenge.passed` / `challenge.invalid`. Token hỏng vẫn ra `challenge.invalid` như cũ.
- Test: token không session bị từ chối khi `false`, được nhận khi mặc định (test cũ); token gắn session vẫn được nhận.
- `express-demo`: `/api/price?n=` sau `middleware({ anonymousClearance: false, apiRateLimit: { session: 60, ip: 300 } })`. `bot` hoặc chưa `cleared` → 403; trang sản phẩm gọi `bot.challenge()`, thử lại **một lần**, rồi hiện thông báo. Có `<noscript>` cho người tắt JS.
- E2E: client HTTP không session → 403, kể cả khi đã giải bài không session (cùng token vẫn qua `/api/login`). Beacon giả + tự giải PoW theo session → lấy được giá. Đây là giới hạn đã biết; một lời giải 500.000 mất ~0,2 giây bằng `node:crypto`.

**Khác requirement**

- Số trang nằm trong query (`/api/price?n=3`), không trong path: `api.burst-session` đếm theo route = path, path có id thì mỗi trang là một route riêng và hạn mức vô tác dụng.
- Spec gợi ý "tăng `challengeDifficulty.human` cho route đó" (§10). Option này là của `createBotServer`, áp cho mọi route, không đặt riêng một route được. README ghi rõ điều này; không thêm option theo route.
- Trang sản phẩm chờ `visibilityState == 'visible'` và hết `prerendering` rồi mới gọi `/api/price`: tab nền chưa có beacon load nên chưa có session, `challenge()` lùi về bài không session mà route không nhận → khách mở sản phẩm bằng Ctrl+click thấy "Không tải được giá". Kiểm bằng Chrome thật (patchright, có giao diện, giả lập tab nền 3 giây): trước khi sửa tab nền lỗi, sau khi sửa tải được giá; tab hiện lấy được giá ở lần tải đầu (`api.no-session` → `challenge()` chờ session → `challenge.passed`).
- Chưa kiểm trên điện thoại tầm thấp / store gom lô: beacon load + ghi store lâu hơn ~2 giây thì `challenge()` vẫn lùi về bài không session.

## T4.2 — CSS mồi (A9)

- Option `assetPath` (mặc định `/_s/site.css`), adapter `h.asset`, method `bot.assetHit({ ip, ua })`, `req.bot.assetTag` trên route `middleware({ html })`.
- `html.no-assets` xét **độc lập** với beacon và `_bds`: bộ đếm trang riêng (`html-all`) đếm cả request có session. `html.no-beacon` giữ nguyên hành vi cũ (chỉ request không session).
- `onNoScriptTraffic` gọi khi có một trong hai, nhận `noAssets`, `noBeacon`. Request `Sec-Purpose` / `Purpose: prefetch|prerender` không tính.
- Đủ test case của [01](01-asset-beacon.md#test-case) trừ ba ca cần trình duyệt thật / danh sách lọc (xem dưới). Test cũ "trình duyệt thật 30 trang", "tắt JS giữ cookie" được thêm một lượt tải CSS mồi cho đúng hành vi trình duyệt.

**Khác requirement**

- **Khoá đếm CSS mồi là IP + UA, không có site** (spec: `site + IP + UA`). Đường dẫn cố định không mang `siteId`, nên `h.asset` không biết site. Hệ quả: nhiều site chung một `bot-server` thì tải CSS ở một site miễn A9 ở các site kia. Ghi `shortcut:` trong code và README. Nâng cấp khi cần: thêm `?s=<siteId>` vào `assetTag`.
- `assetTag` thêm `?r=` ngẫu nhiên mỗi lần render (không kiểm, nên HTML cache ở CDN vẫn dùng được): service worker `CacheFirst` / cache trình duyệt không trả lại CSS mồi thay server. Kiểm bằng Chrome thật (patchright, có giao diện) duyệt 25 trang `express-demo`, bật và tắt JS: 0 trang xác minh, 25 lượt tải CSS mồi. Chưa kiểm Firefox / Safari.
- `onNoScriptTraffic.pages` giờ là số trang của IP + UA **kể cả** request có session (trước: chỉ request không session). `noCookie` chỉ có khi có `html.no-beacon`.
- Kiểm với EasyList / uBlock: tải EasyList, EasyPrivacy, `uAssets/filters.txt`, `uAssets/privacy.txt` (29/11/2026) rồi khớp URL bằng **bộ khớp thô tự viết** (chuyển cú pháp ABP sang regex, bỏ luật có `domain=` / `3p` / chỉ loại khác stylesheet). Không luật chung nào khớp `/_s/site.css`. Đây không phải engine uBlock thật.
- **Chưa kiểm:** link preview (Slack, Zalo, iMessage) có dính không (spec: "Kiểm ở T4.2"). Chưa thêm điều kiện bỏ qua UA đã khai là bot.
- **Chưa kiểm bằng trình duyệt thật:** "trình duyệt thật bật / tắt JS duyệt 25 trang `express-demo`". Test mô phỏng bằng một lượt `assetHit`. Quan sát phụ: `wget -r` có tải `<link rel=stylesheet>` nên **không** dính `html.no-assets` (test e2e wget vẫn đạt). Đây là ca "client tải mọi stylesheet" đã ghi ở §1.

## T4.3 — `nav` ở client

- Beacon `load` / `load-leave` có `nav` = `performance.getEntriesByType('navigation')[0]?.type`. Không có Navigation Timing hoặc ném lỗi → không gửi.
- Schema server: `nav` enum 4 giá trị.
- Unit test: bốn giá trị; ba ca không có Navigation Timing.

**Khác requirement**

- `nav` **chỉ gửi ở beacon load đầu tiên của document**. Load của SPA (`pushState`, `bot.pageview()`) và khôi phục bfcache không có `nav`. Loại điều hướng là của document, nên load SPA mà gửi lại `nav: 'navigate'` cùng `referrerHost` của lần vào trang sẽ bị tính là "vào thẳng": người đến từ Google rồi bấm 5 link SPA sẽ dính. Spec (02 §3) ghi "SPA … không tính", code làm đúng ý đó.
- Giá trị `nav` ngoài enum làm **cả beacon** không hợp lệ (bị bỏ, đếm vào hạn mức beacon hỏng), không chỉ bỏ trường. Chỉ `bot-client` gửi `nav`, và Navigation Timing chỉ có 4 giá trị.

## T4.4 — `nav.direct-entry` ở server

- `session.navLoads`, `session.directLoads`; `mergeSession` cộng dồn (memory, Mongo, `packages.md`, CHANGELOG ghi đổi hợp đồng).
- Luật là hàm thuần export `navDirectEntry(session, thresholds)` + `NAV_THRESHOLDS = { minLoads: 5, ratio: 0.8 }`, chạy sau khi ghi beacon load, mỗi session gắn một lần.
- Chốt chặn theo site: bộ đếm 24 giờ số load `navigate` và số có referrer cùng site; < 2% trên ≥ 500 load → không chạy luật, `onError` một lần.
- `toFeatures()` v4: `behavior.navLoads`, `behavior.directLoads`.
- Đủ test case của [02](02-navigation-pattern.md#test-case), thêm hai ca `Referrer-Policy` (helmet `no-referrer`, mặc định `strict-origin-when-cross-origin`).

**Khác requirement**

- Referrer cùng site = host thuộc `origins` **hoặc** bằng header `Host` của request beacon (endpoint cùng domain). Cùng quy tắc với kiểm tra `Origin` hiện có. Không có vế này thì site không khai `origins` sẽ bị tính mọi load là vào thẳng.
- Chốt chặn theo site **đếm tối đa `minLoads` (5) load đầu mỗi session** và bỏ beacon lệch `Origin` (`Origin: null` của trang `no-referrer` vẫn đếm). Spec đếm mọi load: một crawler `goto` 500 trang trong một session kéo tỷ lệ cùng site của site nhỏ xuống < 2%, tắt luật 24 giờ cho mọi crawler sau. Vẫn tắt được bằng ~100 session giả / ngày (beacon không ký).
- Chốt chặn theo site **giữ trạng thái tắt 24 giờ** từ lúc phát hiện (cờ dùng chung, Redis nếu có), commit `a600c61`. Spec chỉ nói bộ đếm 24 giờ; bộ đếm là cửa sổ cố định nên ngay sau khi đặt lại (< 500 load) luật lại chạy trên site `no-referrer` và gắn nhầm khách thật.
- **Chưa kiểm:** khôi phục tab sau khi khởi động lại trình duyệt báo `nav` gì (cần trình duyệt thật). "`sessions.directLoads` có giá trị trên `express-demo`" chỉ kiểm bằng unit test với `memoryStore`, chưa chạy demo bằng trình duyệt.

## T4.5 — `client.gpu-mismatch`

- Hàm thuần `gpuMismatch(uaFeatures(ua), renderer)` trong `signals/client.js`, gọi trong `loadSignals`. Trọng số 0, nhóm trực tiếp, họ `ua`.
- Đủ test case của [03 §1](03-antidetect-consistency.md#test-case) (bảng 21 ca), thêm ca cùng họ với `client.platform-mismatch`.

**Khác requirement**

- **Không làm được phân tích offline** "`client.renderer` × UA trên `features` sẵn có": `features` không lưu `renderer` (`clientValues` chỉ giữ số / boolean, không giữ chuỗi tự do), và chưa có dữ liệu `express-demo` public. Không thêm `renderer` vào `features` vì đó là chuỗi fingerprint, vượt phạm vi dữ liệu MVP2 §06. Thay bằng: tín hiệu chạy shadow, tỷ lệ dính trên nhóm đối chứng đọc bằng `weekly-stats.js` như mọi tín hiệu khác. **Chưa có** "bảng tỷ lệ dính trên `internal-human` và nhóm đối chứng".
- Bảng luật **hẹp hơn** spec:
  - Dòng "Desktop + GPU di động" chỉ áp cho Windows / macOS, **bỏ Linux**: bo mạch ARM chạy Linux (Mali qua Panfrost) là người thật, không chắc mâu thuẫn.
  - iOS bỏ qua chuỗi chung `WebKit WebGL` / `Mozilla…`: client trả `WebKit WebGL` khi WebKit không có `WEBGL_debug_renderer_info`, đó không phải GPU khác Apple.
- `gpuMismatch` export trong module, **không** export ở `index.js` (không có bảng ngưỡng để chấm thử).

## T4.7 (b) — Trang xác minh trên route HTML

- `/p/:n` của `express-demo`: có `html.no-assets` → `403`, `Cache-Control: no-store`, trang chỉ có thẻ CSS mồi + `<meta http-equiv="refresh" content="1">`.
- E2E: client HTTP không tải CSS: trang 1–19 → 200, trang 20 → trang xác minh; tải `/_s/site.css` một lần → trang sau 200.

**Khác requirement**

- "Trang challenge" làm thành **trang xác minh không PoW**: trình duyệt (kể cả tắt JS) tải CSS trong `<head>` nên lần tải lại qua, còn client HTTP chỉ nhận trang này mãi. Trang có PoW thì người tắt JS không qua được, trái với DoD "trình duyệt thật (kể cả tắt JS) không bị chặn ở (b)".
- Chưa kiểm bằng trình duyệt thật tắt JS (ma trận người thật, T4.10).

## T4.7 (c) + README "Chống cào nội dung"

- README có mục mới: công thức (a) kèm đoạn code server + trình duyệt, (b), (c) JA4 qua `extraSignals` (proxy ghi header, site so danh sách rồi `addSignals` / `checkRequest`). Ghi rõ (a) chỉ chặn crawler không có session; crawler có session `human` qua được, chỉ tốn PoW; người thật chặn script / đổi mạng giữa session bị chặn ở route đó.

**Khác requirement**

- Không có.

## T4.8 — Phát hành shadow

- README: `assetPath`, `h.asset`, `assetTag`, `nav`, `navLoads` / `directLoads`, `anonymousClearance`, `client.gpu-mismatch`. `packages.md`: `Session`, hợp đồng `mergeSession`, bảng API MVP4. CHANGELOG: mục "Đổi hợp đồng store (MVP4)" và "Thêm (MVP4, shadow)".

**Khác requirement**

- **Chưa phát hành npm, chưa tăng số phiên bản**: phát hành là việc ra ngoài, cần người duyệt và thường gộp với bản shadow MVP2.1 / MVP3 đang chờ (CHANGELOG ghi chung mục "Chưa phát hành 1.0.x"). Chưa có ngày bắt đầu 2 tuần shadow.
- Câu mô tả trong `reasons.js` cho ba id mới chưa thêm (spec để ở T4.9).

## Việc còn lại

| Task | Cần |
|---|---|
| T4.1 | `express-demo` public (MVP2.1 T21.10), tài khoản GoLogin / AdsPower, proxy dân cư; Firecrawl / Crawl4AI / Browser Use |
| T4.8 (phát hành) | Người duyệt; phát hành `bot-server` trước `bot-client` |
| T4.5 (bảng tỷ lệ) | ≥ 2 tuần shadow có `client.gpu-mismatch` trong `features.signals`; máy Windows trong Parallels, VDI, máy GPU rời, iPad |
| T4.9 | ≥ 2 tuần shadow + công cụ T3.7 |
| T4.10 | Sau T4.9; ma trận người thật (tắt JS, khôi phục tab, bookmark, Brave, Tor, CanvasBlocker…) |
