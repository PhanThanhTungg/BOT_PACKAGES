# 04 — Tín hiệu phía server

> Package: `@phanthanhtungg/bot-server`.

## Mục đích

Đối chiếu "lời khai" của script ([02](02-client-signals.md)) với những gì server tự thấy từ request beacon: UA, header, IP. Vì beacon gửi thẳng tới `bot-server` ([00 §3](00-scope.md#3-kiến-trúc)), server thấy đủ header gốc.

Các luật áp lên **request beacon** (POST từ `sendBeacon` / `fetch`), không phải request trang.

## 1. User-Agent

Xét theo thứ tự, dừng ở dòng đầu tiên khớp; mỗi beacon có tối đa một tín hiệu UA.

| Thứ tự | Loại | Điều kiện | Tín hiệu | Trọng số |
|---|---|---|---|---|
| 1 | `tool` | UA thiếu / rỗng | `ua.empty` | 80 |
| 2 | `tool` | `HeadlessChrome`, `PhantomJS` | `ua.headless` | 100 |
| 3 | `tool` | Thư viện HTTP: `curl`, `python-requests`, `aiohttp`, `axios`, `node-fetch`, `undici`, `Go-http-client`, `okhttp`, `Java/`, `Scrapy`… | `ua.http-library` | 100 |
| 4 | `claimed-good-bot` | Token bot tốt (bảng ở mục 3) | — (chờ xác thực DNS) | — |
| 5 | `declared-bot` | Token AI crawler / AI agent: `GPTBot`, `OAI-SearchBot`, `ChatGPT-User`, `ClaudeBot`, `Claude-User`, `PerplexityBot`, `Perplexity-User`, `Amazonbot`, `Meta-ExternalAgent`, `Bytespider`, `CCBot`… (sinh lúc build từ `robots.json` của dự án `ai.robots.txt`, MIT; cập nhật theo bản phát hành package) | `ua.ai-crawler` | 0 — để dashboard tách riêng nhóm AI. MVP2 xác thực theo dải IP công bố ([../mvp2/01 §5](../mvp2/01-ip-reputation.md#5-dải-ip-bot-công-bố-mở-rộng-a5)) |
| 6 | `declared-bot` | `isbot(ua)` trả `true`. UA in-app browser (Android WebView: `; wv)` hoặc `Version/4.0 Chrome/` khi app bỏ `wv`; WKWebView iPhone / iPad: `AppleWebKit/… (KHTML, like Gecko)` không có `Safari/`, iPad mang UA máy tính) thì phải tự nhận `…bot` cuối token (`AhrefsBot/`, không tính tên máy `CUBOT X30`) / `spider` / `crawl` (MVP2.1): isbot có mẫu chuỗi con chung chung (`grab`, `news`, `google`, `download`…) trùng tên app (Grab, SmartNews…). Không mất gì vì `declared-bot` là bot tự khai | `ua.known-bot` | 0 — chỉ để gắn nhãn `declared-bot` ([06](06-scoring.md)) |
| 7 | `browser` | Còn lại | — | — |

- Dùng package `isbot` (cộng đồng cập nhật) thay vì tự giữ danh sách crawler. Regex compile một lần.
- Tách phiên bản / nền tảng từ UA bằng vài regex (mục 2). **Không** dùng `ua-parser-js` bản 2.x vì đã đổi sang AGPL-3.0; nếu thật cần parser đầy đủ thì dùng `bowser` (MIT).
- `ua.http-library` trên beacon nghĩa là có ai đó **gửi beacon giả bằng script** — rất đáng ngờ.
- App Electron (có chữ `Electron`) là người thật → không đưa vào mẫu headless.

## 2. Header thiếu / mâu thuẫn (chỉ loại `browser`)

Beacon `sendBeacon` / `fetch` từ trình duyệt thật luôn mang các header dưới đây, qua HTTPS.

Trang HTTP (không phải localhost) không có `Sec-Fetch-*` / Client Hints → bỏ `no-sec-fetch` và `no-client-hints` khi `Origin` (request API không có `Origin` thì `Referer`) là origin `http://` **có trong `origins` của site**. Hai header này do client tự gửi: không đòi khai báo thì `python-requests` chỉ cần thêm `Referer: http://x/` là né được. Request **không có cả `Origin` lẫn `Referer`** (gõ URL, bookmark, từ trang HTTPS sang bị bỏ Referer, beacon `Origin: null`) hoặc có `Referer` `http://` của site khác (link từ site HTTP khác: không phải downgrade nên trình duyệt vẫn gửi) xét theo `Host`: `origins` có `http://<Host>` mà **không** có `https://<Host>` → coi là trang HTTP (MVP2.1). Host có cả hai scheme thì không miễn, để script bỏ Origin / Referer trên site HTTPS không né được luật.

| id | Điều kiện | Trọng số |
|---|---|---|
| `header.no-accept-language` | Thiếu `Accept-Language` | 30 |
| `header.no-accept-encoding` | Thiếu `Accept-Encoding` | 30 |
| `header.no-sec-fetch` | UA Chrome / Edge / Firefox bản ≥ 100 mà thiếu cả `Sec-Fetch-Site` lẫn `Sec-Fetch-Mode` | 40 |
| `header.no-client-hints` | UA Chromium bản ≥ 100 mà thiếu `sec-ch-ua` | 40 |
| `header.ch-mismatch` | `sec-ch-ua*` lệch UA: phiên bản chính, nền tảng hoặc mobile | 50 |
| `header.ch-on-non-chromium` | UA Firefox / Safari mà có `sec-ch-ua` | 50 |
| `header.sec-fetch-invalid` | Có `Sec-Fetch-*` nhưng giá trị không phải của beacon: `Sec-Fetch-Dest` ≠ `empty`, hoặc `Sec-Fetch-Mode` ∉ {`cors`, `no-cors`}. Client giả chép hồ sơ điều hướng (`navigate` / `document`) dính ngay | 50 |
| `server.origin-mismatch` | `Origin` không thuộc `origins` của site ([03](03-ingest-api.md)) | 40 |

Cách triển khai:

- Tách UA bằng regex: `Chrome/(\d+)`, `Firefox/(\d+)`; nền tảng `Windows NT` / `Macintosh` / `Android` (xét trước Linux) / `CrOS` / `Linux`; mobile = có `Mobile`.
- Tách `sec-ch-ua` bằng `"([^"]+)";v="(\d+)"`, bỏ brand rác bắt đầu bằng `Not`, lấy version của `Chromium` (hoặc `Google Chrome` / `Microsoft Edge`).
- **Ngoại lệ** — không áp `no-client-hints` và `no-sec-fetch`: UA iOS (`CriOS`, `EdgiOS`, `FxiOS`), Android WebView (`; wv)`). Chrome Android ở chế độ "trang web cho máy tính" (UA `Linux`, platform `"Android"`) coi như khớp nền tảng.
- Header cross-origin của Client Hints có thể bị chính sách quyền (`Permissions-Policy`) của site / theme chặn → **xác nhận bằng fixture header thật thu từ beacon trên `express-demo` ở cả hai cấu hình: cùng domain và cross-origin** trước khi bật luật; nếu không ổn định thì đặt trọng số 0. Áp cùng cách cho **mọi** luật header, nhất là `no-accept-encoding`: một số CDN / proxy xoá hoặc chuẩn hoá `Accept-Encoding` khi chuyển tiếp — fixture phải thu **sau** lớp CDN của bên dùng, lệch thì trọng số 0.

Mọi tín hiệu header đều < 70 → một mình chỉ ra `suspicious`. `header.ch-mismatch` và `header.ch-on-non-chromium` thuộc **họ `ua`** cùng `client.ua-mismatch` / `client.platform-mismatch` ([06](06-scoring.md#họ-tín-hiệu)): trình duyệt bị extension sửa UA sinh ra vài tín hiệu trong họ này cùng lúc, nhưng chỉ tính tín hiệu nặng nhất → tối đa `suspicious`.
Tín hiệu header và `server.origin-mismatch` thuộc nhóm **trực tiếp** ([06](06-scoring.md#nhóm-tín-hiệu)): trình duyệt thật hiếm khi sinh ra chúng, thường chỉ request bị giả hoặc bị sửa mới có. Fixture header phải có cả các trình duyệt Chromium mang brand riêng: Cốc Cốc, Brave, Opera, Samsung Internet, Edge (lấy version theo brand `Chromium`).

## 3. Xác thực bot tốt bằng DNS

Googlebot render trang bằng Chrome nên **có chạy script và gửi beacon**. Cần tách Googlebot thật ra (`good-bot`) và bắt kẻ giả danh.

| `verifiedBot` | Token trong UA | Đuôi hostname hợp lệ |
|---|---|---|
| `googlebot` | `Googlebot`, `Google-InspectionTool`, `GoogleOther`, `Storebot-Google`, `AdsBot-Google` | `googlebot.com`, `google.com` |
| `bingbot` | `bingbot`, `adidxbot` | `search.msn.com` |
| `applebot` | `Applebot` | `applebot.apple.com` |
| `yandexbot` | `YandexBot`… | `yandex.ru`, `yandex.net`, `yandex.com` |
| `baiduspider` | `Baiduspider` | `baidu.com`, `baidu.jp` |
| `gptbot`, `oai-searchbot`, `chatgpt-user` | `GPTBot`, `OAI-SearchBot`, `ChatGPT-User` | — (chỉ dải IP, [mvp2/01 §5](../mvp2/01-ip-reputation.md#5-dải-ip-bot-công-bố-mở-rộng-a5)) |
| `perplexitybot`, `perplexity-user` | `PerplexityBot`, `Perplexity-User` | — (chỉ dải IP) |

Kiểm tra lại tài liệu chính thức của từng bên khi code. **Không** chấp nhận `googleusercontent.com`: VM Google Cloud cũng có hostname dạng này.
MVP2 xét dải IP công bố trước, DNS là dự phòng; AI crawler (không có reverse DNS) chỉ xác thực được theo dải IP ([../mvp2/01 §5](../mvp2/01-ip-reputation.md#5-dải-ip-bot-công-bố-mở-rộng-a5)).

Cách làm:

1. `dns.promises.Resolver` có timeout (1500 ms).
2. `reverse(ip)` → hostname phải là `đuôi` hoặc kết thúc bằng `.` + `đuôi`.
3. `resolve4` / `resolve6` hostname đó → phải chứa đúng IP gốc. Bước này bắt buộc vì chủ IP tự đặt được bản ghi PTR bất kỳ.
4. Cache bằng `lru-cache` theo `ip + tên bot`: thành công / thất bại 24 giờ; lỗi mạng / timeout 1 phút. Nhiều beacon song song cùng IP thì dùng chung một promise đang chạy.

| Kết quả | Tác động |
|---|---|
| `verified` | Session là `good-bot`, `verifiedBot = <tên>` |
| `failed` | `ua.fake-good-bot` (100) |
| `unknown` (timeout, lỗi) | `verify.unknown` (0) → `declared-bot` |

Xác thực chạy trong bước "xử lý sau" của ingest ([03](03-ingest-api.md)) nên không làm chậm response.

## 4. Tần suất

Mọi bộ đếm, cờ và ràng buộc theo IP (ở đây, [03](03-ingest-api.md) bước 5, [05](05-honeypot.md), MVP2) gom IPv6 về **/64**: một VPS được cấp cả /64 nên bot đổi địa chỉ mỗi request. IP đầy đủ vẫn dùng cho DNS và tra dải IP.

| id | Điều kiện | Trọng số |
|---|---|---|
| `rate.pageviews-high` | Session có > 30 page view / phút | 40 |
| `rate.pageviews-very-high` | > 90 page view / phút (thay cho dòng trên), chỉ gắn ở beacon load có `nav` (load của document). Đổi route SPA vẫn đếm nhưng chỉ tới dòng trên: người lật gallery bằng phím không thành `bot` | 80 |
| `rate.sessions-per-ip` | Một IP có > 50 session mới / 10 phút trên cùng site | 40 |
| `rate.single-page-sessions` | Một IP + UA có > 20 session mới / 10 phút trên cùng site **và** 0 beacon `leave` / `load-leave` từ IP + UA đó trong cửa sổ | 40, **trực tiếp** |
| `rate.ip-flood` | IP + UA của beacon từng bị giới hạn tần suất ở ingest trong 1 giờ qua ([03](03-ingest-api.md)) | 40 |

- Đếm bằng `rate-limiter-flexible` bản memory (cửa sổ cố định), chỉ dùng để **đếm** — vượt ngưỡng thì cộng tín hiệu, không chặn. Số mặc định là điểm xuất phát, hiệu chỉnh từ dữ liệu thật.
- `sessions-per-ip`: bot mở tab / context mới liên tục để có session sạch. Văn phòng / mạng di động chung IP có thể chạm ngưỡng → trọng số 40, nhóm môi trường.
- `single-page-sessions`: nhắm vào mô hình scraper phổ biến nhất — **mỗi trang một context mới**: mỗi session chỉ có 1 `load`, không bao giờ đủ 3 page view cho `no-interaction` / `no-leave`. Người thật chung IP (CGNAT, văn phòng) vẫn sinh `leave`, nên "0 leave trên toàn IP + UA" tách được bot khỏi IP dùng chung → nhóm trực tiếp. Hai bộ đếm theo `ip + hash(ua)`: session mới và beacon `leave`. Tín hiệu gắn cho mọi session mới của IP + UA đó trong cửa sổ.
- `single-page-sessions` là **ngoại lệ có chủ đích** của nguyên tắc "bộ đếm theo IP là môi trường" ([../overview.md §3](../overview.md#3-nguyên-tắc), [../mvp2/08 §2](../mvp2/08-scoring.md#2-quy-tắc-mới)): điều kiện 0 `leave` trên toàn IP + UA là bằng chứng về **mọi** session của IP + UA đó, không phải đặc điểm của mạng. Tín hiệu mới theo IP không được viện dẫn ngoại lệ này.
- Beacon có `server.origin-mismatch` **không góp** vào các bộ đếm theo IP / IP + UA (session mới, `leave`) và không ghi cờ `ip-flood` ([03](03-ingest-api.md#endpoint)). Lý do: trang ở site khác bắn được beacon cross-origin từ trình duyệt của khách (`sendBeacon` kiểu `text/plain` không cần preflight), tức là đẩy được bộ đếm của IP + UA người đó để họ dính `sessions-per-ip` / `single-page-sessions` / `ip-flood` khi vào site thật.
- `ip-flood`: beacon vượt giới hạn bị bỏ, nên không có cờ này thì bot càng nhanh càng vô hình. CGNAT lớn chung một UA phổ biến có thể chạm ngưỡng → nhóm môi trường.

## 5. Cờ bẫy

| id | Điều kiện | Trọng số |
|---|---|---|
| `honeypot.link` | Link bẫy do JS chèn của **chính session này** bị gọi, cùng UA ([05](05-honeypot.md)) | 100 |
| `honeypot.ip-ua` | IP + UA của beacon đang có cờ từ một lượt vào bẫy khác (link tĩnh, session khác) | 40, nhóm môi trường: chung IP (CGNAT, văn phòng, proxy dân cư) + chung UA phổ biến là chuyện thường |

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Beacon từ Chrome / Firefox / Safari thật (fixture từ `express-demo`, cùng domain và cross-origin) | Không tín hiệu server |
| Beacon giả bằng `curl` | `ua.http-library` |
| Beacon giả bằng `python-requests` với UA Chrome | `no-accept-language` + `no-sec-fetch` + `no-client-hints` |
| UA Chrome 124 + `sec-ch-ua` version 120 | `header.ch-mismatch` |
| UA Googlebot, DNS giả trả đúng `crawl-…googlebot.com` và forward khớp | `good-bot` |
| UA Googlebot từ IP có PTR tự đặt nhưng forward không khớp | `ua.fake-good-bot` |
| DNS timeout | `verify.unknown`, `declared-bot` |
| 10 beacon song song cùng IP Googlebot | Resolver chỉ bị gọi 1 lần |
| 100 page view / phút trong một session | `rate.pageviews-very-high` |
| Playwright mỗi trang một context mới, 30 trang / 10 phút, cùng IP + UA | Các session mới có `rate.single-page-sessions` |
| Văn phòng 60 người cùng IP + cùng bản Chrome, có `leave` bình thường | `rate.sessions-per-ip`, **không** `rate.single-page-sessions` |
| Trang ở domain khác bắn 30 beacon `load` với `sessionId` mới từ trình duyệt của người thật; người đó vào site ngay sau | Session thật không có `rate.sessions-per-ip` / `rate.single-page-sessions` |
| Beacon giả có `Sec-Fetch-Mode: navigate`, `Sec-Fetch-Dest: document` | `header.sec-fetch-invalid` |
| Session có link bẫy JS của chính nó bị gọi | `honeypot.link` |
| Session khác, cùng IP + UA với một lượt vào bẫy | `honeypot.ip-ua` → tối đa `suspicious` |
| UA `GPTBot` (chưa xác thực theo dải IP) | `ua.ai-crawler` → `declared-bot` |
