# MVP2.1 — Bắt thêm bot, bớt chặn nhầm

> Bản bổ sung sau MVP2, **không** phải giai đoạn "2.1 Phát hiện" trong [MVP2 §7](../mvp2/00-scope.md#7-kế-hoạch-triển-khai). Chỉ sửa hai package hiện có, hai package không thêm phụ thuộc. Script mẫu trong `express-demo` được thêm thư viện tự động hoá (Puppeteer, Playwright, patchright) cho ma trận bot ([02 §3](02-consistency-signals.md#3-theo-dõi-clientcdp)). Mọi quyết định của MVP1–2 giữ nguyên trừ khi file này ghi rõ là đổi. Nền tảng: [../overview.md](../overview.md), [../mvp2/00-scope.md](../mvp2/00-scope.md), bảng điểm [MVP1 06](../mvp1/06-scoring.md) + [MVP2 08](../mvp2/08-scoring.md).

## 1. Vì sao có MVP2.1

Kết quả nghiên cứu (11/2026, nguồn ở §8) cho thấy ba điều về hệ thống hiện tại:

1. **Dấu vết trình duyệt riêng lẻ đang yếu dần.** V8 (05/2025) đã chặn cách bắt CDP qua getter `stack` của `Error`. Cách lớp con mà [signals.js](../../packages/bot-client/src/signals.js) đang dùng vẫn còn bắt được Puppeteer / Playwright mặc định (spike 13/11/2026), nhưng patchright, rebrowser-patches và nodriver đều đã né từ trước. Cái còn hiệu quả là **mâu thuẫn**: giá trị trong cùng một request không khớp nhau (UA nói iPhone mà không có cảm ứng), hoặc cùng một thiết bị mà giá trị đổi giữa các request. Một nghiên cứu trên 507.080 request bot mua từ 20 dịch vụ "traffic thật" cho thấy thêm luật mâu thuẫn vào hai bộ phát hiện (DataDome, BotD) làm tỷ lệ bot lọt giảm khoảng một nửa (~53% → ~29% và ~45% → ~23%).
2. **AI agent là nhóm lớn mà gần như không ai bắt.** Trong một nghiên cứu, Cloudflare chỉ chặn hẳn 1/7 agent (Atlas, ChatGPT Agent, Claude for Chrome, Comet, Manus, Browser Use, Skyvern). Cả 7 agent đều **không di chuyển chuột**: con trỏ nhảy thẳng tới chỗ click. Đây là tín hiệu rẻ nhất để bắt agent không tự khai.
3. **Chặn nhầm chủ yếu đến từ IP dùng chung và từ đo sai nhóm.** IP CGNAT bị rate-limit nhiều gấp ~3 lần IP thường dù không có nhiều bot hơn (trung vị 4,8% so với 4,7%). Khoảng 4/5 request từ IP proxy dân cư là request sạch. Một luật có tỷ lệ gắn nhầm thấp trên toàn site vẫn có thể gắn nhầm nặng một nhóm trình duyệt / thiết bị nhỏ.

MVP2.1 coi là thành công khi:

- Trên `express-demo`, ma trận bot thêm (§6) có tỷ lệ `bot` + `suspicious` cao hơn cuối MVP2: trình duyệt anti-detect đổi fingerprint, UA giả mobile, agent điều khiển trình duyệt.
- Ma trận người thật (§6) **không** có ca nào vượt mức kỳ vọng ghi trong ma trận. Ca không ghi chú phải giữ `human` như cuối MVP2. Ca ghi "tối đa `suspicious`" (điều khiển bằng giọng nói, VDI / Remote Desktop, Mullvad, DevTools giả lập) được phép lên `suspicious` → challenge, không bao giờ `bot`.
- Số liệu tuần cho thấy được tỷ lệ gắn nhầm **theo từng nhóm** (trình duyệt, hệ điều hành, in-app, loại mạng), không chỉ trên toàn site.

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

**Ngoài phạm vi** (đã xét, lý do ở §7): đo RTT để bắt proxy, Private Access Tokens, tăng độ khó PoW, thử thách `<meta refresh>` cho người tắt JS, chặn theo IP proxy dân cư. Mọi thứ đã nằm trong MVP3 (fingerprint xuyên site, hành vi chi tiết, ML, WebRTC) không bàn ở đây. Riêng [03 §1](03-ai-agents.md) chỉ là bộ đếm rất thô, không thay [MVP3 02](../mvp3/02-behavior-detail.md).

## 3. Tín hiệu mới

| id | Trọng số | Nhóm | Họ | File |
|---|---|---|---|---|
| `ip.private-relay` | 0 | môi trường | — | [01 §1](01-reduce-false-positives.md) |
| `client.touch-mismatch` | 50 | trực tiếp | `ua` | [02 §1](02-consistency-signals.md) |
| `client.state-changed` | 50 | trực tiếp | `tamper` | [02 §2](02-consistency-signals.md) |
| `behavior.click-teleport` | 50 | trực tiếp | riêng | [03 §1](03-ai-agents.md) |
| `agent.signature-invalid` | 0 | môi trường | — | [03 §2](03-ai-agents.md) — thay `ua.fake-good-bot` khi chữ ký Web Bot Auth sai |

Không đổi trọng số hay ngưỡng nào của MVP1–2. **Đổi một hành vi:** chữ ký Web Bot Auth sai không còn sinh `ua.fake-good-bot` mà sinh `agent.signature-invalid` rồi xét tiếp ([03 §2](03-ai-agents.md)). Lý do: proxy đổi `Host` làm agent thật bị gắn `bot`, và phạt nặng không thêm bảo vệ vì kẻ giả mạo chỉ cần bỏ chữ ký là né được. Mọi tín hiệu mới đi theo [MVP2 08 §3](../mvp2/08-scoring.md#3-bật-dần-tín-hiệu-mới): chạy với trọng số 0 **≥ 2 tuần** (dài hơn mức 1 tuần của MVP2 vì đụng nhóm hỗ trợ tiếp cận và trình duyệt riêng tư), tín hiệu nào > 1% **và** ≥ 5 session trên session `human` có tương tác thật **của bất kỳ nhóm nào có ≥ 200 session** ([01 §3](01-reduce-false-positives.md)) thì sửa luật trước khi bật. Nhóm hỗ trợ tiếp cận không tách được qua UA nên số liệu tuần không đo được họ: với nhóm này, ma trận người thật ở §6 là cổng duy nhất và **bắt buộc đạt** trước khi bật trọng số.

Không tín hiệu mới nào ≥ 70: một mình không bao giờ thành `bot`, cần thêm một họ trực tiếp khác.

### Ví dụ (thành test case)

| Client | Tín hiệu | Điểm | `type` |
|---|---|---|---|
| Người dùng iPhone bật Private Relay, 60 người chung một IP relay | `ip.private-relay` | 0 | `human`, không `rate.sessions-per-ip` |
| Chrome desktop + extension đổi UA sang iPhone | `client.platform-mismatch`, `client.touch-mismatch` | 50 (họ `ua`) | `suspicious` |
| Trình duyệt anti-detect đổi `hardwareConcurrency` mỗi trang, UA iPhone trên máy desktop | `client.touch-mismatch`, `client.state-changed` | 100 | `bot` |
| Claude for Chrome / Comet chạy trên máy người dùng, click 5 nút | `behavior.click-teleport` | 50 | `suspicious` → challenge |
| Browser Use trên AWS | `behavior.click-teleport`, `ip.datacenter`, `client.headless-renderer` | 100 | `suspicious` (chỉ một họ trực tiếp) |
| Script patchright trên máy có GPU, mạng dân cư, gán `el.value` bằng `page.evaluate` rồi `page.click()` nút gửi | `behavior.click-teleport`, `form.untrusted-fill` | 100 | `bot` (hai họ trực tiếp). Dùng patchright vì Puppeteer / Playwright mặc định đã dính `client.webdriver` (100) từ MVP1. `fill()` / `type()` của Playwright sinh sự kiện trusted nên **không** có `form.untrusted-fill` |
| ChatGPT agent có chữ ký hợp lệ | — | 0 | `good-bot`, `verifiedBot: 'chatgpt-agent'` |
| Chữ ký ChatGPT agent lấy từ site khác, phát lại kèm `X-Forwarded-Host` giả | `agent.signature-invalid` | 0 | Xét tiếp như request không ký, **không** `good-bot` ([03 §2](03-ai-agents.md)) |
| Người dùng bàn phím / trình đọc màn hình bấm Enter trên nút | — | 0 | `human` (không có `pointerdown` nên không tính) |
| Người thật bấm "Trang sau" qua 5 trang, con trỏ đứng yên trên nút | — | 0 | `human` (click trùng chỗ click của trang trước, [03 §1](03-ai-agents.md)) |

## 4. Yêu cầu phi chức năng

| Yêu cầu | Chi tiết |
|---|---|
| `bot-client` | Thêm < 0,5 KB gzip. Hiện tại 4,6 KB, trần vẫn là 10 KB |
| `bot-server` | Vẫn p95 < 20 ms. Tra Private Relay phải là **tìm nhị phân** trên mảng khoảng đã sắp xếp, không dùng `net.BlockList` (danh sách hàng trăm nghìn dải; BlockList quét tuyến tính, [ip-reputation.js](../../packages/bot-server/src/ip-reputation.js) đã ghi giới hạn này với ~20 nghìn dải cloud) |
| Fail open | Danh sách Private Relay chưa tải → coi như không phải relay (hành vi như MVP2) |
| Quyền riêng tư | Không gửi toạ độ chuột / click. Toạ độ click cuối chỉ nằm trong `sessionStorage` của tab, không rời trình duyệt ([03 §1](03-ai-agents.md)). `toFeatures()` thêm trường màn hình dạng số, không thêm PII |
| Hỗ trợ tiếp cận | Không luật nào trong MVP2.1 được tính trên thao tác từ bàn phím / công nghệ hỗ trợ dùng accessibility API (không sinh `pointerdown`) hay cảm ứng / bút (`pointerType` khác `mouse`) |

## 5. Task

Ước lượng thô, ngày công 1 dev, chưa tính review / QA.

| # | Task | File | Phụ thuộc | Ước lượng | Xong khi |
|---|---|---|---|---|---|
| T21.1 | Tải danh sách Private Relay, tìm nhị phân, `ip.private-relay`, miễn / nới bộ đếm theo IP | [01 §1](01-reduce-false-positives.md) | — | 2 | Test case 01 §1 đạt; tra 1 IP < 0,05 ms với 300 nghìn dải |
| T21.2 | Tăng độ khó PoW: bước riêng cho lời giải của session `human` trưởng thành | [01 §2](01-reduce-false-positives.md) | — | 0,5 | Test case 01 §2 đạt |
| T21.3 | `toFeatures()` thêm Brave, `privateRelay`, màn hình; `weekly-stats.js` tần suất tín hiệu theo nhóm | [01 §3](01-reduce-false-positives.md) | T21.1, T21.4 | 1 | Bảng tần suất tín hiệu theo nhóm in ra, có cảnh báo theo nhóm |
| T21.4 | Client thu `mtp`, `sw`, `sh`, `dpr`; `client.touch-mismatch` | [02 §1](02-consistency-signals.md) | — | 1 | Test case 02 §1 đạt |
| T21.5 | `client.state-changed` | [02 §2](02-consistency-signals.md) | — | 1 | Test case 02 §2 đạt |
| T21.6 | Ca `puppeteer-default` / `playwright-default` / `patchright` trong `bot-matrix.js`, nhãn có `tool`, bảng tín hiệu client theo `tool` | [02 §3](02-consistency-signals.md) | T21.3 | 1,5 | Có cảnh báo khi tỷ lệ `client.cdp` trên Puppeteer mặc định < 90% |
| T21.7 | Bộ đếm click dịch chuyển (client) + `behavior.click-teleport` | [03 §1](03-ai-agents.md) | — | 2,5 | Test case 03 §1 đạt, kể cả bàn phím / trình đọc màn hình / cảm ứng / phân trang |
| T21.8 | Chữ ký sai → `agent.signature-invalid`; `@authority` khớp host trong `site.origins`; `kind` + `req.bot.agent`; README agent | [03 §2–3](03-ai-agents.md) | — | 1,5 | Test case 03 §2–3 đạt |
| T21.9 | Mở rộng hai ma trận (ca agent chạy tay), chạy log-only 2 tuần, bật trọng số | §6 | Tất cả | 3 | DoD |
| | **Tổng** | | | **~14** | |

Thứ tự gợi ý: T21.1–T21.3 trước (bớt chặn nhầm và có công cụ đo theo nhóm), rồi mới bật các tín hiệu phát hiện mới, để đo được chúng đúng cách.

**Lịch thực tế** dài hơn tổng ngày công: sau khi code xong còn ≥ 2 tuần log-only trước khi bật trọng số (T21.9). Quyết định có làm luật màn hình hay không cần ≥ 4 tuần số liệu ([02 §1](02-consistency-signals.md)), nằm ngoài MVP2.1.

Ca agent trong ma trận bot (Browser Use, Skyvern, Claude for Chrome, Comet, ChatGPT agent) cần tài khoản / API key trả phí và **chạy tay** theo kịch bản cố định, không đặt cron như `bot-matrix.js`. Ghi `sessionId` rồi gắn nhãn `synthetic` với `tool` tương ứng.

## 6. Kiểm thử & Definition of Done

- **Unit test** (`node:test`): mọi tín hiệu mới; tìm nhị phân Private Relay (biên dải, IPv6); bộ đếm click dịch chuyển (hàm thuần nhận chuỗi sự kiện giả, kể cả chuyển trang); `@authority` với `X-Forwarded-Host` giả.
- **Ma trận người thật (bổ sung MVP2 §8)**, kỳ vọng `human` trừ ghi chú: iPhone bật Private Relay (nhiều người cùng IP relay); Brave (Shields chuẩn và Shields mạnh); Firefox bật `privacy.resistFingerprinting`; LibreWolf; Mullvad Browser (**tối đa `suspicious`**: VPN + múi giờ UTC); Safari iOS; in-app Facebook / Zalo / TikTok; điều hướng chỉ bằng bàn phím; NVDA / VoiceOver; macOS Voice Control / Windows Voice Access / Dragon NaturallySpeaking ("click Gửi", mouse grid) (**tối đa `suspicious`**); iPad dùng chuột / trackpad; Chrome DevTools giả lập thiết bị (**tối đa `suspicious`**); người dùng VDI / Remote Desktop click qua RDP (**tối đa `suspicious`**); bấm nút "+" số lượng 5 lần liền không rời chuột; bấm "Trang sau" qua 5 trang (tải lại cả trang) không động chuột; wizard checkout nhiều trang có nút "Tiếp tục" ở cùng vị trí.
- **Ma trận bot (bổ sung)**, kỳ vọng ít nhất `suspicious`: Browser Use (local và trên cloud); Skyvern; Playwright `page.click()` mặc định; puppeteer-extra-stealth giả UA iPhone trên Linux; trình duyệt anti-detect đổi fingerprint mỗi lần tải trang (ví dụ camoufox với cấu hình xoay); patchright trên AWS, điền form bằng `fill()`.
- **DoD**
  - [ ] Hai ma trận trên đạt trên `express-demo`. Riêng các ca hỗ trợ tiếp cận là điều kiện bắt buộc để bật trọng số.
  - [ ] Tín hiệu mới đã chạy log-only ≥ 2 tuần trên site thật; không tín hiệu nào > 1% (và ≥ 5 session) trên `human` có tương tác thật ở bất kỳ nhóm ≥ 200 session.
  - [ ] Số liệu tuần in được bảng theo nhóm ([01 §3](01-reduce-false-positives.md)).
  - [ ] `bot-client` vẫn ≤ 10 KB gzip; p95 `bot-server` vẫn < 20 ms khi đã nạp danh sách Private Relay.

## 7. Đã xét, không làm

| Cách | Vì sao không làm |
|---|---|
| So RTT tầng ứng dụng (WebSocket) với RTT tầng mạng (TCP / ICMP / 0trace) để lộ VPN / proxy (USENIX Security '24) | Cần ICMP và 0trace từ server (raw socket, quyền root), không hợp với package npm chạy trong backend của site. Chỉ bắt được proxy xa người dùng ≥ ~650 dặm: 36% lượt đo VPN dưới ngưỡng. Proxy dân cư gần người dùng thì lọt. Mạng vệ tinh có proxy tăng tốc gây gắn nhầm (nguồn chưa kiểm chứng) |
| Private Access Tokens / Privacy Pass | Cần bốn bên, trong đó Issuer (ví dụ Cloudflare) là bên duy nhất phát token. Site tự host không tự làm Issuer được. Xét lại nếu có Issuer công khai cho bên ngoài dùng |
| Tăng độ khó PoW | Solver native giải bài mặc định của Anubis (~2¹⁶ SHA-256) trong ~17 ms; một VM rẻ đủ "đào" clearance cho mọi site Anubis trong vài phút. Tăng độ khó chỉ làm khổ máy yếu của người thật. PoW giữ vai trò như [MVP2 03](../mvp2/03-challenge.md): tăng chi phí, cổng cho `unknown` / `suspicious`, không phải bằng chứng |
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
