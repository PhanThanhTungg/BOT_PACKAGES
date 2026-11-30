# MVP2.1 — Bắt thêm bot, bớt chặn nhầm

> Bản bổ sung sau MVP2, **không** phải giai đoạn "2.1 Phát hiện" trong [MVP2 §7](../mvp2/00-scope.md#7-kế-hoạch-triển-khai). Chỉ sửa hai package hiện có, hai package không thêm phụ thuộc. Script mẫu trong `express-demo` được thêm thư viện tự động hoá (Puppeteer, Playwright, patchright) cho ma trận bot ([02 §3](02-consistency-signals.md#3-theo-dõi-clientcdp)). Mọi quyết định của MVP1–2 giữ nguyên trừ khi file này ghi rõ là đổi. Nền tảng: [../overview.md](../overview.md), [../mvp2/00-scope.md](../mvp2/00-scope.md), bảng điểm [MVP1 06](../mvp1/06-scoring.md) + [MVP2 08](../mvp2/08-scoring.md).

> **Trạng thái (28/11/2026): hoãn phần đo / phát hành để làm [MVP3](../mvp3/00-scope.md) trước.** Code T21.1–T21.8 đã merge vào nhánh chính, chưa phát hành npm; ba tín hiệu mới vẫn trọng số 0. **Vẫn làm:** T21.10 (MVP3 cần `express-demo` public). **Hoãn:** T21.0, T21.11, T21.9, chờ các mục "Chưa chốt" ở §5. Hệ quả khi làm lại: code MVP2.1 lên npm trước, trong bản shadow `1.0.x` của MVP3; bản minor của T21.9 không còn chắc là `1.1.0` (§3); T21.0 gắn tag `mvp2-final` lùi về commit `3ae997a` (commit cuối trước code MVP2.1) và mốc vẫn đo trên tag đó; T21.9 chấm thử chung với tín hiệu MVP3 đã bật (§5).

## 1. Vì sao có MVP2.1

Kết quả nghiên cứu (11/2026, nguồn ở §8) cho thấy ba điều về hệ thống hiện tại:

1. **Dấu vết trình duyệt riêng lẻ đang yếu dần.** V8 (05/2025) đã chặn cách bắt CDP qua getter `stack` của `Error`. Cách lớp con mà [signals.js](../../packages/bot-client/src/signals.js) đang dùng vẫn còn bắt được Puppeteer / Playwright mặc định (spike 13/11/2026), nhưng patchright, rebrowser-patches và nodriver đều đã né từ trước. Cái còn hiệu quả là **mâu thuẫn**: giá trị trong cùng một request không khớp nhau (UA nói iPhone mà không có cảm ứng), hoặc cùng một thiết bị mà giá trị đổi giữa các request. Một nghiên cứu trên 507.080 request bot mua từ 20 dịch vụ "traffic thật" cho thấy thêm luật mâu thuẫn vào hai bộ phát hiện (DataDome, BotD) làm tỷ lệ bot lọt giảm khoảng một nửa (~53% → ~29% và ~45% → ~23%). MVP2.1 chỉ làm **một phần** nhóm luật đó (cảm ứng ↔ UA, phần cứng đổi trong cùng tab; chưa có luật màn hình, chưa so xuyên session, [02](02-consistency-signals.md)), nên không lấy con số này làm mục tiêu: mức thật đo ở T21.0 / T21.9.
2. **AI agent là nhóm lớn mà gần như không ai bắt.** Trong một nghiên cứu, Cloudflare chỉ chặn hẳn 1/7 agent (Atlas, ChatGPT Agent, Claude for Chrome, Comet, Manus, Browser Use, Skyvern). Cả 7 agent đều **không di chuyển chuột**: con trỏ nhảy thẳng tới chỗ click. Đây là tín hiệu rẻ nhất để bắt agent không tự khai.
3. **Chặn nhầm chủ yếu đến từ IP dùng chung và từ đo sai nhóm.** IP CGNAT bị rate-limit nhiều gấp ~3 lần IP thường dù không có nhiều bot hơn (trung vị 4,8% so với 4,7%). Khoảng 4/5 request từ IP proxy dân cư là request sạch. Một luật có tỷ lệ gắn nhầm thấp trên toàn site vẫn có thể gắn nhầm nặng một nhóm trình duyệt / thiết bị nhỏ. Trong các IP dùng chung, MVP2.1 chỉ nhận diện chính xác được iCloud Private Relay. CGNAT nhà mạng / NAT văn phòng chưa có cách nhận diện rẻ: `rate.sessions-per-ip` (40) một mình vẫn đưa họ lên `suspicious`. MVP2.1 nới PoW cho họ ([01 §2](01-reduce-false-positives.md)) và đo theo ASN ([01 §3](01-reduce-false-positives.md)) để quyết định ở bản sau.

MVP2.1 coi là thành công khi:

- Trên `express-demo`, mọi **ca có script** trong ma trận bot bổ sung (§6) đạt ít nhất `suspicious` **và** có trong `reasons` id tín hiệu mới ghi cho ca đó. Chỉ đạt `suspicious` nhờ tín hiệu cũ thì không tính là đạt: ca đó không chứng minh được tín hiệu mới chạy. **Ca agent chạy tay** (Browser Use, Skyvern, Claude for Chrome, Comet) chỉ ghi lại và so với mốc, không chặn DoD: kết quả của chúng phụ thuộc cách agent click (bằng `pointerdown` hay bằng JS), là điều MVP2.1 không kiểm soát được. Kết quả của cùng các ca trên code cuối MVP2 được ghi ở T21.0 để so, tỷ lệ `bot` và `suspicious` tách riêng. Nhóm ca: trình duyệt anti-detect đổi fingerprint **giữa các lần tải trang** (anti-detect thương mại giữ fingerprint cố định trong một profile thì `client.state-changed` không bắt được, [02 §2](02-consistency-signals.md)), UA giả mobile, agent điều khiển trình duyệt. Với agent chạy trình duyệt thật, `suspicious` chỉ dẫn tới PoW mà agent tự giải được: giá trị nằm ở `reasons` để site tự quyết ([03 §3](03-ai-agents.md)), không phải ở việc chặn.
- Ma trận người thật (§6) **không** có ca nào vượt mức kỳ vọng ghi trong ma trận. Ca không ghi chú phải giữ `human` như cuối MVP2. Ca ghi "tối đa `suspicious`" (điều khiển bằng giọng nói, VDI / Remote Desktop, bút ở chế độ chuột, điện thoại phím bấm Android, Mullvad, DevTools giả lập) được phép lên `suspicious` → challenge, không bao giờ `bot`. Bảo đảm này chỉ đúng khi người dùng dính **một** tín hiệu mới. Người thuộc hai nhóm rủi ro cùng lúc xem ca ghép ở §6.
- Số liệu tuần cho thấy được tỷ lệ gắn nhầm **theo từng nhóm** (trình duyệt, hệ điều hành, in-app, hosting / không, Private Relay, ASN), đo trên nhóm đối chứng ([01 §3](01-reduce-false-positives.md)), không chỉ trên toàn site.

## 2. Phạm vi

| Hạng mục | Package | File |
|---|---|---|
| Nhận diện iCloud Private Relay; bộ đếm theo IP không phạt IP dùng chung | server | [01 §1–2](01-reduce-false-positives.md) |
| Đo tỷ lệ gắn nhầm theo nhóm; danh sách trình duyệt riêng tư trong ma trận người thật | server (`toFeatures`) + script mẫu | [01 §3–4](01-reduce-false-positives.md) |
| Luật mâu thuẫn trong một request: cảm ứng ↔ UA; thu thêm màn hình làm dữ liệu | client + server | [02 §1](02-consistency-signals.md) |
| Luật mâu thuẫn theo thời gian: phần cứng đổi trong cùng session | server | [02 §2](02-consistency-signals.md) |
| Theo dõi độ sống của `client.cdp` | script số liệu | [02 §3](02-consistency-signals.md) |
| Click "dịch chuyển tức thời" (agent không tự khai) | client + server | [03 §1](03-ai-agents.md) |
| Agent có chữ ký: chữ ký sai không còn gắn `bot`, `req.bot.agent`, danh tính ≠ ý định | server + README | [03 §2–3](03-ai-agents.md) |

**Ngoài phạm vi** (đã xét, lý do ở §7): đo RTT để bắt proxy, Private Access Tokens, tăng độ khó PoW mặc định (bài gốc), thử thách `<meta refresh>` cho người tắt JS, chặn theo IP proxy dân cư. Mọi thứ đã nằm trong MVP3 (fingerprint xuyên site, hành vi chi tiết, ML, WebRTC) không bàn ở đây. Riêng [03 §1](03-ai-agents.md) chỉ là bộ đếm rất thô, không thay [MVP3 02](../mvp3/02-behavior-detail.md).

## 3. Tín hiệu mới

| id | Trọng số | Nhóm | Họ | File |
|---|---|---|---|---|
| `ip.private-relay` | 0 | môi trường | — | [01 §1](01-reduce-false-positives.md) |
| `client.touch-mismatch` | 50 | trực tiếp | `ua` | [02 §1](02-consistency-signals.md) |
| `client.state-changed` | 50 | trực tiếp | `tamper` | [02 §2](02-consistency-signals.md) |
| `behavior.click-teleport` | 50 | trực tiếp | riêng | [03 §1](03-ai-agents.md) |
| `agent.signature-invalid` | 0 | môi trường | — | [03 §2](03-ai-agents.md) — thay `ua.fake-good-bot` khi chữ ký Web Bot Auth sai |

Không đổi trọng số hay ngưỡng nào của MVP1–2. **Hành vi đổi so với MVP2:** `header.no-sec-fetch` + `header.no-client-hints` gộp thành họ `hdr` (thiếu cả hai chỉ còn `suspicious`), request không `Origin` / `Referer` trên trang HTTP xét theo `Host` ([MVP1 06](../mvp1/06-scoring.md#họ-tín-hiệu), [MVP1 04 §2](../mvp1/04-server-signals.md)); `isbot` chỉ gắn `declared-bot` cho UA in-app browser khi UA tự nhận bot / spider / crawler ([MVP1 04 §1](../mvp1/04-server-signals.md)); bộ đếm theo IP và ràng buộc ASN với IP relay ([01 §1](01-reduce-false-positives.md)); bậc độ khó và hạn mức PoW theo IP ([01 §2](01-reduce-false-positives.md)); chữ ký Web Bot Auth sai không còn sinh `ua.fake-good-bot` mà sinh `agent.signature-invalid` rồi xét tiếp; site không khai `origins` thì không xét Web Bot Auth nữa (MVP2 xét theo `Host`, mở lỗ phát lại chữ ký thành `good-bot`) ([03 §2](03-ai-agents.md)). Lý do của thay đổi chữ ký: proxy đổi `Host` làm agent thật bị gắn `bot`, và phạt nặng không thêm bảo vệ vì kẻ giả mạo chỉ cần bỏ chữ ký là né được. **Trọng số mặc định khi phát hành npm:** các bản phát hành từ T21.1–T21.8 để `TABLE` = 0 cho `client.touch-mismatch`, `client.state-changed`, `behavior.click-teleport` (site khác nâng cấp package không bị bật luật chưa qua cổng). Xong T21.9 mới phát hành bản minor đặt trọng số như bảng trên. **Số phiên bản:** server chỉ nhận beacon của client cùng major, minor không lớn hơn minor của server và không cũ hơn 2 bản (`okVersion` trong [index.js](../../packages/bot-server/src/index.js)). Vì vậy các bản T21.1–T21.8 chỉ tăng **patch** (`1.0.x`), bản của T21.9 là minor duy nhất của MVP2.1: minor kế tiếp lúc phát hành, dự kiến `1.2.0` vì MVP3 bật trọng số trước, ra `1.1.0` ([MVP3 00 §2](../mvp3/00-scope.md#2-điều-kiện-bắt-đầu)). Bản patch chứa T21.8 đổi hành vi (chữ ký sai không còn `bot`; site không khai `origins` mất `good-bot` của agent có chữ ký): ghi mục **"Thay đổi hành vi"** trong CHANGELOG và README `bot-server`, không chỉ dựa vào `onError`. Mỗi lần phát hành, `bot-server` lên npm **trước** `bot-client`: client có minor mới hơn server bị bỏ beacon. Site đo log-only không cần khai `weights`. Ngược lại, ma trận ở §6 và test case các ví dụ dưới đây chạy với `weights` đặt trọng số thật (nhóm `trực tiếp` đã nằm trong `TABLE`, `weights` chỉ cần đổi số). Mọi tín hiệu mới đi theo [MVP2 08 §3](../mvp2/08-scoring.md#3-bật-dần-tín-hiệu-mới): chạy với trọng số 0 **≥ 2 tuần** (dài hơn mức 1 tuần của MVP2 vì đụng nhóm hỗ trợ tiếp cận và trình duyệt riêng tư), tín hiệu nào > 1% **và** ≥ 5 session trên **nhóm đối chứng** **của bất kỳ nhóm nào có ≥ 200 session** ([01 §3](01-reduce-false-positives.md)) thì sửa luật trước khi bật. Không đo trên mọi session `human` như MVP2: lúc log-only, agent và trình duyệt anti-detect thật vẫn mang nhãn `human` và có sự kiện trusted (CDP sinh sự kiện trusted), nên tần suất trên đó lẫn cả bot bị bắt đúng. Nhóm hỗ trợ tiếp cận không tách được qua UA nên số liệu tuần không đo được họ: với nhóm này, ma trận người thật ở §6 là cổng duy nhất và **bắt buộc đạt** trước khi bật trọng số.

Mỗi id mới (kể cả trọng số 0) đi kèm ba việc, tính trong task của tín hiệu đó: thêm vào `TABLE` (và `FAMILY` nếu thuộc họ có sẵn: `client.touch-mismatch` → `ua`, `client.state-changed` → `tamper`) trong [scoring.js](../../packages/bot-server/src/scoring.js); thêm vào bảng điểm nguồn chính [MVP1 06](../mvp1/06-scoring.md) / [MVP2 08](../mvp2/08-scoring.md); thêm câu mô tả cho chủ site trong [reasons.js](../../examples/express-demo/reasons.js).

Không tín hiệu mới nào ≥ 70: một mình không bao giờ thành `bot`, cần thêm một họ trực tiếp khác. Hệ quả: người thuộc hai nhóm rủi ro cùng lúc (ví dụ extension đổi UA và làm việc qua Remote Desktop) có thể thành `bot`. Xem ca ghép ở §6.

### Ví dụ (thành test case)

| Client | Tín hiệu | Điểm | `type` |
|---|---|---|---|
| Người dùng iPhone bật Private Relay, 60 người chung một IP relay | `ip.private-relay` | 0 | `human`, không `rate.sessions-per-ip` |
| Chrome desktop + extension đổi UA sang iPhone | `client.platform-mismatch`, `client.touch-mismatch` | ≤ 60 (một họ `ua`) | `suspicious` |
| Trình duyệt anti-detect đổi `hardwareConcurrency` mỗi trang, UA iPhone trên máy desktop | `client.touch-mismatch`, `client.state-changed` | 100 | `bot` |
| Claude for Chrome / Comet chạy trong tab người dùng đang dùng (người dùng đã click 10 lần), agent click 5 nút | `behavior.click-teleport` (qua chuỗi ≥ 3 lần dịch chuyển liên tiếp, `tr ≥ 1`) | 50 | `suspicious` → challenge |
| Browser Use trên AWS | `behavior.click-teleport`, `ip.datacenter`, `client.headless-renderer` | 100 | `suspicious` (chỉ một họ trực tiếp) |
| Script patchright trên máy có GPU, mạng dân cư: `page.click()` 3 nút **ngoài form** cách nhau > 50 px, hơn 1 giây sau gán `el.value` các ô bằng `page.evaluate` rồi gửi bằng `form.requestSubmit()` cũng trong `page.evaluate` | `behavior.click-teleport`, `form.untrusted-fill` | 100 | `bot` (hai họ trực tiếp). Điều kiện để ca này đúng: ghi chú (*) dưới bảng |
| Như trên nhưng `page.click()` nút gửi | `behavior.click-teleport` | 50 | `suspicious` |
| Người dùng extension đổi UA sang iPhone, làm việc qua Remote Desktop (dính click dịch chuyển) | `client.platform-mismatch`, `client.touch-mismatch`, `behavior.click-teleport` | 100 | `bot` (hai họ trực tiếp). Rủi ro đã biết, có cách xử lý dự phòng ở §6 |
| ChatGPT agent có chữ ký hợp lệ | — | 0 | `good-bot`, `verifiedBot: 'chatgpt-agent'` |
| Chữ ký ChatGPT agent lấy từ site khác, phát lại kèm `Host` hoặc `X-Forwarded-Host` giả, site đã khai `origins` | `agent.signature-invalid` | 0 | Xét tiếp như request không ký, **không** `good-bot` ([03 §2](03-ai-agents.md)) |
| Người dùng bàn phím / trình đọc màn hình bấm Enter trên nút | — | 0 | `human` (không có `pointerdown` nên không tính) |
| Người thật bấm "Trang sau" qua 5 trang, con trỏ đứng yên trên nút | — | 0 | `human` (click trùng chỗ click của trang trước, [03 §1](03-ai-agents.md)) |

(*) Ca patchright ra `bot` chỉ khi đủ các điều kiện sau; thiếu một điều kiện thì mất `form.untrusted-fill`, chỉ còn `suspicious`:

- Dùng patchright vì Puppeteer / Playwright mặc định đã dính `client.webdriver` (100) từ MVP1.
- **Gửi bằng script** (`form.requestSubmit()` trong `page.evaluate`): `page.click()` lên nút gửi sinh `pointerdown` trusted trong form, nên `trusted ≥ 1` ([form.js](../../packages/bot-client/src/form.js)).
- Không click trong form, và không click bất kỳ đâu < 1 giây trước khi gửi (cùng lý do).
- Điền bằng gán `el.value`: `fill()` / `type()` của Playwright sinh sự kiện trusted.
- Form **không phải login**: form login không xét `form.untrusted-fill` ([MVP2 04 §4](../mvp2/04-form-honeypot.md#4-tín-hiệu)).
- Form đã gọi `protectForms()`: không gọi thì không có beacon `form`, nên không có `form.untrusted-fill` ([03 §1](03-ai-agents.md)).

## 4. Yêu cầu phi chức năng

| Yêu cầu | Chi tiết |
|---|---|
| `bot-client` | Mục tiêu thêm < 0,5 KB gzip, cho phép tới 0,7 KB nếu đo thật vượt ([03 §1](03-ai-agents.md)). Hiện tại 4,6 KB, trần vẫn là 10 KB |
| `bot-server` | Vẫn p95 < 20 ms, kể cả lúc nạp lại danh sách Private Relay ([01 §1](01-reduce-false-positives.md)). Tra Private Relay phải là **tìm nhị phân** trên mảng khoảng đã sắp xếp, không dùng `net.BlockList` (danh sách hàng trăm nghìn dải; BlockList quét tuyến tính, [ip-reputation.js](../../packages/bot-server/src/signals/ip-reputation.js) đã ghi giới hạn này với ~20 nghìn dải cloud) |
| Fail open | Danh sách Private Relay chưa tải → coi như không phải relay (hành vi như MVP2) |
| Quyền riêng tư | Không gửi toạ độ chuột / click. Toạ độ con trỏ cuối chỉ nằm trong `sessionStorage` của tab, không rời trình duyệt ([03 §1](03-ai-agents.md)). `toFeatures()` thêm trường màn hình dạng số, không thêm PII |
| Hỗ trợ tiếp cận | Không luật nào trong MVP2.1 được tính trên thao tác từ bàn phím / công nghệ hỗ trợ dùng accessibility API (không sinh `pointerdown`) hay cảm ứng / bút (`pointerType` khác `mouse`) |

## 5. Task

Ước lượng thô, ngày công 1 dev, chưa tính review / QA.

| # | Task | File | Phụ thuộc | Ước lượng | Xong khi |
|---|---|---|---|---|---|
| T21.10 | **Làm trước T21.0.** Deploy `express-demo` lên một domain HTTPS public (khai `origins` đủ mọi host), `/internal/*` vẫn khoá bằng token. Cần vì các ca sau không chạy được trên `localhost`: agent chạy trên cloud (Browser Use cloud, Skyvern, ChatGPT agent), chữ ký Web Bot Auth thật, `sec-ch-ua` của Brave (chỉ có qua HTTPS), iPhone bật Private Relay, thiết bị thật của ma trận người thật. Dùng chung một domain: deploy tag `mvp2-final` cho T21.0, rồi deploy code MVP2.1 cho T21.9. Ghi rõ bản nào đang chạy vào `baseline.md` / kết quả T21.9 | §6 | — (domain + máy chủ, xem "Chưa chốt") | 1 | Mở được từ Internet qua HTTPS; ca `fake-beacon` của `bot-matrix.js` chạy được trên domain đó |
| T21.0 | Gắn tag git `mvp2-final` lên code cuối MVP2 (trước khi merge code MVP2.1; code đã merge nên gắn lùi về `3ae997a`). Chạy ma trận bot bổ sung và ma trận người thật bổ sung (§6) trên tag đó, ghi kết quả từng ca (`type`, `reasons`) vào `requirements/mvp2.1/baseline.md`. Ca có UA mobile ghi riêng đã dính `client.platform-mismatch` hay chưa (để đo phần `client.touch-mismatch` thêm được, [02 §1](02-consistency-signals.md)). Ca agent ghi thêm agent click bằng `pointerdown` trusted hay bằng JS (xem `untrusted.click` trong beacon `leave`). Ca anti-detect ghi rõ công cụ nào, có đổi giá trị trong cùng tab thật không; không có công cụ thật làm được thì ghi là ca tự dựng (script tiêm giá trị) | §6 | T21.10 (ca agent / thiết bị chạy bổ sung trên cùng tag khi mục "Chưa chốt" xong) | 2 | Có bảng mốc để so ở DoD; ca nào chưa / không chạy được ghi rõ lý do |
| T21.1 | Tải danh sách Private Relay, tìm nhị phân, `ip.private-relay`, miễn / nới bộ đếm theo IP, bỏ so ASN của session / clearance giữa hai IP relay; README: option `lists.privateRelay` và [01 §4](01-reduce-false-positives.md#4-hướng-dẫn-trong-readme-không-cần-code) | [01 §1, §4](01-reduce-false-positives.md) | — | 2 | Test case 01 §1 đạt; tra 1 IP < 0,05 ms với 300 nghìn dải |
| T21.2 | PoW theo IP: bước tăng độ khó và hạn mức `/bd/c` riêng cho lời giải của session `human` cùng UA (không xét tuổi) | [01 §2](01-reduce-false-positives.md) | — | 1 | Test case 01 §2 đạt |
| T21.3 | `toFeatures()` thêm Brave, `privateRelay`, màn hình; `express-demo` ghi `demo.login-ok` và ghi 100% bản ghi đặc trưng của session có tín hiệu đối chứng; `weekly-stats.js` tần suất tín hiệu trên nhóm đối chứng theo nhóm (kể cả ASN), loại session có nhãn / tín hiệu bot khỏi nhóm đối chứng. Id tín hiệu đối chứng là **tham số** của `featuresJob` / `weekly-stats.js` (mặc định `demo.login-ok`), không gắn cứng | [01 §3](01-reduce-false-positives.md) | T21.1, T21.4a | 1,5 | Bảng tần suất tín hiệu theo nhóm in ra, có cảnh báo theo nhóm; đổi id đối chứng qua tham số chạy được |
| T21.4a | Client thu `mtp`, `sw`, `sh`, `dpr`; thêm vào `NUM` của [features.js](../../packages/bot-server/src/features.js). Chỉ thu, chưa có luật | [02 §1](02-consistency-signals.md) | — | 0,5 | Bốn trường có trong `session.client` và `toFeatures()` |
| T21.4b | `client.touch-mismatch` | [02 §1](02-consistency-signals.md) | T21.4a | 0,5 | Test case 02 §1 đạt |
| T21.5 | `client.state-changed` (bỏ `hc` khi có `client.brave`); đo `visitorHwChanged` trong `featuresJob` / `weekly-stats.js` | [02 §2](02-consistency-signals.md) | T21.3, T21.4a | 1,5 | Test case 02 §2 đạt |
| T21.6 | Ca `puppeteer-default` / `playwright-default` / `patchright` trong `bot-matrix.js`, nhãn có `tool`, bảng tín hiệu client theo `tool` | [02 §3](02-consistency-signals.md) | T21.3 | 1,5 | Có cảnh báo khi tỷ lệ `client.cdp` trên Puppeteer mặc định < 90% |
| T21.7 | **Spike 1 ngày trước khi code**, đo trên Chrome / Firefox / Safari, chuột thường và trackpad: khoảng lệch `pointerdown` ↔ `mousemove` cuối; vẩy chuột nhanh rồi bấm có ra đúng 1 move > 50 px không; `blur` / `mouseout` khi mở `<select>` / date picker / gợi ý autofill (đặc biệt macOS); CDP `mousePressed` không kèm move có sinh `mousemove` không; **trang đang nặng** (DevTools CPU throttling 4–6×): di chuột 200 px rồi bấm có bị gộp thành đúng 1 `mousemove` không (có thì đếm move bằng `pointermove` + `getCoalescedEvents()`); **kéo-thả HTML5** rồi bấm ngay chỗ thả có `mousemove` nào không (không có thì thêm `dragend` vào điều kiện bật `back`); **chiều bắt bot**: chạy patchright `page.click()` thật lên phần tử phải cuộn mới thấy và lên form gọn, đếm số `mousemove` trước `pointerdown` (cuộn có sinh `mousemove` giả làm `moves = 2` không: có thì điều 3 trượt, phải sửa luật trước khi code). Kết quả chốt các ngưỡng 24 / 50 / 300 px trước khi code. Sau đó: bộ đếm click dịch chuyển (client, gồm chuỗi liên tiếp `tr`, `last` ghi lúc `pagehide`, trạng thái `back` cho iframe / embed / ra khỏi cửa sổ / `blur` / tab hiện lại / bfcache), gửi trong `leave` và `form`; server cộng `ck` / `tp` / `tr` của beacon `form` kể cả khi không có tín hiệu form; `behavior.click-teleport`; `login.html` của `express-demo` gọi `protectForms('#login')`; README ghi điều kiện `protectForms()` | [03 §1](03-ai-agents.md) | — | 6,5 (1 spike + 5,5 code / test: state machine `back` / `run` / `sessionStorage` cả client lẫn server, hơn 30 test case) | Test case 03 §1 đạt, kể cả bàn phím / trình đọc màn hình / cảm ứng / phân trang / iframe / SPA / `<select>` / form gọn |
| T21.8 | Chữ ký sai → `agent.signature-invalid`; khoá lạ vẫn như không ký; `@authority` / `@target-uri` chỉ lấy từ host trong `site.origins` (không bao giờ thử `Host`); site không khai `origins` thì không xét Web Bot Auth, `onError` nhắc 1 lần; truyền `site.origins` qua hàng đợi tới `processBeacon`; beacon tới endpoint khác domain như không ký; `kind` + `req.bot.agent`; README agent; CHANGELOG mục "Thay đổi hành vi" (§3) | [03 §2–3](03-ai-agents.md) | — | 2 | Test case 03 §2–3 đạt |
| T21.11 | Đưa đo log-only lên site thật: chạy `featuresJob` trên store của site đó (adapter đọc session nghỉ, ghi bản ghi đặc trưng), chọn tín hiệu đối chứng của site (đăng nhập thành công / đã có đơn, khai trong `extraSignals`, gọi `addSignals()`), chạy `weekly-stats.js` với id đó | [01 §3](01-reduce-false-positives.md) | T21.3, T21.5 (`visitorHwChanged`); site thật ở "Chưa chốt" | 2 | Bảng theo nhóm in được từ dữ liệu site thật trước khi bắt đầu 2 tuần log-only |
| T21.9 | Mở rộng hai ma trận (ca agent chạy tay, ca ghép), chạy ma trận người thật trên thiết bị thật (~30 ca), chạy log-only 2 tuần, phát hành bản minor đặt trọng số thật (§3). Trước khi phát hành: chấm lại session log-only (nhóm đối chứng và `internal-human`) với trọng số định bật **cộng mọi tín hiệu MVP3 đã có trọng số** (cách chấm thử ở [MVP3 06 §1](../mvp3/06-scoring.md#cổng-bật-trọng-số), điều 4); không session `internal-human` nào đổi sang `bot`, session đối chứng đổi sang `bot` đều đã xem tay. Không phát hành trong khoảng so 8 tuần quanh bản bật trọng số MVP3 ([MVP3 00 §1](../mvp3/00-scope.md#1-mục-tiêu)) | §6 | Tất cả | 5 | DoD |
| | **Tổng** | | | **~27** | |

Thứ tự gợi ý: T21.10 trước tiên. T21.0 chạy trên tag `mvp2-final` nên **không chặn code**, làm song song. Code: T21.1, T21.2, T21.4a, rồi T21.3 (bớt chặn nhầm và có công cụ đo theo nhóm), rồi mới tới các luật phát hiện mới (T21.4b, T21.5–T21.8), để đo được chúng đúng cách. T21.11 xong trước khi bắt đầu log-only của T21.9.

**Lịch thực tế** dài hơn tổng ngày công: sau khi code xong còn ≥ 2 tuần log-only trước khi bật trọng số (T21.9). Quyết định có làm luật màn hình hay không cần ≥ 4 tuần số liệu ([02 §1](02-consistency-signals.md)), nằm ngoài MVP2.1.

Ca agent trong ma trận bot (Browser Use, Skyvern, Claude for Chrome, Comet, ChatGPT agent) cần tài khoản / API key trả phí và **chạy tay** theo kịch bản cố định, không đặt cron như `bot-matrix.js`. Ghi `sessionId` rồi gắn nhãn `synthetic` với `tool` tương ứng.

**Chưa chốt:**

| Việc | Hạn | Vì sao cần |
|---|---|---|
| Domain + máy chủ cho `express-demo` public, người phụ trách deploy | Trước T21.0 | T21.10. Không có thì T21.0 và T21.9 mất mọi ca cloud / Brave / Private Relay / chữ ký thật |
| Người phụ trách và ngân sách tài khoản agent trả phí (5 agent ở trên) | Trước T21.9 (ca agent của mốc chạy trên tag `mvp2-final` lúc có tài khoản) | Ca agent có trong mốc T21.0 lẫn T21.9. Không có thì cả hai không có ca agent, và không đo được `behavior.click-teleport` có tác dụng không |
| Thiết bị / license cho ma trận người thật: Dragon NaturallySpeaking (trả phí), macOS Voice Control, Windows Voice Access, máy VDI / Remote Desktop, bút Wacom, điện thoại KaiOS, điện thoại gập phím bấm Android, iPad + chuột, Samsung DeX, NVDA / VoiceOver | Trước T21.9 (ca của mốc chạy trên tag `mvp2-final`) | Ma trận người thật là cổng bắt buộc cho nhóm hỗ trợ tiếp cận. **Dự phòng khi thiếu:** ca nhóm rủi ro click nào không kiểm được thì coi như đã dính `behavior.click-teleport`, tức là áp phương án nhóm môi trường, trọng số 40 (§6). Ca `client.touch-mismatch` (điện thoại phím bấm) không kiểm được thì ghi vào kết quả T21.9 và theo dõi nhóm `ua.os = android` |
| Site thật chạy log-only: tên site, store đang dùng, tín hiệu đối chứng của site, ước tính số session đăng nhập thành công / tuần, người theo dõi số liệu tuần | Trước T21.11 | Cổng bật trọng số chỉ xét nhóm ≥ 200 session đối chứng ([01 §3](01-reduce-false-positives.md)). Brave chiếm ~1–2% traffic nên cần ~10–20 nghìn session đối chứng trong 2 tuần mới xét được nhóm Brave. Site nhỏ thì các nhóm nhỏ không bao giờ được xét và cổng theo nhóm không bảo vệ họ: ghi rõ nhóm nào không đủ mẫu vào kết quả T21.9, các nhóm đó chỉ còn ma trận người thật làm cổng |

## 6. Kiểm thử & Definition of Done

- **Unit test** (`node:test`): mọi tín hiệu mới; tìm nhị phân Private Relay (biên dải, IPv6); bộ đếm click dịch chuyển (hàm thuần nhận chuỗi sự kiện giả, kể cả chuyển trang); `@authority` với `Host` / `X-Forwarded-Host` giả.
- **Ma trận người thật (bổ sung MVP2 §8)**, kỳ vọng `human` trừ ghi chú: iPhone bật Private Relay (nhiều người cùng IP relay); Brave (Shields chuẩn và Shields mạnh; tắt Shields giữa session; khởi động lại trình duyệt và khôi phục tab); Firefox bật `privacy.resistFingerprinting`; Firefox ETP Strict; Safari 26 bật Advanced Fingerprinting Protection (mở nhiều trang trong một session); LibreWolf; Mullvad Browser (**tối đa `suspicious`**: VPN + múi giờ UTC); Safari iOS; in-app Facebook / Zalo / TikTok; điều hướng chỉ bằng bàn phím; NVDA / VoiceOver; macOS Voice Control / Windows Voice Access / Dragon NaturallySpeaking ("click Gửi", mouse grid) (**tối đa `suspicious`**); iPad dùng chuột / trackpad; Chrome DevTools giả lập thiết bị (**tối đa `suspicious`**); người dùng VDI / Remote Desktop click qua RDP (**tối đa `suspicious`**); bút Wacom ở chế độ chuột (**tối đa `suspicious`**); điện thoại KaiOS; điện thoại gập phím bấm chạy Android (**tối đa `suspicious`**); nhập thẻ trong iframe Stripe rồi bấm "Thanh toán" ngay dưới; SPA đổi route rồi bấm tiếp không động chuột; bấm nút "+" số lượng 5 lần liền không rời chuột; click nhanh khi chuột vẫn đang chạy (chuột thường và trackpad tap-to-click, 10 nút, trên Chrome / Firefox / Safari); bấm "Trang sau" qua 5 trang (tải lại cả trang) không động chuột; wizard checkout nhiều trang có nút "Tiếp tục" ở cùng vị trí; form checkout có `<select>` quốc gia / tỉnh, date picker và gợi ý autofill, chọn xong bấm ngay ô kế tiếp; di chuột rồi bấm nút Back của chuột / Alt+←; Alt+Tab / Ctrl+Tab quay lại rồi bấm; Samsung DeX dùng chuột (**tối đa `suspicious`**); trình giả lập Android BlueStacks (**tối đa `suspicious`**).
- **Ca ghép (người thuộc hai nhóm rủi ro)**, kỳ vọng tối đa `suspicious`: người dùng extension đổi UA sang iPhone làm việc qua Remote Desktop, click 10 nút; điện thoại gập phím bấm Android dùng con trỏ ảo (D-pad), click 5 nút. Kết quả hai ca này **biết trước** theo bảng điểm: họ `ua` (50) + `behavior.click-teleport` (50) là hai họ trực tiếp, tổng 100, nên ca ghép ra `bot` khi và chỉ khi phần click của nó dính `behavior.click-teleport`. Vì vậy cổng thật là: **ca nào trong nhóm rủi ro click** (Remote Desktop / VDI, macOS Voice Control / Windows Voice Access / Dragon, bút Wacom ở chế độ chuột, điện thoại gập phím bấm Android dùng D-pad) dính `behavior.click-teleport` (hoặc không kiểm được, xem "Chưa chốt" ở §5) thì trước khi bật trọng số chuyển tín hiệu này sang **nhóm môi trường, trọng số 40**. Đây là sửa `TABLE` trong [scoring.js](../../packages/bot-server/src/scoring.js) và đưa vào bản minor của T21.9: `weights` chỉ đổi trọng số, không đổi nhóm của id có sẵn. Hai ca ghép vẫn chạy để xác nhận. Một mình tín hiệu vẫn đủ `suspicious` (40 ≥ ngưỡng 40). Cái mất là mọi tổ hợp click dịch chuyển + một họ trực tiếp khác, từ `bot` xuống `suspicious`: ca patchright ở §3, agent không tự khai dính thêm `api.burst-session` ở `req.bot`.
- **Ma trận bot (bổ sung)**, hai phần:
  - **Ca agent chạy tay** (Browser Use local và trên cloud; Skyvern; Claude for Chrome; Comet): ghi lại `type`, `reasons`, cách click (`pointerdown` trusted hay JS), so với mốc T21.0. **Không** đặt kỳ vọng, không chặn DoD (§1).
  - **Ca có script**, kỳ vọng ít nhất `suspicious` **và** có id ghi trong ngoặc trong `reasons`. Ca kiểm tín hiệu mới **không** dùng Puppeteer / Playwright mặc định: chúng đã dính `client.webdriver` (100) từ MVP1 nên ra `bot` dù tín hiệu mới hỏng. Cũng không chạy trên cloud: `ip.datacenter` + `client.headless-renderer` đã đủ `suspicious`. Dùng patchright trên máy có GPU, mạng dân cư:
    - patchright `page.click()` 5 nút cách nhau > 300 px (`behavior.click-teleport`);
    - patchright `page.click()` trên form login gọn, các ô cách nhau 50–150 px (`behavior.click-teleport`; < 50 px là giới hạn đã biết, [03 §1](03-ai-agents.md));
    - patchright `page.click()` 3 nút qua 3 trang, mỗi nút cách chỗ click ở trang trước > 300 px (`behavior.click-teleport`, qua `tr`);
    - puppeteer-extra-stealth giả UA iPhone trên Linux, chỉ `setUserAgent`, **không** `page.emulate()` vì `emulate` bật giả lập cảm ứng nên `mtp > 0` (`client.touch-mismatch`; stealth ẩn `webdriver` nhưng vẫn có thể dính `client.cdp`, nên phải xét `reasons`, không xét `type`). `bot-matrix.js` làm ca này bằng patchright `newContext({ userAgent })` không `hasTouch` (cùng hiệu ứng, không thêm phụ thuộc);
    - trình duyệt anti-detect đổi fingerprint mỗi lần tải trang **trong cùng tab** (`client.state-changed`; công cụ ghi ở T21.0; camoufox đặt cấu hình lúc khởi chạy nên không tự làm được, [02 §2](02-consistency-signals.md)). `bot-matrix.js` có ca tự dựng: patchright `addInitScript` đổi `hardwareConcurrency` 2 → 4 → 8 qua mỗi lần tải trang.

    `bot-matrix.js` tự in ĐẠT / TRƯỢT cho từng ca có script (qua `/api/verdict`); chạy với `HEADED=1` trên máy có GPU.

    Ca hồi quy (chỉ kỳ vọng ít nhất `suspicious`, không có id mới): patchright trên AWS, điền form bằng `fill()`. Ghi lại kết quả, không đặt kỳ vọng: agent chạy ở tab nền (thường là `unknown`, [03 §1](03-ai-agents.md)).
- **DoD**
  - [ ] Ma trận người thật, ca ghép và phần **ca có script** của ma trận bot đạt trên `express-demo` public (T21.10); mỗi ca có script có id tín hiệu kỳ vọng trong `reasons`, còn ở mốc T21.0 thì không có. Riêng các ca hỗ trợ tiếp cận và ca ghép là điều kiện bắt buộc để bật trọng số. Ca agent chạy tay đã ghi kết quả và so với mốc T21.0.
  - [ ] Tín hiệu mới đã chạy log-only ≥ 2 tuần trên site thật; không tín hiệu nào > 1% (và ≥ 5 session) trên nhóm đối chứng ([01 §3](01-reduce-false-positives.md)) ở bất kỳ nhóm ≥ 200 session.
  - [ ] Số liệu tuần in được bảng theo nhóm ([01 §3](01-reduce-false-positives.md)).
  - [ ] Mọi id mới có trong `scoring.js`, bảng điểm MVP1 06 / MVP2 08 và `reasons.js` (§3).
  - [ ] `bot-client` vẫn ≤ 10 KB gzip; p95 `bot-server` vẫn < 20 ms khi đã nạp danh sách Private Relay.

## 7. Đã xét, không làm

| Cách | Vì sao không làm |
|---|---|
| So RTT tầng ứng dụng (WebSocket) với RTT tầng mạng (TCP / ICMP / 0trace) để lộ VPN / proxy (USENIX Security '24) | Cần ICMP và 0trace từ server (raw socket, quyền root), không hợp với package npm chạy trong backend của site. Chỉ bắt được proxy xa người dùng ≥ ~650 dặm: 36% lượt đo VPN dưới ngưỡng. Proxy dân cư gần người dùng thì lọt. Mạng vệ tinh có proxy tăng tốc gây gắn nhầm (nguồn chưa kiểm chứng) |
| Private Access Tokens / Privacy Pass | Cần bốn bên, trong đó Issuer (ví dụ Cloudflare) là bên duy nhất phát token. Site tự host không tự làm Issuer được. Xét lại nếu có Issuer công khai cho bên ngoài dùng |
| Tăng độ khó PoW mặc định (bài gốc). Khác với bước tăng theo IP ở [01 §2](01-reduce-false-positives.md), phần đó vẫn làm | Solver native giải bài mặc định của Anubis (~2¹⁶ SHA-256) trong ~17 ms; một VM rẻ đủ "đào" clearance cho mọi site Anubis trong vài phút. Tăng độ khó chỉ làm khổ máy yếu của người thật. PoW giữ vai trò như [MVP2 03](../mvp2/03-challenge.md): tăng chi phí, cổng cho `unknown` / `suspicious`, không phải bằng chứng |
| Thử thách `<meta refresh>` cho người tắt JS (Anubis 1.20) | `middleware({ html: true })` chỉ báo cáo, không chặn, nên người tắt JS không cần đường vượt. Còn ở API thì người tắt JS cũng không gọi được `fetch` |
| Chặn / trừ điểm theo IP proxy dân cư | ~4/5 request từ IP proxy dân cư đang hoạt động là request sạch. Giữ nguyên: mọi tín hiệu IP thuộc nhóm môi trường |
| Danh sách VPN miễn phí (X4BNet `lists_vpn`), Spamhaus DROP | Chưa kiểm chứng chất lượng. Người dùng VPN đã tối đa `suspicious` qua `ip.datacenter`. Xét lại khi số liệu `ip.*` thật cho thấy VPN lọt nhiều |
| Phát hiện overlay DOM của agent (Comet) bằng `MutationObserver` | Một nguồn blog, chưa kiểm chứng, phụ thuộc giao diện từng agent → gãy mỗi khi agent cập nhật |

## 8. Nguồn

Kết quả từ workflow deep-research ngày 25/11/2026. Đánh dấu ✓ là claim đã qua kiểm chứng đối kháng (đa số trong 3 phiếu không bác bỏ). Đánh dấu ○ là claim trích từ nguồn nhưng **chưa kiểm chứng**: kiểm lại trước khi dùng làm căn cứ cho trọng số.

| Nguồn | Dùng cho | |
|---|---|---|
| Castle — *Why a classic CDP bot detection signal suddenly stopped working* (blog.castle.io, 08/2025) | Cơ chế V8 bỏ qua getter do người dùng định nghĩa khi DevTools xem trước lỗi | ✓ |
| dev.to — *V8's official DevTools fingerprint patch has two live bypasses* | Vì sao cách lớp con vẫn chạy | ○ |
| Bài blog về patchright (08/2026) | patchright né `Runtime.enable` bằng context cô lập, tắt `Console`; **không** giả GPU / font / canvas / audio | ○ |
| Nghiên cứu bot traffic từ 20 dịch vụ blackhat (arXiv, v2 01/2025) | Luật mâu thuẫn trong request / theo thời gian; 96,84% true negative trên 2.206 request người thật; gắn nhầm chủ yếu do extension đổi UA; Tor luôn lệch múi giờ | ○ |
| FP-Agent (arxiv.org/html/2605.01247v1, 05/2026) | 7 agent không di chuyển chuột; Cloudflare chỉ chặn 1/7 | ✓ |
| Akamai — *Identifying agentic automation with behavioral telemetry* (08/2026) | > 98% request từ trình duyệt agent có rất ít / không có chuyển động chuột | ○ |
| OpenAI Help 11845367 — ChatGPT agent allowlisting | Web Bot Auth: `Signature-Agent: "https://chatgpt.com"`, thư mục khoá, 4 bước kiểm | ✓ |
| Cloudflare — *Signed agents* (blog.cloudflare.com/signed-agents, 08/2025) | Nhóm agent có chữ ký đầu tiên: ChatGPT agent, Goose, Browserbase, Anchor Browser | ✓ |
| Cloudflare docs — signed agents | Danh tính ≠ ý định: agent có chữ ký vẫn có thể bị luật chặn | ○ |
| Castle — *How to authenticate OpenAI Operator requests* | Proxy cắt header chữ ký → agent thật bị chặn nhầm | ○ |
| Anubis 1.20.0 release notes | Phản ứng theo mức (cho qua / meta refresh / PoW độ khó tăng dần) | ✓ |
| Bài phân tích chi phí PoW của Anubis (08/2025) | Solver native ~17 ms; lỗi cấp lại cookie khi gửi lại request | ○ |
| Cloudflare — *Eliminating CAPTCHAs on iPhones and Macs* | PAT cần 4 bên, chỉ Issuer phát token | ✓ |
| USENIX Security '24 — Ramesh et al. | Đo RTT: FP 0,95%, FN 2,9%; chỉ bắt proxy xa ≥ ~650 dặm | ✓ |
| Cloudflare — *Detecting CGN to reduce collateral damage* (10/2025) | CGNAT bị rate-limit gấp ~3 lần, không nhiều bot hơn | ✓ |
| Cloudflare — *Residential proxy bot detection using ML* (06/2024) | ~4/5 request từ IP proxy dân cư là sạch; nên xét theo request, không theo IP | ✓ |
| Apple — Prepare your network for iCloud Private Relay | `mask-api.icloud.com/egress-ip-ranges.csv`; xử lý như CGNAT; IP relay ổn định trong một lượt duyệt | ○ (3 phiếu lỗi do hết quota) |
| AWS WAF Bot Control — false positives | Đo gắn nhầm theo nhóm; gắn nhầm trôi theo thời gian; automation hợp lệ cần ngoại lệ | ○ |
| Cloudflare Bot Management docs — false positives | Ngoại lệ hẹp nhất có thể; không allowlist IP dùng chung | ○ |
