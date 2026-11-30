# 05 — Lộ IP thật qua WebRTC (A11, tuỳ chọn)

> Package: `bot-client` thu IP `srflx`, `bot-server` tra ASN và sinh tín hiệu. **Tắt mặc định**; chỉ bật trên traffic thật (kể cả shadow, vì shadow vẫn thu IP thật) khi pháp lý đã duyệt ([00 §2](00-scope.md#2-điều-kiện-bắt-đầu)). Trước khi đặt trọng số thật phải qua cổng bật ([MVP3 06 §1](../mvp3/06-scoring.md#cổng-bật-trọng-số)).

## Mục đích

Proxy dân cư giữ cố định IP (sticky) vượt qua uy tín IP ([MVP2 01](../mvp2/01-ip-reputation.md)) vì IP thuộc nhà mạng thật. Nhưng proxy HTTP / SOCKS thường chỉ chuyển TCP: lưu lượng UDP của WebRTC đi **thẳng** ra Internet, và STUN trả về IP công cộng thật của máy (candidate `srflx`). IP này khác mạng với IP của request → máy đang đi qua proxy.

## 1. Script thu

- Option `init({ webrtc: { stun: 'stun:stun.example.com:3478' } })`. Không có option → không chạy. Package **không** mặc định gọi STUN server của bên thứ ba; bên dùng tự chạy (ví dụ coturn) hoặc tự chọn.
- Lúc rảnh, sau beacon `load`: `new RTCPeerConnection({ iceServers: [{ urls: stun }] })`, `createDataChannel('x')`, `createOffer` → `setLocalDescription`, gom candidate `typ srflx` trong tối đa 1,5 giây, rồi `close()`.
- Gửi IP `srflx` đầu tiên trong beacon kế tiếp (`leave`), trường `rtc`. Không gửi candidate `host` (Chrome đã thay IP LAN bằng mDNS).
- `RTCPeerConnection` không có, bị chặn, hoặc hết giờ không có `srflx` → không gửi gì.

## 2. Server

| id | Điều kiện | Trọng số |
|---|---|---|
| `ip.proxy-leak` | ASN(`rtc`) khác ASN(IP của beacon); cả hai tra được và cùng họ địa chỉ (IPv4 với IPv4, IPv6 với IPv6); IP của beacon **không** có `ip.private-relay` ([MVP2.1 01 §1](../mvp2.1/01-reduce-false-positives.md#1-icloud-private-relay)) | 40, **môi trường** |

- Không lưu IP `srflx`: chỉ lưu `rtcAsn` vào session để debug.
- Chỉ so cùng họ địa chỉ vì một số nhà mạng dùng ASN khác nhau cho IPv4 và IPv6.
- Bỏ qua IP relay của trình duyệt: đó là tính năng riêng tư người dùng bình thường bật sẵn (iCloud+), không phải dấu hiệu bot.

## 3. Người thật dính & giới hạn

| Trường hợp | Kết quả |
|---|---|
| VPN công ty chia luồng (split tunnel), VPN không chặn rò WebRTC | Dính → môi trường, tối đa `suspicious` |
| VPN thương mại chặn rò WebRTC, Firefox tắt `media.peerconnection`, extension chặn WebRTC | Không có giá trị, không tín hiệu |
| Mạng di động (CGNAT), `srflx` cùng nhà mạng | Cùng ASN, không dính |
| Safari bật iCloud Private Relay | IP beacon có `ip.private-relay` → không xét |
| VPN toàn hệ thống chuyển cả UDP (Cloudflare WARP, WireGuard, hầu hết VPN thương mại) | `srflx` cũng ra qua VPN, cùng ASN, không dính |
| Proxy / VPN tích hợp trong trình duyệt chỉ chuyển HTTP (Opera VPN, Edge Secure Network, Chrome IP Protection) | Có thể dính → môi trường, tối đa `suspicious` như VPN chia luồng. **Kiểm khi làm T10.3**; ghi tỷ lệ theo họ trình duyệt trong shadow, > 1% trên nhóm nào thì bỏ qua nhóm đó như Private Relay |
| Anti-detect browser giả / tắt WebRTC | Không thấy — giới hạn đã biết |
| Proxy dân cư có chuyển UDP (SOCKS5 UDP) | Không thấy |
| Bot đóng context không gửi `leave`; page view gửi thẳng `load-leave` (script WebRTC chưa kịp chạy) | Không có `rtc` — giới hạn đã biết. Bot đóng context đã có `behavior.no-leave` |

## 4. Pháp lý

IP thật là dữ liệu cá nhân thu thêm, và kỹ thuật này đi vòng qua lựa chọn dùng proxy / VPN của người dùng. Phải pháp lý duyệt trước khi bật; consent theo chế độ MVP1 ([../mvp1/01 §5](../mvp1/01-storefront-script.md#5-consent-quyền-riêng-tư)): `consent()` trả `false` thì không chạy.

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Không truyền `webrtc` | Không tạo `RTCPeerConnection` |
| Chrome qua proxy HTTP dân cư (ASN khác nhà mạng của máy) | `ip.proxy-leak` |
| Chrome không proxy | Không tín hiệu |
| Mạng di động 4G | Không tín hiệu |
| Safari iPhone bật Private Relay | Không tín hiệu |
| Chrome qua Cloudflare WARP | Không tín hiệu |
| Firefox tắt WebRTC | Không lỗi, không tín hiệu |
| `consent()` trả `false` | Không chạy |
| Payload / session | Payload chỉ có IP `srflx`, không candidate `host`; session chỉ lưu `rtcAsn` |
| `patchright` trên proxy dân cư sticky, không tín hiệu khác | `ip.proxy-leak` → `suspicious` |
