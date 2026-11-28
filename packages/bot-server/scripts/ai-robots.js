// 04 §1: sinh src/signals/ai-robots.json từ robots.json của ai.robots.txt (MIT). Chạy ở prepublishOnly → cập nhật theo bản phát hành.
import { writeFileSync } from 'node:fs'

const SRC = 'https://raw.githubusercontent.com/ai-robots-txt/ai.robots.txt/main/robots.json'
const res = await fetch(SRC)
if (!res.ok) throw new Error(`${SRC}: ${res.status}`)
// Bỏ khoá không phải tên agent (vd. `__usage_ai-training`) và đuôi phiên bản (`iaskspider/2.0`); gộp trùng không phân biệt hoa thường
const names = new Map()
for (const k of Object.keys(await res.json())) {
  const n = k.split('/')[0].trim()
  if (/^[a-z]/i.test(n)) names.set(n.toLowerCase(), n)
}
writeFileSync(new URL('../src/signals/ai-robots.json', import.meta.url), JSON.stringify([...names.values()].sort(), null, 1) + '\n')
console.log(`ai-robots.json: ${names.size} agent`)
