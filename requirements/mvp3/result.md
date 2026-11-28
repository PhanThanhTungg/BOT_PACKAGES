# MVP3 — Đối chiếu spec với code (28/11/2026)

> Kiểm tra trên nhánh `refactor/bot-server-structure`, commit `ac2df75`. Thay cho bản "kết quả đợt 1" (`db8619d`): giữ số đo cũ, cập nhật đường dẫn sau refactor và thêm các thay đổi từ đó tới nay.

## Tóm tắt

**MVP3 chưa đạt DoD.** Phần **code** làm được mà không cần thiết bị, site hay tài khoản ngoài đã xong:

- **T3.2a:** client thu `bx`.
- **T3.2b:** server kiểm tra `bx`, chấm luật shadow, lưu vào store và `features`.
- **T3.7:** công cụ đo cổng bật, nhãn `internal-human` có `visitorId`.

Mọi tín hiệu MVP3 vẫn **trọng số 0** (shadow). Chưa phát hành npm, chưa có ngày bắt đầu 2 tuần shadow. Mọi task còn lại (T3.1, T3.3 phần còn thiếu, T3.4, T3.5a, T3.5b, T3.6) đều **phải đợi** nguồn lực ngoài dev: domain public, site của bên vận hành, QA, thiết bị, tài khoản cloud browser / agent, hoặc dữ liệu shadow.

Test hiện tại:

- `npm test`: 336 test, 335 đạt, 0 lỗi, 1 bỏ qua. Bộ bỏ qua là test Mongo khi không có `MONGO_URL`.
- Test Mongo: lần này **không chạy lại**. Đợt 1 chạy riêng với `mongo:7` trong docker: 8/8 đạt.
- Build `bot-client`: **6098 B gzip** (ESM), **6163 B gzip** (IIFE). Ngân sách là 10 KB.

Tiến độ theo ước lượng ~23 ngày công ([00 §7](00-scope.md#task)): xong khoảng 8,5 ngày.

## 1. Trạng thái theo task

| Task | Trạng thái | Ghi chú |
|---|---|---|
| T3.1 Đo nền ma trận stealth | **Chưa làm, phải đợi** | Cần MVP2.1 T21.10 (`express-demo` public) và tài khoản cloud browser / agent |
| T3.2a Client thu `bx` | **Xong phần code.** Phần thiết bị thật phải đợi | Xem §2, §4 |
| T3.2b Server | **Xong** | Xem §2 |
| T3.3 Spike CDP | **Một phần** (số liệu headless) | Còn bản có giao diện, `ghost-cursor`, các ca người thật |
| T3.7 Công cụ đo cổng bật | **Xong phần code**, chưa chạy trên dữ liệu thật | Chưa có dữ liệu shadow |
| T3.5a Phát hành shadow `1.0.x` | **Chưa làm, phải đợi** | Tài liệu đã soạn; chờ T21.10, site của bên vận hành, người duyệt phát hành |
| T3.4 Chọn lại ngưỡng | **Chưa làm, phải đợi** | Cần ≥ 2 tuần shadow từ T3.5a, kết quả T3.3, thiết bị |
| T3.5b Bản minor bật trọng số | **Chưa làm, phải đợi** | Sau T3.4 |
| T3.6 Ma trận + DoD | **Chưa làm, phải đợi** | Sau T3.5b; mục "Không phải bot" thêm 4 tuần |

## 2. Đã làm (đối chiếu từng yêu cầu)

### T3.2a — Client (`bot-client`)

| Yêu cầu spec | Code | Đạt |
|---|---|---|
| Đặc trưng chuột (`mN`, `segN`, `segStraight`, `stepCv`, `jumpN`), phím (`kN`, `kIntN`, `kIntMean`, `kIntStd`, `kHoldN`, `kHoldStd`), cuộn (`sN`, `sUniform`), C5c (`scrEq`, `movZero`, `coalMax`). Welford O(1), listener `passive` | [detail.js](../../packages/bot-client/src/detail.js) | ✅ |
| `init({ behaviorDetail: true })`, mặc định tắt. Chỉ gắn listener khi có option **và** `consent()` không trả `false` / không ném lỗi | [index.js:81](../../packages/bot-client/src/index.js#L81) | ✅ |
| `bx` ở cấp ngoài cùng của beacon `leave` / `load-leave`, đặt lại mỗi page view | [index.js](../../packages/bot-client/src/index.js) | ✅ |
| Bản IIFE: `data-behavior-detail` | [iife.js](../../packages/bot-client/src/iife.js) | ✅ |
| Không đủ mẫu thì gửi 0, không `NaN` / `null`. Đồng hồ thô (mọi `timeStamp` phím là bội số 10 ms) thì `kIntN = kHoldN = 0` | [detail.js](../../packages/bot-client/src/detail.js) | ✅ |
| Unit test đặc trưng, ca consent, ca không có option | [behavior-detail.test.js](../../test/behavior-detail.test.js) (16 test) | ✅ |
| Kích thước ≤ 10 KB gzip cả bản; phần mới ~1,5 KB | Đợt 1 đo +981 B. Hiện 6098 / 6163 B | ✅ |
| Kiểm tra `steps` của Puppeteer, `mouse.wheel` có / không nghỉ | Đã đo trên Chrome headless (§3) | ✅ |
| Kiểm tra bàn phím ảo iPhone / Android, làm tròn `timeStamp` trên Tor / Firefox RFP, fixture chuột người thật | — | ❌ phải đợi thiết bị (§4) |

### T3.2b — Server (`bot-server`)

| Yêu cầu spec | Code | Đạt |
|---|---|---|
| Schema chính chỉ khai `bx: {}` | [core/payload.js:26](../../packages/bot-server/src/core/payload.js#L26) | ✅ |
| Validator riêng `cleanBx`: bỏ khoá lạ; số nguyên ≥ 0, số hữu hạn ≥ 0, khoảng [0, 1]; sai thì bỏ cả `bx`, beacon vẫn xử lý; bỏ `bx` rỗng | [signals/behavior-detail.js](../../packages/bot-server/src/signals/behavior-detail.js) | ✅ |
| Chỉ xét `bx` của beacon `leave` / `load-leave` | [core/beacons.js:141](../../packages/bot-server/src/core/beacons.js#L141) | ✅ |
| Hàm luật thuần export, nhận `bx`, họ trình duyệt, bảng ngưỡng: `bxSignals`, `bxEvaluable`, `BX_THRESHOLDS`, kèm `score` | [index.js](../../packages/bot-server/src/index.js) | ✅ |
| Shadow xét `synthetic-input` trên mọi họ trình duyệt và cả hai trường | `syntheticBrowsers: null`, `syntheticFields: ['scrEq', 'movZero']` | ✅ |
| Bốn id vào `TABLE` trọng số 0, họ `mouse` vào `FAMILY` | [scoring.js:33](../../packages/bot-server/src/scoring.js#L33) | ✅ |
| `mergeSession` nối `bx`, giữ 10 phần tử đầu: `memoryStore`, store mẫu MongoDB | [store/memory.js:58](../../packages/bot-server/src/store/memory.js#L58), [mongo-store/index.js:46](../../examples/mongo-store/index.js#L46) | ✅ |
| `toFeatures()` thêm `bx`, `featureVersion` 2 → 3 | [features.js](../../packages/bot-server/src/features.js) | ✅ |
| Test schema / store / luật của 02 | [behavior-detail-server.test.js](../../test/behavior-detail-server.test.js), [mongo-store.test.js](../../test/mongo-store.test.js) | ✅ |
| CHANGELOG (đổi hợp đồng store, tín hiệu shadow, "Thay đổi hành vi" của MVP2.1), README, [packages.md](../packages.md) | [CHANGELOG.md](../../packages/bot-server/CHANGELOG.md), [README.md](../../packages/bot-server/README.md) | ✅ |

### T3.7 — Công cụ đo cổng bật

| Yêu cầu spec | Code | Đạt |
|---|---|---|
| `labelStore.add` lưu `visitorId`, `autoLabel` truyền `visitorId` cho `internal-human` | [labels.js](../../examples/express-demo/labels.js) | ✅ |
| Số liệu tuần in điều 1 (hoặc "không đủ mẫu"), điều 2 (session xét được, số máy QA, tỷ lệ máy nhiều nhất, cận trên 3 / n), điều 4 (chấm chung cả bộ, cộng ba id MVP2.1 ở 50, in `sessionId` đổi sang `bot`, số session đủ 10 `bx`). Chấm lại bằng chính `bxSignals` | [weekly-stats.js](../../examples/express-demo/weekly-stats.js) | ✅ |
| Điều 3 (ma trận người thật) | Chỉ in nhắc ghi tay | ✅ (đúng spec: điều 3 không đo bằng script) |
| Chạy trên dữ liệu shadow | — | ❌ chưa có dữ liệu |

## 3. Kết quả "kiểm tra khi làm T3.2" (đo ở đợt 1, trên máy dev)

Môi trường: Chrome 156.0.8078.79 (Linux, headless), `puppeteer-core` 25.19.0, `patchright-core` 1.64.3, `express-demo` cục bộ. Script đo không nằm trong repo.

| Kiểm tra | Puppeteer headless mới | Puppeteer headless shell (cũ) | `patchright` headless |
|---|---|---|---|
| `outerHeight` / `innerHeight` | 580 / 600 | 580 / 600 | 720 / 720 |
| `mouse.move(…, { steps: 20 })`: số `pointermove` / số điểm mỗi lần | 20,2 / 20,2 (`coalMax` 1) | 20,2 / 20,2 | 20,2 / 20,2 |
| Khoảng thời gian giữa các `pointermove` | 16,5 ± 1,7 ms | 16,4 ± 2,3 ms | 16,5 ± 2,4 ms |
| 5 lần move dài kèm click: `segN` / `segStraight` / `stepCv` | 5 / 1 / 0 → `robotic-mouse` | như trái | như trái |
| Đoạn ngắn 100 px / 20 bước: `stepCv` | 0 | 0 | 0 |
| `scrEq` / `movZero` khi move có `steps` | 0 / 0 | 0 / 0 | 0 / 0 |
| `keyboard.type` không delay: `kIntStd` / `kHoldStd` | 0,29 / 0,17 ms → `robotic-typing` | 0,35 / 0,24 ms | 0,24 / 0,16 ms |
| `keyboard.type` delay cố định 120 ms | 1,03 / 0,77 ms → `robotic-typing` | 0,95 / 0,69 ms | 0,85 / 0,59 ms |
| `mouse.wheel` 30 lần không nghỉ | 29 `wheel`, `deltaY` giữ nguyên, 16,6 ± 0,6 ms, `sUniform` 1 | như trái | 29 `wheel`, 16,6 ± 1,4 ms, `sUniform` 1 |
| `mouse.wheel` 30 lần nghỉ cố định 50 ms | 52,4 ± 2,68 ms, `sUniform` 0 | 52,2 ± 2,82 ms, `sUniform` 0 | 52,7 ± 2,59 ms, `sUniform` 1 |

Kết luận:

- **Ngưỡng 5 điểm mỗi đoạn giữ nguyên.** Chrome không gộp sự kiện CDP.
- **`stepCv` của bot là 0, kể cả đoạn 100 px.** Chưa có `stepCv` của người thật để biết biên phía người.
- **Cuộn không nghỉ không bị cộng dồn `deltaY`.** Ca này bị bắt, không phải giới hạn đã biết như spec dự phòng.
- **Cuộn nghỉ cố định nằm sát ngưỡng** max(2 ms, 5%): lần chạy này 1/3 bị bắt. Test case "bot cuộn đều, vòng lặp nghỉ cố định → `uniform-scroll`" của 02 **chưa đạt ổn định**. Đề xuất cho T3.4: nới lên 8–10%, chỉ sau khi đo người thật với chuột bánh cuộn tự do.
- **Headless:** `scrEq` không bao giờ đếm (`outerHeight ≤ innerHeight`), `movZero` cũng 0. Trên headless `synthetic-input` hiện **không bắt được gì**. Dữ liệu đầu vào cho T3.3.

Chưa ghi các số này vào [02](02-behavior-detail.md). Spec yêu cầu "ghi lại cách đã chọn": làm khi chạy T3.3 / T3.4.

## 4. Làm khác spec

| Chỗ | Spec | Code | Lý do |
|---|---|---|---|
| Sự kiện được đếm | Không nói | Chỉ đếm sự kiện `isTrusted` | Sự kiện do script / extension dispatch đã có `behavior.untrusted-events`. Đếm cả loại này thì extension của người thật có thể đẩy họ vào `robotic-*`. CDP (Puppeteer, `patchright`, `ghost-cursor`) vẫn trusted nên vẫn được đo |
| `jumpN`, `movZero` | "giữa hai sự kiện liên tiếp" / "so với sự kiện trước" | So với `pointermove` trước (sự kiện, không phải điểm gộp) | Spec không nói rõ sự kiện hay điểm |
| Câu mô tả trong [reasons.js](../../examples/express-demo/reasons.js) | Thuộc T3.4 | Đã làm sẵn | Câu chữ không phụ thuộc ngưỡng |
| `express-demo` bật `data-behavior-detail` | Thuộc T3.5a | Đã bật trên cả 5 trang, gồm `qa.html` | Để máy QA sinh session `internal-human` có `bx` ngay khi phát hành |
| Unit test "chuỗi move của người" | Fixture ghi từ QA | Quỹ đạo tổng hợp (có `shortcut:` trong test) | Chưa có fixture thật, phải đợi QA |
| Tài liệu `bot-client` | README / CHANGELOG cho option | Option ghi ở [packages.md](../packages.md) và README / CHANGELOG của `bot-server`. `bot-client` không có README / CHANGELOG riêng | Repo chưa có hai file này cho client. Cần quyết trước T3.5a có thêm không |

## 5. Thay đổi sau đợt 1 có liên quan tới MVP3

Từ `db8619d` tới `ac2df75`:

- **Refactor `bot-server`** (`0ecadb2`, `bc331ed`, `9dcb252`, `945b56a`): `src/index.js` tách thành `src/bot-server.js` và `src/core/*`; module tín hiệu / store vào `signals/`, `store/`. Logic `bx` giữ nguyên, chỉ đổi chỗ:
  - Bỏ `bx`: `core/beacons.js`.
  - Schema chính: `core/payload.js`.
  - Luật: `signals/behavior-detail.js`.
  - `memoryStore`: `store/memory.js`.

  Link `index.js` trong [02 §1](02-behavior-detail.md#1-script-thu-đặc-trưng-beacon-leave) ("schema chính là một Ajv `compile` duy nhất… ([index.js]…)") nay **trỏ sai chỗ**: schema nằm ở `core/payload.js`.
- **Refactor `bot-client`** (`467c17e`, `7223293`): chỉ định dạng lại và đổi tên hàm. Test vẫn đạt. Build tăng nhẹ so với đợt 1 (6021 → 6098 B), vẫn trong ngân sách.
- **`fix(bot-server)` `449a560`**, ảnh hưởng tới điều 4 của cổng bật:
  - `behavior.untrusted-events` 80 → **60** (trực tiếp). Trước là `bot` một mình. Nay `untrusted-events` cộng một tín hiệu MVP3 bất kỳ (khác họ) là ≥ 100 → `bot`. Chấm thử điều 4 tự tính đúng vì dùng `score` của package. Cần lưu ý khi xem tay các session đổi sang `bot`: tổ hợp này là kịch bản mới.
  - Trần PoW, link bẫy bỏ fetch / XHR, beacon lệch phiên bản không tính vào hạn mức beacon hỏng: không liên quan trực tiếp tới `bx`, đã ghi trong CHANGELOG mục "Thay đổi hành vi".
- **Phiên bản:** `bot-server` 1.0.0, `bot-client` 1.0.1. Chưa tăng lên `1.0.x` của bản shadow. Không vi phạm `okVersion` (cùng minor).

## 6. Chưa làm / phải đợi

| Task / mục | Vì sao chưa làm | Đợi gì |
|---|---|---|
| **MVP2.1 T21.10:** `express-demo` public | Cần domain, máy chủ, người deploy: **chưa chốt** | Chốt hạ tầng. Code demo đã sẵn (`ORIGINS` qua biến môi trường, `/internal/*` khoá bằng `LABEL_TOKEN`). Ước lượng 1 ngày |
| **T3.1:** đo nền | Cloud browser / agent không vào được `localhost`. Tài khoản Browserbase / Steel / Stagehand / Browser Use **chưa chốt**. [bot-matrix.js](../../examples/express-demo/bot-matrix.js) **chưa có** kịch bản stealth của MVP3: `mouse.move` có `steps`, `wheel`, `rebrowser-patches`, `zendriver`, `botasaurus`, `ghost-cursor`, nhóm giữ riêng | T21.10 + tài khoản. Phần chạy cục bộ (`patchright`, `rebrowser-patches`, `zendriver`, `botasaurus`) viết được ngay, nhưng không đủ bảng nền. Phải đo **trước T3.5b** |
| **T3.2a, phần thiết bị thật:** bàn phím ảo iPhone / Android; mức làm tròn `timeStamp` trên Tor Browser / Firefox RFP; fixture chuột người thật | Thiết bị **chưa chốt** | Có thiết bị. Thiếu thì giữ `typingHoldNeedsMouse: true` (đã là mặc định) |
| **T3.3:** spike CDP, phần còn lại | Thiếu bản có giao diện (không mở cửa sổ trên máy dev), `ghost-cursor` chưa cài, ca người thật: Windows DPR 1,25 / 1,5, Wacom, máy ảo tablet input, Remote Desktop / VNC, Firefox, Safari | Phần bot có giao diện + `ghost-cursor`: làm được ngay trên máy có màn hình (~0,5 ngày). Phần người thật: đợi thiết bị |
| **T3.5a:** phát hành shadow | (1) Phát hành npm là thao tác ra ngoài, cần người duyệt. (2) Chờ T21.10 và chốt **site của bên vận hành** (tên site, store, người nâng package / sửa `mergeSession`). (3) Nhãn `visitorId` phải chạy trước ngày phát hành: code đã xong | Chốt site + T21.10. Thứ tự: `bot-server` **trước**, rồi `bot-client`. **Ngày phát hành = ngày bắt đầu đếm 2 tuần shadow** |
| **T3.7, phần dữ liệu thật** | Chưa có dữ liệu shadow. Site của bên vận hành dùng DB phải viết lại phép tính bằng aggregate (công cụ chỉ đọc JSONL của `express-demo`) | ≥ 1 tuần `features.bx` sau T3.5a. Bản aggregate làm khi biết store của site |
| **T3.4:** chọn lại ngưỡng, giới hạn `synthetic-input` theo trường / họ | Cần ≥ 2 tuần shadow, kết quả T3.3, thiết bị bắt buộc (Unikey / EVKey, OpenKey / GoTiếngViệt, KeePass + Remote Desktop, chuột bánh cuộn tự do) | ≥ 2 tuần sau T3.5a và **≥ 600 session `internal-human` từ ≥ 10 máy QA** cho mỗi luật. Nguồn lực QA **chưa chốt**: thiếu thì không bật được tín hiệu nào, MVP3 không đạt DoD |
| **T3.5b:** bản minor `1.1.0` bật trọng số | Phụ thuộc T3.4 | Ngay sau T3.4 |
| **T3.6:** ma trận người thật, ma trận bot, DoD | Phụ thuộc T3.1–T3.5b và thiết bị | Ma trận: ngay sau T3.5b. Mục "Không phải bot": thêm 4 tuần |
| Pháp lý xác nhận việc thu `bx` | Không phải việc của dev; người phụ trách **chưa chốt** | Không chặn DoD. Trước đó chỉ bật trên `express-demo` và site của bên vận hành |
| Ghi số đo §3 và cách đã chọn vào [02](02-behavior-detail.md); sửa link `index.js` trong 02 §1 | Chờ gộp cùng T3.3 / T3.4 | Làm được ngay nếu muốn |

## 7. Definition of Done

| Mục DoD ([00 §8](00-scope.md#8-kiểm-thử--definition-of-done)) | Trạng thái |
|---|---|
| Tỷ lệ phát hiện trên ma trận stealth đạt mục tiêu T3.1, có ít nhất một tín hiệu C5b / C5c được bật | ❌ Chưa có nền (T3.1), chưa bật tín hiệu nào |
| `express-demo` cài bản mới không cấu hình thêm: không lỗi; client không có `behaviorDetail` không gửi `bx` | ⚠️ Đạt trên code và test (cục bộ). Chưa kiểm trên bản npm vì chưa phát hành |
| Mỗi tín hiệu được bật có số liệu shadow và đã qua cổng bật | ❌ Chưa có shadow |
| C5c có bảng kết quả spike T3.3 | ⚠️ Mới có phần headless (§3) |
| `bot-client` đạt ngân sách §6 | ✅ 6098 / 6163 B gzip ≤ 10 KB |
| Tỷ lệ "Không phải bot" không tăng (4 tuần trước / 4 tuần sau T3.5b) hoặc thước đo thay thế | ❌ Chưa có T3.5b |
| Ma trận người thật không có ca nào lên `bot` (kể cả `click-teleport` = 50 trực tiếp) | ❌ Chưa chạy, thiếu thiết bị |

Bảng "Số liệu nền & mục tiêu" ở [00 §8](00-scope.md#8-kiểm-thử--definition-of-done) vẫn trống.

## 8. Cần quyết để đi tiếp

1. **Chốt nguồn lực** ở [00 §7](00-scope.md#nguồn-lực-cần-chốt): hạ tầng `express-demo` public (T21.10), site của bên vận hành, người phụ trách QA (600 session / 10 máy), thiết bị (iPhone / Android, máy Windows Unikey / EVKey, Mac OpenKey, KeePass + RDP, chuột bánh cuộn tự do, Windows DPR lẻ), tài khoản cloud browser / agent.
2. **Duyệt phát hành T3.5a** khi hai mục đầu đã chốt.
3. **Ngưỡng cuộn** (§3): giữ 5% cho shadow để có số liệu người thật, quyết ở T3.4.
4. Có thêm README / CHANGELOG riêng cho `bot-client` trước T3.5a không (§4).
5. Việc làm được ngay, không cần chờ ai: viết kịch bản stealth cục bộ cho T3.1 trong `bot-matrix.js`; phần spike có giao diện + `ghost-cursor` của T3.3 (cần máy có màn hình).
