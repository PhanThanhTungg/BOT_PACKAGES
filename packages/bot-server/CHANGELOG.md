# Changelog — @phanthanhtungg/bot-server

## Chưa phát hành (1.0.x: MVP2.1 + MVP3 + MVP4 shadow)

Bản shadow đầu tiên của MVP3 cũng là bản npm đầu tiên chứa code MVP2.1. Phát hành `bot-server` **trước** `bot-client` (server cũ bỏ beacon có minor mới hơn).

### Đổi hợp đồng store (MVP3)

- `mergeSession(delta)`: delta có thể có `bx` (một object / page view). Store nối vào mảng `session.bx`, giữ tối đa **10 phần tử đầu**; server đã bỏ `bx` rỗng trước khi gọi. `memoryStore` và store mẫu MongoDB (`$slice` + `$concatArrays`) đã làm. Store tự viết chưa xử lý thì mất `bx`, không lỗi.

### Thêm (MVP3, shadow)

- Beacon `leave` / `load-leave` nhận trường `bx` ở cấp ngoài cùng (client `init({ behaviorDetail: true })`). Kiểm tra riêng: sai kiểu / ngoài khoảng thì bỏ cả `bx`, phần còn lại của beacon vẫn xử lý; khoá lạ bị bỏ.
- Tín hiệu `behavior.robotic-mouse`, `behavior.synthetic-input` (cùng họ `mouse`), `behavior.robotic-typing`, `behavior.uniform-scroll` — **trọng số mặc định 0** tới bản minor bật trọng số của MVP3 (dự kiến `1.1.0`); thử bằng `weights`.
- Export `bxSignals(bx, browser, thresholds)`, `bxEvaluable`, `BX_THRESHOLDS` (luật C5b / C5c, để chấm thử với ngưỡng khác) và `score`.
- `toFeatures()` v3: thêm `bx` (mảng, tối đa 10 page view đầu).

### Đổi hợp đồng store (MVP4)

- `mergeSession(delta)`: delta có thể có `navLoads`, `directLoads` (số). Store cộng dồn như `pageviews`; session mới bắt đầu từ 0. `memoryStore` và store mẫu MongoDB đã làm. Store tự viết chưa xử lý thì mất hai trường, luật `nav.direct-entry` không chạy, không lỗi.

### Thêm (MVP4, shadow)

- CSS mồi (A9): option `assetPath` (mặc định `/_s/site.css`), adapter `h.asset`, method `assetHit({ ip, ua })`, `req.bot.assetTag` trên route `middleware({ html })` (URL có `?r=` ngẫu nhiên mỗi lần render: cache trình duyệt / service worker không trả lại thay server). Tín hiệu `html.no-assets` (trọng số 0, môi trường, chỉ trong `req.bot`): IP + UA ≥ 20 trang HTML / 10 phút mà không tải CSS mồi lần nào — xét **cả** request có `_bds` / IP + UA có beacon.
- `onNoScriptTraffic` gọi khi có `html.no-beacon` **hoặc** `html.no-assets`, nhận thêm `noAssets`, `noBeacon`; `noCookie` chỉ có khi có `html.no-beacon`. Request `Sec-Purpose` / `Purpose: prefetch` không tính vào bộ đếm trang.
- Beacon `load` / `load-leave` nhận trường `nav` (`navigate` / `reload` / `back_forward` / `prerender`, loại điều hướng theo Navigation Timing). `bot-client` chỉ gửi ở beacon load đầu tiên của document. Server cũ bỏ trường này, không lỗi.
- Mẫu điều hướng (A12): mỗi beacon load có `nav` cộng `session.navLoads`; load `navigate` mà `referrerHost` không thuộc `origins` của site (hoặc host của endpoint) cộng `session.directLoads`. Tín hiệu `nav.direct-entry` (trọng số 0, trực tiếp): `navLoads ≥ 5` và `directLoads − 1 ≥ 0,8 × (navLoads − 1)`. Site có < 2% load `navigate` mang referrer cùng site trên ≥ 500 load / 24 giờ (`Referrer-Policy: no-referrer`; mỗi session tính tối đa 5 load đầu, beacon lệch `Origin` không tính) → không chạy luật, `onError` một lần / ngày. Export `navDirectEntry(session, thresholds)`, `NAV_THRESHOLDS`.
- Tín hiệu `client.gpu-mismatch` (C3e, trọng số 0, trực tiếp, họ `ua`): WebGL renderer mâu thuẫn chắc chắn với hệ điều hành của UA (UA Windows + GPU Apple, UA macOS + Direct3D / GPU di động, UA Android + Direct3D / Apple, UA iOS + GPU khác Apple). Bỏ qua renderer phần mềm / máy ảo (Parallels, VMware, VirtualBox, Microsoft Basic Render) và Windows on ARM (ANGLE + Direct3D).
- `toFeatures()` v4: `behavior.navLoads`, `behavior.directLoads`.
- `middleware({ anonymousClearance: false })`: clearance không session không tính là `cleared` trên route đó (không thêm reason). Mặc định `true`, hành vi cũ. Dùng cho API trả dữ liệu quý (giá, tồn kho).


### Thay đổi hành vi

- **Giảm gắn nhầm người thật:**
  - Link bẫy: adapter Express bỏ qua request `Sec-Fetch-Dest` khác `document` (fetch / XHR). Trước: Quicklink trên Safari prefetch link bẫy trong màn hình bằng XHR → session của khách dính `honeypot.link` → `bot`. Bot chạy JS gọi link bẫy bằng `fetch()` giờ không bị tính.
  - `behavior.untrusted-events` 80 → **60**: một mình chỉ `suspicious`, cần thêm một họ trực tiếp mới thành `bot` (khách chỉ đọc trên trang có script / extension dispatch sự kiện giả).
  - Trần độ khó PoW theo IP 5.000.000 → **1.000.000**: khách trên IP CGNAT không phải giải ~30 giây trên Android tầm trung.
  - Beacon lệch phiên bản bị bỏ nhưng không còn tính vào hạn mức beacon hỏng theo IP (trước: client cache cũ làm rơi cả beacon hợp lệ của người cùng IP).
  - UA Android WebView bỏ `; wv` nhưng còn `Version/4.0 Chrome/` (app ghi đè UA) không còn bị xét `header.no-sec-fetch` / `header.no-client-hints`: WebView đó không gửi `sec-ch-ua` → khách in-app dính `suspicious`, thêm một họ trực tiếp là `bot`.
  - `behavior.untrusted-events` và `behavior.click-without-pointer` cùng họ `untrusted`: trang tự dispatch sự kiện giả + gọi `el.click()` (app trì hoãn JS, trình quản lý mật khẩu tự gửi form), khách rời tab trước khi chạm → 60 (`suspicious`). Trước: 100 (`bot`).
  - `header.no-accept-encoding` vào họ `hdr`: proxy / antivirus chặn HTTPS bỏ cả Accept-Encoding lẫn Sec-Fetch / Client Hints → 40 (`suspicious`). Trước: 70 (`bot`). Script UA Chrome thiếu Accept-Language vẫn `bot`.
  - `rate.pageviews-very-high` chỉ gắn ở beacon load có `nav` (load của document). Đổi route SPA vẫn được đếm nhưng chỉ tới `rate.pageviews-high` (`suspicious`). Trước: lật gallery SPA > 90 route / phút → `bot`.
  - Beacon `Origin: http://<Host>` mà `origins` chưa khai (site còn chạy HTTP): không gắn `server.origin-mismatch`, `onError` nhắc một lần / site. Vẫn không được miễn luật thiếu Sec-Fetch / Client Hints, không góp bộ đếm theo IP → khách trên trang HTTP ra `suspicious`. Trước: `bot` (80).
  - `bot-client`: UA đổi trong cùng tab (Chrome cập nhật rồi khôi phục tab, bật "trang cho máy tính") → tạo `sessionId` mới. Trước: session gắn UA cũ nên server bỏ mọi beacon của tab, không cấp clearance theo session → route `anonymousClearance: false` không bao giờ qua.
  - `bot-client`: `client.automation-globals` chỉ khớp đúng mẫu ChromeDriver (`cdc_` + 22 ký tự + `_`). Trước: biến toàn cục / `name` của form, ảnh, iframe bắt đầu bằng `cdc_` → mọi khách của site thành `bot`.
  - `bot-client` `protectForms()`: form có ô mật khẩu mà không khai `data-bot-form` → `formType = 'login'` (chỉ xét honeypot). Trước: trình quản lý mật khẩu tự đăng nhập trên form `id="customer_login"` (Shopify) → `form.untrusted-fill` + `behavior.click-without-pointer` → `bot`. Form đăng ký có ô mật khẩu muốn xét đủ thì khai `data-bot-form="signup"`.
  - `bot-client` `protectForms()`: form có `<input name="id">` (form sản phẩm Shopify) che `form.id` không còn làm dừng việc gài bẫy các form phía sau.
  - `auth.multi-key-session`: khoá tài khoản bỏ dấu cách đầu / cuối và chuẩn NFC trước khi hash. Trước: một email gõ kèm dấu cách (bàn phím iOS) / NFD tính là tài khoản khác → 5 lần là `bot`.
  - Hạn mức gốc `/bd/c` khoá theo IP + UA. Trước: bot proxy dân cư cùng IP CGNAT làm mọi khách `unknown` / `suspicious` trên IP đó bị 403 khi giải challenge.
  - `html.no-assets` không xét bot tự khai tên (`ua.known-bot` / `ua.ai-crawler`). Trước: coccocbot, bot xem trước link Zalo / Facebook dính sau 20 trang → recipe trang xác minh trả 403.
- **Không ném lỗi:** `issueChallenge` / `redeemChallenge` gặp lỗi `resolveSite` / store → `onError` và `false` (403). `checkRequest` / `middleware()` gặp lỗi `resolveSite` → `onError` và chấm như site chưa khai `origins` (trước: `checkRequest` ném, `middleware()` trả `unknown`).
- Route trong khoá bộ đếm API (`api.burst-*`, `auth.route-attack`) chỉ lấy 256 ký tự đầu: path dài ngẫu nhiên không giữ được hàng trăm MB RAM.
- **Cảnh báo cấu hình mới qua `onError`:** > 50% beacon có `X-Forwarded-For` mà IP không phải mục đầu (CDN không nằm trong `ip.datacenter` như Cloudflare, thiếu `trust proxy`); một `Origin` chưa khai gửi ≥ 20 beacon / 10 phút (một lần / site + origin / instance).
- **Chữ ký Web Bot Auth sai / hết hạn không còn là `bot`.** Trước: `ua.fake-good-bot` (100, trực tiếp) → `bot`. Nay: `agent.signature-invalid` (0, môi trường) rồi xét tiếp như request không ký. `Signature-Agent` của agent đã biết mà thiếu `Signature` / `Signature-Input` cũng là `agent.signature-invalid`.
- **Site không khai `origins` → không xét Web Bot Auth** (không `good-bot`, không `agent.signature-invalid`); `onError` nhắc một lần / site. `@authority` / `@target-uri` chỉ lấy từ host + scheme trong `site.origins`, không còn từ header `Host`. Khai đủ mọi host (`www` và apex, kèm port).
- Beacon tới endpoint khác domain có chữ ký không khớp `origins` → như không ký.
- **`header.no-sec-fetch` và `header.no-client-hints` cùng họ `hdr`**: thiếu cả hai chỉ tính 40 (`suspicious`), không còn 80 (`bot`). Trước đây người thật trên trang HTTP, sau proxy / CDN / antivirus bỏ header, hoặc dùng trình duyệt Chromium cũ / của hãng điện thoại ra `bot` ngay request đầu. Script mang UA Chrome tự thêm `Accept-Language` / `Accept-Encoding` giờ chỉ là `suspicious`.
- **Trang HTTP, request không `Origin` / `Referer`** (gõ URL, từ Google sang, beacon `Origin: null`) hoặc `Referer` từ site HTTP khác: coi là HTTP khi `origins` có `http://<Host>` mà không có `https://<Host>` → không gắn thiếu Sec-Fetch / Client Hints.
- **In-app browser không còn bị `isbot` gắn nhầm `declared-bot`** vì tên app trùng mẫu chung chung (`Grab`, `SmartNews`, `GoogleNews`…): UA WebView (Android `; wv)` hoặc `Version/4.0 Chrome/`, iPhone / iPad WKWebView) chỉ là `ua.known-bot` khi tự nhận `…bot/` / `spider` / `crawl` (tên máy `CUBOT` không tính).

### Thêm

- iCloud Private Relay: `ip.private-relay` (0), miễn / nới bộ đếm theo IP (kể cả hạn mức beacon hỏng), không so ASN giữa hai IP relay; option `lists.privateRelay`.
- PoW theo IP: bước độ khó và hạn mức `/bd/c` riêng cho lời giải của session `human` cùng UA; lượt `/bd/c` trả `retryAfter` (session chưa ghi) chỉ tính hạn mức chung.
- `toFeatures()` v2: `ua.browser = 'brave'`, `privateRelay`, `client.brave`, `mtp` / `sw` / `sh` / `dpr`.
- Tín hiệu `client.touch-mismatch`, `client.state-changed`, `behavior.click-teleport` — **trọng số mặc định 0** tới bản minor bật trọng số của MVP2.1 (dự kiến `1.2.0`); bật thử bằng `weights`.
- Beacon `form` cộng `ck` / `tp` / `tr` vào `session.counters` kể cả khi không có tín hiệu `form.*`.
- `req.bot.agent: true` (và `agent: true` trong kết quả `checkRequest()`) khi `good-bot` nhờ chữ ký của agent `kind: "agent"` (`data/signature-agents.json`).
- `onError` khi chữ ký Web Bot Auth sai (đủ ba header): tối đa 1 lần / giờ / site.
