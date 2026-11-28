import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'

const LIMIT = 10 * 1024 // 00 §7: ≤ 10 KB gzip
// mvp2/02 §3: S('…') → XOR với khoá theo phiên bản + base64. shortcut: khoá nằm ngay trong bundle — chỉ chặn mức grep,
// trình duyệt không giữ được bí mật nào (BotD đã công khai danh sách này); đổi khoá mỗi phiên bản.
const KEY = 'bd' + JSON.parse(readFileSync('package.json', 'utf8')).version
const xor = (bytes) => bytes.map((b, i) => b ^ KEY.charCodeAt(i % KEY.length))
const encode = (s) => Buffer.from(xor([...Buffer.from(s)])).toString('base64')
const DECODE = `const K=${JSON.stringify(KEY)};` +
  'export const S=(b)=>[...atob(b)].map((c,i)=>String.fromCharCode(c.charCodeAt(0)^K.charCodeAt(i%K.length))).join(\'\')'

const strings = {
  name: 'strings',
  setup(b) {
    b.onLoad({ filter: /[\\/]src[\\/]s\.js$/ }, () => ({
      loader: 'js',
      contents: DECODE,
    }))
    b.onLoad({ filter: /[\\/]src[\\/][^\\/]+\.js$/ }, async (a) => ({
      loader: 'js',
      contents: (await readFile(a.path, 'utf8')).replace(/\bS\('([^'\\]*)'\)/g, (_, s) => `S('${encode(s)}')`),
    }))
  },
}
const common = {
  bundle: true,
  minify: true,
  target: 'es2020',
  sourcemap: false,
  logLevel: 'warning',
  plugins: [strings],
}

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
