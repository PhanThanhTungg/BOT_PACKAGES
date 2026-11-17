import test from 'node:test'
import assert from 'node:assert/strict'
import { trapHtml } from '../packages/bot-client/src/trap.js'

const variants = [0, 0.4, 0.8].map((r) => trapHtml('/x/s/1', r))

test('3 cách ẩn khác nhau, không cách nào dùng opacity', () => {
  assert.equal(new Set(variants).size, 3)
  for (const v of variants) {
    for (const part of ['href="/x/s/1"', 'rel="nofollow"', 'aria-hidden="true"', 'tabindex="-1"']) assert.ok(v.includes(part), `${v} thiếu ${part}`)
    assert.ok(!v.includes('opacity'))
  }
  const has = (s) => variants.filter((v) => v.includes(s)).length
  assert.equal(has('clip-path:inset(50%)'), 1)
  assert.equal(has('top:-9999px'), 1)
  assert.equal(has('left:-'), 0) // trang RTL: phần tràn sang trái cuộn được → thanh cuộn ngang
  assert.equal(variants.filter((v) => v.includes('width:0;height:0;overflow:hidden')).length, 1)
})

test('href có ký tự HTML → được escape, không phá thẻ', () => {
  const v = trapHtml('/x/a"b<c/1', 0)
  assert.ok(!v.includes('"b<c'))
  assert.ok(v.includes('a&quot;b&lt;c'))
})
