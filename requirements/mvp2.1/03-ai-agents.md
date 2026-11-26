# 03 — AI agent: bắt agent không tự khai, không chặn nhầm agent có chữ ký

> Package: `bot-client` (đếm click), `bot-server` (luật phiên, Web Bot Auth), README.

## Mục đích

Agent điều khiển trình duyệt (ChatGPT agent, Claude for Chrome, Comet, Atlas, Manus, Browser Use, Skyvern…) chạy Chrome thật, thường là có giao diện, nhiều khi trên máy và mạng của chính người dùng. Kiểm tra môi trường gần như không thấy chúng: một nghiên cứu (05/2026) chỉ dùng fingerprint thì đạt F1 ~0,80, còn Cloudflare chỉ chặn hẳn 1/7 agent. Hai cách phân biệt có số liệu:

- **Agent không tự khai:** cả 7 agent trong nghiên cứu đều **không di chuyển chuột**, con trỏ nhảy thẳng tới chỗ click. Akamai cũng báo > 98% request từ trình duyệt agent có rất ít hoặc không có chuyển động chuột. Đây là tín hiệu hành vi rẻ nhất, làm được bằng hai bộ đếm (§1).
- **Agent tự khai bằng chữ ký** (Web Bot Auth, đã có từ [MVP2 01 §6](../mvp2/01-ip-reputation.md#6-web-bot-auth-chữ-ký-http-của-bot--agent)): danh tính chắc chắn, nhưng **danh tính không phải ý định**. Agent đã xác thực vẫn có thể dò mật khẩu hay mua gom (§3). Còn một rủi ro gắn nhầm trong code hiện tại (§2).

## 1. Click dịch chuyển tức thời (`behavior.click-teleport`)

### Thu (`behavior.js`, gửi trong beacon `leave` và `form`)

Đếm trên **`pointerdown`** trusted có `pointerType === 'mouse'` và `button === 0`, không đếm trên `click`. Lý do: bàn phím (Enter / Space) và trình đọc màn hình dùng accessibility API sinh `click` nhưng **không** sinh `pointerdown`; còn click thứ hai do `<label>` chuyển sang input liên kết cũng không có `pointerdown` riêng, nên không bị đếm đôi. CDP `Input.dispatchMouseEvent` `mousePressed` có sinh `pointerdown` trusted.

Theo dõi chuyển động bằng listener `mousemove` trusted **đã có** trong `behavior.js` (không thêm listener `pointermove`). Toạ độ dùng `clientX` / `clientY` (theo viewport, không đổi khi cuộn trang). Trạng thái của mỗi trang:

- `last`: vị trí move cuối. Lúc trang mới tải, lấy toạ độ bấm cuối của trang trước trong tab (đọc từ `sessionStorage`), không có thì `null`.
- `moves`: số move kể từ lần bấm trước (hoặc từ lúc tải trang).
- `jump`: move cuối là **cú nhảy**, tức là cách `last` trước nó > 300 px, hoặc là move đầu tiên khi `last` là `null`.

Với mỗi `pointerdown` hợp lệ:

- `ck` += 1.
- `tp` += 1 nếu **một trong ba**:
  1. `last` là `null`: trang chưa có move nào và tab chưa có lần bấm nào trước đó. Đây là agent bắn `mousePressed` qua CDP mà không gửi move.
  2. Vị trí bấm lệch `last` > 5 px. Đây cũng là agent bấm mà không gửi move, ở trang đã có move hoặc đã có lần bấm trước.
  3. `moves === 1` **và** `jump`. Đây là `page.click()` của Playwright / Puppeteer: một `mouse.move()` thẳng tới đích rồi bấm.
- Đặt `moves = 0`. Ghi toạ độ bấm vào `last` và vào `sessionStorage` (chỉ trong tab, **không** gửi đi).

`moves === 0` và vị trí bấm trùng `last` (±5 px) thì **không** tính: con trỏ đứng yên, bấm lại cùng chỗ.

**Gửi:** chỉ hai số `ck`, `tp`, không gửi toạ độ. Gửi trong beacon `leave` như `interactions`, và **cả trong beacon `form`** ([form.js](../../packages/bot-client/src/form.js)): beacon `form` gửi phần đếm tới lúc submit rồi đặt `ck` / `tp` về 0, nên beacon `leave` sau đó chỉ gửi phần còn lại, không cộng đôi. Lý do: `leave` chỉ đi khi `pagehide` / tab bị ẩn / đổi route. Agent làm trọn một tác vụ trên một trang (form login, checkout một trang) gọi API trước khi có `leave`, nên `middleware()` sẽ không thấy tín hiệu đúng lúc cần. Khoảng 250 byte gzip.

**Vì sao như vậy là an toàn với người thật:**

| Người thật | Vì sao không tính |
|---|---|
| Bấm nút "+" số lượng 5 lần liền không rời chuột | `moves = 0`, vị trí bấm trùng `last` |
| Bấm "Trang sau" qua 5 trang (tải lại cả trang), con trỏ đứng yên trên nút | Trang mới lấy `last` = chỗ bấm của trang trước từ `sessionStorage`; bấm trùng chỗ đó |
| Như trên nhưng nhích chuột một chút trước khi bấm | Move đầu cách `last` < 300 px nên không phải cú nhảy |
| Đưa chuột tới nút, đọc 3 giây rồi mới bấm | Không giới hạn thời gian: chỉ đếm move kể từ lần bấm trước, mà đường tới nút có hàng chục move |
| Bàn phím: Enter / Space trên nút | Không có `pointerdown` |
| Trình đọc màn hình kích hoạt bằng accessibility API (NVDA / VoiceOver) | Không có `pointerdown` |
| Điện thoại, máy tính bảng cảm ứng, bút | `pointerType` khác `mouse` |
| Bấm chuột phải / chuột giữa | `button` khác 0 |

**Rủi ro còn lại (phải có trong ma trận người thật):** macOS Voice Control / Windows Voice Access / Dragon NaturallySpeaking ("click Gửi", mouse grid); JAWS / NVDA mô phỏng click chuột khi phần tử không có hành động mặc định (đưa con trỏ hệ điều hành tới phần tử, có sinh `pointerdown`); Remote Desktop / VDI / VNC (con trỏ cập nhật thưa); phần mềm chia chuột giữa nhiều máy (Synergy / Barrier); người dùng vừa mở trang ở tab mới (chưa có `last`) rồi bấm ngay chỗ con trỏ đang nằm mà không nhích chuột. Các nhóm này có thể dính, nên trọng số 50: một mình không thành `bot`, chỉ thành `suspicious` → challenge PoW không có UI.

### Luật (cấp session, `sessionSignals`)

| id | Điều kiện | Trọng số | Nhóm |
|---|---|---|---|
| `behavior.click-teleport` | Session cộng dồn `ck ≥ 3` và `tp / ck ≥ 0,8` | 50 | trực tiếp, họ riêng |

- `ck`, `tp` từ beacon `leave` / `load-leave` / `form` cộng vào `session.counters` như `interactions` ([client-signals.js](../../packages/bot-server/src/client-signals.js) `leaveSignals`), xét ở mỗi beacon, ở `getVerdict()` và ở `middleware()` (qua `sessionSignals`).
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

- `agent.signature-invalid` gọi `onError` tối đa 1 lần / giờ / site, với thông điệp: "Chữ ký Web Bot Auth sai: kiểm tra proxy có giữ các header `Signature*` không, và host của site đã khai trong `origins` chưa".

### `@authority`: lấy từ cấu hình site, không từ header

**Không** dùng `req.hostname` / `X-Forwarded-Host`:

- **Mở lỗ phát lại chữ ký sang site khác.** Express 5 lấy giá trị **đầu tiên** của `X-Forwarded-Host` khi `trust proxy` tin địa chỉ gửi tới, và nginx mặc định chuyển nguyên header này từ client sang app. Kẻ điều hành site A nhận request đã ký của ChatGPT agent, phát lại tới site B kèm `X-Forwarded-Host: A` trong thời hạn của chữ ký → B tính `@authority = A`, chữ ký hợp lệ → `good-bot`, qua mọi luật. Gắn chữ ký vào `@authority` chính là để chặn việc này.
- **Không sửa được ca đã nêu.** `proxy_pass http://app:3000` không giữ `Host` thì nginx cũng không đặt `X-Forwarded-Host`, nên `req.hostname` vẫn là `app`. Ngoài ra `req.hostname` bỏ port.

**Đổi:** hàm lõi nhận thêm `authorities` (mảng host tin được). Thử `@authority` lần lượt với header `Host`, rồi với host (kèm port nếu có) của từng mục trong `site.origins` (lấy từ `resolveSite`, là cấu hình của chính site, client không sửa được). Khớp một cái là đủ. Không cái nào khớp → `'invalid'`.

- Proxy đổi `Host` → vẫn khớp host trong `origins` → agent thật hợp lệ.
- Phát lại từ site A → A không nằm trong `origins` của B → `'invalid'`.
- Mỗi lần thử là một lần `verify` Ed25519 (~0,1 ms). `origins` thường 1–3 mục nên không ảnh hưởng p95. Bỏ trùng trước khi thử.
- Site không khai `origins` → chỉ thử `Host`, như MVP2.
- README: site đặt sau proxy phải khai đủ host trong `origins` (vốn đã cần cho CORS của beacon).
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
| Bấm "Trang sau" qua 5 trang (tải lại cả trang), không động chuột | `ck = 5`, `tp ≤ 1` (chỉ lần bấm đầu tiên của tab nếu trang đầu cũng chưa có move) |
| Như trên, nhích chuột < 300 px trước mỗi lần bấm | `tp = 0` |
| Click vào `<label>` của checkbox | `ck` += 1 (không đếm đôi click chuyển sang input) |
| Điều hướng toàn bằng bàn phím, Enter trên 5 nút | `ck = 0` |
| Cảm ứng trên điện thoại, 5 lần chạm | `ck = 0` |
| Playwright `page.click()` 5 nút cách nhau > 300 px | `tp / ck ≥ 0,8` → `behavior.click-teleport` |
| CDP `Input.dispatchMouseEvent` `mousePressed` / `mouseReleased` không có move, 5 nút khác nhau | `tp` tăng mỗi lần bấm |
| Agent điền form login một trang rồi bấm gửi (3 lần bấm dịch chuyển), API login gọi ngay sau đó | Beacon `form` mang `ck` / `tp` → `middleware()` ở `/api/login` thấy `behavior.click-teleport` |
| Beacon `form` rồi beacon `leave` cùng trang | Tổng `ck` / `tp` trên session bằng số lần bấm thật, không cộng đôi |
| Session chỉ có 2 click đều dịch chuyển | Chưa đủ `ck ≥ 3`, không gắn |
| macOS Voice Control "click" 5 nút | Ghi lại kết quả; tối đa `suspicious` |
| Remote Desktop, click 10 nút | Ghi lại kết quả; tối đa `suspicious` |
| ChatGPT agent, chữ ký hợp lệ | `good-bot`, `verifiedBot: 'chatgpt-agent'`, `agent: true` |
| ChatGPT agent sau proxy đổi `Host` thành `app:3000`, site khai `origins: ['https://shop.example']` | Khớp `shop.example` → `good-bot` |
| Chữ ký hợp lệ cho `a.example`, phát lại tới site B (`origins` không có `a.example`) kèm `X-Forwarded-Host: a.example`, `trust proxy` bật | `agent.signature-invalid`, **không** `good-bot` |
| Site khai `origins: ['https://shop.example:8443']`, agent ký `shop.example:8443` | Khớp (giữ port) → `good-bot` |
| Chữ ký `chatgpt.com` sai, UA Chrome, header đủ | `agent.signature-invalid`, xét tiếp → `human` / `unknown` theo các tín hiệu khác; **không** `ua.fake-good-bot` |
| Chữ ký sai, `python-requests` | `agent.signature-invalid` + `ua.http-library` → `bot` |
| `Signature-Agent: "https://chatgpt.com"` nhưng thiếu `Signature` | `agent.signature-invalid`; `onError` 1 lần / giờ |
| UA `GPTBot` từ IP ngoài dải OpenAI, không chữ ký | `ua.fake-good-bot` (như MVP2) |
| Agent đã xác thực thử 10 tài khoản ở `/api/login` | `type = good-bot`, `agent = true`, `reasons` có `auth.multi-key-session` |
