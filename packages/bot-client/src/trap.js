// 05 §Cơ chế 2: link bẫy ẩn, cách ẩn ngẫu nhiên mỗi page view. Không cách nào bấm nhầm được (không dùng opacity).
const A = 'rel="nofollow" aria-hidden="true" tabindex="-1"'
const HIDE = [
  (a) => `<a ${a} style="position:absolute;left:-9999px;top:auto">&#8203;</a>`,
  (a) => `<a ${a} style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap">&#8203;</a>`,
  (a) => `<div style="position:absolute;width:0;height:0;overflow:hidden"><a ${a}>&#8203;</a></div>`,
]

export const trapHtml = (href, r = Math.random()) =>
  HIDE[Math.floor(r * HIDE.length)](`href="${href.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}" ${A}`)
