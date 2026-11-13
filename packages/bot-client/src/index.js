let bot

/** packages.md §4. Thiếu endpoint / siteId thì không làm gì; mọi lỗi bị nuốt. */
export function init(opts = {}) {
  try {
    if (bot || !opts.endpoint || !opts.siteId) return bot
    // ponytail: khung — ID, beacon, SPA (01), tín hiệu (02), link bẫy (05) chưa có
    bot = { sessionId: null, visitorId: null, pageview() {} }
  } catch {}
  return bot
}
