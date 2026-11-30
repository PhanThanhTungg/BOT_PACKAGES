// mvp3/02 §1–2 — C5b / C5c: kiểm tra `bx` của beacon leave và luật trên từng `bx`. Trọng số / họ ở scoring (06).
import { Ajv } from 'ajv'

const INT = ['mN', 'segN', 'jumpN', 'kN', 'kIntN', 'kHoldN', 'sN', 'scrEq', 'movZero', 'coalMax']
const NUM = ['stepCv', 'kIntMean', 'kIntStd', 'kHoldStd']
const RATIO = ['segStraight', 'sUniform']

// Validator riêng, không nằm trong schema chính: sai một trường thì chỉ bỏ `bx`, beacon vẫn xử lý.
// Khoá lạ bị bỏ, mọi khoá tuỳ chọn. Ajv mặc định (strictNumbers) không nhận NaN / Infinity
const check = new Ajv({ removeAdditional: true }).compile({
  type: 'object',
  additionalProperties: false,
  properties: Object.fromEntries([
    ...INT.map((k) => [k, { type: 'integer', minimum: 0 }]),
    ...NUM.map((k) => [k, { type: 'number', minimum: 0 }]),
    ...RATIO.map((k) => [k, { type: 'number', minimum: 0, maximum: 1 }]),
  ]),
})

/** `bx` của beacon → bản đã bỏ khoá lạ, hoặc null khi không có / sai kiểu / ngoài khoảng / rỗng (mN = kN = sN = 0). */
export function cleanBx(bx) {
  if (bx === undefined || !check(bx)) return null
  return bx.mN || bx.kN || bx.sN ? bx : null
}

/**
 * Ngưỡng xuất phát (02 §2). Chọn lại sau shadow (T3.4). `syntheticBrowsers`: null = mọi họ trình duyệt (shadow);
 * T3.4 đặt danh sách họ đã qua spike T3.3, `syntheticFields` giữ trường đã qua spike.
 */
export const BX_THRESHOLDS = Object.freeze({
  mouseSegN: 5,
  mouseStraight: 0.8,
  mouseStepCv: 0.1,

  syntheticMN: 50,
  syntheticRatio: 0.9,
  syntheticFields: ['scrEq', 'movZero'],
  syntheticBrowsers: null,

  typingN: 9,
  typingIntStd: 10,
  typingHoldStd: 2,
  typingHoldNeedsMouse: true,

  scrollN: 20,
  scrollUniform: 0.9,
})

// Nhánh thời gian giữ phím chỉ khi có chuột: bàn phím ảo (iOS) bắn keydown / keyup gần như cùng lúc
const holdUsable = (bx, t) => !t.typingHoldNeedsMouse || bx.mN > 0

/** Điều kiện "có dữ liệu" cho từng luật (06 §1 điều 2): `bx` này xét được luật đó. */
export function bxEvaluable(bx, t = {}) {
  t = { ...BX_THRESHOLDS, ...t }
  return {
    'behavior.robotic-mouse': bx.segN >= t.mouseSegN,
    'behavior.synthetic-input': bx.mN >= t.syntheticMN,
    'behavior.robotic-typing': bx.kIntN >= t.typingN || (holdUsable(bx, t) && bx.kHoldN >= t.typingN),
    'behavior.uniform-scroll': bx.sN >= t.scrollN,
  }
}

/**
 * Hàm thuần: một `bx` (đã qua cleanBx), họ trình duyệt (`toFeatures().ua.browser`),
 * bảng ngưỡng (ghi đè từng phần BX_THRESHOLDS) → id tín hiệu.
 * Khoá thiếu → luật cần khoá đó không dính (so sánh với undefined luôn false).
 */
export function bxSignals(bx, browser, thresholds = {}) {
  const t = { ...BX_THRESHOLDS, ...thresholds }
  const e = bxEvaluable(bx, t)
  const out = []

  const roboticMouse = e['behavior.robotic-mouse'] && bx.segStraight >= t.mouseStraight && bx.stepCv < t.mouseStepCv
  if (roboticMouse) out.push('behavior.robotic-mouse')

  const browserChecked = !t.syntheticBrowsers || t.syntheticBrowsers.includes(browser)
  const synthetic = t.syntheticFields.some((f) => bx[f] / bx.mN >= t.syntheticRatio)
  if (e['behavior.synthetic-input'] && browserChecked && synthetic) out.push('behavior.synthetic-input')

  const evenIntervals = bx.kIntN >= t.typingN && bx.kIntStd < t.typingIntStd
  const evenHolds = holdUsable(bx, t) && bx.kHoldN >= t.typingN && bx.kHoldStd < t.typingHoldStd
  if (evenIntervals || evenHolds) out.push('behavior.robotic-typing')

  if (e['behavior.uniform-scroll'] && bx.sUniform >= t.scrollUniform) out.push('behavior.uniform-scroll')
  return out
}
