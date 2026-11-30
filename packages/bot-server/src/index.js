// API công khai của @phanthanhtungg/bot-server (packages.md §5). Adapter Express ở subpath `/express`.
export { createBotServer } from './bot-server.js'
export { memoryStore } from './store/memory.js'
export { toFeatures } from './features.js'
// mvp3/06 §1: công cụ đo cổng bật (T3.7) chấm thử bằng đúng hàm luật / hàm điểm của package
export { bxSignals, bxEvaluable, BX_THRESHOLDS } from './signals/behavior-detail.js'
export { score } from './scoring.js'
// mvp4/02 §2: chấm thử nav.direct-entry với ngưỡng khác (T4.9)
export { navDirectEntry, NAV_THRESHOLDS } from './signals/client.js'
