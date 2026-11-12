# 06 — Chấm điểm & phân loại theo session

> Package: `@tung/bot-server`. Trọng số và ngưỡng ghi đè qua tuỳ chọn `weights` / `thresholds` ([../packages.md §5](../packages.md#5-tungbot-server)).

## Mục đích

Gộp mọi tín hiệu của một session (nhiều beacon, nhiều trang) thành **một nhãn** để bên dùng đọc qua `getVerdict()` / `onSessionChange`, ví dụ để gắn lên đơn hàng.

## Đơn vị: session

- Session = `sessionId` ([01](01-storefront-script.md#2-định-danh)). Mọi beacon cùng `sessionId` cộng dồn vào một bản ghi.
- Mỗi tín hiệu tính **tối đa một lần cho mỗi session** (lần thứ hai không cộng thêm). Bản ghi giữ tập `reasons` kèm số lần xuất hiện, để debug.
- Điểm chấm lại mỗi khi session có tín hiệu mới. Nhãn có thể đổi theo thời gian (ví dụ `human` → `bot` khi beacon sau có `untrusted-events`).
- Nhãn chỉ được **nâng** lên mức nặng hơn, không hạ xuống trong cùng session (bot không "tẩy" được bằng cách cư xử tốt về sau). Ngoại lệ: xác thực DNS thành công → `good-bot`.

## Tổng hợp điểm

1. `score = min(100, tổng trọng số các tín hiệu khác nhau trong session)`.
2. Trọng số lấy từ bảng dưới; cho phép ghi đè bằng tuỳ chọn `weights` (không cần phát hành lại client).
3. `behavior.no-interaction` chỉ được xét khi session đủ điều kiện ([02 §C5](02-client-signals.md#c5--tóm-tắt-hành-vi-beacon-leave)).

## Nhóm tín hiệu

Mỗi tín hiệu thuộc một trong hai nhóm (cột "Nhóm" ở bảng dưới):

| Nhóm | Là gì | Người thật vẫn dính, ví dụ |
|---|---|---|
| **trực tiếp** | Bằng chứng trình duyệt bị điều khiển, request bị giả / sửa, hành vi máy, dính bẫy của chính session, tốc độ bất thường | Hiếm |
| **môi trường** | Đặc điểm của máy / mạng: máy ảo, không GPU, VPN, IP dùng chung, DevTools đang mở | VDI doanh nghiệp: `ip.datacenter` + `client.headless-renderer` = 80. Dev mở DevTools trên VPN: `client.cdp` + `ip.datacenter` = 100 |

**Quy tắc:** muốn thành `bot` phải có ít nhất một tín hiệu **trực tiếp** với trọng số > 0. Chỉ có tín hiệu môi trường thì tối đa là `suspicious`, dù điểm ≥ 70. Một luật này thay cho mọi "trần" riêng theo nhóm, và áp cho cả tín hiệu của MVP2–3.

## Bảng tín hiệu

Đây là **nguồn chính**: file khác lệch với bảng này thì theo bảng này.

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
| `behavior.untrusted-events` | 80 | trực tiếp | [02](02-client-signals.md) |
| `behavior.click-without-pointer` | 50 | trực tiếp | [02](02-client-signals.md) |
| `behavior.no-interaction` | 40 | trực tiếp | [02](02-client-signals.md) |
| `behavior.no-leave` | 40 | trực tiếp | [02](02-client-signals.md) |
| `ua.empty` | 80 | trực tiếp | [04](04-server-signals.md) |
| `ua.headless` | 100 | trực tiếp | [04](04-server-signals.md) |
| `ua.http-library` | 100 | trực tiếp | [04](04-server-signals.md) |
| `ua.ai-crawler` | 0 | — | [04](04-server-signals.md) |
| `ua.known-bot` | 0 | — | [04](04-server-signals.md) |
| `ua.fake-good-bot` | 100 | trực tiếp | [04](04-server-signals.md) |
| `verify.unknown` | 0 | — | [04](04-server-signals.md) |
| `header.no-accept-language` | 30 | trực tiếp | [04](04-server-signals.md) |
| `header.no-accept-encoding` | 30 | trực tiếp | [04](04-server-signals.md) |
| `header.no-sec-fetch` | 40 | trực tiếp | [04](04-server-signals.md) |
| `header.no-client-hints` | 40 | trực tiếp | [04](04-server-signals.md) |
| `header.ch-mismatch` | 50 | trực tiếp | [04](04-server-signals.md) |
| `header.ch-on-non-chromium` | 50 | trực tiếp | [04](04-server-signals.md) |
| `server.origin-mismatch` | 40 | trực tiếp | [04](04-server-signals.md) |
| `rate.pageviews-high` | 40 | trực tiếp | [04](04-server-signals.md) |
| `rate.pageviews-very-high` | 80 | trực tiếp | [04](04-server-signals.md) |
| `rate.sessions-per-ip` | 40 | môi trường (IP dùng chung) | [04](04-server-signals.md) |
| `honeypot.link` | 100 | trực tiếp | [05](05-honeypot.md) |
| `honeypot.ip-ua` | 40 | môi trường (IP + UA dùng chung) | [05](05-honeypot.md) |

**Cách chọn trọng số:**

- **100:** gần như chắc chắn — một mình đủ thành `bot`.
- **70–99:** rất mạnh, ngoại lệ hiếm — một mình vẫn thành `bot`.
- **Dưới 70:** một mình chỉ ra `suspicious`; cần thêm tín hiệu khác. Đây là tầng chống gắn nhầm người thật (DevTools mở, extension sửa UA, máy ảo không GPU…).

## Phân loại `type`

Xét theo thứ tự, dừng ở dòng đầu tiên khớp:

| # | Điều kiện | `type` |
|---|---|---|
| 1 | Xác thực thành công (DNS; MVP2 thêm dải IP công bố) | `good-bot` |
| 2 | `score ≥ 70` **và** có ≥ 1 tín hiệu trực tiếp trọng số > 0 ([§Nhóm tín hiệu](#nhóm-tín-hiệu)) | `bot` |
| 3 | Có `ua.known-bot`, `ua.ai-crawler` hoặc `verify.unknown` | `declared-bot` |
| 4 | `score ≥ 40` | `suspicious` |
| 5 | Còn lại | `human` |

Ngưỡng 70 / 40 là tuỳ chọn `thresholds`, hiệu chỉnh sau giai đoạn chạy thử.

| `type` | Ý nghĩa | Cờ rủi ro đơn hàng — gợi ý, app Shopify làm đúng như vậy ([../shopify/mvp1-merchant-output.md](../shopify/mvp1-merchant-output.md)) |
|---|---|---|
| `human` | Người thật | Không tạo |
| `suspicious` | Đáng ngờ | MVP1: không tạo, chỉ hiện ở dashboard. MVP2 bật `MEDIUM` khi đo được tỷ lệ gắn nhầm ([../shopify/mvp2-commerce-signals](../shopify/mvp2-commerce-signals.md)) |
| `declared-bot` | Bot tự khai (công cụ SEO, preview link, AI crawler chưa xác thực…) | Không tạo (bot tự khai không đặt hàng) |
| `good-bot` | Bot đã xác thực (công cụ tìm kiếm; MVP2 thêm AI crawler) | Không tạo |
| `bot` | Bot | `HIGH` |

## Ví dụ

| Client | Tín hiệu | Điểm | `type` |
|---|---|---|---|
| Chrome thật, có tương tác | — | 0 | `human` |
| Chrome thật, DevTools mở | `client.cdp` | 60 | `suspicious` |
| Puppeteer headless mặc định | `client.webdriver`, `client.headless-renderer` | 100 | `bot` |
| Selenium + ChromeDriver | `client.webdriver`, `client.automation-globals` | 100 | `bot` |
| Puppeteer + stealth, gọi `.click()`, không tương tác | `client.cdp`, `behavior.click-without-pointer` | 100 | `bot` |
| Puppeteer + stealth, chỉ xem trang | `client.cdp`, có thể `behavior.no-interaction` | 60–100 | `suspicious` / `bot` |
| Googlebot thật | — | — | `good-bot` |
| UA Googlebot từ VPS | `ua.fake-good-bot` | 100 | `bot` |
| Beacon giả bằng `curl` | `ua.http-library` | 100 | `bot` |
| Người dùng mở 40 trang / phút | `rate.pageviews-high` | 40 | `suspicious` |
| Chrome thật, DevTools mở, đang dùng VPN (MVP2) | `client.cdp`, `ip.datacenter` | 100 | `suspicious` (chỉ có tín hiệu môi trường) |
| Bot JS bấm link bẫy của chính trang | `honeypot.link` | 100 | `bot` |
| Người thật chung IP CGNAT và chung UA với crawler đã vào link tĩnh | `honeypot.ip-ua` | 40 | `suspicious` |

## Test case

- Toàn bộ bảng ví dụ thành test case.
- Cùng tín hiệu xuất hiện ở 5 beacon → chỉ cộng 1 lần.
- Nhãn không hạ: session `bot` nhận thêm beacon sạch vẫn là `bot`.
- Ghi đè trọng số qua cấu hình → điểm đổi theo; trọng số 0 thì tín hiệu vẫn nằm trong `reasons`.
- `no-interaction` không áp cho session < 3 page view.
- Chỉ có tín hiệu môi trường, điểm ≥ 70 → `suspicious`, không phải `bot`.
- Tín hiệu trực tiếp bị ghi đè trọng số 0 không tính là "có tín hiệu trực tiếp".
- Đổi `type` → `onSessionChange(session, prevType)` được gọi đúng một lần; không đổi thì không gọi ([03](03-ingest-api.md#ghi-dữ-liệu)).
