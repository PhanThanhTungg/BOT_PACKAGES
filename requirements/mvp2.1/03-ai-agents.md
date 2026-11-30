# 03 — AI agent: bắt agent không tự khai, không chặn nhầm agent có chữ ký

> Package: `bot-client` (đếm click), `bot-server` (luật phiên, Web Bot Auth), README.

## Mục đích

Agent điều khiển trình duyệt (ChatGPT agent, Claude for Chrome, Comet, Atlas, Manus, Browser Use, Skyvern…) chạy Chrome thật, thường là có giao diện, nhiều khi trên máy và mạng của chính người dùng. Kiểm tra môi trường gần như không thấy chúng: một nghiên cứu (05/2026) chỉ dùng fingerprint thì đạt F1 ~0,80, còn Cloudflare chỉ chặn hẳn 1/7 agent. Hai cách phân biệt có số liệu:

- **Agent không tự khai:** cả 7 agent trong nghiên cứu đều **không di chuyển chuột**, con trỏ nhảy thẳng tới chỗ click. Akamai cũng báo > 98% request từ trình duyệt agent có rất ít hoặc không có chuyển động chuột. Đây là tín hiệu hành vi rẻ nhất, làm được bằng vài bộ đếm (§1).
- **Agent tự khai bằng chữ ký** (Web Bot Auth, đã có từ [MVP2 01 §6](../mvp2/01-ip-reputation.md#6-web-bot-auth-chữ-ký-http-của-bot--agent)): danh tính chắc chắn, nhưng **danh tính không phải ý định**. Agent đã xác thực vẫn có thể dò mật khẩu hay mua gom (§3). Còn một rủi ro gắn nhầm trong code hiện tại (§2).

## 1. Click dịch chuyển tức thời (`behavior.click-teleport`)

### Thu (`behavior.js`, gửi trong beacon `leave` và `form`)

Đếm trên **`pointerdown`** trusted có `pointerType === 'mouse'` và `button === 0`, không đếm trên `click`. Lý do: bàn phím (Enter / Space) và trình đọc màn hình dùng accessibility API sinh `click` nhưng **không** sinh `pointerdown`; còn click thứ hai do `<label>` chuyển sang input liên kết cũng không có `pointerdown` riêng, nên không bị đếm đôi. CDP `Input.dispatchMouseEvent` `mousePressed` có sinh `pointerdown` trusted.

Theo dõi chuyển động bằng listener `mousemove` trusted **đã có** trong `behavior.js` (không thêm listener `pointermove`). Toạ độ dùng `clientX` / `clientY` (theo viewport, không đổi khi cuộn trang). Trạng thái của mỗi trang:

- `last`: vị trí con trỏ cuối (move cuối, hoặc chỗ bấm cuối). Ghi vào `sessionStorage` lúc bấm **và lúc `pagehide`**. Lúc trang mới tải, đọc lại từ `sessionStorage`, không có thì `null`. Lý do ghi cả lúc `pagehide`: người dùng di chuột rồi bấm nút Back của chuột / Alt+← thì con trỏ đang ở chỗ khác chỗ bấm cuối; chỉ lưu chỗ bấm thì trang sau so với một vị trí sai.
- `moves`: số move kể từ lần bấm trước (hoặc từ lúc tải trang).
- `jump`: move cuối là **cú nhảy**, tức là cách `last` trước nó > 50 px, hoặc là move đầu tiên khi `last` là `null`. Riêng **move đầu tiên của trang** (so với `last` đọc từ `sessionStorage`) thì ngưỡng là 300 px: trang mới có thể đổi bố cục, người dùng nhích chuột tới nút đã dời chỗ. Ngưỡng 50 px an toàn vì `jump` chỉ được dùng cùng `moves === 1` (điều 3 dưới đây): người di chuột ≥ 50 px sinh nhiều `mousemove` (trình duyệt gửi theo khung hình), chỉ `mouse.move()` một bước mới đi xa trong đúng một sự kiện. Ngưỡng cũ 300 px làm lọt agent trên form gọn: ô email, ô mật khẩu, nút gửi thường chỉ cách nhau 40–150 px. (**Kiểm tra khi code** trên Chrome / Firefox / Safari, chuột thường và trackpad: vẩy chuột nhanh rồi bấm ngay có ra đúng 1 move > 50 px không; có thì nâng ngưỡng. Kiểm cả khi trang đang nặng: trình duyệt gộp `mousemove` theo khung hình, luồng chính bị nghẽn thì cả quãng di chuột có thể thành 1 move. Kiểm cả chiều ngược: `page.click()` thật trên phần tử phải cuộn tới có sinh thêm `mousemove` sau khi cuộn không, nếu có thì `moves = 2` và điều 3 không bắt được. Danh sách đủ ở spike T21.7, [00 §5](00-scope.md#5-task).)
- `back` (vừa quay lại): bật khi con trỏ có thể đã đổi chỗ mà trang không thấy `mousemove`:
  - `mouseout` có `relatedTarget` là `null` (ra ngoài cửa sổ) hoặc là `<iframe>` / `<embed>` / `<object>` (PDF nhúng, plugin). Trang cha không nhận `mousemove` khi con trỏ nằm trên iframe (ô thẻ Stripe, widget chat) hay PDF nhúng, nên move đầu tiên khi ra khỏi iframe có thể cách `last` rất xa dù người dùng di chuột liên tục; nút "Thanh toán" ngay dưới ô thẻ thì chỉ có 1 move.
  - `blur` của `window`: popup native của `<select>`, date picker, gợi ý autofill, menu chuột phải, Alt+Tab sang ứng dụng khác. Con trỏ di trên các popup này không sinh `mousemove` cho trang.
  - Tab hiện lại (`visibilitychange` sang `visible`, ví dụ Ctrl+Tab) và trang khôi phục từ bfcache (`pageshow` có `persisted`).
  - `dragend` (kéo-thả HTML5): trình duyệt không bắn `mousemove` trong lúc kéo, nên chỗ thả có thể cách `last` rất xa. Đã đưa vào code trước spike T21.7 vì chỉ làm lọt thêm một lần bấm (không thêm gắn nhầm); spike cho thấy có `mousemove` lúc kéo thì bỏ.

  Khi `back` bật: move đầu tiên không phải cú nhảy; lần bấm đầu tiên mà chưa có move nào kể từ lúc `back` bật thì `ck` += 1 nhưng **không** tính `tp` và không đổi `run`. `back` tắt sau move đầu tiên hoặc lần bấm đầu tiên. Chỉ miễn **một** lần: agent chạy trong cửa sổ không có focus không bao giờ gửi move, miễn tới khi có move thì lọt hết. (**Kiểm tra `relatedTarget` và `blur` khi mở `<select>` / date picker trên Chrome / Firefox / Safari khi code.**)
- `run`: số lần bấm dịch chuyển **liên tiếp**. Lưu cùng `last` trong `sessionStorage`, nên chuỗi nối qua các trang của tab.

`last`, `moves`, `run` là trạng thái con trỏ, **không** reset khi đổi route trong SPA (con trỏ không đổi chỗ khi đổi route). Khi đổi route chỉ reset các bộ đếm gửi đi (`ck`, `tp`, `tr`) như `interactions`.

Với mỗi `pointerdown` hợp lệ:

- `ck` += 1.
- `tp` += 1 nếu **một trong ba**:
  1. `last` là `null`: trang chưa có move nào và tab chưa có lần bấm nào trước đó. Đây là agent bắn `mousePressed` qua CDP mà không gửi move.
  2. Vị trí bấm lệch `last` > 24 px. Đây cũng là agent bấm mà không gửi move, ở trang đã có move hoặc đã có lần bấm trước. Không đặt ngưỡng sát (vài px): người click khi chuột còn đang chạy thì `pointerdown` có thể lệch `mousemove` cuối vài px (trình duyệt gom `mousemove` theo khung hình, toạ độ lẻ trên màn hình high-DPI, trackpad tap-to-click rung tay). Agent nhảy hàng trăm px nên ngưỡng 24 px không làm lọt agent. (**Kiểm tra khoảng lệch thật trên Chrome / Firefox / Safari khi code**, lệch lớn hơn thì nâng ngưỡng.)
  3. `moves === 1` **và** `jump`. Đây là `page.click()` của Playwright / Puppeteer: một `mouse.move()` thẳng tới đích rồi bấm.
- Trừ lần bấm được miễn khi `back` bật (ở trên): lần bấm có tính `tp`: `run` += 1; `run` vừa chạm 3 thì `tr` += 1. Lần bấm không tính `tp`: `run = 0`.
- Đặt `moves = 0`. Ghi toạ độ bấm vào `last`, rồi ghi `last` và `run` vào `sessionStorage` (chỉ trong tab, **không** gửi đi).

`moves === 0` và vị trí bấm trùng `last` (±24 px, cùng ngưỡng với điều 2) thì **không** tính: con trỏ đứng yên, bấm lại cùng chỗ.

**Gửi:** chỉ ba số `ck`, `tp`, `tr`, không gửi toạ độ. Gửi trong beacon `leave` như `interactions`, và **cả trong beacon `form`** ([form.js](../../packages/bot-client/src/form.js)): beacon `form` gửi phần đếm tới lúc submit rồi đặt `ck` / `tp` / `tr` về 0, nên beacon `leave` sau đó chỉ gửi phần còn lại, không cộng đôi. Lý do: `leave` chỉ đi khi `pagehide` / tab bị ẩn / đổi route. Agent làm trọn một tác vụ trên một trang (form login, checkout một trang) gọi API trước khi có `leave`, nên `middleware()` sẽ không thấy tín hiệu đúng lúc cần. Khoảng 400 byte gzip (kể cả trạng thái `back`); cộng 60 byte của [02 §1](02-consistency-signals.md) là sát mục tiêu 0,5 KB ở [00 §4](00-scope.md#4-yêu-cầu-phi-chức-năng). Đo khi code; vượt thì dùng mức cho phép 0,7 KB ở 00 §4, không cắt bớt các trường hợp `back` để vừa ngân sách (mỗi trường hợp là một nhóm người thật bị gắn nhầm).

**Beacon `form` chỉ có với form đã gọi `bot.protectForms()`.** Listener `submit` chỉ được gắn trong `formTraps()` và chỉ gửi beacon cho form đã cài bẫy ([form.js](../../packages/bot-client/src/form.js)). Form không bảo vệ thì tín hiệu chỉ tới cùng beacon `leave`. MVP2.1 không thêm listener `submit` riêng (thêm byte, và gửi đôi với beacon `form` khi site có gọi `protectForms()`):

- README (`bot-client`): muốn `middleware()` thấy click dịch chuyển ngay lúc gửi form login / checkout thì gọi `protectForms()` cho form đó, kể cả khi không cần bẫy.
- `express-demo`: `login.html` gọi `self.__bd?.protectForms('#login')` (`formType` = `login` lấy từ `id`, nên chỉ xét `form.honeypot` như [MVP2 04 §4](../mvp2/04-form-honeypot.md#4-tín-hiệu)). Không có dòng này thì test case "agent điền form login" dưới đây và ca form login trong ma trận bot không chạy được.

**Giới hạn của beacon `form`:** nó chỉ đi khi có sự kiện `submit`. SPA gọi `fetch` trong `onClick` của nút (không có `<form>`) thì không có beacon `form`, nên tín hiệu chỉ tới cùng beacon `leave`. Khi có `submit`, beacon và request API chạy đua, mà beacon còn qua hàng đợi xử lý bất đồng bộ ở server. Vì vậy `middleware()` chắc chắn thấy tín hiệu từ request API **kế tiếp**, không chắc thấy ở request ngay sau submit. `form.untrusted-fill` của MVP2 cũng có giới hạn này.

**Giới hạn khi tab bị ẩn** (hành vi sẵn có của [index.js](../../packages/bot-client/src/index.js), MVP2.1 không đổi):

- Trang tải khi tab đang ẩn thì không có page view, không beacon nào (chống đếm prerender / tab nền). Agent chạy ở tab nền (người dùng giao việc rồi chuyển sang tab khác) vì vậy không có session, và thành `unknown` ở `middleware()` như mọi request không có session.
- Beacon `leave` chỉ gửi một lần cho mỗi page view, lúc tab bị ẩn lần đầu. Click sau khi tab hiện lại chỉ tới server qua beacon `form`.
- Không sửa bằng cách cho `leave` gửi lại: mỗi `leave` cộng `longViews`, nên người đọc bài rồi chuyển tab qua lại 3 lần sẽ đủ `behavior.no-interaction` (trực tiếp, 40). Agent ở tab nền vẫn là `unknown` → challenge, như MVP2. Ma trận bot ghi lại kết quả ca này, không đặt kỳ vọng.

**Vì sao như vậy là an toàn với người thật:**

| Người thật | Vì sao không tính |
|---|---|
| Bấm nút "+" số lượng 5 lần liền không rời chuột | `moves = 0`, vị trí bấm trùng `last` |
| Bấm "Trang sau" qua 5 trang (tải lại cả trang), con trỏ đứng yên trên nút | Trang mới lấy `last` = chỗ bấm của trang trước từ `sessionStorage`; bấm trùng chỗ đó |
| Như trên nhưng nhích chuột một chút trước khi bấm | Move đầu của trang cách `last` < 300 px nên không phải cú nhảy |
| Đưa chuột tới nút, đọc 3 giây rồi mới bấm | Không giới hạn thời gian: chỉ đếm move kể từ lần bấm trước, mà đường tới nút có hàng chục move |
| Di chuột 60 px từ ô email xuống ô mật khẩu rồi bấm | Nhiều move (`moves > 1`) |
| Chọn trong `<select>` / date picker / gợi ý autofill rồi bấm ngay ô kế tiếp không động chuột | `blur` bật `back`: lần bấm đầu không tính |
| Di chuột rồi bấm nút Back của chuột / Alt+←, trang trước tải lại, bấm ngay chỗ con trỏ | `last` đã ghi lúc `pagehide` = chỗ con trỏ thật |
| Alt+Tab / Ctrl+Tab quay lại, bấm ngay chỗ con trỏ | `blur` / `visibilitychange` bật `back` |
| Bàn phím: Enter / Space trên nút | Không có `pointerdown` |
| Trình đọc màn hình kích hoạt bằng accessibility API (NVDA / VoiceOver) | Không có `pointerdown` |
| Điện thoại, máy tính bảng cảm ứng, bút | `pointerType` khác `mouse` |
| Bấm chuột phải / chuột giữa | `button` khác 0 |

**Rủi ro còn lại (phải có trong ma trận người thật):** macOS Voice Control / Windows Voice Access / Dragon NaturallySpeaking ("click Gửi", mouse grid); JAWS / NVDA mô phỏng click chuột khi phần tử không có hành động mặc định (đưa con trỏ hệ điều hành tới phần tử, có sinh `pointerdown`); Remote Desktop / VDI / VNC (con trỏ cập nhật thưa); thiết bị trỏ tuyệt đối mà trình duyệt báo `pointerType: 'mouse'` (bút Wacom ở chế độ chuột hoặc tắt Windows Ink, bảng tương tác trong lớp học, màn cảm ứng trên Linux với Firefox không dùng XInput2): nhấc bút lên đặt xuống chỗ khác là một cú nhảy; phần mềm chia chuột giữa nhiều máy (Synergy / Barrier); người dùng vừa mở trang ở tab mới (chưa có `last`) rồi bấm ngay chỗ con trỏ đang nằm mà không nhích chuột. Các nhóm này có thể dính, nên trọng số 50: một mình không thành `bot`, chỉ thành `suspicious` → challenge PoW không có UI. Người thuộc nhóm này mà dính thêm một họ trực tiếp khác (extension đổi UA, điện thoại phím bấm Android dính `client.touch-mismatch`) thì thành `bot`. Hai ca này nằm trong ma trận "ca ghép" ở [00 §6](00-scope.md#6-kiểm-thử--definition-of-done). Ca nào trong nhóm rủi ro ở trên dính tín hiệu này trên ma trận người thật thì trước khi bật trọng số chuyển nó sang nhóm môi trường, trọng số 40 (lý do ở 00 §6). Việc này là sửa `TABLE` trong [scoring.js](../../packages/bot-server/src/scoring.js) và phát hành bản mới: `weights` chỉ đổi trọng số, không đổi nhóm của id có sẵn.

### Luật (cấp session, `sessionSignals`)

| id | Điều kiện | Trọng số | Nhóm |
|---|---|---|---|
| `behavior.click-teleport` | Session cộng dồn (`ck ≥ 3` và `tp / ck ≥ 0,8`) **hoặc** `tr ≥ 1` | 50 | trực tiếp, họ riêng |

- `tr ≥ 1` (có một chuỗi ≥ 3 lần bấm dịch chuyển liên tiếp) để bắt agent chạy **trong tab người dùng đang dùng** (Claude for Chrome, Comet). Ở đó tỷ lệ cộng dồn bị click thật của người dùng pha loãng: người dùng click 10 lần, agent click 5 lần thì `tp / ck` chỉ còn 0,33. Người thật cần 3 lần bấm dịch chuyển liên tiếp mới dính, tức là rơi vào cùng các nhóm rủi ro ở trên, không thêm nhóm mới.
- `ck`, `tp`, `tr` từ beacon `leave` / `load-leave` / `form` cộng vào `session.counters` như `interactions` ([client-signals.js](../../packages/bot-server/src/signals/client.js) `leaveSignals`), xét ở mỗi beacon, ở `getVerdict()` và ở `middleware()` (qua `sessionSignals`).
- **Beacon `form` ở server phải đổi:** `processBeacon` ([index.js](../../packages/bot-server/src/index.js)) hiện chỉ gán `counters` khi `formSignals()` trả về tín hiệu (để đếm form bị spam). Phải cộng `ck` / `tp` / `tr` cả khi không có tín hiệu form: agent điền form sạch không có `form.*` nào, nên nếu giữ nguyên thì bộ đếm của beacon `form` bị bỏ mất. Store không phải đổi: `counters` đã cộng theo từng khoá bất kỳ (`memoryStore`, `mongo-store`).
- Ngưỡng 3 click: agent làm một tác vụ thường click nhiều lần (tìm, chọn, thêm giỏ, gửi). Người thật 1–2 click có lệch cũng không đủ.
- **Giới hạn:** agent bắt chước đường chuột (ví dụ `ghost-cursor`, hoặc chỉ cần `mouse.move()` với `steps > 1`), click hai chỗ cách nhau ≤ 50 px liên tiếp, hoặc click bằng JS (`el.click()`, không sinh `pointerdown`) thì lọt. Agent đi qua nhiều trang cũng lọt ở mỗi trang mà mục tiêu cách chỗ click ở trang trước < 300 px: move đầu của trang dùng ngưỡng 300 px nên không phải cú nhảy, và chỗ bấm trùng move đó; lần bấm này còn đặt `run = 0`. Hạ ngưỡng 300 px chỉ xét lại sau spike T21.7. Đó là phần của [MVP3 02](../mvp3/02-behavior-detail.md). Trên ma trận agent, tín hiệu này chỉ cần nâng tỷ lệ `suspicious`, không cần bắt hết.

## 2. Chữ ký sai: không gắn `bot` (đổi so với MVP2)

### Vấn đề

[web-bot-auth.js](../../packages/bot-server/src/signals/web-bot-auth.js) tính `@authority` từ header `Host`. Hiện tại chữ ký sai trả `'invalid'`, và [server-signals.js](../../packages/bot-server/src/signals/server.js) đổi nó thành `ua.fake-good-bot` (100, trực tiếp), tức là thẳng `bot`. Chữ ký có thể sai mà agent vẫn là thật:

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
| `keyid` không có trong thư mục khoá đã cache (agent vừa xoay khoá), hoặc `alg` khác `ed25519` | Như không ký (`null`) | Giữ nguyên: **không** `agent.signature-invalid`, **không** gọi `onError` |
| Site không khai `origins` | Xét chữ ký theo `Host` | **Không xét chữ ký** (như không ký; lý do ở mục `@authority` dưới đây) |

- Chỉ khi **có đủ** ba header mà chữ ký sai / hết hạn thì gọi `onError`, tối đa 1 lần / giờ / site, với thông điệp: "Chữ ký Web Bot Auth sai: kiểm tra proxy có giữ các header `Signature*` không, và host của site đã khai trong `origins` chưa". Thiếu `Signature` / `Signature-Input` thì **không** gọi `onError`: ai cũng gửi được một header `Signature-Agent: "https://chatgpt.com"` trần, báo lỗi cho ca này chỉ làm chủ site đi kiểm proxy vô ích. Khoá lạ cũng không gọi: bản cache thư mục khoá chậm hơn agent một nhịp mỗi lần agent xoay khoá, báo lỗi lúc đó là báo động giả.

### `@authority`: lấy từ cấu hình site, không từ header

**Không** dùng `req.hostname` / `X-Forwarded-Host`:

- **Mở lỗ phát lại chữ ký sang site khác.** Express 5 lấy giá trị **đầu tiên** của `X-Forwarded-Host` khi `trust proxy` tin địa chỉ gửi tới, và nginx mặc định chuyển nguyên header này từ client sang app. Kẻ điều hành site A nhận request đã ký của ChatGPT agent, phát lại tới site B kèm `X-Forwarded-Host: A` trong thời hạn của chữ ký → B tính `@authority = A`, chữ ký hợp lệ → `good-bot`, qua mọi luật. Gắn chữ ký vào `@authority` chính là để chặn việc này.
- **Không sửa được ca đã nêu.** `proxy_pass http://app:3000` không giữ `Host` thì nginx cũng không đặt `X-Forwarded-Host`, nên `req.hostname` vẫn là `app`. Ngoài ra `req.hostname` bỏ port.

**Đổi:** hàm lõi nhận thêm `authorities` (mảng host tin được) thay cho header `Host`:

- Site có khai `origins` → `authorities` = host (kèm port nếu có) của từng mục trong `site.origins` (lấy từ `resolveSite`, là cấu hình của chính site, client không sửa được). **Không thử header `Host`**: app Express một site thường không kiểm `Host`, nên kẻ phát lại chỉ cần gửi thẳng tới origin của B kèm `Host: A` là khớp, y như lỗ `X-Forwarded-Host` ở trên.
- Site không khai `origins` → **không xét Web Bot Auth** (như không ký: không `verifiedBot`, không `agent.signature-invalid`), ở cả `middleware()` / `checkRequest()` lẫn beacon. Gọi `onError` **một lần** cho mỗi site (lần đầu gặp request có đủ ba header chữ ký): "Site chưa khai `origins` nên Web Bot Auth bị tắt: khai mọi host của site trong `origins` để nhận diện agent có chữ ký". **Đổi so với MVP2** (MVP2 tính `@authority` từ `Host`). Lý do: dùng `Host` thì kẻ điều hành site A gửi thẳng request đã ký của ChatGPT agent tới origin của site B kèm `Host: A` là khớp → `good-bot`, qua **mọi** luật; với endpoint dùng chung còn ghi được `verifiedBot` vào session của chính kẻ đó, rồi `middleware()` lấy lại qua `s?.verifiedBot`. Cái mất khi tắt nhỏ: theo đúng lập luận ở trên, agent thật mất `good-bot` thì chỉ bị xét như trình duyệt thường, không bị chặn. Nhận diện bot tốt theo IP / DNS (Googlebot…) không đổi.
- `@authority` và `@target-uri` ([web-bot-auth.js](../../packages/bot-server/src/signals/web-bot-auth.js) hiện dựng cả hai từ `Host`) dùng cùng host đang thử. Khớp một cái là đủ. Không cái nào khớp → `'invalid'`. `@target-uri` lấy **scheme của chính mục trong `origins`** (hiện code ghép cứng `https://`).
- **Beacon** (ingest) cũng tra `site.origins` qua `resolveSite` (đã có cache `sites`). `serverSignals` đã nhận tham số `origins`, nhưng `processBeacon` ([index.js](../../packages/bot-server/src/index.js)) không truyền, và `site` lấy được ở `collect()` cũng không được đưa vào hàng đợi. Phải đưa `site.origins` vào mục hàng đợi rồi truyền cho `signalsOf` trong `processBeacon`. Beacon có chữ ký không khớp host nào trong `origins` mà `Host` của beacon cũng **không** nằm trong `origins` thì xử lý **như không ký**: không `verifiedBot`, không `agent.signature-invalid`, không gọi `onError`. Trường hợp này là `<endpoint>` khác domain với site ([packages.md](../packages.md), CORS): agent ký cho host của endpoint chứ không phải host của site.
  - Không tin `Host` của endpoint: endpoint dùng chung cho nhiều site thì body beacon (`siteId`, `sessionId`) không nằm trong chữ ký. Kẻ điều hành site A (cùng endpoint) có thể phát lại beacon đã ký của ChatGPT agent kèm `siteId` B và `sessionId` của mình. Session đó thành `good-bot`, rồi `middleware()` lấy `verifiedBot` từ session (`r.verifiedBot ?? s?.verifiedBot`).
  - Hệ quả: với endpoint khác domain, session của agent không có `verifiedBot` từ beacon, nên báo cáo theo session có thể thấy `suspicious` (qua `behavior.click-teleport`). `req.bot` ở `middleware()` vẫn là `good-bot` nhờ chữ ký trên chính request tới site. Ghi trong README.

Hệ quả:

- Proxy đổi `Host` → vẫn khớp host trong `origins` → agent thật hợp lệ.
- Phát lại từ site A, dù qua `Host` hay `X-Forwarded-Host` → A không nằm trong `origins` của B → `'invalid'`.
- Mỗi lần thử là một lần `verify` Ed25519 (~0,1 ms). `origins` thường 1–3 mục nên không ảnh hưởng p95. Bỏ trùng trước khi thử.
- README: muốn nhận diện agent có chữ ký thì **bắt buộc** khai `origins`, và khai **đủ mọi host** agent có thể vào (cả `www` và apex), vì `Host` không còn được thử. Thiếu host thì agent thật thành `agent.signature-invalid` (không bị chặn, chỉ mất `good-bot`) và `onError` báo như trên.
- **Không đổi** luật UA: UA `GPTBot` / `Googlebot` từ IP ngoài dải công bố vẫn là `ua.fake-good-bot`. Đó là giả UA, không phải chữ ký hỏng.

## 3. Agent có chữ ký: danh tính ≠ ý định

### Danh sách agent

`data/signature-agents.json` hiện chỉ có `https://chatgpt.com`. Cloudflare đã công bố nhóm agent có chữ ký đầu tiên: ChatGPT agent, Goose (Block), Browserbase, Anchor Browser. Khi code, với mỗi agent:

- Chỉ thêm agent có **thư mục khoá công khai** (`/.well-known/http-message-signatures-directory`) và tài liệu chính thức. **Kiểm tra URL khi code**, không đoán.
- Thêm trường `kind: "agent"` (agent hành động thay một người) hoặc `"crawler"` (bot của một bên vận hành, ví dụ bot tìm kiếm sau này có ký). Mặc định `"agent"` cho các mục hiện có.
- Browserbase / Anchor là **hạ tầng trình duyệt cho thuê**: chữ ký chỉ nói "chạy trên Browserbase", không nói ai thuê. Ghi rõ trong README để site không coi chúng ngang ChatGPT agent.

**Kết quả kiểm khi code (27/11/2026):** chỉ giữ ChatGPT agent trong danh sách.

| Agent | Thư mục khoá (đã fetch) | `Signature-Agent` trong tài liệu chính thức | Quyết định |
|---|---|---|---|
| ChatGPT agent | `https://chatgpt.com/.well-known/http-message-signatures-directory`, Ed25519 | `"https://chatgpt.com"` (OpenAI Help 11845367) | Có sẵn, `kind: "agent"` |
| Browserbase | `https://www.browserbase.com/.well-known/http-message-signatures-directory`, 2 khoá Ed25519 | Không ghi (docs.browserbase.com/platform/identity; Web Bot Auth đang beta, phải xin quyền) | Chưa thêm: không đoán giá trị header |
| Anchor Browser | `https://api.anchorbrowser.io/.well-known/http-message-signatures-directory`, 1 khoá Ed25519 (apex / `www` trả 404) | Không ghi (docs.anchorbrowser.io/advanced/cloudflare-web-bot-auth; tắt mặc định, bật theo session) | Chưa thêm: như trên |
| Goose (Block) | Không tìm thấy | Không có tài liệu | Chưa thêm |

Thêm Browserbase / Anchor khi tài liệu của họ ghi giá trị `Signature-Agent` (hoặc bắt được header thật từ một session đã bật ký), với `kind` mới cho hạ tầng (không phải `"agent"`: `req.bot.agent` chỉ dành cho agent hành động thay một người). Site muốn dùng ngay thì khai qua `lists.signatureAgents`, đọc lưu ý trong README.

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
| Click khi chuột còn đang chạy, `pointerdown` lệch `mousemove` cuối 10 px | Không tính `tp` (≤ 24 px) |
| Có move trước đó, bấm ở chỗ cách `last` 25 px mà không có move mới | `tp` += 1 |
| Bấm "Trang sau" qua 5 trang (tải lại cả trang), không động chuột | `ck = 5`, `tp ≤ 1` (chỉ lần bấm đầu tiên của tab nếu trang đầu cũng chưa có move) |
| Như trên, nhích chuột < 300 px trước mỗi lần bấm | `tp = 0` |
| Click vào `<label>` của checkbox | `ck` += 1 (không đếm đôi click chuyển sang input) |
| Điều hướng toàn bằng bàn phím, Enter trên 5 nút | `ck = 0` |
| Cảm ứng trên điện thoại, 5 lần chạm | `ck = 0` |
| Playwright `page.click()` 5 nút cách nhau > 300 px | `tp / ck ≥ 0,8` → `behavior.click-teleport` |
| Form login gọn: Playwright `page.click()` ô email → ô mật khẩu → nút gửi, mỗi chỗ cách nhau 60 px | `tp = 3`, `tr = 1` → `behavior.click-teleport` |
| Người thật di chuột 60 px giữa các ô của cùng form đó rồi bấm | `tp = 0` |
| Agent `page.click()` hai chỗ cách nhau 40 px | Lần thứ hai không tính `tp` (giới hạn đã biết) |
| Chọn trong `<select>` rồi bấm ngay ô kế tiếp, không động chuột | Không tính `tp` (`back` từ `blur`) |
| Di chuột tới chỗ khác rồi bấm nút Back của chuột, trang trước tải lại, bấm ngay chỗ con trỏ | Không tính `tp` (`last` ghi lúc `pagehide`) |
| Alt+Tab quay lại rồi bấm 3 lần không có move, chỗ bấm cách `last` > 24 px | Lần đầu không tính; lần 2, 3 tính `tp` (chỉ miễn một lần) |
| Agent trong cửa sổ không có focus từ đầu (không có `blur`), CDP `mousePressed` 5 nút | `tp` tăng mỗi lần bấm |
| CDP `Input.dispatchMouseEvent` `mousePressed` / `mouseReleased` không có move, 5 nút khác nhau | `tp` tăng mỗi lần bấm |
| Agent điền form login một trang rồi bấm gửi (3 lần bấm dịch chuyển), form có sự kiện `submit` | Beacon `form` mang `ck` / `tp` / `tr`. Sau khi beacon xử lý xong, request kế tiếp tới `/api/login` thấy `behavior.click-teleport` (request ngay sau submit có thể chưa thấy) |
| Beacon `form` rồi beacon `leave` cùng trang | Tổng `ck` / `tp` / `tr` trên session bằng số thật, không cộng đôi |
| Beacon `form` sạch (không `form.*`), mang `ck = 3`, `tp = 3`, `tr = 1` | `session.counters` có `ck` / `tp` / `tr`; `behavior.click-teleport` |
| Form không gọi `protectForms()`, agent 3 click dịch chuyển rồi submit | Không có beacon `form`; tín hiệu chỉ tới cùng beacon `leave` (giới hạn đã biết) |
| `express-demo` `login.html`: agent `page.click()` ô email → ô mật khẩu → nút gửi (cách nhau 60 px) | Beacon `form` (`formType = login`) mang `ck` / `tp` / `tr` |
| Người thật đưa chuột ra khỏi PDF nhúng (`<embed>`) rồi bấm nút ngay dưới (1 move) | Không tính `tp` (`back` từ `mouseout`) |
| Session chỉ có 2 click đều dịch chuyển | Chưa đủ `ck ≥ 3`, không gắn |
| Người thật click 10 nút, rồi agent tiếp quản tab và click 4 nút dịch chuyển | `tp / ck` = 0,29 nhưng `tr = 1` → `behavior.click-teleport` |
| Agent click 3 nút dịch chuyển qua 3 trang (tải lại cả trang), mỗi nút cách chỗ click ở trang trước > 300 px | `run` nối qua `sessionStorage` → `tr = 1` |
| Như trên nhưng nút ở trang 2 cách chỗ click ở trang 1 < 300 px | Lần bấm ở trang 2 không tính `tp`, `run = 0` → `tr = 0` (giới hạn đã biết) |
| Bấm xen kẽ: dịch chuyển, không, dịch chuyển, không… (6 lần) | `tr = 0`, `tp / ck` = 0,5 → không gắn |
| Người thật nhập thẻ trong iframe Stripe rồi đưa chuột xuống nút "Thanh toán" ngay dưới (1 move sau khi ra khỏi iframe) | Move đó không phải cú nhảy → `tp = 0` |
| SPA: bấm link đổi route, con trỏ đứng yên, bấm tiếp cùng chỗ | `last` giữ nguyên qua đổi route → không tính `tp` |
| Bút Wacom chế độ chuột, click 5 nút | Ghi lại kết quả; tối đa `suspicious` |
| macOS Voice Control "click" 5 nút | Ghi lại kết quả; tối đa `suspicious` |
| Remote Desktop, click 10 nút | Ghi lại kết quả; tối đa `suspicious` |
| ChatGPT agent, chữ ký hợp lệ | `good-bot`, `verifiedBot: 'chatgpt-agent'`, `agent: true` |
| ChatGPT agent sau proxy đổi `Host` thành `app:3000`, site khai `origins: ['https://shop.example']` | Khớp `shop.example` → `good-bot` |
| Chữ ký hợp lệ cho `a.example`, phát lại tới site B (`origins` không có `a.example`) kèm `X-Forwarded-Host: a.example`, `trust proxy` bật | `agent.signature-invalid`, **không** `good-bot` |
| Chữ ký hợp lệ cho `a.example`, gửi thẳng tới origin của site B (`origins: ['https://shop.example']`) kèm `Host: a.example` | `agent.signature-invalid`, **không** `good-bot` |
| Site khai `origins: ['https://shop.example']`, agent thật vào `www.shop.example` | `agent.signature-invalid`, xét tiếp; `onError` nhắc khai host |
| Site không khai `origins`, chữ ký hợp lệ khớp `Host` | Như không ký: không `good-bot`, không `agent.signature-invalid`; `onError` nhắc khai `origins` (1 lần / site) |
| Site không khai `origins`, chữ ký cho `a.example` phát lại tới site B kèm `Host: a.example` | Như không ký, **không** `good-bot` |
| Site không khai `origins`, beacon đã ký tới endpoint | Như không ký: session không có `verifiedBot` |
| Đủ ba header, `keyid` không có trong thư mục khoá đã cache | Như không ký; không `agent.signature-invalid`; không `onError` |
| Beacon tới endpoint khác domain `bd.collector.example`, chữ ký hợp lệ cho host đó, site khai `origins: ['https://shop.example']` | Như không ký: không `verifiedBot`, không `agent.signature-invalid`, không `onError` |
| Như trên, rồi agent gọi `/api/x` trên `shop.example` với chữ ký hợp lệ | `req.bot.type = good-bot` |
| Beacon đã ký cho site A, phát lại tới endpoint dùng chung kèm `siteId` B và `sessionId` của kẻ tấn công | Session không có `verifiedBot`; `middleware()` dùng session đó không ra `good-bot` |
| Beacon tới endpoint cùng domain (`Host: shop.example`), chữ ký sai | `agent.signature-invalid`, xét tiếp |
| Agent chạy ở tab nền suốt tác vụ, gọi `/api/x` | Không có session → `unknown` (giới hạn đã biết, §1) |
| Site khai `origins: ['https://shop.example:8443']`, agent ký `shop.example:8443` | Khớp (giữ port) → `good-bot` |
| Site khai `origins: ['http://intranet.example']`, agent ký `@target-uri` `http://intranet.example/x` | Khớp (scheme lấy từ `origins`) → `good-bot` |
| Beacon cùng domain (`Host: shop.example`), chữ ký hợp lệ, site khai `origins: ['https://shop.example']` | `processBeacon` nhận `origins` → `verifiedBot` |
| Chữ ký `chatgpt.com` sai, UA Chrome, header đủ | `agent.signature-invalid`, xét tiếp → `human` / `unknown` theo các tín hiệu khác; **không** `ua.fake-good-bot` |
| Chữ ký sai, `python-requests` | `agent.signature-invalid` + `ua.http-library` → `bot` |
| `Signature-Agent: "https://chatgpt.com"` nhưng thiếu `Signature` | `agent.signature-invalid`; **không** gọi `onError` |
| Đủ ba header, chữ ký sai, 100 request trong 1 giờ | `onError` đúng 1 lần |
| UA `GPTBot` từ IP ngoài dải OpenAI, không chữ ký | `ua.fake-good-bot` (như MVP2) |
| Agent đã xác thực thử 10 tài khoản ở `/api/login` | `type = good-bot`, `agent = true`, `reasons` có `auth.multi-key-session` |
