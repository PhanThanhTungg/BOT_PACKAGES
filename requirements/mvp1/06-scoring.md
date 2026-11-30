# 06 — Chấm điểm & phân loại theo session

> Package: `@phanthanhtungg/bot-server`. Trọng số và ngưỡng ghi đè qua tuỳ chọn `weights` / `thresholds` ([../packages.md §5](../packages.md#5-phanthanhtunggbot-server)).

## Mục đích

Gộp mọi tín hiệu của một session (nhiều beacon, nhiều trang) thành **một nhãn** để bên dùng đọc qua `getVerdict()` / `onSessionChange`, ví dụ để gắn lên đơn hàng.

## Đơn vị: session

- Session = `sessionId` ([01](01-storefront-script.md#2-định-danh)). Mọi beacon cùng `sessionId` cộng dồn vào một bản ghi.
- Mỗi tín hiệu tính **tối đa một lần cho mỗi session** (lần thứ hai không cộng thêm). Bản ghi giữ tập `reasons` kèm số lần xuất hiện, để debug.
- Điểm chấm lại mỗi khi session có tín hiệu mới. Nhãn có thể đổi theo thời gian (ví dụ `human` → `bot` khi beacon sau có `webdriver`).
- Nhãn chỉ được **nâng** lên mức nặng hơn, không hạ xuống trong cùng session (bot không "tẩy" được bằng cách cư xử tốt về sau). Ngoại lệ: xác thực DNS thành công → `good-bot`.
- Session mới chưa có nhãn (`typeRank = -1`). Lần phân loại đầu, kể cả khi ra `human`, cũng tính là một lần đổi nhãn: gọi `onSessionChange(session, null)`. Thiếu bước này thì thống kê theo ngày không đếm được `human`.

## Tổng hợp điểm

1. Gộp theo **họ** ([§Họ tín hiệu](#họ-tín-hiệu)): các tín hiệu cùng họ chỉ tính tín hiệu có trọng số lớn nhất.
2. `score = min(100, tổng trọng số sau khi gộp họ)`.
3. `directScore` = như bước 2 nhưng chỉ tính tín hiệu nhóm **trực tiếp** ([§Nhóm tín hiệu](#nhóm-tín-hiệu)).
4. Trọng số lấy từ bảng dưới; cho phép ghi đè bằng tuỳ chọn `weights` (không cần phát hành lại client).
5. `behavior.no-interaction` chỉ được xét khi session đủ điều kiện ([02 §C5](02-client-signals.md#c5--tóm-tắt-hành-vi-beacon-leave)). `behavior.no-leave` phụ thuộc thời gian: xét lại ở mỗi beacon **và** ở `getVerdict()`, chỉ khi beacon `load` cuối đã cũ ≥ 60 giây — `getVerdict()` vì thế có thể nâng nhãn (qua `store.raiseType`) chứ không chỉ đọc. Bot đóng context thì không còn beacon nào, nên session không ai gọi `getVerdict()` (không đơn / form) sẽ không bao giờ được nâng: job xử lý session nghỉ của bên dùng ([../mvp2/06 §3](../mvp2/06-labels-and-data.md#3-nhật-ký-đặc-trưng-features)) phải gọi `getVerdict()` trước khi đọc `type` / ghi `features` (`express-demo`: `rescoreWith`).

## Nhóm tín hiệu

Mỗi tín hiệu thuộc một trong hai nhóm (cột "Nhóm" ở bảng dưới):

| Nhóm | Là gì | Người thật vẫn dính, ví dụ |
|---|---|---|
| **trực tiếp** | Bằng chứng trình duyệt bị điều khiển, request bị giả / sửa, hành vi máy, dính bẫy của chính session, tốc độ bất thường | Hiếm |
| **môi trường** | Đặc điểm của máy / mạng: máy ảo, không GPU, VPN, IP dùng chung, DevTools đang mở | VDI doanh nghiệp: `ip.datacenter` + `client.headless-renderer` = 80. Dev mở DevTools trên VPN: `client.cdp` + `ip.datacenter` = 100 |

**Quy tắc:** muốn thành `bot` thì `directScore ≥ 40` (tuỳ chọn `thresholds.direct`) **và** bằng chứng trực tiếp phải đến từ **≥ 2 họ** khác nhau (tuỳ chọn `thresholds.directFamilies`, mặc định 2) **hoặc** từ một tín hiệu trực tiếp có trọng số ≥ 70. Tín hiệu không nằm trong bảng họ là một họ riêng. Hệ quả: tín hiệu môi trường chỉ góp vào `score`, không bao giờ là thứ "mở khoá" `bot` — một tín hiệu trực tiếp 40–60 cộng VPN / VDI / DevTools vẫn chỉ là `suspicious`. Ví dụ (MVP2): người dùng VPN có beacon bị proxy xoá `Accept-Language` có `ip.datacenter` 40 + `client.tz-mismatch` 20 + `header.no-accept-language` 30 = 90, `directScore` = 30 → `suspicious`; khách mobile trên VPN vào một trang mà theme tự gọi `el.click()` có `ip.datacenter` 40 + `behavior.click-without-pointer` 50 = 90, một họ trực tiếp → `suspicious`. Một luật này thay cho mọi "trần" riêng theo nhóm, và áp cho cả tín hiệu của MVP2–3.

Cái giá chấp nhận: bot stealth chỉ để lại **một** dấu vết trực tiếp dưới 70 (ví dụ `client.cdp` + `click-without-pointer`) là `suspicious`, không phải `bot`. Bù lại bằng tín hiệu thứ hai (`no-leave`, `single-page-sessions`, C5b ở MVP3) chứ không hạ ngưỡng.

## Họ tín hiệu

Vài tín hiệu khác nhau thật ra sinh ra từ **một** sự việc; cộng dồn chúng là đếm một sự việc nhiều lần. Các tín hiệu cùng họ chỉ tính tín hiệu nặng nhất (tất cả vẫn nằm trong `reasons`).

| Họ | Tín hiệu | Sự việc chung |
|---|---|---|
| `ua` | `client.ua-mismatch`, `client.platform-mismatch`, `client.uach-mismatch`, `client.worker-ua-mismatch`, `header.ch-mismatch`, `header.ch-on-non-chromium`, `client.touch-mismatch` (MVP2.1) | UA bị sửa. Extension đổi UA của dev / tester sinh ra 2–3 tín hiệu này cùng lúc |
| `tamper` | `client.tampered-api`, `client.worker-mismatch`, `client.state-changed` (MVP2.1) | Script của bot vá thuộc tính `navigator`: getter không còn native và Worker không được vá cùng lúc |
| `pageviews` | `rate.pageviews-high`, `rate.pageviews-very-high` | Cùng một session lướt nhanh; vượt ngưỡng sau thay ngưỡng trước |
| `tz` (MVP2) | `client.tz-utc`, `client.tz-mismatch` | Máy để múi giờ khác nơi truy cập |
| `hdr` (MVP2.1) | `header.no-sec-fetch`, `header.no-client-hints`, `header.no-accept-encoding` | Request thiếu header Chromium hiện đại: trang HTTP, proxy / CDN / antivirus bỏ header, trình duyệt Chromium cũ / của hãng điện thoại |
| `untrusted` | `behavior.untrusted-events`, `behavior.click-without-pointer` | Script của trang / extension dispatch sự kiện giả khi khách chưa tương tác: app trì hoãn JS, theme gọi `el.click()`, trình quản lý mật khẩu tự gửi form |
| `mouse` (MVP3) | `behavior.robotic-mouse`, `behavior.synthetic-input` | Cùng một luồng `pointermove` do máy tạo |
| `xshop` (MVP10) | `xshop.fingerprint-bot`, `xshop.ip-bot` | Cùng một việc: thiết bị / IP đã bị bắt ở site khác |
| `ml` (MVP11) | `ml.high`, `ml.very-high` | Cùng một dự đoán của mô hình |

- Không gộp `header.no-accept-language`: thiếu header này là bằng chứng độc lập rằng request không do trình duyệt gửi. `header.no-accept-encoding` thì vào họ `hdr`: proxy / antivirus chặn HTTPS bỏ nó cùng lúc với Sec-Fetch / Client Hints; script UA Chrome thiếu Accept-Language vẫn đủ hai họ. Ngoại lệ là họ `hdr` (MVP2.1): thiếu cả Sec-Fetch lẫn Client Hints là **một** sự việc, vì mọi nguyên nhân của người thật (trang HTTP, proxy bỏ header, trình duyệt cũ) đều làm mất cả hai cùng lúc. Trước MVP2.1 hai tín hiệu này là hai họ, nên người thật gặp một trong các nguyên nhân trên ra `bot` (80) ngay request đầu. Đánh đổi: script mang UA Chrome tự thêm `Accept-Language` / `Accept-Encoding` chỉ còn `suspicious` (40) → challenge.
- Tín hiệu mới cùng nguồn với một họ đã có thì đưa vào họ đó.
- Tín hiệu riêng của bên dùng (MVP2, `extraSignals`) tự khai họ của mình ([../mvp2/08 §2](../mvp2/08-scoring.md#2-quy-tắc-mới)).

## Bảng tín hiệu

Đây là **nguồn chính**: file khác lệch với bảng này thì theo bảng này.

Ba tín hiệu MVP2.1 `client.touch-mismatch`, `client.state-changed`, `behavior.click-teleport`: trọng số ghi ở đây là mức bật từ bản minor của T21.9 (dự kiến `1.2.0`, [MVP2.1 00 §3](../mvp2.1/00-scope.md#3-tín-hiệu-mới)). Các bản `1.0.x` để 0 trong `TABLE` ([MVP2.1 00 §3](../mvp2.1/00-scope.md#3-tín-hiệu-mới)).

| id | Trọng số | Nhóm | Nguồn |
|---|---|---|---|
| `client.webdriver` | 100 | trực tiếp | [02](02-client-signals.md) |
| `client.automation-globals` | 100 | trực tiếp | [02](02-client-signals.md) |
| `client.cdp` | 60 | môi trường (DevTools mở cũng dính) | [02](02-client-signals.md) |
| `client.ua-mismatch` | 60 | trực tiếp | [02](02-client-signals.md) |
| `client.headless-renderer` | 40 | môi trường | [02](02-client-signals.md) |
| `client.zero-window` | 40 | môi trường | [02](02-client-signals.md) |
| `client.no-window-chrome` | 40 | môi trường | [02](02-client-signals.md) |
| `client.platform-mismatch` | 40 | trực tiếp | [02](02-client-signals.md) |
| `client.no-languages` | 30 | môi trường | [02](02-client-signals.md) |
| `client.no-plugins` | 30 | môi trường | [02](02-client-signals.md) |
| `client.no-browser-ui` | 30 | môi trường | [02](02-client-signals.md) |
| `client.notification-mismatch` | 30 | môi trường | [02](02-client-signals.md) |
| `client.uach-mismatch` | 50 | trực tiếp | [02](02-client-signals.md) |
| `client.tampered-api` | 60 | trực tiếp | [02](02-client-signals.md#c3d--api-bị-sửa--lệch-ngữ-cảnh-beacon-load) |
| `client.worker-mismatch` | 60 | trực tiếp | [02](02-client-signals.md#c3d--api-bị-sửa--lệch-ngữ-cảnh-beacon-load) |
| `client.worker-ua-mismatch` | 50 | trực tiếp | [02](02-client-signals.md#c3d--api-bị-sửa--lệch-ngữ-cảnh-beacon-load) |
| `client.tampered-render` | 0 | — | [02](02-client-signals.md#c3d--api-bị-sửa--lệch-ngữ-cảnh-beacon-load) |
| `client.touch-mismatch` | 50 | trực tiếp | [MVP2.1 02 §1](../mvp2.1/02-consistency-signals.md#1-cảm-ứng--ua-clienttouch-mismatch) |
| `client.state-changed` | 50 | trực tiếp | [MVP2.1 02 §2](../mvp2.1/02-consistency-signals.md#2-phần-cứng-đổi-trong-session-clientstate-changed) |
| `behavior.untrusted-events` | 60 | trực tiếp | [02](02-client-signals.md) |
| `behavior.click-without-pointer` | 50 | trực tiếp | [02](02-client-signals.md) |
| `behavior.no-interaction` | 40 | trực tiếp | [02](02-client-signals.md) |
| `behavior.no-leave` | 40 | trực tiếp | [02](02-client-signals.md) |
| `behavior.click-teleport` | 50 | trực tiếp, họ riêng | [MVP2.1 03 §1](../mvp2.1/03-ai-agents.md#1-click-dịch-chuyển-tức-thời-behaviorclick-teleport) |
| `ua.empty` | 80 | trực tiếp | [04](04-server-signals.md) |
| `ua.headless` | 100 | trực tiếp | [04](04-server-signals.md) |
| `ua.http-library` | 100 | trực tiếp | [04](04-server-signals.md) |
| `ua.ai-crawler` | 0 | — | [04](04-server-signals.md) |
| `ua.known-bot` | 0 | — | [04](04-server-signals.md) |
| `ua.fake-good-bot` | 100 | trực tiếp | [04](04-server-signals.md) |
| `verify.unknown` | 0 | — | [04](04-server-signals.md) |
| `agent.signature-invalid` | 0 | môi trường | [MVP2.1 03 §2](../mvp2.1/03-ai-agents.md#2-chữ-ký-sai-không-gắn-bot-đổi-so-với-mvp2) |
| `header.no-accept-language` | 30 | trực tiếp | [04](04-server-signals.md) |
| `header.no-accept-encoding` | 30 | trực tiếp | [04](04-server-signals.md) |
| `header.no-sec-fetch` | 40 | trực tiếp | [04](04-server-signals.md) |
| `header.no-client-hints` | 40 | trực tiếp | [04](04-server-signals.md) |
| `header.ch-mismatch` | 50 | trực tiếp | [04](04-server-signals.md) |
| `header.ch-on-non-chromium` | 50 | trực tiếp | [04](04-server-signals.md) |
| `header.sec-fetch-invalid` | 50 | trực tiếp | [04](04-server-signals.md) |
| `server.origin-mismatch` | 40 | trực tiếp | [04](04-server-signals.md) |
| `rate.pageviews-high` | 40 | trực tiếp | [04](04-server-signals.md) |
| `rate.pageviews-very-high` | 80 | trực tiếp | [04](04-server-signals.md) |
| `rate.sessions-per-ip` | 40 | môi trường (IP dùng chung) | [04](04-server-signals.md) |
| `rate.single-page-sessions` | 40 | trực tiếp (ngoại lệ có chủ đích của bộ đếm theo IP, [04 §4](04-server-signals.md#4-tần-suất)) | [04](04-server-signals.md) |
| `rate.ip-flood` | 40 | môi trường (IP + UA dùng chung) | [03](03-ingest-api.md), [04](04-server-signals.md) |
| `honeypot.link` | 100 | trực tiếp | [05](05-honeypot.md) |
| `honeypot.ip-ua` | 40 | môi trường (IP + UA dùng chung) | [05](05-honeypot.md) |

**Cách chọn trọng số:**

- **100:** gần như chắc chắn — một mình đủ thành `bot`.
- **70–99:** rất mạnh, ngoại lệ hiếm — một mình vẫn thành `bot`.
- **Dưới 70:** một mình chỉ ra `suspicious`; cần thêm một tín hiệu **trực tiếp thuộc họ khác** — tín hiệu môi trường không đủ. Đây là tầng chống gắn nhầm người thật (DevTools mở, extension sửa UA, máy ảo không GPU, VPN…).
- **Tín hiệu trực tiếp 30** (`header.no-accept-*`): đi cùng tín hiệu môi trường không đủ thành `bot`; cần thêm tín hiệu trực tiếp khác.

## Phân loại `type`

Xét theo thứ tự, dừng ở dòng đầu tiên khớp:

| # | Điều kiện | `type` |
|---|---|---|
| 1 | Xác thực thành công (DNS; MVP2 thêm dải IP công bố) | `good-bot` |
| 2 | `score ≥ 70` **và** `directScore ≥ 40` **và** (≥ 2 họ trực tiếp hoặc một tín hiệu trực tiếp ≥ 70) ([§Nhóm tín hiệu](#nhóm-tín-hiệu)) | `bot` |
| 3 | Có `ua.known-bot`, `ua.ai-crawler` hoặc `verify.unknown` | `declared-bot` |
| 4 | `score ≥ 40` | `suspicious` |
| 5 | Còn lại | `human` |

Ngưỡng 70 / 40 là tuỳ chọn `thresholds`, hiệu chỉnh sau giai đoạn chạy thử.

| `type` | Ý nghĩa | Gợi ý cho bên dùng khi gắn cờ đơn hàng / form |
|---|---|---|
| `human` | Người thật | Không gắn cờ |
| `suspicious` | Đáng ngờ | Không gắn cờ, chỉ theo dõi. Chỉ nâng thành cờ mức trung bình khi đã đo được tỷ lệ gắn nhầm trên dữ liệu thật |
| `declared-bot` | Bot tự khai (công cụ SEO, preview link, AI crawler chưa xác thực…) | Không gắn cờ (bot tự khai không đặt hàng) |
| `good-bot` | Bot đã xác thực (công cụ tìm kiếm; MVP2 thêm AI crawler) | Không gắn cờ |
| `bot` | Bot | Gắn cờ mức cao |

## Ví dụ

| Client | Tín hiệu | Điểm | `type` |
|---|---|---|---|
| Chrome thật, có tương tác | — | 0 | `human` |
| Chrome thật, DevTools mở | `client.cdp` | 60 | `suspicious` |
| Puppeteer headless mặc định | `client.webdriver`, `client.headless-renderer` | 100 | `bot` |
| Selenium + ChromeDriver | `client.webdriver`, `client.automation-globals` | 100 | `bot` |
| Puppeteer + stealth, gọi `el.click()` trong trang, không tương tác | `client.cdp`, `behavior.click-without-pointer` | 100 (một họ trực tiếp) | `suspicious` |
| Puppeteer + stealth, dùng `page.click()` | `client.cdp` (lệnh click của Puppeteer di chuột trusted trước, nên không có tín hiệu hành vi) | 60 | `suspicious` |
| Puppeteer + stealth, xem ≥ 3 trang rồi đóng context | `client.cdp`, `behavior.no-interaction`, `behavior.no-leave` | 100 (hai họ trực tiếp) | `bot` |
| Puppeteer + stealth, C3d bắt được, gọi `el.click()` trong trang | `client.tampered-api`, `behavior.click-without-pointer` | 100 (hai họ trực tiếp) | `bot` |
| Puppeteer + stealth, C3d bắt được, dùng `page.click()` | `client.cdp`, `client.tampered-api` | 100 (một họ trực tiếp; `cdp` là môi trường) | `suspicious` |
| Playwright mỗi trang một context mới, 30 trang trong 10 phút | `rate.single-page-sessions`, `rate.sessions-per-ip`, `client.headless-renderer` | 100 (một họ trực tiếp) | `suspicious`; thêm `client.cdp` hay `header.*` nào nữa cũng vẫn một họ — cần tín hiệu trực tiếp thứ hai |
| Khách mở 3 tab sản phẩm bằng Ctrl+click, chưa đóng tab nào | — (`no-leave` chưa được xét vì beacon `load` cuối chưa đủ 60 giây) | 0 | `human` |
| Khách mobile trên VPN vào 1 trang, theme tự gọi `el.click()`, không chạm | `ip.datacenter`, `behavior.click-without-pointer` (MVP2) | 90 (một họ trực tiếp) | `suspicious` |
| Googlebot thật | — | — | `good-bot` |
| UA Googlebot từ VPS | `ua.fake-good-bot` | 100 | `bot` |
| Beacon giả bằng `curl` | `ua.http-library` | 100 | `bot` |
| Người dùng mở 40 trang / phút | `rate.pageviews-high` | 40 | `suspicious` |
| Chrome thật, DevTools mở, đang dùng VPN (MVP2) | `client.cdp`, `ip.datacenter` | 100 | `suspicious` (chỉ có tín hiệu môi trường) |
| Bot JS bấm link bẫy của chính trang | `honeypot.link` | 100 | `bot` |
| Người thật chung IP CGNAT và chung UA với crawler đã vào link tĩnh | `honeypot.ip-ua` | 40 | `suspicious` |
| Người dùng extension đổi UA (header + JS), `sec-ch-ua` vẫn là bản thật | `client.platform-mismatch`, `header.ch-mismatch` | 50 (họ `ua`) | `suspicious` |
| Extension đổi UA chỉ vá window, Worker giữ UA thật | `client.worker-ua-mismatch`, `header.ch-mismatch` | 50 (họ `ua`) | `suspicious` |
| Brave / Firefox `resistFingerprinting`, có tương tác | — (`client.tampered-render` nếu có extension chống fingerprint, trọng số 0) | 0 | `human` |
| Người dùng screen reader (NVDA, VoiceOver) đi 5 trang | — (click trusted tính là tương tác) | 0 | `human` |

Các dòng có `client.cdp` giả định spike C2 đạt ([02](02-client-signals.md#c2--phát-hiện-cdp-beacon-load)). Không đạt (trọng số 0) thì mỗi dòng mất 60 điểm: ba dòng Puppeteer + stealth lần lượt còn `suspicious` (50), `human` (0), `bot` (80, hai họ trực tiếp); Chrome thật mở DevTools là `human`.

## Test case

- Toàn bộ bảng ví dụ thành test case.
- Họ `ua`: `client.ua-mismatch` + `header.ch-mismatch` → điểm 60 (lấy max), không phải 110; `reasons` vẫn có cả hai.
- Họ `tamper`: `client.tampered-api` + `client.worker-mismatch` → điểm 60, `suspicious`; thêm `behavior.no-interaction` → `bot`.
- Tín hiệu môi trường tổng 80 + một tín hiệu trực tiếp 30 → `suspicious`.
- Tín hiệu môi trường 40 + một tín hiệu trực tiếp 50 → `suspicious` (một họ trực tiếp); + thêm tín hiệu trực tiếp 40 họ khác → `bot`.
- `behavior.untrusted-events` một mình → `suspicious` (60: script của theme / app / extension cũng dispatch sự kiện giả); thêm một họ trực tiếp khác → `bot`.
- `rate.pageviews-high` rồi `rate.pageviews-very-high` trong cùng session → điểm 80 (họ `pageviews`), không phải 120.
- `thresholds.directFamilies = 1` → quay về luật cũ (một tín hiệu trực tiếp ≥ 40 cộng môi trường là `bot`).
- Session mới, lần phân loại đầu ra `human` → `onSessionChange(session, null)` đúng một lần.
- Cùng tín hiệu xuất hiện ở 5 beacon → chỉ cộng 1 lần.
- Nhãn không hạ: session `bot` nhận thêm beacon sạch vẫn là `bot`.
- Ghi đè trọng số qua cấu hình → điểm đổi theo; trọng số 0 thì tín hiệu vẫn nằm trong `reasons`.
- `no-interaction` không áp cho session < 3 page view.
- Chỉ có tín hiệu môi trường, điểm ≥ 70 → `suspicious`, không phải `bot`.
- Tín hiệu trực tiếp bị ghi đè trọng số 0 không góp vào `directScore`.
- Đổi `type` → `onSessionChange(session, prevType)` được gọi đúng một lần; không đổi thì không gọi ([03](03-ingest-api.md#ghi-dữ-liệu)).
