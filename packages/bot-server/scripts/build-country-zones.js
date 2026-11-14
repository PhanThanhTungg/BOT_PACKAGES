// mvp2/01 §4: sinh data/country-zones.json (quốc gia → zone IANA) từ zone.tab của tzdata (public domain).
// Chạy lại khi nâng Node / tzdata: node scripts/build-country-zones.js [đường dẫn zone.tab]
import { readFileSync, writeFileSync } from 'node:fs'

const src = process.argv[2] ?? '/usr/share/zoneinfo/zone.tab'
const out = {}
let skipped = 0
for (const line of readFileSync(src, 'utf8').split('\n')) {
  if (!line || line.startsWith('#')) continue
  const [cc, , zone] = line.split('\t')
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone }) // zone ICU của Node không biết thì server cũng không tính được offset
  } catch {
    skipped++
    continue
  }
  ;(out[cc] ??= []).push(zone)
}
const sorted = Object.fromEntries(Object.keys(out).sort().map((cc) => [cc, out[cc].sort()]))
writeFileSync(new URL('../data/country-zones.json', import.meta.url), JSON.stringify(sorted) + '\n')
console.log(`country-zones.json: ${Object.keys(sorted).length} quốc gia, bỏ ${skipped} zone ICU không biết`)
