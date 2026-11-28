# Changelog — @phanthanhtungg/bot-server

## Chưa phát hành (1.0.x: MVP2.1 + MVP3 shadow)

Bản shadow đầu tiên của MVP3 cũng là bản npm đầu tiên chứa code MVP2.1. Phát hành `bot-server` **trước** `bot-client` (server cũ bỏ beacon có minor mới hơn).

### Đổi hợp đồng store (MVP3)

- `mergeSession(delta)`: delta có thể có `bx` (một object / page view). Store nối vào mảng `session.bx`, giữ tối đa **10 phần tử đầu**; server đã bỏ `bx` rỗng trước khi gọi. `memoryStore` và store mẫu MongoDB (`$slice` + `$concatArrays`) đã làm. Store tự viết chưa xử lý thì mất `bx`, không lỗi.

### Thêm (MVP3, shadow)

- Beacon `leave` / `load-leave` nhận trường `bx` ở cấp ngoài cùng (client `init({ behaviorDetail: true })`). Kiểm tra riêng: sai kiểu / ngoài khoảng thì bỏ cả `bx`, phần còn lại của beacon vẫn xử lý; khoá lạ bị bỏ.
- Tín hiệu `behavior.robotic-mouse`, `behavior.synthetic-input` (cùng họ `mouse`), `behavior.robotic-typing`, `behavior.uniform-scroll` — **trọng số mặc định 0** tới bản minor bật trọng số của MVP3 (dự kiến `1.1.0`); thử bằng `weights`.
- Export `bxSignals(bx, browser, thresholds)`, `bxEvaluable`, `BX_THRESHOLDS` (luật C5b / C5c, để chấm thử với ngưỡng khác) và `score`.
- `toFeatures()` v3: thêm `bx` (mảng, tối đa 10 page view đầu).


### Thay đổi hành vi

- **Chữ ký Web Bot Auth sai / hết hạn không còn là `bot`.** Trước: `ua.fake-good-bot` (100, trực tiếp) → `bot`. Nay: `agent.signature-invalid` (0, môi trường) rồi xét tiếp như request không ký. `Signature-Agent` của agent đã biết mà thiếu `Signature` / `Signature-Input` cũng là `agent.signature-invalid`.
- **Site không khai `origins` → không xét Web Bot Auth** (không `good-bot`, không `agent.signature-invalid`); `onError` nhắc một lần / site. `@authority` / `@target-uri` chỉ lấy từ host + scheme trong `site.origins`, không còn từ header `Host`. Khai đủ mọi host (`www` và apex, kèm port).
- Beacon tới endpoint khác domain có chữ ký không khớp `origins` → như không ký.

### Thêm

- iCloud Private Relay: `ip.private-relay` (0), miễn / nới bộ đếm theo IP (kể cả hạn mức beacon hỏng), không so ASN giữa hai IP relay; option `lists.privateRelay`.
- PoW theo IP: bước độ khó và hạn mức `/bd/c` riêng cho lời giải của session `human` cùng UA; lượt `/bd/c` trả `retryAfter` (session chưa ghi) chỉ tính hạn mức chung.
- `toFeatures()` v2: `ua.browser = 'brave'`, `privateRelay`, `client.brave`, `mtp` / `sw` / `sh` / `dpr`.
- Tín hiệu `client.touch-mismatch`, `client.state-changed`, `behavior.click-teleport` — **trọng số mặc định 0** tới bản minor bật trọng số của MVP2.1 (dự kiến `1.2.0`); bật thử bằng `weights`.
- Beacon `form` cộng `ck` / `tp` / `tr` vào `session.counters` kể cả khi không có tín hiệu `form.*`.
- `req.bot.agent: true` (và `agent: true` trong kết quả `checkRequest()`) khi `good-bot` nhờ chữ ký của agent `kind: "agent"` (`data/signature-agents.json`).
- `onError` khi chữ ký Web Bot Auth sai (đủ ba header): tối đa 1 lần / giờ / site.
