// API công khai của @phanthanhtungg/bot-server (packages.md §5). Adapter Express ở subpath `/express`.
export { createBotServer } from './bot-server.js'
export { memoryStore } from './store/memory.js'
export { toFeatures } from './features.js'
// mvp3/06 §1: công cụ đo cổng bật (T3.7) chấm thử bằng đúng hàm luật / hàm điểm của package
export { bxSignals, bxEvaluable, BX_THRESHOLDS } from './signals/behavior-detail.js'
export { score } from './scoring.js'
