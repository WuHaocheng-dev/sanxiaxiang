/**
 * ai 模块交互自检脚本（独立运行，不挂 playwright runner）
 * 用法：先启动 dev：npm run dev -- --port 5180
 *       再执行：node scripts/check-ai.mjs
 * 覆盖：模式徽章 → 输入发问命中知识库（含「来自知识库」来源标注）
 *       → 点建议 chip 收到回答 → 免责声明与仅供参考小字存在。
 */
import { chromium } from '@playwright/test'

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:5180'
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

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
const page = await context.newPage()

try {
  // 1. 打开 /ai：模式徽章 + 空态 + 建议 chips
  await page.goto(BASE + '/ai', { waitUntil: 'networkidle' })
  const badge = page.locator('.mode-badge')
  assert(await badge.isVisible(), '模式徽章渲染')
  const badgeText = (await badge.textContent()).trim()
  assert(badgeText === '本地知识库模式', `当前为本地知识库模式（「${badgeText}」）`)
  assert(await page.locator('.empty').isVisible(), '空态引导渲染')
  assert(await page.locator('.chip').count() >= 4, `建议问题 chips ≥4（${await page.locator('.chip').count()} 个）`)
  await page.screenshot({ path: SHOT('ai-empty'), fullPage: true })

  // 2. 输入发问「申报书怎么写」→ 命中知识库条目
  await page.locator('.ai-input input').fill('申报书怎么写')
  await page.locator('.ai-input .send').click()
  await page.locator('.msg.ai .b-source', { hasText: '来自知识库' }).first().waitFor({ timeout: 5000 })
  const firstAnswer = await page.locator('.msg.ai').nth(0).textContent()
  assert(firstAnswer.includes('来自知识库'), '发问命中知识库条目并带来源标注')
  assert(await page.locator('.msg.ai .b-note', { hasText: '仅供参考' }).count() >= 1, 'AI 气泡带「仅供参考」小字')
  console.log(`      命中条目：${(await page.locator('.msg.ai .b-source').first().textContent()).trim()}`)

  // 3. 点建议 chip「安全预案要点」→ 立即收到回答
  const aiCountBefore = await page.locator('.msg.ai').count()
  await page.locator('.chip', { hasText: '安全预案要点' }).click()
  await page.locator(`.msg.ai >> nth=${aiCountBefore}`).waitFor({ timeout: 5000 })
  const chipAnswer = await page.locator('.msg.ai').nth(aiCountBefore).textContent()
  assert(chipAnswer.includes('安全'), '点击建议 chip 后收到新回答')

  // 4. 免责声明存在
  assert(await page.locator('.disclaimer').isVisible(), '页面底部免责声明渲染')
  await page.screenshot({ path: SHOT('ai-chat'), fullPage: true })

  console.log(failures === 0 ? '\nALL PASS' : `\nDONE with ${failures} failures`)
} catch (e) {
  console.error('SCRIPT ERROR:', e.message)
  failures++
  try { await page.screenshot({ path: SHOT('ai-error'), fullPage: true }) } catch {}
} finally {
  await browser.close()
  process.exit(failures === 0 ? 0 : 1)
}
