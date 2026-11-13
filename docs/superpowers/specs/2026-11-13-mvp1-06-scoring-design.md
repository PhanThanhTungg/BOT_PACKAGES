# MVP1/06 — Chấm điểm & phân loại: thiết kế ngắn

Spec: [requirements/mvp1/06-scoring.md](../../../requirements/mvp1/06-scoring.md). Đã duyệt 2026-11-13.

## Mục đích
Gộp tín hiệu của một session thành một nhãn (`getVerdict()` / `onSessionChange`) để bên dùng gắn cờ đơn hàng; luật nhóm / họ chống gắn nhầm người thật.

## Không làm
Tín hiệu MVP2+ (`ip.*`, `client.tz-*`, `extraSignals`); đổi luồng `classify` / `raiseType` / `getVerdict` (đã có, đúng spec).

## Cách làm (đã chọn — chỉ một cách hợp lý: viết lại `score()` trong `scoring.js`, luồng giữ nguyên)
- Bảng `id → [trọng số, nhóm]` và map `id → họ` trong `scoring.js`. `opts.weights` ghi đè trọng số; `opts.thresholds` gộp với mặc định `{ bot: 70, suspicious: 40, direct: 40, directFamilies: 2 }`.
- Gộp họ (max mỗi họ) → `score = min(100, Σ)`, `directScore` chỉ tính tín hiệu trực tiếp có trọng số > 0. Phân loại theo 5 dòng của spec; trả `{ type, rank, score, reasons }`.
- Hạng: human 0 < suspicious 1 < declared-bot 2 < bot 3 < good-bot 4 ([mvp2/07](../../../requirements/mvp2/07-infra-scale.md)).
- **Quyết định của Claude:** id không có trong bảng → trọng số `weights[id] ?? 0`, nhóm môi trường, họ riêng (không bao giờ một mình mở khoá `bot`).
- **Test:** `test/scoring.test.js` — bảng ví dụ (trừ dòng cần `ip.datacenter`) và test case của spec; ca đổi nhãn / nhãn không hạ qua `createBotServer`.
