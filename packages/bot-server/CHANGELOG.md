# Changelog — @phanthanhtungg/bot-server

## Chưa phát hành (1.0.x, MVP2.1)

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
