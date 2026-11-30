# 02 — Mẫu điều hướng: trang vào thẳng (A12)

## Mục đích

Crawler chạy trình duyệt (stealth, anti-detect, Crawl4AI, Firecrawl, AI agent) thường có sẵn **danh sách URL** (sitemap, trang danh mục đã cào) rồi `page.goto` từng URL. Môi trường của nó có thể sạch, chuột có thể giống người, nhưng **cách đi** giữa các trang thì khác: mỗi trang là một lần điều hướng mới, không qua link của site, nên không có referrer cùng site. Người thật đi bằng cách bấm link: trang thứ hai trở đi gần như luôn có referrer cùng site, hoặc là back / forward / reload.

Tín hiệu này không phụ thuộc fingerprint, nên vượt được anti-detect browser. Nhưng **né rất rẻ**, không cần viết riêng theo site. Đã kiểm bằng Playwright + Chrome (28/11/2026):

| Cách điều hướng | `document.referrer` | `nav` | Dính |
|---|---|---|---|
| `page.goto(url)` | rỗng, kể cả khi đang ở trang cùng site | `navigate` | Có |
| `page.goto(url, { referer: 'https://site/...' })` | URL cùng site | `navigate` | Không |
| `page.evaluate(u => location.href = u, url)` | trang trước, cùng site | `navigate` | Không |

Giữ tín hiệu vì Crawl4AI, Firecrawl, Browser Use mặc định dùng `goto` thường. Dữ liệu quý vẫn phải nằm sau T4.7 (a) ([00 §1](00-scope.md#1-mục-tiêu)).

## 1. Client

Beacon `load` thêm `nav` = `performance.getEntriesByType('navigation')[0]?.type` (`navigate` / `reload` / `back_forward` / `prerender`). Không có Navigation Timing thì không gửi `nav`. `referrerHost` đã có sẵn.

## 2. Server

**Load vào thẳng** = beacon `load` có `nav === 'navigate'` **và** `referrerHost` không thuộc `origins` của site (`resolveSite`), kể cả `referrerHost` rỗng.

- Mỗi load có `nav` cộng 1 vào `session.navLoads`; mỗi load vào thẳng cộng thêm 1 vào `session.directLoads` (cùng delta với `pageviews`). Load không có `nav` (trình duyệt cũ, client cũ) không tính vào vế nào.
- Luật, chạy cùng chỗ với `rate.pageviews-*`: `navLoads ≥ 5` **và** `directLoads − 1 ≥ 0,8 × (navLoads − 1)` → `nav.direct-entry`. Trừ 1 vì trang đầu tiên của session luôn là vào thẳng. Ngưỡng là xuất phát, chọn lại ở T4.9. Viết thành hàm thuần export nhận session và bảng ngưỡng, để công cụ chấm thử gọi lại.

### Chốt chặn theo site

Site đặt `Referrer-Policy: no-referrer` thì mọi trang của người thật đều "vào thẳng". Bộ đếm theo `site` trong 24 giờ: số load `navigate` và số load `navigate` có `referrerHost` cùng site. Tỷ lệ cùng site < 2% trên ≥ 500 load → **không chạy luật** cho site đó, ghi cảnh báo một lần qua `report`. `Referrer-Policy` mặc định của trình duyệt (`strict-origin-when-cross-origin`) và của `helmet` (`no-referrer`!) đều phải có trong test.

## 3. Ai dính, ai không

| Trường hợp | Kết quả |
|---|---|
| Người bấm link trong site | `referrerHost` cùng site → không tính |
| Mở link trong tab mới (Ctrl+click, `target=_blank`) | Vẫn gửi referrer (trừ `rel=noreferrer`) → không tính. Tab mới có `sessionStorage` riêng nên là session khác |
| Back / forward / reload | `nav` khác `navigate` → không tính |
| Người mở ≥ 5 trang từ bookmark / dán link từ chat trong một tab | Dính. Hiếm, nằm trong ma trận người thật; nếu cổng bật thấy dính thì nâng `navLoads` tối thiểu |
| Khôi phục tab sau khi khởi động lại trình duyệt | Cần kiểm ở T4.4: trình duyệt báo `navigate` hay `back_forward` |
| Site có link nội bộ `rel=noreferrer` | Người đi qua các link đó dính. Giới hạn đã biết; chốt chặn theo site chỉ bắt trường hợp toàn site |
| SPA chuyển trang bằng `history.pushState` | Không có beacon `load` mới → không tính (không bắt được crawler trên SPA, chấp nhận) |
| Crawler `page.goto` theo danh sách URL | Dính sau 5 trang |
| Crawler bấm link thật / tự đặt `referer` / gán `location.href` | Không dính: giới hạn đã biết, né bằng một tham số (§Mục đích) |
| Crawler mở mỗi trang trong browser context mới | Mỗi session 1 load, dưới `navLoads` tối thiểu → không dính |

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| 5 load `navigate`, `referrerHost` rỗng | `nav.direct-entry` |
| 5 load: trang đầu vào thẳng, 4 trang sau có `referrerHost` cùng site | Không dính |
| 5 load `navigate` vào thẳng nhưng 2 load `back_forward` xen giữa (tổng 7) | Theo công thức: 4 / 6 < 0,8 → không dính |
| 4 load vào thẳng | Không dính (dưới `navLoads` tối thiểu) |
| `referrerHost` là site khác (Google) cho mọi load | Dính (vào thẳng từ ngoài) |
| Site có tỷ lệ referrer cùng site < 2% trên ≥ 500 load | Không chạy luật; `report` một lần |
| Beacon không có `nav` | Không cộng `navLoads` / `directLoads`; không lỗi |
| `mergeSession` | `navLoads`, `directLoads` cộng dồn; store cũ thiếu trường thì luật không chạy, không lỗi |
| Hàm luật export gọi với bảng ngưỡng khác | Kết quả khác |
