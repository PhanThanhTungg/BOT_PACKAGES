# 05 — Lộ IP thật qua WebRTC (A11, tuỳ chọn)

> Package: `bot-client` thu IP `srflx`, `bot-server` tra ASN và sinh tín hiệu. **Tắt mặc định**; chỉ bật khi pháp lý duyệt ([00 §2](00-scope.md#2-điều-kiện-bắt-đầu)).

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
| `ip.proxy-leak` | ASN(`rtc`) khác ASN(IP của beacon); cả hai tra được và cùng họ địa chỉ (IPv4 với IPv4, IPv6 với IPv6) | 40, **môi trường** |

- Không lưu IP `srflx`: chỉ lưu `rtcAsn` vào session để debug.
- Chỉ so cùng họ địa chỉ vì một số nhà mạng dùng ASN khác nhau cho IPv4 và IPv6.

## 3. Người thật dính & giới hạn

| Trường hợp | Kết quả |
|---|---|
| VPN công ty chia luồng (split tunnel), VPN không chặn rò WebRTC | Dính → môi trường, tối đa `suspicious` |
| VPN thương mại chặn rò WebRTC, Firefox tắt `media.peerconnection`, extension chặn WebRTC | Không có giá trị, không tín hiệu |
| Mạng di động (CGNAT), `srflx` cùng nhà mạng | Cùng ASN, không dính |
| Anti-detect browser giả / tắt WebRTC | Không thấy — giới hạn đã biết |
| Proxy dân cư có chuyển UDP (SOCKS5 UDP) | Không thấy |

## 4. Pháp lý

IP thật là dữ liệu cá nhân thu thêm, và kỹ thuật này đi vòng qua lựa chọn dùng proxy / VPN của người dùng. Phải pháp lý duyệt trước khi bật; consent theo chế độ MVP1 ([../mvp1/01 §5](../mvp1/01-storefront-script.md#5-consent-quyền-riêng-tư)): `consent()` trả `false` thì không chạy.

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Không truyền `webrtc` | Không tạo `RTCPeerConnection` |
| Chrome qua proxy HTTP dân cư (ASN khác nhà mạng của máy) | `ip.proxy-leak` |
| Chrome không proxy | Không tín hiệu |
| Mạng di động 4G | Không tín hiệu |
| Firefox tắt WebRTC | Không lỗi, không tín hiệu |
| `consent()` trả `false` | Không chạy |
| Payload / session | Payload chỉ có IP `srflx`, không candidate `host`; session chỉ lưu `rtcAsn` |
| `patchright` trên proxy dân cư sticky, không tín hiệu khác | `ip.proxy-leak` → `suspicious` |
