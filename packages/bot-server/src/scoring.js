// ponytail: khung — chấm điểm thật (trọng số, họ, ngưỡng, thứ hạng type) làm ở 06.
// Luôn trả `human` để luồng beacon → store → onSessionChange chạy được end-to-end.
export function score(session, opts) {
  return { type: 'human', rank: 0, score: 0, reasons: [] }
}
