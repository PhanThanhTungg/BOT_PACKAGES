# MVP1/05 — Link bẫy: thiết kế ngắn

Spec: [requirements/mvp1/05-honeypot.md](../../../requirements/mvp1/05-honeypot.md). Đã duyệt 2026-11-13.

## Mục đích
Thấy bot không chạy JS (link tĩnh, bẫy robots.txt) và bắt chắc bot JS bấm link ẩn (`honeypot.link` 100); cờ yếu `honeypot.ip-ua` (40, môi trường) cho session khác cùng IP + UA.

## Không làm
Chấm điểm thật (06 — `scoring.js` vẫn trả `human`, test kiểm tín hiệu chứ không kiểm nhãn); cờ xuyên site (MVP3); test trên trình duyệt thật (ma trận DoD).

## Cách làm (đã chọn — chỉ một cách hợp lý: mở rộng khung `trapHit` / `expressHandlers().trap` có sẵn)
- **Server `index.js`:** 2 `LRUCache`
  - `trapSessions`: `siteId+token` → `hash(ua)`, TTL 24 giờ.
  - `trapIps`: `siteId+ip+hash(ua)` → token, TTL 24 giờ; không UA → `siteId+ip`, TTL 1 giờ. Tắt khi `ipOff` (`trust proxy` sai).
  - `trapHit`: site lạ → bỏ. `signalsOf` xác thực bot tốt → `onTrapHit({ verified: true, verifiedBot })`, không cờ. Còn lại ghi cờ; session đã có + UA khớp → merge `honeypot.link` + `classify` ngay. Gọi `onTrapHit({ siteId, ip, ua, source, verified: false })`.
  - `processBeacon`: cờ session khớp (UA khớp) → `honeypot.link`; cờ IP + UA khớp và token ≠ sessionId → `honeypot.ip-ua`.
- **Adapter Express:** `Sec-Purpose`/`Purpose` chứa `prefetch`, `X-Purpose: preview`, `X-Moz: prefetch`, `Sec-Fetch-Site: cross-site` → 404, không gọi `trapHit`.
- **Client `src/trap.js`:** có `trapPath` → lúc rảnh chèn `<a rel=nofollow aria-hidden=true tabindex=-1>` vào cuối `<body>`, trỏ `<trapPath>/<siteId>/<sessionId>`; cách ẩn ngẫu nhiên 1/3 (ngoài màn hình; `clip-path: inset(50%)` 1 px; trong khung `overflow:hidden` 0×0).
- **Demo:** link tĩnh trong `index.html`, `public/robots.txt` (`Disallow: /bd/t/`, `Disallow: /bd/t/demo/r`).
- **Tài liệu:** `packages/bot-server/README.md` mục "Link bẫy".
- **Test:** các ca không cần trình duyệt trong bảng test của spec, vào `test/server.test.js`.
