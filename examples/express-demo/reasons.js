// mvp2/08 §4 — câu mô tả cho chủ website. Package chỉ trả id trong `reasons`; câu chữ do bên dùng giữ.
export const REASONS = {
  'ip.datacenter': 'Truy cập từ máy chủ thuê (cloud / VPS)',
  'ip.private-relay': 'Truy cập qua iCloud Private Relay (nhiều người dùng Apple chung một địa chỉ IP)',
  'demo.login-ok': 'Đã đăng nhập thành công',
  'ip.tor': 'Truy cập qua mạng Tor',
  'ip.asn-hopping': 'Đổi mạng liên tục trong một lượt truy cập (dấu hiệu proxy xoay vòng)',
  'client.tz-mismatch': 'Giờ của thiết bị không khớp quốc gia của địa chỉ IP',
  'client.tz-utc': 'Thiết bị để múi giờ UTC (thường gặp ở máy chủ)',
  'client.touch-mismatch': 'Trình duyệt khai là điện thoại / máy tính bảng nhưng không có màn hình cảm ứng',
  'client.state-changed':
    'Thông số thiết bị đổi giữa các lần tải trang trong cùng một lượt truy cập (dấu hiệu công cụ giả fingerprint)',
  'behavior.click-teleport':
    'Con trỏ chuột nhảy thẳng tới chỗ bấm, không di chuyển ' +
    '(agent tự động không tự khai, hoặc người dùng công cụ hỗ trợ: chỉ nên yêu cầu xác minh, không chặn)',
  // mvp3/06 §2 — trọng số 0 (shadow) tới bản minor bật trọng số MVP3
  'behavior.robotic-mouse': 'Chuột di chuyển theo đường thẳng, từng bước đều nhau như máy',
  'behavior.robotic-typing': 'Nhịp gõ phím đều bất thường',
  'behavior.uniform-scroll': 'Cuộn trang đều tăm tắp như máy',
  'behavior.synthetic-input': 'Sự kiện chuột có dấu vết do phần mềm điều khiển tạo ra',
  'agent.signature-invalid': 'Chữ ký Web Bot Auth sai hoặc hết hạn (xét tiếp như request không ký)',
  'form.honeypot': 'Điền vào ô ẩn mà người thật không nhìn thấy',
  'form.fast-submit': 'Gửi form quá nhanh sau khi bắt đầu điền',
  'form.untrusted-fill': 'Điền form bằng script, không có thao tác thật',
  'api.burst-session': 'Gọi API dồn dập trong một lượt truy cập',
  'api.burst-ip': 'Một địa chỉ IP gọi API dồn dập',
  'auth.multi-key-session': 'Thử đăng nhập vào nhiều tài khoản khác nhau trong một lượt truy cập',
  'auth.multi-key-ip': 'Một địa chỉ IP thử đăng nhập vào nhiều tài khoản',
  'auth.key-targeted': 'Tài khoản này đang bị thử mật khẩu từ nhiều nơi',
  'auth.route-attack': 'Trang đăng nhập đang bị dò mật khẩu hàng loạt',
}

/** id → câu mô tả; id chưa có câu thì giữ nguyên id. */
export const describe = (ids) => ids.map((id) => ({ id, text: REASONS[id] ?? id }))
