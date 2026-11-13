import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// 00 §9 DoD: hai package không import SDK của nền tảng nào.
const FORBIDDEN = /@shopify\/|@woocommerce\/|@bigcommerce\//

test('packages/* không phụ thuộc SDK nền tảng', () => {
  const root = new URL('../packages/', import.meta.url).pathname
  const files = readdirSync(root, { recursive: true })
    .filter((f) => !f.includes('node_modules') && !f.includes('dist') && /\.(js|mjs|json)$/.test(f))
  assert.ok(files.length > 0)
  for (const f of files) assert.doesNotMatch(readFileSync(join(root, f), 'utf8'), FORBIDDEN, f)
})
