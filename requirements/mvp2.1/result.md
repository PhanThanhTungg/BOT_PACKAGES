# MVP2.1 — Kết quả đối chiếu spec với code

> Kiểm ngày 28/11/2026 trên nhánh `refactor/bot-server-structure` (commit `ac2df75`). Đối chiếu [00](00-scope.md)–[03](03-ai-agents.md) với `packages/`, `examples/express-demo`, `test/`.
>
> Bằng chứng chạy trên máy hôm nay:
>
> - `npm test`: 336 test, 335 pass, 0 fail, 1 skip (`mongo-store`, thiếu `MONGO_URL`).
> - `npm run build`: `bot-client.mjs` 6.098 B gzip, `bot-client.js` 6.163 B gzip.
> - Build lại `bot-client` ở hai commit để đo phần MVP2.1 thêm vào: `3ae997a` (cuối MVP2) ra 4.553 B, `8aca954` (cuối code MVP2.1, trước MVP3) ra 5.040 B. MVP2.1 thêm **+487 B** gzip.
> - Tải danh sách iCloud Private Relay thật (`mask-api.icloud.com/egress-ip-ranges.csv`, 12 MB, 285.225 dòng, trong đó 243.363 dải IPv6). Định dạng `prefix,country,region,city,` đúng như spec. `rangeSet()` nạp hết trong 295 ms (chia khối, không chặn event loop một mạch) và tra 0,4 µs / IP. IP trong dải / ngoài dải, cả IPv4 lẫn IPv6, đều ra đúng.
> - `bot-matrix.js` chạy trên `localhost` với trọng số thật, Chrome 156, máy có GPU (GTX 1060), mạng dân cư. Chạy 1 lượt headless và 2 lượt `HEADED=1`. Kết quả ở [Ma trận bot](#ma-trận-bot-00-6). **Không** chạy trên domain public (T21.10 chưa có). Sau khi chạy đã trả `examples/express-demo/data/` về như cũ.

## Tóm tắt

| Phần | Trạng thái |
|---|---|
| Code package T21.1–T21.8 | **Xong.** Đủ 5 id mới, `TABLE` / `FAMILY` đúng, ba tín hiệu trực tiếp để trọng số 0 như 00 §3 yêu cầu |
| Unit test cho test case 01 / 02 / 03 | **Xong**, gần như đủ mọi dòng trong các bảng test case |
| Script mẫu `express-demo` (T21.3, T21.6, `login.html`) | **Xong** |
| Spike T21.7 (đo ngưỡng 24 / 50 / 300 px trên trình duyệt thật) | **Chưa làm.** Code đã viết trước spike (spec yêu cầu ngược lại) |
| T21.10 `express-demo` public | **Chưa làm.** Đang chờ domain + máy chủ |
| T21.0 mốc trên tag `mvp2-final` | **Chưa làm.** Chưa có tag, chưa có `baseline.md` |
| Ca có script của ma trận bot | **Có lần chạy local**, chưa ổn định ở chế độ có giao diện (2 ca trượt không đều). Chưa chạy trên domain public, chưa có mốc để so |
| Ma trận người thật, ca ghép, ca agent chạy tay | **Chưa chạy.** Đang chờ thiết bị, license, tài khoản agent |
| T21.11 + log-only 2 tuần + T21.9 phát hành minor | **Hoãn** theo quyết định ngày 28/11/2026 (làm MVP3 trước) |
| Phát hành npm | **Chưa.** Client `1.0.1`, server `1.0.0`. CHANGELOG để ở mục "Chưa phát hành" |

**Kết luận:** phần **code** của MVP2.1 (T21.1–T21.8) đã đủ và test đạt. **MVP2.1 chưa đạt Definition of Done**: chưa đạt mục nào trong 5 mục DoD, trừ mục "id có đủ ở mọi chỗ" và mục kích thước / tốc độ. Phần còn lại đều là đo trên môi trường thật, và theo trạng thái ghi ở [00](00-scope.md) đang được **hoãn có chủ đích** để làm MVP3 trước.

## Definition of Done (00 §6)

| Mục | Trạng thái | Ghi chú |
|---|---|---|
| Ma trận người thật, ca ghép và ca có script của ma trận bot đạt trên `express-demo` public; ca có script có id mới trong `reasons` mà ở mốc T21.0 thì không; ca agent chạy tay đã ghi và so với mốc | **Chưa** | Không có domain public (T21.10), không có mốc T21.0. Ca có script mới chạy trên `localhost`, xem [Ma trận bot](#ma-trận-bot-00-6). Ma trận người thật và ca ghép chưa chạy |
| Log-only ≥ 2 tuần trên site thật, không tín hiệu nào > 1% (và ≥ 5 session) trên nhóm đối chứng của nhóm ≥ 200 session | **Phải đợi** | Chưa có site thật (mục "Chưa chốt" ở 00 §5). T21.11 đang hoãn |
| Số liệu tuần in được bảng theo nhóm | **Đạt (code)** | `weekly-stats.js` có `controlGroup`, `controlTable` (theo `ua.browser`, `ua.os`, in-app, `asnKind`, `privateRelay`, 20 ASN nhiều nhất), ngưỡng 200 / 1% / 5, so với tuần trước, `--control`. Có test (`test/weekly-stats.test.js`). Chưa chạy trên dữ liệu thật: `data/features.jsonl` chỉ có 7 bản ghi cũ |
| Mọi id mới có trong `scoring.js`, bảng điểm MVP1 06 / MVP2 08 và `reasons.js` | **Đạt** | Cả 5 id có trong `TABLE`. `client.touch-mismatch` có trong `FAMILY` họ `ua`, `client.state-changed` họ `tamper`. Cả 5 có trong `reasons.js`. Bảng điểm: `ip.private-relay` ở MVP2 08, bốn id còn lại ở MVP1 06 |
| `bot-client` ≤ 10 KB gzip; p95 `bot-server` < 20 ms khi đã nạp Private Relay | **Đạt** (máy local) | 6,1 KB (MVP2.1 thêm 487 B, dưới mục tiêu 0,5 KB). Có test nạp lại 300 nghìn dải không chặn event loop > 20 ms, tra < 0,05 ms. Danh sách thật nạp 295 ms theo khối, tra 0,4 µs. Chưa đo p95 trên hạ tầng thật |

## Task (00 §5)

| # | Trạng thái | Ghi chú |
|---|---|---|
| T21.10 `express-demo` public | **Chưa làm**, phải đợi | Chờ domain + máy chủ + người deploy. Code demo đã sẵn: `ORIGINS` qua biến môi trường, `/internal/*` khoá bằng `LABEL_TOKEN` |
| T21.0 mốc `mvp2-final` | **Chưa làm** | `git tag` rỗng; không có `requirements/mvp2.1/baseline.md`. Spec đã ghi gắn lùi về `3ae997a`. Làm được ngay phần ca có script trên `localhost`. Phần cloud / Brave / Private Relay / chữ ký thật phải đợi T21.10 |
| T21.1 Private Relay | **Xong** | Xem [01](#01--bớt-chặn-nhầm) |
| T21.2 PoW theo IP | **Xong**, có một chỗ khác | Trần `CH_MAX` là 1.000.000, spec ghi 5.000.000 (xem [Làm khác](#làm-khác-spec)) |
| T21.3 `toFeatures()` + đo theo nhóm | **Xong** | |
| T21.4a thu `mtp` / `sw` / `sh` / `dpr` | **Xong** | |
| T21.4b `client.touch-mismatch` | **Xong** | Mới kiểm UA KaiOS 2.5, chưa kiểm UA KaiOS 3.x |
| T21.5 `client.state-changed` + `visitorHwChanged` | **Xong** | Chưa kiểm Brave có làm nhiễu `deviceMemory` không (spec ghi "kiểm tra khi code"). Code để lại việc này cho ma trận người thật T21.9 |
| T21.6 ca thư viện trong `bot-matrix.js` + bảng theo `tool` | **Xong** | |
| T21.7 click dịch chuyển | **Code xong, spike chưa làm** | Spec yêu cầu spike 1 ngày **trước khi code** để chốt ngưỡng. Code dùng nguyên ngưỡng của spec, có comment `ponytail: … chưa qua spike T21.7` trong `behavior.js` |
| T21.8 Web Bot Auth | **Xong** | |
| T21.11 log-only trên site thật | **Hoãn** | Chờ site thật |
| T21.9 ma trận mở rộng, log-only 2 tuần, phát hành minor | **Hoãn** | Chờ mọi mục ở trên |

## Đã làm đúng spec

### 01 — Bớt chặn nhầm

- **Private Relay** (`signals/ip-reputation.js`): tải `egress-ip-ranges.csv`, lưu cache vào `cacheDir`, có option `lists.privateRelay` (URL hoặc `false`). Đổi mỗi dải thành khoảng, sắp xếp, gộp các khoảng chồng nhau. IPv4 lưu bằng `Uint32Array`, IPv6 bằng `BigUint64Array` (64 bit cao, dải hẹp hơn /64 làm tròn ra /64). Tra bằng tìm nhị phân, không dùng `BlockList`. Parse theo khối, nhường event loop bằng `setImmediate`, dựng mảng mới xong mới thay mảng cũ. Tải lỗi thì coi như không phải relay. `ip.datacenter` không bao giờ đi cùng `ip.private-relay`.
- **IP relay** được miễn hoặc nới đủ các chỗ ở bảng 01 §1:
  - không đếm `rate.sessions-per-ip`, `rate.single-page-sessions`;
  - nới ×10 cho ingest, hạn mức beacon hỏng (`BAD_PER_MIN`) và `/bd/c`;
  - không ghi cờ `rate.ip-flood`;
  - không ghi / không gắn `honeypot.ip-ua`;
  - không đếm `api.burst-ip`, `auth.multi-key-ip`;
  - không đếm vào độ khó PoW;
  - không so ASN khi IP hiện tại là relay và session đã có `ip.private-relay` (`core/sessions.js`), hoặc clearance mang `relay: true` (`core/challenge.js`). Vẫn so UA.
- **PoW theo IP**: hai bộ đếm `solvedPerIp` (bước 10) và `solvedHumanPerIp` (bước 50). Không xét tuổi session. Hai lớp hạn mức: chung (×5, xét trước khi đọc store) và gốc. Lượt trả `retryAfter` chỉ tính hạn mức chung.
- **`toFeatures()` v2**: `ua.browser = 'brave'` khi `session.client.brave` (lấy từ `sec-ch-ua` của beacon `load` đầu), `privateRelay`, `mtp` / `sw` / `sh` / `dpr`. Hiện là v3 vì MVP3 đã thêm `bx`.
- **Đo theo nhóm**:
  - `express-demo` khai `demo.login-ok` trong `extraSignals` và gọi `addSignals()` khi `/api/login` thành công.
  - `featuresJob` nhận tham số `control` và luôn ghi session có tín hiệu đối chứng (`sampleRate = 1`).
  - Nhóm đối chứng trong `weekly-stats.js` gồm mọi `type`, cần có tương tác thật, và loại session có nhãn `bot` hoặc tín hiệu `honeypot.*` / `form.honeypot`.
- **README `bot-server`** có đủ hướng dẫn ở 01 §4: `skip` theo điều kiện hẹp nhất, ad-blocker chặn endpoint thì người thật thành `unknown` (chỉ challenge), Tor / Mullvad tối đa `suspicious`.

### 02 — Tín hiệu mâu thuẫn

- Client thu `mtp`, `sw`, `sh`, `dpr` (làm tròn 2 chữ số), server thêm vào `NUM`.
- `client.touch-mismatch`: điều kiện đúng như spec (iPhone / iPad, hoặc Android + Mobile, không có KAIOS, `mtp === 0`), họ `ua`.
- `client.state-changed`: so `hc` / `dm` / `mtp` của beacon `load` hiện tại với `session.client` ngay sau `mergeSession`, không đọc store thêm lần nào. Thiếu một bên thì bỏ qua. Không so `hc` khi beacon **đầu** có `client.brave`, nên bot thêm brand "Brave" ở beacon sau cũng không né được. Thuộc họ `tamper`.
- `visitorHwChanged` trong `featuresJob`: dùng `Map` trong RAM, cửa sổ 24 giờ, áp cả cho session không được chọn mẫu, không ghi `visitorId` vào bản ghi.
- `bot-matrix.js` có các ca `puppeteer-default`, `playwright-default`, `patchright`, `raw-cdp`. Nhãn `synthetic` có `tool`, `/internal/labels` kiểm `[\w-]{1,32}`. `weekly-stats.js` in bảng tín hiệu client theo `tool` và cảnh báo khi `client.cdp` < 90% trên Puppeteer / Playwright mặc định.

### 03 — AI agent

- **Click dịch chuyển** (`bot-client/src/behavior.js`):
  - chỉ đếm `pointerdown` trusted có `pointerType === 'mouse'` và `button === 0`;
  - `last` và `run` lưu trong `sessionStorage`, ghi lúc bấm và lúc `pagehide`;
  - cú nhảy là > 50 px, riêng move đầu của trang là > 300 px;
  - `back` bật khi có `mouseout` ra ngoài cửa sổ hoặc vào iframe / embed / object, `blur` của window, tab hiện lại, `pageshow` có `persisted`, `dragend`. Chỉ nhận sự kiện trusted, và chỉ miễn một lần;
  - khi SPA đổi route chỉ reset `ck` / `tp` / `tr`;
  - gửi trong cả beacon `leave` lẫn beacon `form`. Beacon `form` lấy số đếm rồi đặt về 0, nên không cộng đôi.
- Server: `clickCounters` cộng vào `session.counters` cả khi beacon `form` không có tín hiệu `form.*`. Luật `behavior.click-teleport` là `ck ≥ 3` và `tp / ck ≥ 0,8`, hoặc `tr ≥ 1`.
- `login.html` gọi `protectForms('#login')`.
- **Web Bot Auth**:
  - Chữ ký sai hoặc hết hạn → `agent.signature-invalid` rồi xét tiếp, không còn `ua.fake-good-bot`.
  - Agent đã biết mà thiếu `Signature*` → `agent.signature-invalid`, không gọi `onError`. Khoá lạ thì như không ký.
  - `@authority` / `@target-uri` chỉ thử các host trong `site.origins`: giữ port, scheme lấy từ chính mục trong `origins`, không bao giờ thử `Host`.
  - Site không khai `origins` thì không xét chữ ký, `onError` báo 1 lần / site. Chữ ký sai thì `onError` tối đa 1 lần / giờ / site.
  - Beacon nhận `origins` qua hàng đợi. Beacon tới endpoint khác domain thì xử lý như không ký.
- **Agent tự khai**: `kind: "agent"` trong `signature-agents.json`, `req.bot.agent` / `checkRequest().agent`. README có bảng gợi ý cho route nhạy cảm và ghi chú về Browserbase / Anchor.
- Danh sách agent: chỉ có ChatGPT agent, khớp kết quả kiểm ngày 27/11/2026 đã ghi trong 03 §3.
- CHANGELOG `bot-server` có mục "Thay đổi hành vi" về chữ ký sai và site không khai `origins`, đúng yêu cầu ở 00 §3.

## Ma trận bot (00 §6)

### Ca có script

Chạy `node bot-matrix.js` trên `localhost:3999` với trọng số thật (`express-demo` mặc định đặt `weights` 50 cho ba tín hiệu mới).

| Ca | Kỳ vọng | Headless | `HEADED=1` lượt 1 | `HEADED=1` lượt 2 |
|---|---|---|---|---|
| `patchright-5-clicks` (5 nút cách nhau > 300 px) | `behavior.click-teleport` | ĐẠT (`bot`) | ĐẠT (`suspicious`) | ĐẠT (`suspicious`) |
| `patchright-login-click` (form login gọn) | `behavior.click-teleport` | ĐẠT (`bot`) | **TRƯỢT** (`human`) | **TRƯỢT** (`human`) |
| `patchright-3-pages` (3 nút qua 3 trang) | `behavior.click-teleport` | ĐẠT (`bot`) | ĐẠT (`suspicious`) | **TRƯỢT** (`suspicious` chỉ nhờ `client.zero-window`) |
| `patchright-iphone-ua` (chỉ đổi UA, không `hasTouch`) | `client.touch-mismatch` | ĐẠT (`suspicious`) | ĐẠT (`suspicious`) | ĐẠT (`suspicious`) |
| `patchright-state-changed` (`hc` 2 → 4 → 8, ca tự dựng) | `client.state-changed` | ĐẠT (`bot`) | ĐẠT (`suspicious`) | ĐẠT (`suspicious`) |
| Hồi quy `patchright-fill` (chỉ ghi lại) | — | `bot` | `human` | `human` |

Đọc kết quả:

- **Lượt headless không chứng minh được gì cho tín hiệu mới.** `ua.headless` và `client.headless-renderer` đã đủ `bot` sẵn. Spec yêu cầu chạy `HEADED=1` vì lý do này.
- **Chế độ có giao diện chưa ổn định với ca click.** Bắt beacon thật của `patchright-login-click` thì thấy: có lượt client gửi `ck:3, tp:3, tr:1` (đạt), có lượt gửi `ck:3, tp:2, tr:0` (trượt). Ở lượt trượt, một lần bấm bị miễn vì `back` đã bật. Nhiều khả năng do một sự kiện của cửa sổ Chrome vừa hiện lên (focus / hiện tab / chuột thật của máy đi qua cửa sổ), nhưng **chưa xác định được sự kiện nào**. Form login gọn chỉ có đúng 3 lần bấm, nên mất 1 lần là trượt cả hai điều kiện (`tp / ck` = 0,67 và `tr` = 0). Đây là chỗ cần xem ở spike T21.7. Việc cần làm:
  - Nếu là do môi trường chạy (cửa sổ hiện ra trên desktop đang có người dùng): chạy `bot-matrix` trên máy riêng, không đụng chuột.
  - Nếu agent thật cũng có sự kiện này ngay khi mở cửa sổ: phần miễn `back` đang làm lọt agent trên form ≤ 3 lần bấm.
- **Request `/api/login` ngay sau submit thường chưa thấy tín hiệu.** Ở phần lớn các lượt, log cho thấy `/api/login` ra `human` rồi session mới lên `suspicious` sau đó. Spec đã ghi giới hạn này ("chắc chắn thấy ở request **kế tiếp**").
- `patchright-fill` ra `human` trên mạng dân cư là đúng như spec: ca này chỉ kỳ vọng `suspicious` khi chạy trên cloud.

### Ca agent chạy tay (Browser Use, Skyvern, Claude for Chrome, Comet, ChatGPT agent)

**Chưa chạy.** Phải đợi người phụ trách và ngân sách tài khoản trả phí (00 §5 "Chưa chốt"), và ca cloud cần T21.10.

## Ma trận người thật và ca ghép (00 §6)

**Chưa chạy trên thiết bị thật.** Hành vi **mô phỏng** đã có unit test:

| Nhóm ca | Mô phỏng bằng test |
|---|---|
| Private Relay nhiều người chung IP | `test/false-positives.test.js` |
| Brave (tắt Shields, khởi động lại, HTTP / HTTPS) | `test/consistency-signals.test.js` |
| KaiOS, điện thoại phím bấm Android, DevTools giả lập | `test/consistency-signals.test.js` (KaiOS mới có UA 2.5) |
| Bàn phím, trình đọc màn hình, cảm ứng, chuột phải, `<select>` / autofill, Back của chuột, Alt+Tab, iframe Stripe / PDF nhúng, SPA, nút "+", "Trang sau", kéo-thả, bfcache | `test/click-teleport.test.js` (chuỗi sự kiện giả) |
| Ca ghép "extension đổi UA + Remote Desktop" | `test/click-teleport.test.js` (theo bảng điểm: ra `bot`, đúng như 00 §3 đã báo trước) |

Ca ghép quyết định có phải chuyển `behavior.click-teleport` sang nhóm môi trường trọng số 40 hay không. Hiện **chưa có dữ liệu** để quyết định. Theo phương án dự phòng ở 00 §5, nếu tới T21.9 vẫn không kiểm được các ca thuộc nhóm rủi ro click thì phải chuyển.

Còn thiếu cả các ca chỉ thiết bị thật mới trả lời được: Safari 26 Advanced Fingerprinting Protection, LibreWolf, Firefox `resistFingerprinting`, in-app Facebook / Zalo / TikTok, Voice Control / Voice Access / Dragon, VDI / RDP, Wacom, Samsung DeX, BlueStacks, iPad + chuột.

## Làm khác spec

| Spec | Code | Đánh giá |
|---|---|---|
| 01 §2: trần `CH_MAX` 5 triệu ("bài `human` 50.000 → 3,2 triệu, gần trần") | `CH_MAX = 1_000_000` (commit `449a560`, "stop flagging real visitors as bots") | Chủ ý: giảm thời gian giải trên Android tầm trung. Hệ quả: bài `human` chạm trần sau ~×20 thay vì ×64. Bài `suspicious` gốc 500.000 chỉ còn tăng được ×2. Phần "Đánh đổi" ở 01 §2 không còn đúng số, và [MVP2 03 §1](../mvp2/03-challenge.md) cũng vẫn ghi "trần 5.000.000". **Nên cập nhật cả hai spec** |
| Ngoài MVP2.1: `behavior.untrusted-events` 80 → 60 (cùng commit) | `TABLE` | Không thuộc MVP2.1, nhưng đổi kết quả của các ca ghép có tín hiệu này. Đã ghi trong CHANGELOG, bảng điểm MVP1 06 đã khớp (60) |
| 00 §5: spike T21.7 làm **trước khi code** | Code trước, spike chưa làm | Ngưỡng 24 / 50 / 300 px chưa được kiểm trên Chrome / Firefox / Safari + trackpad. Kết quả trượt khi chạy có giao diện ở trên là một lý do để làm spike sớm |
| 03 §1: README **`bot-client`** ghi điều kiện `protectForms()` | `bot-client` không có README. Hướng dẫn nằm ở README `bot-server` (mục `protectForms()`) | Nội dung đủ, chỉ khác chỗ đặt. Trên npm, người chỉ cài `bot-client` sẽ không thấy |
| 02 §3: thêm `puppeteer`, `playwright`, `patchright` vào `devDependencies` | Dùng `puppeteer-core`, `playwright-core`, `patchright-core`, chỉ tới Chrome hệ thống (`CHROME=`) | Không tải trình duyệt kèm theo. Hợp lý, nhưng máy chạy cron phải có sẵn Chrome |
| 00 §6: ca puppeteer-extra-stealth giả UA iPhone | `patchright` + `newContext({ userAgent })`, không `hasTouch` | Spec đã cho phép cách này |
| 00 §6: ca anti-detect đổi fingerprint trong cùng tab | Ca tự dựng: `addInitScript` đổi `hardwareConcurrency` | Spec đã cho phép. Chưa thử công cụ anti-detect thật nào (việc của T21.0) |
| `bot-matrix.js` chỉ kiểm `patchright-login-click` | Còn chạy thêm `puppeteer-default-login-click` / `playwright-default-login-click` (chỉ ghi nhãn) | Thêm dữ liệu cho bảng theo `tool`, không ảnh hưởng gì |

## Chưa làm

- T21.10, T21.0 (tag `mvp2-final`, `baseline.md`), spike T21.7, T21.11, T21.9.
- Ma trận người thật (~30 ca), ca ghép, ca agent chạy tay.
- Kiểm UA thật của KaiOS 3.x. Kiểm Brave có làm nhiễu `deviceMemory` không.
- Thêm Browserbase / Anchor vào danh sách agent: chờ tài liệu của họ ghi giá trị `Signature-Agent` (03 §3).
- Quyết định luật màn hình và luật `visitorHwChanged`: cần ≥ 4 tuần số liệu, nằm ngoài MVP2.1.
- Phát hành npm. Theo 00 §3, bản đầu tiên chứa code MVP2.1 là bản shadow `1.0.x` của MVP3, với `bot-server` lên trước `bot-client`.

## Phải đợi

| Việc | Đợi gì |
|---|---|
| T21.10 → T21.0 (phần cloud / Brave / Private Relay / chữ ký thật) | Domain + máy chủ + người deploy |
| Ca agent chạy tay | Người phụ trách + ngân sách 5 tài khoản agent |
| Ma trận người thật | Thiết bị / license: Dragon, Voice Control / Voice Access, VDI, Wacom, KaiOS, điện thoại gập Android, iPad + chuột, DeX, NVDA / VoiceOver |
| T21.11 → log-only 2 tuần → T21.9 | Site thật: tên site, store, tín hiệu đối chứng, ước tính ≥ 200 session đối chứng / nhóm, người theo dõi số liệu tuần |
| Toàn bộ phần đo / phát hành | MVP3 làm trước (quyết định ngày 28/11/2026). T21.9 sẽ chấm thử chung với các tín hiệu MVP3 đã bật, và không phát hành trong khoảng 8 tuần quanh bản bật trọng số của MVP3 |

## Việc nên làm tiếp (không phải đợi ai)

1. Gắn tag `mvp2-final` lên `3ae997a`, rồi chạy các ca có script trên tag đó ở `localhost` để có phần mốc không cần domain.
2. Làm spike T21.7, bắt đầu bằng ca trượt ở trên: tìm sự kiện nào bật `back` khi cửa sổ có giao diện vừa mở.
3. Sửa 01 §2 và MVP2 03 §1 cho khớp `CH_MAX = 1.000.000`.
4. Thêm README ngắn cho `bot-client` (hoặc link sang README `bot-server`).
