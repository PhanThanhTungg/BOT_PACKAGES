# MVP3 — Kết quả triển khai đợt 1 (28/11/2026)

## Tóm tắt

Đợt này làm hết phần **code** của MVP3 không cần thiết bị, site hay tài khoản ngoài:

- **T3.2a:** client thu `bx`.
- **T3.2b:** server kiểm tra `bx`, chấm luật shadow, lưu vào store và features.
- **T3.7:** công cụ đo cổng bật và nhãn `visitorId`.

Đợt này cũng chạy được các mục "kiểm tra khi làm T3.2" làm được bằng Chrome trên máy dev (Puppeteer, `patchright`), cùng một phần dữ liệu cho spike T3.3 (chỉ headless).

Mọi tín hiệu MVP3 vẫn **trọng số 0** (shadow). Chưa phát hành npm. Toàn bộ test đạt:

- `npm test`: 334 đạt, 0 lỗi, 1 bỏ qua. Bộ bỏ qua là test Mongo khi không có `MONGO_URL`.
- Test Mongo chạy riêng với `mongo:7` trong docker: 8/8 đạt.

Tiến độ theo ước lượng 23 ngày công của [00 §7](00-scope.md#task):

- Phần code đã xong tương đương khoảng 8,5 ngày (T3.2a trừ phần thiết bị thật, T3.2b, T3.7).
- Phần còn lại cần thiết bị, site public, tài khoản cloud browser / agent, hoặc phải chờ ≥ 2 tuần dữ liệu shadow.

## 1. Đã làm

### T3.2a — Client (`bot-client`)

| Việc | File |
|---|---|
| Module thu đặc trưng: chuột (`mN`, `segN`, `segStraight`, `stepCv`, `jumpN`), phím (`kN`, `kIntN`, `kIntMean`, `kIntStd`, `kHoldN`, `kHoldStd`), cuộn (`sN`, `sUniform`), C5c (`scrEq`, `movZero`, `coalMax`). Welford O(1), listener `passive` + `capture` | [detail.js](../../packages/bot-client/src/detail.js) |
| Option `init({ behaviorDetail: true })`. Chỉ gắn listener khi có option **và** `consent()` không trả `false` / không ném lỗi. `bx` gửi ở cấp ngoài cùng của beacon `leave` / `load-leave`, đặt lại ở mỗi page view | [index.js](../../packages/bot-client/src/index.js) |
| Bản IIFE: thuộc tính `data-behavior-detail` | [iife.js](../../packages/bot-client/src/iife.js) |
| Không đủ mẫu thì gửi 0, không bao giờ `NaN` / `null`. Đồng hồ thô (mọi `timeStamp` phím là bội số của 10 ms) thì gửi `kIntN = kHoldN = 0` | [detail.js](../../packages/bot-client/src/detail.js) |
| 16 unit test, gồm mọi ca unit của [02 §Test case](02-behavior-detail.md#test-case), ca consent và ca không có option | [behavior-detail.test.js](../../test/behavior-detail.test.js) |

Kích thước: bản build tăng từ 5040 lên **6021 B gzip** (+981 B, spec ước 1,5 KB), dưới ngân sách 10 KB ([00 §6](00-scope.md#6-yêu-cầu-phi-chức-năng-bổ-sung)).

**Cách hiểu đã chọn** (spec không nói rõ):

- **Chỉ đếm sự kiện `isTrusted`.** Sự kiện do script hoặc extension dispatch đã có `behavior.untrusted-events`. Đếm cả loại này thì extension của người thật có thể đẩy họ vào `robotic-*`. Puppeteer / `patchright` / `ghost-cursor` đi qua CDP nên sự kiện của chúng vẫn trusted và vẫn được đo.
- **`jumpN`, `movZero` so với `pointermove` trước** (sự kiện, không phải điểm gộp).

### T3.2b — Server (`bot-server`)

| Việc | File |
|---|---|
| Schema chính khai `bx: {}`. Validator riêng `cleanBx`: bỏ khoá lạ; kiểm số nguyên ≥ 0, số hữu hạn ≥ 0 và khoảng [0, 1]. Sai thì bỏ cả `bx`, beacon vẫn xử lý. `bx` rỗng (`mN = kN = sN = 0`) không lưu. Chỉ xét `bx` của beacon `leave` / `load-leave` | [behavior-detail.js](../../packages/bot-server/src/signals/behavior-detail.js), [index.js](../../packages/bot-server/src/index.js) |
| Hàm luật thuần `bxSignals(bx, browser, thresholds)` với ngưỡng xuất phát `BX_THRESHOLDS`, cùng `bxEvaluable` (điều kiện "có dữ liệu" của cổng bật). Đều export từ package, cùng với `score`. `synthetic-input` xét trên mọi họ trình duyệt (`syntheticBrowsers: null`); T3.4 chỉ cần đặt `syntheticBrowsers` / `syntheticFields` | [behavior-detail.js](../../packages/bot-server/src/signals/behavior-detail.js) |
| Bốn id vào `TABLE` với `[0, trực tiếp]`; họ `mouse` vào `FAMILY` | [scoring.js](../../packages/bot-server/src/scoring.js) |
| `mergeSession` nối `bx`, giữ 10 phần tử đầu: `memoryStore` và store mẫu MongoDB (`$slice` + `$concatArrays`) | [store-memory.js](../../packages/bot-server/src/store/memory.js), [mongo-store/index.js](../../examples/mongo-store/index.js) |
| `toFeatures()` thêm `bx`; `FEATURE_VERSION` 2 → 3 | [features.js](../../packages/bot-server/src/features.js) |
| 10 test: schema, luật, ngưỡng khác cho kết quả khác, họ `mouse`, chấm chung typing + scroll, đầu-cuối qua `collect()`, 12 page view + 1 `bx` rỗng → 10 phần tử. Thêm 1 test MongoDB | [behavior-detail-server.test.js](../../test/behavior-detail-server.test.js), [mongo-store.test.js](../../test/mongo-store.test.js) |
| Tài liệu: CHANGELOG (mục "Đổi hợp đồng store" và tín hiệu shadow), README (`behaviorDetail`, `featureVersion` 3), [packages.md](../packages.md) (option `behaviorDetail`) | [CHANGELOG.md](../../packages/bot-server/CHANGELOG.md), [README.md](../../packages/bot-server/README.md) |

### T3.7 — Công cụ đo cổng bật và nhãn `visitorId`

| Việc | File |
|---|---|
| `labelStore.add` lưu `visitorId`; `autoLabel` truyền `visitorId` cho nhãn `internal-human` | [labels.js](../../examples/express-demo/labels.js) |
| `weekly-stats.js` in thêm mục "MVP3 — cổng bật". **Điều 1:** nhóm ≥ 200 session đối chứng, hoặc dòng "không đủ mẫu". **Điều 2:** session xét được, số máy QA, tỷ lệ của máy nhiều nhất, số ca dính, cận trên 3 / n, đạt / không. **Điều 3:** nhắc ghi tay. **Điều 4:** chấm chung với trọng số của cả bản phát hành, cộng ba id MVP2.1 ở mức 50; in `sessionId` đổi sang `bot` và số session có đủ 10 `bx`. Luật chấm lại bằng chính `bxSignals` của package | [weekly-stats.js](../../examples/express-demo/weekly-stats.js) |
| Tuỳ chọn dòng lệnh: `--bx-thresholds '{"mouseStepCv":0.12}'`, `--bx-weights '{…}'`, `--mvp21-enabled` | như trên |
| 4 test (điều 1, 2, 4, nhãn `visitorId`) | [weekly-stats.test.js](../../test/weekly-stats.test.js), [labels.test.js](../../test/labels.test.js) |

### Làm sẵn cho bước sau (rẻ, không phụ thuộc gì)

- `express-demo` bật `data-behavior-detail` trên mọi trang, gồm `qa.html` để máy QA sinh session `internal-human` có `bx`. Đây là một phần của T3.5a.
- Câu mô tả bốn id trong [reasons.js](../../examples/express-demo/reasons.js). Spec xếp việc này vào T3.4, nhưng câu chữ không phụ thuộc ngưỡng.

### Sửa lỗi có sẵn

[examples/mongo-store/package.json](../../examples/mongo-store/package.json) khai `@phanthanhtungg/bot-server ^0.1.0`, không khớp workspace `1.0.0`. Vì vậy `npm install` đi tải bản 0.1.1 từ GitHub Packages, bị lỗi 401 khi không có token, và repo không cài được. Đã đổi thành `^1.0.0` và bỏ mục khoá tương ứng trong `package-lock.json`.

## 2. Kết quả "kiểm tra khi làm T3.2" đo được trên máy dev

Môi trường: Google Chrome 156.0.8078.79 (Linux, headless), `puppeteer-core` 25.19.0, `patchright-core` 1.64.3, chạy trên `express-demo` cục bộ. Lấy payload bằng cách bọc `sendBeacon`. Script đo không nằm trong repo.

| Kiểm tra | Puppeteer headless mới | Puppeteer headless shell (cũ) | `patchright` headless |
|---|---|---|---|
| `outerHeight` / `innerHeight` | 580 / 600 | 580 / 600 | 720 / 720 |
| `mouse.move(…, { steps: 20 })`: số `pointermove` / số điểm (`getCoalescedEvents`) mỗi lần | 20,2 / 20,2 (`coalMax` 1) | 20,2 / 20,2 | 20,2 / 20,2 |
| Khoảng thời gian giữa các `pointermove` | 16,5 ± 1,7 ms (theo khung hình) | 16,4 ± 2,3 ms | 16,5 ± 2,4 ms |
| 5 lần move dài kèm click: `segN` / `segStraight` / `stepCv` | 5 / 1 / 0 → `robotic-mouse` | như trái | như trái |
| Đoạn ngắn 100 px / 20 bước: `stepCv` | 0 (toạ độ nguyên, không bị làm tròn) | 0 | 0 |
| `scrEq` / `movZero` khi move có `steps` | 0 / 0 | 0 / 0 | 0 / 0 |
| `keyboard.type` không delay: `kIntStd` / `kHoldStd` | 0,29 / 0,17 ms → `robotic-typing` | 0,35 / 0,24 ms | 0,24 / 0,16 ms |
| `keyboard.type` delay cố định 120 ms: `kIntStd` / `kHoldStd` | 1,03 / 0,77 ms → `robotic-typing` | 0,95 / 0,69 ms | 0,85 / 0,59 ms |
| `mouse.wheel` 30 lần **không nghỉ** | 29 `wheel`, `deltaY` giữ nguyên, 16,6 ± 0,6 ms, `sUniform` 1 → `uniform-scroll` | như trái | 29 `wheel`, 16,6 ± 1,4 ms, `sUniform` 1 |
| `mouse.wheel` 30 lần **nghỉ cố định 50 ms** | 52,4 ± **2,68** ms, `sUniform` **0** | 52,2 ± 2,82 ms, `sUniform` 0 | 52,7 ± **2,59** ms, `sUniform` **1** |

Kết luận và cách đã chọn:

- **Ngưỡng 5 điểm mỗi đoạn giữ nguyên.** `steps: 20` cho đủ 20 điểm, Chrome không gộp sự kiện CDP (`coalMax` 1).
- **`stepCv` của bot là 0, kể cả đoạn 100 px**, nên ngưỡng 0,1 có biên rộng phía bot. Chưa có `stepCv` của người thật để biết biên phía người: cần dữ liệu shadow.
- **Cuộn không nghỉ không bị cộng dồn `deltaY`** (Chrome căn theo khung hình, chỉ mất 1 / 30 sự kiện), nên ca này bị bắt. Ca này không phải giới hạn đã biết.
- **Cuộn có nghỉ cố định nằm sát ngưỡng.** Độ lệch chuẩn khoảng thời gian (2,6–2,8 ms) xấp xỉ ngưỡng max(2 ms, 5% × 52 ms = 2,6 ms), lần chạy này ra 1/3 bị bắt. Test case "bot cuộn đều, vòng lặp nghỉ cố định → `uniform-scroll`" của 02 **chưa đạt ổn định với ngưỡng xuất phát**. Đề xuất cho T3.4: nới lên khoảng 8–10% trung bình, **chỉ sau khi** có số liệu người thật với chuột bánh cuộn tự do (MX MagSpeed), vì nới ngưỡng thì nhóm này dễ bị dính hơn.
- **Headless:** `outerHeight ≤ innerHeight` nên `scrEq` không bao giờ được đếm, đúng như 02 §1 dự đoán. `movZero` cũng bằng 0 (CDP điền `movementX/Y`). Vậy trên headless, `synthetic-input` hiện **không bắt được gì**. Đây là dữ liệu đầu vào cho T3.3; spike vẫn cần chạy bản có giao diện và `ghost-cursor`.

Đề xuất ghi các số trên vào [02](02-behavior-detail.md) khi chạy T3.3 / T3.4, vì spec yêu cầu "ghi lại cách đã chọn". Đợt này chưa sửa 02.

## 3. Chưa làm

| Task / mục | Lý do chưa làm | Khi nào làm được |
|---|---|---|
| **T3.2a, phần thiết bị thật:** bàn phím ảo iPhone / Android (bỏ được điều kiện `mN > 0` không); mức làm tròn `event.timeStamp` trên Tor Browser / Firefox `resistFingerprinting`; fixture chuột của người thật cho unit test (hiện dùng quỹ đạo tổng hợp, có ghi `shortcut:` trong test) | Cần thiết bị và trình duyệt thật; nguồn lực "iPhone và Android thật" **chưa chốt** ([00 §7](00-scope.md#nguồn-lực-cần-chốt)) | Khi có thiết bị. Thiếu thiết bị thì giữ điều kiện `mN > 0` (đã là mặc định, `typingHoldNeedsMouse: true`) |
| **MVP2.1 T21.10:** `express-demo` public | Cần domain, máy chủ và người deploy, đều **chưa chốt** | Khi chốt hạ tầng. Ước lượng 1 ngày |
| **T3.1:** đo nền ma trận stealth | Cần T21.10 (cloud browser / agent không vào được `localhost`) và tài khoản Browserbase / Steel / Stagehand / Browser Use (**chưa chốt**). Phải đo **trước T3.5b** | Ngay sau T21.10 và khi có tài khoản. Các ca chạy cục bộ (`patchright`, `rebrowser-patches`, `zendriver`, `botasaurus`) làm được sớm hơn nhưng không đủ bảng nền |
| **T3.5a:** phát hành bản shadow `1.0.x` lên npm | (1) Phát hành là thao tác ra ngoài, cần người duyệt; (2) phụ thuộc T21.10 và việc chốt **site của bên vận hành** (tên site, store, người nâng package / sửa `mergeSession`); (3) nhãn `internal-human` có `visitorId` phải chạy trước ngày phát hành (code đã xong). README / CHANGELOG / packages.md đã soạn; chưa tăng số phiên bản | Khi chốt site của bên vận hành và T21.10. Thứ tự: `npm run publish:server` **trước**, rồi `publish:client`. **Ngày phát hành là ngày bắt đầu đếm 2 tuần shadow** |
| **T3.3:** spike dấu vết input CDP | Đã có số liệu headless (mục 2). Còn thiếu bản có giao diện (không chạy trên máy dev để khỏi mở cửa sổ trên màn hình người dùng), `ghost-cursor` (chưa cài), và các ca người thật: Windows DPR 1,25 / 1,5, bút Wacom, máy ảo tablet input, Remote Desktop / VNC, Firefox, Safari. Thiết bị **chưa chốt** | Khi có máy Windows DPR lẻ và thiết bị trỏ tuyệt đối. Phần bot có giao diện + `ghost-cursor` làm được ngay trên máy có màn hình (~0,5 ngày) |
| **T3.7, phần chạy trên dữ liệu thật** | Code xong, test bằng dữ liệu giả. Chưa có dữ liệu shadow. Site của bên vận hành dùng DB phải viết lại cùng phép tính bằng aggregate (công cụ chỉ đọc JSONL của `express-demo`) | Sau T3.5a, khi có ≥ 1 tuần `features.bx`. Bản aggregate làm khi biết store của site đó |
| **T3.4:** chọn lại ngưỡng, giới hạn `synthetic-input` theo trường / họ trình duyệt | Cần ≥ 2 tuần shadow từ T3.5a, kết quả T3.3, và thiết bị bắt buộc: Unikey / EVKey, OpenKey, KeePass + Remote Desktop, chuột bánh cuộn tự do (**chưa chốt**) | ≥ 2 tuần sau T3.5a, và khi đủ **600 session `internal-human` từ ≥ 10 máy QA** (nguồn lực QA **chưa chốt**; thiếu thì không bật được tín hiệu nào, [00 §7](00-scope.md#nguồn-lực-cần-chốt)). Cần xem lại ngưỡng cuộn (mục 2) |
| **T3.5b:** bản minor `1.1.0` bật trọng số | Phụ thuộc T3.4 | Ngay sau T3.4 |
| **T3.6:** ma trận người thật và ma trận bot, DoD | Phụ thuộc T3.1–T3.5b và thiết bị. Mục "Không phải bot" cần thêm 4 tuần sau T3.5b | Phần ma trận: ngay sau T3.5b. DoD đóng sau 4 tuần |
| Pháp lý xác nhận việc thu `bx` | Không phải việc của dev; người phụ trách **chưa chốt** | Không chặn DoD. Trước đó chỉ bật trên `express-demo` và site của bên vận hành |

## 4. Cần quyết để đi tiếp

1. **Chốt bốn dòng nguồn lực** ở [00 §7](00-scope.md#nguồn-lực-cần-chốt): hạ tầng `express-demo` public (T21.10), site của bên vận hành, người phụ trách QA (600 session / 10 máy), thiết bị iPhone / Android.
2. **Duyệt phát hành T3.5a** khi hai dòng đầu đã chốt.
3. **Ngưỡng cuộn** (mục 2): giữ 5% cho shadow để có số liệu người thật, rồi quyết ở T3.4.
