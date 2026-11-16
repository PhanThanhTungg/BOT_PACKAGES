# @phanthanhtungg/bot-server

## Chấm điểm

Mỗi session có một nhãn, chỉ nâng không hạ: `human` < `suspicious` < `declared-bot` < `bot` < `good-bot` (xác thực DNS luôn thắng). Đọc qua `getVerdict()` hoặc `onSessionChange(session, prevType)`; lần phân loại đầu có `prevType = null`. Beacon xử lý song song nên `onSessionChange` của cùng session có thể đến sai thứ tự: chỉ ghi đè nhãn đã lưu khi `session.typeRank` mới lớn hơn.

- `bot` cần `score ≥ 70`, tín hiệu **trực tiếp** ≥ 40 và đến từ ≥ 2 họ khác nhau, hoặc một tín hiệu trực tiếp ≥ 70. Tín hiệu môi trường (DevTools, máy ảo, IP dùng chung…) chỉ góp điểm, một mình không bao giờ ra `bot`.
- `weights: { [id]: số }` ghi đè trọng số (0 = tắt, vẫn nằm trong `reasons`). `thresholds` mặc định `{ bot: 70, suspicious: 40, direct: 40, directFamilies: 2 }`, ghi đè từng khoá.
- Bảng trọng số, nhóm, họ: [requirements/mvp1/06-scoring.md](../../requirements/mvp1/06-scoring.md).

## Link bẫy

Bắt crawler đi theo mọi link (kể cả bot không chạy JS) và bot JS bấm link ẩn. Chi tiết: `requirements/mvp1/05-honeypot.md`.

**1. Mount route** (cùng `trust proxy` như endpoint beacon):

```js
app.get('/bd/t/:siteId/:token', expressHandlers(bot).trap) // luôn trả 404 rỗng, no-store
```

`trapPath` (ở đây `/bd/t`) **không nên** chứa chữ `bot`, `trap`, `honeypot`: scraper có thể lọc link theo tên. Client nhận cùng giá trị qua `trapPath` / `data-trap` và tự chèn link ẩn mang `sessionId`.

**2. Link tĩnh** cho bot không chạy JS — đặt trong template HTML của site (token cố định `s`):

```html
<a href="/bd/t/site_123/s" rel="nofollow" aria-hidden="true" tabindex="-1"
   style="position:absolute;left:-9999px;top:auto">&#8203;</a>
```

**3. `robots.txt`** (không bắt buộc):

```
User-agent: *
Disallow: /bd/t/
Disallow: /bd/t/site_123/r
```

Dòng đầu để bot tốt tuân thủ không vào bẫy. Dòng thứ hai là bẫy robots.txt: không trang nào trỏ tới, ai vào là đã đọc `robots.txt` rồi cố tình vào đường bị cấm (`source = 'robots'`).

**4. Speculation Rules / prefetch:** loại `<trapPath>` khỏi rule prefetch của site. Adapter đã bỏ qua request có `Sec-Purpose` / `Purpose: prefetch`, `X-Purpose: preview`, `X-Moz: prefetch` và `Sec-Fetch-Site: cross-site`; tự gọi `bot.trapHit({ siteId, ip, ua, token })` thì phải tự lọc như vậy.

**5. Kết quả:** `onTrapHit({ siteId, ip, ua, source, verified, verifiedBot })`, `source` ∈ `js` · `static` · `robots`. Bot tốt đã xác thực DNS có `verified: true` và không bị gắn cờ. Lưu lại để báo cáo crawler (số lượt, IP / UA hàng đầu). Session bấm link JS của chính nó có `honeypot.link`; session khác cùng IP + UA có `honeypot.ip-ua`.
