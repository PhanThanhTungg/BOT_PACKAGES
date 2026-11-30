import test from 'node:test'
import assert from 'node:assert/strict'
import { score } from '@phanthanhtungg/bot-server'
import { gpuMismatch, loadSignals } from '../packages/bot-server/src/signals/client.js'
import { uaFeatures } from '../packages/bot-server/src/features.js'

// mvp4/03 §1 — GPU lệch nền tảng (C3e)
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const IPAD_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'
const LINUX = 'Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
const M2 = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)'
const NVIDIA = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)'

const CASES = [
  [WIN, M2, true],
  [MAC, M2, false],
  [WIN, 'ANGLE (Parallels, Parallels Display Adapter (WDDM) Direct3D11 vs_5_0 ps_5_0, D3D11)', false],
  [WIN, 'Google SwiftShader', false],
  [WIN, 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', false],
  [WIN, 'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)', false],
  [WIN, 'ANGLE (Qualcomm, Adreno (TM) 690 Direct3D11 vs_5_0 ps_5_0, D3D11)', false], // Windows on ARM
  [WIN, 'Adreno (TM) 640', true],
  [WIN, NVIDIA, false],
  [MAC, NVIDIA, true],
  [MAC, 'Mali-G78', true],
  [ANDROID, 'Adreno (TM) 740', false],
  [ANDROID, M2, true],
  [ANDROID, NVIDIA, true],
  [IPHONE, 'Apple GPU', false],
  [IPHONE, 'WebKit WebGL', false],
  [IPHONE, 'Adreno (TM) 740', true],
  [IPAD_DESKTOP, 'Apple GPU', false], // iPad chế độ máy tính
  [LINUX, 'Mali-G52 (Panfrost)', false], // bo mạch ARM chạy Linux: người thật
  [WIN, '', false],
  [WIN, undefined, false],
]

test('gpuMismatch: bảng luật 03 §1', () => {
  for (const [ua, renderer, want] of CASES) assert.equal(gpuMismatch(uaFeatures(ua), renderer), want, `${ua.slice(13, 40)} × ${renderer}`)
})

test('loadSignals sinh client.gpu-mismatch; cùng client.platform-mismatch chỉ tính một lần (họ ua)', () => {
  const ids = loadSignals({ renderer: M2, platform: 'MacIntel' }, { 'user-agent': WIN })
  assert.ok(ids.includes('client.gpu-mismatch') && ids.includes('client.platform-mismatch'))
  const weights = { 'client.gpu-mismatch': 50 }
  const both = score({ signals: Object.fromEntries(ids.map((id) => [id, 1])) }, { weights })
  const gpu = score({ signals: { 'client.gpu-mismatch': 1 } }, { weights })
  assert.equal(both.score, gpu.score)
  assert.equal(score({ signals: { 'client.gpu-mismatch': 1 } }).score, 0) // shadow
})
