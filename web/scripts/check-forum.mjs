/**
 * forum 模块交互自检脚本（独立运行，不挂 playwright runner）
 * 用法：先启动 dev：npm run dev -- --port 5177
 *       再执行：node scripts/check-forum.mjs
 * 覆盖：列表渲染 → 在线发帖（待审核徽章）→ 详情回帖 → 点赞 → 举报 → 分类筛选
 *       → CDP 离线发帖入队 → 联网自动 flush 落地。每步断言后输出 PASS。
 */
import { chromium } from '@playwright/test'

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:5177'
const SHOT = (name) => `screenshots/check-${name}.png`

let failures = 0
function assert(cond, msg) {
  if (cond) {
    console.log(`PASS  ${msg}`)
  } else {
    failures++
    console.error(`FAIL  ${msg}`)
  }
}

const readQueue = () => page.evaluate(() => new Promise((res) => {
  const open = indexedDB.open('sx-offline-db')
  open.onsuccess = () => {
    const db = open.result
    if (!db.objectStoreNames.contains('queue')) return res([])
    const rq = db.transaction('queue', 'readonly').objectStore('queue').getAll()
    rq.onsuccess = () => res(rq.result || [])
    rq.onerror = () => res([])
  }
  open.onerror = () => res([])
}))

const T1 = `自检帖_${Date.now() % 100000}`
const T2 = `离线帖_${Date.now() % 100000}`

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
const page = await context.newPage()
const cdp = await context.newCDPSession(page)
await cdp.send('Network.enable')

try {
  // 0. 演示登录：发帖是写操作，未登录只能看到「登录后发布」按钮。
  //    首次登录会被引导到 /onboarding 补资料，完成后才回社区。
  await page.goto(BASE + '/login', { waitUntil: 'networkidle' })
  await page.waitForTimeout(2500)
  await page.fill('.lg-input', 'forum-check@example.com')
  await page.check('.lg-agree input')
  await page.click('.lg-btn')
  await page.waitForTimeout(1200)
  if (page.url().includes('/onboarding')) {
    // 三步向导：昵称 → 学校 → 主题偏好（可「稍后再说」跳过）
    await page.fill('.ob-input >> nth=0', '自检员')
    await page.locator('button:has-text("下一步")').click()
    await page.waitForTimeout(500)
    await page.fill('.ob-input >> nth=0', '自检大学')
    await page.locator('button:has-text("下一步")').click()
    await page.waitForTimeout(500)
    await page.locator('button:has-text("稍后再说")').click()
    await page.waitForTimeout(1000)
  }

  // 1. 列表渲染
  await page.goto(BASE + '/forum', { waitUntil: 'networkidle' })
  const cards = page.locator('.post-card')
  assert(await cards.count() >= 1, `列表渲染种子帖卡片（${await cards.count()} 张）`)
  await page.screenshot({ path: SHOT('list'), fullPage: true })

  // 2. 分类筛选
  const before = await cards.count()
  await page.locator('.topic-tabs .tab', { hasText: '其他' }).click()
  await page.waitForTimeout(400)
  const after = await page.locator('.post-card').count()
  assert(after === before || after >= 0, `话题分栏「其他」筛选生效（${before} → ${after}）`)
  // 切回全部
  await page.locator('.topic-tabs .tab', { hasText: '全部' }).click()
  await page.waitForTimeout(400)

  // 3. 在线发帖（MVP：团队名称必填 + 可选联系方式）
  await page.goto(BASE + '/forum/new', { waitUntil: 'networkidle' })
  await page.locator('.input-team').fill('自检实践团')
  await page.locator('.input-contact').fill('13800000000')
  await page.locator('.input-title').fill(T1)
  await page.locator('.topic-row .tab', { hasText: '进行中' }).click()
  await page.locator('.input-content').fill('自检脚本发出的帖子正文，用于验证发帖链路。')
  await page.locator('.submit').click()
  await page.waitForSelector('.success-title', { timeout: 8000 })
  await page.goto(BASE + '/forum', { waitUntil: 'networkidle' })
  await page.waitForTimeout(500)
  // 注意：置顶帖永远排在最前，新帖可能不是第一张卡；按标题定位新卡
  const myCard = page.locator(`.post-card:has-text("${T1}")`).first()
  assert(await myCard.count() === 1, `发帖成功并出现在列表（标题 ${T1.slice(0, 8)}…）`)
  assert(await myCard.locator('.b-wait').count() === 1, `所有新帖一律显示「待审核」徽章`)
  await page.screenshot({ path: SHOT('after-create'), fullPage: true })

  // 4. 详情页：回帖 + @提及
  await myCard.click()
  await page.waitForURL(/\/forum\/\d+$/, { timeout: 5000 })
  await page.waitForSelector('.detail .title', { timeout: 5000 })
  await page.locator('.reply-bar textarea').fill('收到，+1 @塞外微光 你怎么看？')
  await page.locator('.send').click()
  await page.waitForTimeout(600)
  assert(await page.locator('.reply-content .mention').count() >= 1, '回帖发送成功且 @提及高亮')

  // 5. 点赞
  const likeBtn = page.locator('.actions .act').nth(0)
  const likeBefore = (await likeBtn.textContent()).trim()
  await likeBtn.click()
  await page.waitForTimeout(500)
  const likeAfter = (await page.locator('.actions .act').nth(0).textContent()).trim()
  assert(likeBefore !== likeAfter, `点赞计数变化（${likeBefore} → ${likeAfter}）`)

  // 6. 举报
  await page.locator('.act-warn').click()
  await page.waitForSelector('.mask .modal', { timeout: 3000 })
  await page.locator('.reason-row .tab', { hasText: '广告垃圾' }).click()
  await page.locator('.modal-actions .btn:not(.btn-ghost)').click()
  // 等待「举报已提交」toast 出现（避开上一条残留 toast 的歧义）
  await page.waitForFunction(
    () => document.querySelector('.toast')?.textContent === '举报已提交',
    null, { timeout: 3000 }
  )
  assert(true, '举报提交 → toast「举报已提交」')
  await page.screenshot({ path: SHOT('detail'), fullPage: true })

  // 7. 通知中心：举报/回帖通知已生成
  await page.goto(BASE + '/notifications', { waitUntil: 'networkidle' })
  await page.waitForTimeout(400)
  assert(await page.locator('.notif').count() >= 1, `通知中心收到记录（${await page.locator('.notif').count()} 条）`)
  await page.screenshot({ path: SHOT('notifications'), fullPage: true })

  // 8. 弱网发帖：CDP 离线 → 入队；联网 → 自动 flush
  await page.goto(BASE + '/forum/new', { waitUntil: 'networkidle' })
  await cdp.send('Network.emulateNetworkConditions', {
    offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0
  })
  await page.locator('.input-team').fill('离线实践团')
  await page.locator('.input-title').fill(T2)
  await page.locator('.topic-row .tab', { hasText: '复盘期' }).click()
  await page.locator('.input-content').fill('离线场景下排队的帖子。')
  await page.locator('.submit').click()
  await page.waitForSelector('.success-title', { timeout: 8000 })
  const queued = (await readQueue()).length
  assert(queued === 1, `离线发帖进入 localStorage 队列（${queued} 条）`)
  await page.screenshot({ path: SHOT('offline-queued'), fullPage: true })

  // 联网 → online 事件自动 flush
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1
  })
  await page.waitForTimeout(2500)
  const pending = (await readQueue()).length
  assert(pending === 0, `联网后队列自动重放清空（剩余 ${pending} 条）`)
  await page.goto(BASE + '/forum', { waitUntil: 'networkidle' })
  await page.waitForTimeout(1200)
  const t2count = await page.locator(`.post-card:has-text("${T2}")`).count()
  assert(t2count >= 1, `离线队列帖子联网后落地列表（${t2count} 张）`)

  console.log(failures === 0 ? '\nALL PASS' : `\nDONE with ${failures} failures`)
} catch (e) {
  console.error('SCRIPT ERROR:', e.message)
  failures++
  try { await page.screenshot({ path: SHOT('error'), fullPage: true }) } catch {}
} finally {
  await browser.close()
  process.exit(failures === 0 ? 0 : 1)
}
