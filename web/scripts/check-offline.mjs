// 离线队列端到端测试：
// 1) 离线 → enqueue 两次（同一逻辑动作，同 idempotencyKey）→ 断言入队去重 pendingCount===1
// 2) 恢复在线 → 自动/手动 flush → 断言域层 handler 只被调用一次（幂等键去重生效），队列清空
import { chromium } from '@playwright/test'

const BASE = 'http://127.0.0.1:5175'

const browser = await chromium.launch()
const context = await browser.newContext()
const page = await context.newPage()

await page.goto(BASE + '/', { waitUntil: 'networkidle' })

// 注册域层 handler（test.submit），记录重放调用
await page.evaluate(() => {
  window.__submissions = []
  window.__offlineHandlers = window.__offlineHandlers || {}
  window.__offlineHandlers['test.submit'] = (payload) => window.__submissions.push(payload)
})

// —— 离线 ——
await context.setOffline(true)
const r1 = await page.evaluate(() =>
  window.__offlineTest.enqueue({ type: 'test.submit', payload: { title: '实践投稿', idempotencyKey: 'idem-demo-1' } })
)
const r2 = await page.evaluate(() =>
  window.__offlineTest.enqueue({ type: 'test.submit', payload: { title: '实践投稿(重复点击)', idempotencyKey: 'idem-demo-1' } })
)
const cnt = await page.evaluate(() => window.__offlineTest.pendingCount())
console.log('离线入队 →', r1, r2, '| pendingCount =', cnt)

// —— 恢复在线 ——
await context.setOffline(false)
await page.evaluate(() => window.dispatchEvent(new Event('online')))
await page.waitForTimeout(400)
const flushed = await page.evaluate(async () => await window.__offlineTest.flush())
const subs = await page.evaluate(() => window.__submissions)
const pending = await page.evaluate(() => window.__offlineTest.pendingCount())
console.log('flush →', flushed, '| submissions =', subs.length, '| pending =', pending)

const pass = cnt === 1 && subs.length === 1 && pending === 0
console.log(pass ? 'PASS' : 'FAIL')
await browser.close()
process.exit(pass ? 0 : 1)
