# 03 — AI agent: bắt agent không tự khai, không chặn nhầm agent có chữ ký

> Package: `bot-client` (đếm click), `bot-server` (luật phiên, Web Bot Auth), README.

## Mục đích

Agent điều khiển trình duyệt (ChatGPT agent, Claude for Chrome, Comet, Atlas, Manus, Browser Use, Skyvern…) chạy Chrome thật, thường là có giao diện, nhiều khi trên máy và mạng của chính người dùng. Kiểm tra môi trường gần như không thấy chúng: một nghiên cứu (05/2026) chỉ dùng fingerprint thì đạt F1 ~0,80, còn Cloudflare chỉ chặn hẳn 1/7 agent. Hai cách phân biệt có số liệu:

- **Agent không tự khai:** cả 7 agent trong nghiên cứu đều **không di chuyển chuột**, con trỏ nhảy thẳng tới chỗ click. Akamai cũng báo > 98% request từ trình duyệt agent có rất ít hoặc không có chuyển động chuột. Đây là tín hiệu hành vi rẻ nhất, làm được bằng hai bộ đếm (§1).
- **Agent tự khai bằng chữ ký** (Web Bot Auth, đã có từ [MVP2 01 §6](../mvp2/01-ip-reputation.md#6-web-bot-auth-chữ-ký-http-của-bot--agent)): danh tính chắc chắn, nhưng **danh tính không phải ý định**. Agent đã xác thực vẫn có thể dò mật khẩu hay mua gom (§3). Còn một rủi ro gắn nhầm trong code hiện tại (§2).

## 1. Click dịch chuyển tức thời (`behavior.click-teleport`)

### Thu (`behavior.js`, gửi trong beacon `leave`)

Theo dõi `pointermove` trusted có `pointerType === 'mouse'`: vị trí cuối, số lần move kể từ click trước, và move cuối có phải một **cú nhảy** không (khoảng cách tới vị trí trước > 300 px, hoặc là move đầu tiên của trang).

Với mỗi `click` trusted có `pointerType === 'mouse'` **và** `detail ≥ 1`:

- `ck` += 1.
- `tp` += 1 nếu **một trong hai**:
  - Không có move nào trước đó, hoặc vị trí click lệch vị trí move cuối > 5 px. Đây là trường hợp agent bắn `mousePressed` qua CDP mà không gửi move.
  - Từ click trước tới click này chỉ có ≤ 1 move **và** move đó là cú nhảy. Đây là `page.click()` của Playwright / Puppeteer: một `mouse.move()` thẳng tới đích rồi bấm.
- Reset bộ đếm move.

Chỉ gửi hai số `ck`, `tp`. Không gửi toạ độ. Khoảng 200 byte gzip.

**Vì sao như vậy là an toàn với người thật:**

| Người thật | Vì sao không tính |
|---|---|
| Bấm nút "+" số lượng 5 lần liền không rời chuột | Click trùng vị trí move cuối, và move cuối không phải cú nhảy |
| Đưa chuột tới nút, đọc 3 giây rồi mới bấm | Không giới hạn thời gian: chỉ đếm move kể từ click trước, mà đường tới nút có hàng chục move |
| Bàn phím: Enter / Space trên nút | `detail = 0` |
| Trình đọc màn hình kích hoạt bằng accessibility API (NVDA / VoiceOver) | `detail = 0` hoặc không có `pointerType = mouse` |
| Điện thoại, máy tính bảng cảm ứng, bút | `pointerType` khác `mouse` |
| Safari bản cũ có `click` không phải `PointerEvent` (không có `pointerType`) | Không tính |

**Rủi ro còn lại (phải có trong ma trận người thật):** macOS Voice Control / Windows Voice Access ("click Gửi"); JAWS mô phỏng click chuột (đưa con trỏ hệ điều hành tới phần tử); Remote Desktop / VDI / VNC (con trỏ cập nhật thưa); phần mềm chia chuột giữa nhiều máy (Synergy / Barrier). Các nhóm này có thể dính, nên trọng số 50: một mình không thành `bot`, chỉ thành `suspicious` → challenge PoW không có UI.

### Luật (cấp session, `sessionSignals`)

| id | Điều kiện | Trọng số | Nhóm |
|---|---|---|---|
| `behavior.click-teleport` | Session cộng dồn `ck ≥ 3` và `tp / ck ≥ 0,8` | 50 | trực tiếp, họ riêng |

- `ck`, `tp` cộng vào `session.counters` như `interactions` ([client-signals.js](../../packages/bot-server/src/client-signals.js) `leaveSignals`), xét ở mỗi beacon và ở `getVerdict()`.
- Ngưỡng 3 click: agent làm một tác vụ thường click nhiều lần (tìm, chọn, thêm giỏ, gửi). Người thật 1–2 click có lệch cũng không đủ.
- **Giới hạn:** agent bắt chước đường chuột (ví dụ `ghost-cursor`) hoặc click hai nút cách nhau < 300 px liên tiếp thì lọt. Đó là phần của [MVP3 02](../mvp3/02-behavior-detail.md). Trên ma trận agent, tín hiệu này chỉ cần nâng tỷ lệ `suspicious`, không cần bắt hết.

## 2. Chữ ký sai: không gắn `bot` (đổi so với MVP2)

### Vấn đề

[web-bot-auth.js](../../packages/bot-server/src/web-bot-auth.js) tính `@authority` từ header `Host`. Hiện tại chữ ký sai trả `'invalid'`, và [server-signals.js](../../packages/bot-server/src/server-signals.js) đổi nó thành `ua.fake-good-bot` (100, trực tiếp), tức là thẳng `bot`. Chữ ký có thể sai mà agent vẫn là thật:

- Reverse proxy / load balancer đổi `Host` (ví dụ `proxy_pass http://app:3000` không giữ `Host`) → `@authority` khác giá trị agent đã ký.
- Proxy / CDN cắt hoặc sửa `Signature`, `Signature-Input`, `Signature-Agent` (nguồn chưa kiểm chứng, nhưng khớp với cách nhiều proxy lọc header lạ).

Kết quả: **ChatGPT agent thật bị gắn `bot`** trên site đặt sau proxy cấu hình sai.

Phạt chữ ký sai bằng `ua.fake-good-bot` cũng **không thêm bảo vệ nào**. Kẻ giả mạo muốn né thì chỉ cần bỏ header chữ ký, rồi được xét như mọi trình duyệt khác. Phạt nặng chỉ trúng hai nhóm: bot ngây thơ chép nguyên header, và agent thật đứng sau proxy sai.

### Đổi

| Trường hợp | MVP2 | MVP2.1 |
|---|---|---|
| Chữ ký hợp lệ | `verifiedBot` | Giữ nguyên |
| Chữ ký sai / hết hạn | `ua.fake-good-bot`, dừng xét | `agent.signature-invalid` (0, môi trường), **xét tiếp** như request không ký (luật UA, header, IP) |
| Có `Signature-Agent` của agent đã biết nhưng thiếu `Signature` hoặc `Signature-Input` | Như không ký | `agent.signature-invalid`, xét tiếp |
| Không có header chữ ký | Như không ký | Giữ nguyên |

- `agent.signature-invalid` gọi `onError` tối đa 1 lần / giờ / site, với thông điệp: "Chữ ký Web Bot Auth sai: kiểm tra proxy có giữ `Host` và các header `Signature*` không".
- Adapter Express truyền `host` cho `@authority` từ `req.hostname` (Express tự xét `trust proxy` + `X-Forwarded-Host`) thay vì header `Host` thô. Hàm lõi nhận thêm tham số `authority`; không truyền thì dùng `Host` như cũ.
- **Không đổi** luật UA: UA `GPTBot` / `Googlebot` từ IP ngoài dải công bố vẫn là `ua.fake-good-bot`. Đó là giả UA, không phải chữ ký hỏng.

## 3. Agent có chữ ký: danh tính ≠ ý định

### Danh sách agent

`data/signature-agents.json` hiện chỉ có `https://chatgpt.com`. Cloudflare đã công bố nhóm agent có chữ ký đầu tiên: ChatGPT agent, Goose (Block), Browserbase, Anchor Browser. Khi code, với mỗi agent:

- Chỉ thêm agent có **thư mục khoá công khai** (`/.well-known/http-message-signatures-directory`) và tài liệu chính thức. **Kiểm tra URL khi code**, không đoán.
- Thêm trường `kind: "agent"` (agent hành động thay một người) hoặc `"crawler"` (bot của một bên vận hành, ví dụ bot tìm kiếm sau này có ký). Mặc định `"agent"` cho các mục hiện có.
- Browserbase / Anchor là **hạ tầng trình duyệt cho thuê**: chữ ký chỉ nói "chạy trên Browserbase", không nói ai thuê. Ghi rõ trong README để site không coi chúng ngang ChatGPT agent.

### `req.bot`

- Thêm `req.bot.agent: true` khi `verifiedBot` đến từ một mục `kind: "agent"`. `type` vẫn là `good-bot`. MVP2.1 không thêm `type` mới; quyết định loại riêng cho agent vẫn để ngỏ như [MVP2 §11](../mvp2/00-scope.md#11-còn-để-ngỏ).
- `reasons` vẫn giữ đủ tín hiệu (`score()` đã trả mọi id kể cả khi `good-bot`), nên site đọc được `api.burst-session`, `auth.multi-key-session` của một agent đã xác thực.

### README: bảng gợi ý ở route nhạy cảm (bổ sung [MVP2 §4](../mvp2/00-scope.md#botmiddleware))

| Điều kiện | Gợi ý |
|---|---|
| `type = good-bot`, `agent = true`, có `api.burst-session` hoặc `auth.multi-key-session` | `429` / `403`. Danh tính đã rõ không có nghĩa là được dò mật khẩu |
| `type = good-bot`, `agent = true`, route login / thanh toán | Site tự quyết theo chính sách: cho qua (người dùng nhờ agent mua hàng hộ), hoặc đòi người dùng xác nhận |
| `type = good-bot`, `agent` không có | Bot tìm kiếm / crawler đã xác thực: như MVP2 |
| Có `behavior.click-teleport`, không chữ ký | Agent không tự khai hoặc người dùng công nghệ hỗ trợ → **chỉ challenge**, không chặn |

## Test case

| Tình huống | Kỳ vọng |
|---|---|
| Người thật click 5 nút khác nhau bằng chuột | `tp = 0`, không `behavior.click-teleport` |
| Người thật bấm nút "+" 5 lần liền | `tp = 0` |
| Người thật đưa chuột tới nút, chờ 3 giây rồi click | Không tính `tp` |
| Điều hướng toàn bằng bàn phím, Enter trên 5 nút | `ck = 0` |
| Cảm ứng trên điện thoại, 5 lần chạm | `ck = 0` |
| Playwright `page.click()` 5 nút cách nhau > 300 px | `tp / ck ≥ 0,8` → `behavior.click-teleport` |
| CDP `Input.dispatchMouseEvent` `mousePressed` / `mouseReleased` không có move | `tp` tăng mỗi click |
| Session chỉ có 2 click đều dịch chuyển | Chưa đủ `ck ≥ 3`, không gắn |
| macOS Voice Control "click" 5 nút | Ghi lại kết quả; tối đa `suspicious` |
| Remote Desktop, click 10 nút | Ghi lại kết quả; tối đa `suspicious` |
| ChatGPT agent, chữ ký hợp lệ | `good-bot`, `verifiedBot: 'chatgpt-agent'`, `agent: true` |
| ChatGPT agent sau proxy đổi `Host`, adapter dùng `req.hostname` với `trust proxy` đúng | Chữ ký hợp lệ → `good-bot` |
| Chữ ký `chatgpt.com` sai, UA Chrome, header đủ | `agent.signature-invalid`, xét tiếp → `human` / `unknown` theo các tín hiệu khác; **không** `ua.fake-good-bot` |
| Chữ ký sai, `python-requests` | `agent.signature-invalid` + `ua.http-library` → `bot` |
| `Signature-Agent: "https://chatgpt.com"` nhưng thiếu `Signature` | `agent.signature-invalid`; `onError` 1 lần / giờ |
| UA `GPTBot` từ IP ngoài dải OpenAI, không chữ ký | `ua.fake-good-bot` (như MVP2) |
| Agent đã xác thực thử 10 tài khoản ở `/api/login` | `type = good-bot`, `agent = true`, `reasons` có `auth.multi-key-session` |
