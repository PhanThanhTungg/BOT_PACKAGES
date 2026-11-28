# 03 — Thứ tự header (A4): không làm

> Trạng thái: **đã cắt khỏi MVP3**. File giữ lại để liên kết cũ không gãy và để ghi lý do.

## Vì sao không làm

Luật này chỉ bắt beacon / request do **client giả** gửi (trình duyệt automation thật gửi header đúng thứ tự của trình duyệt đó). Nhưng:

- Kẻ giả request đã chuyển sang `curl_cffi`, `curl-impersonate`, `tls-client`: sao chép đúng thứ tự header (và cả TLS) của từng phiên bản Chrome. Hoặc đơn giản gọi `fetch` ngay trong trình duyệt automation.
- Client giả ngây thơ (`python-requests`, `axios`…) đã bị bắt bằng luật header thiếu / mâu thuẫn ([MVP1 04 §2](../mvp1/04-server-signals.md#2-header-thiếu--mâu-thuẫn-chỉ-loại-browser)) và `ua.http-library`.
- Chi phí cao và kéo dài: mỗi bên dùng phải spike load balancer / CDN (có thể sắp lại header khi chuyển HTTP/2 → HTTP/1.1), dựng hồ sơ theo nhóm trình duyệt, job dựng lại hằng tuần, cầu dao tự ngắt mỗi khi trình duyệt ra bản mới.

## Còn giữ

`session.headerSig` / `features.headerSig` ([MVP2 06 §3.1](../mvp2/06-labels-and-data.md#31-chữ-ký-thứ-tự-header-chuẩn-bị-a4)): rẻ, dùng để phân tích và làm đầu vào ML ([MVP11](../mvp11/01-ml-model.md)).

## Khi nào xem lại

Dữ liệu cho thấy nhiều beacon / request API có `headerSig` lệch hẳn so với trình duyệt cùng nhóm mà các luật hiện có không bắt được. Lúc đó dựng lại theo thiết kế cũ: spike load balancer; hồ sơ phủ 99,5% session "người chắc chắn" theo nhóm `họ trình duyệt:bucket phiên bản:hệ điều hành:kiểu gửi` (nhóm < 500 session thì bỏ); tín hiệu `header.order-mismatch` (40, trực tiếp); cầu dao tắt luật cho nhóm khi tỷ lệ dính > 5% trên ≥ 200 beacon / giờ.
