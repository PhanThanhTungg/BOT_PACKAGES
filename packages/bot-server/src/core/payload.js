import { createRequire } from 'node:module'
import { Ajv } from 'ajv'
import { UUID_RE } from './net.js'

const [MAJOR, MINOR] = createRequire(import.meta.url)('../../package.json').version.split('.').map(Number)

const ID = { type: 'string', pattern: UUID_RE }

// 03 bước 3 — payload 01 §6.
// ponytail: `signals` để tự do (signals/client.js chỉ đọc khoá đã biết, tự kiểm kiểu; body ≤ maxBodyBytes);
// liệt kê khoá nếu có chỗ lưu nguyên signals
export const validate = new Ajv({ removeAdditional: true }).compile({
  type: 'object',
  additionalProperties: false,
  required: ['v', 'siteId', 'type', 'visitorId', 'sessionId', 'pageviewId'],
  properties: {
    v: { type: 'string', pattern: '^\\d+\\.\\d+\\.\\d+$' },
    siteId: { type: 'string', minLength: 1, maxLength: 128 },
    type: { type: 'string', enum: ['load', 'leave', 'load-leave', 'form'] },
    visitorId: ID,
    sessionId: ID,
    pageviewId: ID,
    path: { type: 'string', maxLength: 2048 },
    referrerHost: { type: 'string', maxLength: 253 },
    nav: { type: 'string', enum: ['navigate', 'reload', 'back_forward', 'prerender'] }, // mvp4/02 §1
    signals: { type: 'object' },
    bx: {}, // mvp3/02 §1: kiểm tra riêng (cleanBx) — sai thì chỉ bỏ bx, không bỏ cả beacon
  },
})

// packages.md §6: cùng major, minor hiện tại và 2 bản trước
export const okVersion = (v) => {
  const [major, minor] = v.split('.').map(Number)
  return major === MAJOR && minor <= MINOR && minor >= MINOR - 2
}

export const parse = (body) => {
  try { return JSON.parse(body) } catch { return null }
}
