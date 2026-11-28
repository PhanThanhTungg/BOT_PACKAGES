import { init } from './index.js'

const d = document.currentScript?.dataset
if (d) {
  init({
    endpoint: d.endpoint,
    siteId: d.site,
    trapPath: d.trap,
    cookie: 'cookie' in d,
    challengePath: d.challenge,
    behaviorDetail: 'behaviorDetail' in d,
  })
}
