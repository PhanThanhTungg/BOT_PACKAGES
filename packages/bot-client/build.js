import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const LIMIT = 10 * 1024 // 00 §7: ≤ 10 KB gzip
const common = { bundle: true, minify: true, target: 'es2020', sourcemap: false, logLevel: 'warning' }

await build({ ...common, entryPoints: ['src/index.js'], format: 'esm', outfile: 'dist/bot-client.mjs' })
await build({ ...common, entryPoints: ['src/iife.js'], format: 'iife', outfile: 'dist/bot-client.js' })

for (const f of ['dist/bot-client.mjs', 'dist/bot-client.js']) {
  const n = gzipSync(readFileSync(f)).length
  console.log(`${f}: ${n} B gzip`)
  if (n > LIMIT) {
    console.error(`${f} vượt ${LIMIT} B gzip`)
    process.exitCode = 1
  }
}
