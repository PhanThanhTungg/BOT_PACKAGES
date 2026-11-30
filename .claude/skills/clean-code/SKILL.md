---
name: clean-code
description: Use when writing, refactoring or reviewing any code in this repo (packages/bot-client, packages/bot-server, examples, test) — deciding whether to add a helper, abstraction, dependency, option or comment, naming things, handling errors, or checking a change is done.
---

# Clean code — nguyên tắc chung

**Code tốt nhất là code không phải viết.** Ngắn gọn, đọc một lần là hiểu, sửa được ở một chỗ.

Repo: JavaScript ESM thuần (không TypeScript), Node ≥ 22, npm workspaces. Hai package publish (`@phanthanhtungg/bot-client`, `@phanthanhtungg/bot-server`) là **thư viện**: mọi export, option, callback đều là API công khai.

## Thang quyết định (dừng ở bậc đầu tiên đủ dùng)

1. Có thật sự cần không? Spec trong `requirements/` không yêu cầu → không làm (option, config, "để sau dùng").
2. Repo đã có chưa? (`report`/`onError`, `sharedState`, `memoryStore` và interface `store`, `score`, `toFeatures`, `validate` Ajv trong `bot-server/src/core/payload.js`, `count` trong `store/shared-state.js`, `S('…')` ở client…) → dùng lại đúng như code xung quanh.
3. Stdlib / platform có sẵn? (`node:crypto` `hash`/`createHmac`/`timingSafeEqual`, `node:test`, `node:assert/strict`, `fetch`, `navigator.sendBeacon`) → dùng.
4. Dependency đã cài? (`ajv`, `lru-cache`, `rate-limiter-flexible`, `isbot`, `@maxmind/geoip2-node`) → dùng. **Không thêm dependency cho vài dòng code.** `bot-client` không có dependency runtime nào và bundle ≤ 10 KB gzip — giữ nguyên.
5. Viết phần tối thiểu chạy đúng.

## Quy tắc

| Chủ đề | Làm | Không làm |
|---|---|---|
| Đặt tên | Tên nói *cái gì*. Scope hẹp → tên ngắn (`r`, `s`, `c`), scope rộng → đủ nghĩa. Id tín hiệu theo dạng `nhóm.tên-gạch-ngang` (`client.cdp`, `ip.datacenter`) | `utils`, `helpers`, `common`, `manager`, `data2` |
| Hàm | Một việc, early return, đọc từ trên xuống. Quá ~40 dòng thì xem lại | Tham số `bool` khiến hàm làm hai việc khác nhau |
| Trình bày | Dòng ≤ ~120 ký tự; mỗi khai báo một dòng; dòng trống tách các bước của hàm; điều kiện dài → đặt tên bằng `const` (`const mature = …`) | Nhiều lệnh trên một dòng (`a; b`, `if (x) { a; b }`), `const a = 1, b = 2`, object / lời gọi dài trên một dòng |
| Abstraction | Lặp lần 3 mới tách. Interface chỉ khi có ≥ 2 implementation (vd `store`: memory / Redis / Mongo) | Class bọc hàm thuần, wrapper mỏng quanh lib đã cài, file mới cho một hàm dùng một chỗ |
| Option | Destructure kèm default ngay đầu hàm (`{ max = 100_000, ttl = DAY } = {}`), như `createBotServer` | Option không ai yêu cầu; object config lồng nhiều tầng |
| Dữ liệu | Giữ nguyên dạng platform đưa (object thuần, `Buffer`, chuỗi ISO); schema payload ở **một** chỗ (Ajv) | Viết lại kiểm tra kiểu tay cho thứ Ajv đã kiểm; chuyển qua lại giữa các object giống nhau |
| Lỗi | Thư viện **không ném lỗi ra khỏi đường xử lý beacon/middleware**: bắt và `report(e)` (→ `onError`). Callback của người dùng luôn bọc `try { await cb?.(…) } catch (e) { report(e) }`. Input hỏng (`JSON.parse`, base64) → trả `null`/`false` | Nuốt lỗi thật mà không `report`; vừa log vừa ném; lộ chi tiết lỗi ra response |
| Comment | Chỉ giải thích *tại sao*, một dòng; dẫn spec khi luật đến từ spec (`// mvp3/02 §1: …`) | Comment lặp lại code; code bị comment-out (xoá đi, đã có git) |
| Đường tắt | `// shortcut: <giới hạn>, <khi nào nâng cấp>` (bản cũ ghi `ponytail:` — giữ được, cái mới dùng `shortcut:`) | Đường tắt không ghi chú |
| Chuỗi ở client | Chuỗi nhạy cảm (tên API bị dò, tên global) bọc `S('…')` — `build.js` mã hoá lúc build | Chuỗi dò bot để trần trong `bot-client/src` |
| Xoá | Xoá dead code, export không ai dùng | Giữ "phòng khi cần" |

## API công khai = hợp đồng

- Thêm/đổi export, option, callback, id tín hiệu, trường payload → sửa `packages/bot-server/README.md`, ghi `CHANGELOG.md`, và cập nhật `examples/` đang dùng nó.
- Phá tương thích (đổi tên, đổi kiểu, bỏ option) → bump `major` khi publish. Tránh nếu thêm được mà không phá.
- Thứ không cần lộ ra thì đừng export; mỗi export mới phải có lý do (vd công cụ đo dùng chung hàm chấm).

## Ranh giới không bao giờ cắt

- Validate payload ở biên (Ajv `removeAdditional`, giới hạn `maxBodyBytes`, độ dài chuỗi), rate limit theo IP.
- So khớp chữ ký/HMAC bằng `timingSafeEqual`; secret không hard-code, không log.
- Không lưu/log PII thô vượt spec: UA/IP dùng dạng hash như code hiện có; tôn trọng consent của khách theo spec.
- `packages/*` không import SDK nền tảng (`@shopify/`, `@woocommerce/`…) — có test `no-platform-sdk` chặn.

## Checklist hoàn thành

- [ ] Mọi caller, test, fixture, example bị ảnh hưởng đã sửa theo
- [ ] Logic mới có nhánh/vòng lặp/parse/tín hiệu/điểm/bảo mật → có test nhỏ trong `test/*.test.js` (`node:test` + `assert/strict`, bảng dữ liệu như `scoring.test.js`)
- [ ] `npm test` xanh (thiếu `REDIS_URL` / `MONGO_URL` thì test Redis/Mongo bị skip, pass giả — nói rõ khi báo cáo)
- [ ] Chạm `bot-client` → `npm run build` pass, không vượt 10 KB gzip
- [ ] Chạm API công khai → README / CHANGELOG / examples đã cập nhật
- [ ] Diff không chứa code thừa: đọc lại, xoá được dòng nào thì xoá
- [ ] Commit theo skill **commit**
