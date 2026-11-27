# 01 — `bot-client`: nạp, định danh, gửi beacon

> Package: `@phanthanhtungg/bot-client`. API: [../packages.md §4](../packages.md#4-phanthanhtunggbot-client).

## Mục đích

Đây là "mắt" của hệ thống trên website: chạy trong trình duyệt khách, thu tín hiệu ([02](02-client-signals.md)) và gửi beacon về `bot-server` ([03](03-ingest-api.md)). Không có script này thì chỉ còn thấy được bot qua link bẫy ([05](05-honeypot.md)).

## 1. Nạp script

| Cách | Dùng khi | Cấu hình |
|---|---|---|
| `import { init } from '@phanthanhtungg/bot-client'` (bản ESM) | Site có bundler | Truyền vào `init({ endpoint, siteId, trapPath, consent, requireConsent })` |
| `<script src=".../bot-client.js" data-endpoint data-site data-trap defer>` (bản IIFE) | Site không có bundler, hoặc nền tảng chỉ cho chèn thẻ script | Đọc từ thuộc tính `data-*` của chính thẻ (`document.currentScript`), tự gọi `init` |

- Bản IIFE do site **tự host** (copy từ `dist/`), không tải từ CDN bên ngoài.
- Thiếu `endpoint` hoặc `siteId` → không làm gì, không lỗi.

## 2. Định danh

| ID | Lưu ở | Sống bao lâu | Dùng để |
|---|---|---|---|
| `visitorId` | `localStorage` | Tới khi bị xoá | Gom nhiều session của một trình duyệt; nối với đơn hàng / form qua `getVerdict({ visitorId })` |
| `sessionId` | `sessionStorage` | Một tab, tới khi đóng tab | Đơn vị chấm điểm ([06](06-scoring.md)) |
| `pageviewId` | Biến trong bộ nhớ | Một page view: một lần tải trang, hoặc một lần đổi `pathname` trong SPA ([§3](#3-thời-điểm-thu--gửi)) | Ghép beacon `load` với `leave` |

- Sinh bằng `crypto.randomUUID()`. Đọc / ghi storage luôn bọc `try/catch`: Safari chế độ riêng tư hoặc storage bị chặn thì vẫn chạy, chỉ là không có ID bền.
- `init()` trả về `bot.sessionId` và `bot.visitorId` để site gắn vào đơn hàng / form của mình.
- Key trong storage có prefix riêng của package để không đụng key của site.

## 3. Thời điểm thu & gửi

| Beacon | Khi nào | Nội dung |
|---|---|---|
| `load` | Kiểm tra rẻ (C1, UA, ngôn ngữ…) chạy ngay khi script chạy; phần nặng (WebGL) trong `requestIdleCallback` (fallback `setTimeout`), xong thì gửi. Tới `pagehide` mà chưa gửi thì gửi gộp với `leave` (`type = load-leave`): bot đóng trang nhanh vẫn để lại dấu vết | ID, URL (không kèm query string), tín hiệu môi trường ([02](02-client-signals.md) nhóm C1–C3) |
| `leave` | `visibilitychange` sang `hidden` hoặc `pagehide` — gửi **một lần** mỗi page view | ID, thời gian trên trang, tóm tắt hành vi ([02](02-client-signals.md) nhóm C5) |

Cách gửi:

- Dùng `navigator.sendBeacon`, fallback `fetch(..., { keepalive: true })`.
- Body là JSON nhưng gửi với kiểu `text/plain`. Lý do: khi `endpoint` khác domain, `sendBeacon` không chạy được CORS preflight, nên chỉ dùng được kiểu nội dung "đơn giản". Cùng domain thì không cần, nhưng giữ một kiểu cho đơn giản.
- Không retry. Mất một beacon thì bỏ qua.
- **Prerender** (Speculation Rules): `document.prerendering === true` thì chưa làm gì, đợi sự kiện `prerenderingchange`. Trang prerender mà người dùng không mở thì không có beacon, không tính page view.
- **Tab mở ở nền** (Ctrl+click, chuột giữa): `document.visibilityState === 'hidden'` lúc script chạy thì vẫn thu tín hiệu rẻ nhưng **chưa gửi** `load`, đợi lần đầu `visibilitychange` sang `visible`. Tab bị đóng mà chưa từng hiện lên thì không có beacon, không tính page view. Lý do: tab nền dùng chung `sessionId` (trình duyệt sao chép `sessionStorage`); mở 30 tab trong một phút sẽ dính `rate.pageviews-high`, và tab nền không có tương tác nên theme tự gọi `el.click()` sinh `behavior.click-without-pointer` — hai họ trực tiếp → `bot` oan. Trình duyệt automation mở trang ở trạng thái hiển thị nên không bị ảnh hưởng.
- **bfcache:** quay lại bằng Back / Forward khôi phục trang mà không chạy lại script. Bắt `pageshow` với `event.persisted === true`: coi như page view mới — sinh `pageviewId` mới, reset cờ "đã gửi `leave`", gửi `load` (chỉ phần tín hiệu rẻ, không chạy lại WebGL). Không làm thì mỗi lần Back mất cả page view lẫn `leave`, làm lệch `rate.pageviews-*` và `behavior.no-leave`.

**SPA (đổi trang không tải lại):** mỗi lần `location.pathname` đổi mà không tải lại trang là một page view mới, xử lý như bfcache: gửi `leave` của page view cũ (kèm bộ đếm hành vi), reset bộ đếm, sinh `pageviewId` mới, gửi `load` chỉ với tín hiệu rẻ. Không làm thì site SPA (Next.js, Nuxt, React Router…) chỉ có 1 page view mỗi session, và mọi luật cấp session (`behavior.no-interaction`, `behavior.no-leave`, `rate.pageviews-*`) không bao giờ kích hoạt.

- Tự phát hiện bằng Navigation API: sự kiện `currententrychange` của `window.navigation`, bắn cho mọi điều hướng cùng document (`pushState`, `replaceState`, Back / Forward, `intercept()`). Có trên Chromium, Safari 26.2 và Firefox 147 trở lên (Baseline từ 1/2026) — kiểm tra lại khi code. **Không** ghi đè `history.pushState` (§4).
- Chỉ tính khi `pathname` đổi. Đổi hash hoặc query thì bỏ qua: tab, bộ lọc, phân trang bằng query không phải page view.
- Trình duyệt chưa có Navigation API: chỉ còn `popstate` (Back / Forward). Site cần đủ thì gọi tay `bot.pageview()` trong router; lời gọi trùng `pathname` với page view hiện tại bị bỏ qua. Thiếu page view là fail open: luật cấp session ít kích hoạt hơn, không gắn nhầm ai.

## 4. Hiệu năng & an toàn cho website

- Kích thước ≤ 10 KB gzip, không thư viện ngoài (trừ BotD nếu vừa, [02](02-client-signals.md#dùng-botd-hay-tự-viết)).
- Không chặn render: nạp `defer`, thu tín hiệu lúc rảnh, listener hành vi đăng ký dạng `passive` và chỉ **đếm**, không lưu từng sự kiện.
- Toàn bộ script bọc trong `try/catch` cấp cao nhất; lỗi thì im lặng, không ghi console ở production.
- Không đổi DOM nhìn thấy được. Ngoại lệ duy nhất là chèn link bẫy ẩn ([05](05-honeypot.md)).
- Không ghi đè global của trang. Bản IIFE nằm trong một IIFE; bản ESM không có side effect khi import, chỉ chạy khi gọi `init()`.
- Chặn chạy hai lần nếu site vô tình nạp trùng hoặc gọi `init()` hai lần (cờ trên `window`).
- Không đưa source map lên production ([../packages.md §3](../packages.md#3-phân-phối-private)).

## 5. Consent (quyền riêng tư)

Package không biết site dùng banner consent nào. Site truyền vào `consent: () => boolean` (đọc từ CMP của site).

| Cấu hình | Hệ quả |
|---|---|
| `requireConsent: true` — chỉ chạy khi `consent()` trả `true` | An toàn pháp lý hơn, nhưng **bot gần như không bao giờ bấm đồng ý** → bot vô hình ở các thị trường có banner (EU) |
| `requireConsent: false` (mặc định) — luôn chạy với mục đích bảo mật / chống gian lận; `consent()` trả `false` thì **không lưu ID bền** (không `localStorage`, `visitorId` chỉ sống trong trang) | Vẫn thấy bot, nhưng không nối được nhiều session, không nối được đơn hàng cho khách chưa đồng ý |

`consent` mặc định là `() => true` (site không có banner). Mặc định nào cho `requireConsent` cần ý kiến pháp lý ([00 §11](00-scope.md#11-còn-để-ngỏ)).

## 6. Payload

Không tin payload: server validate lại toàn bộ ([03](03-ingest-api.md)). Script chỉ gửi:

- `v` (phiên bản package), `siteId`, `type` (`load` / `leave` / `load-leave`), `visitorId`, `sessionId`, `pageviewId`
- `path` (bỏ query string để không vô tình gửi token/email trong URL), `referrerHost`
- `signals`: object theo [02](02-client-signals.md) — giá trị thô hoặc boolean, không gửi fingerprint đầy đủ

Không gửi: tên, email, nội dung form, cookie, query string.

## 7. Test case

Chạy trên `express-demo` ([00 §9](00-scope.md#9-kiểm-thử--definition-of-done)).

| Tình huống | Kỳ vọng |
|---|---|
| Nạp bằng thẻ script với `data-*` | Mỗi page view có 1 beacon `load`, khi rời trang có 1 beacon `leave` |
| Nạp bằng `import` + `init()` | Như trên |
| Thiếu `endpoint` / `siteId` | Không gửi gì, console sạch |
| Chuyển tab qua lại nhiều lần | `leave` chỉ gửi một lần cho mỗi page view |
| `localStorage` bị chặn (Safari riêng tư) | Không lỗi, vẫn gửi beacon, `visitorId` tạm |
| `consent()` trả `false`, `requireConsent: false` | Vẫn gửi beacon, không ghi `localStorage` |
| `consent()` trả `false`, `requireConsent: true` | Không gửi gì |
| `endpoint` trả lỗi / không phản hồi | Trang không bị ảnh hưởng, console sạch |
| Script nạp 2 lần / `init()` gọi 2 lần | Chỉ chạy 1 lần |
| Trang bị đóng / chuyển đi < 1 giây sau khi tải | Vẫn có 1 beacon `load-leave` |
| Trang được prerender, người dùng không mở | Không gửi gì |
| Trang prerender rồi người dùng mở | Beacon `load` gửi sau khi mở |
| Ctrl+click mở 3 tab nền, chưa xem tab nào | Không có beacon từ 3 tab đó; xem tab nào thì tab đó gửi `load` |
| Mở 35 tab nền trong 1 phút rồi đóng hết không xem | Không beacon, không `rate.pageviews-*` |
| Đi tới trang khác rồi bấm Back (bfcache) | Trang khôi phục có thêm 1 `load` với `pageviewId` mới, rời đi lại có `leave` |
| SPA đổi route bằng `history.pushState`, `pathname` đổi (Chrome) | 1 `leave` của page view cũ, 1 `load` với `pageviewId` mới; `sessionId` giữ nguyên |
| SPA chỉ đổi hash hoặc query | Không có beacon mới |
| `bot.pageview()` gọi ngay sau lần tự phát hiện, cùng `pathname` | Không gửi trùng |
| Trình duyệt không có Navigation API, site không gọi `bot.pageview()` | Không lỗi; page view chỉ tính theo lần tải trang và `popstate` |
| URL có `?email=...` | `path` gửi đi không có query string |
| Lighthouse bật / tắt client | Chênh lệch điểm không đáng kể |
| Kích thước build | ≤ 10 KB gzip, cả bản ESM lẫn IIFE |
