// @ts-check
import { test, expect } from '@playwright/test'

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:5173'
const SHOT = (name) => `screenshots/${name}.png`

test.describe('AI 材料助手', () => {
  test('页面：200、模式徽章、空态、chips 与免责声明', async ({ page }) => {
    const res = await page.goto(BASE + '/ai')
    expect(res.status()).toBe(200)
    await expect(page).toHaveTitle(/AI/)
    // 模式徽章（本地知识库模式）
    await expect(page.locator('.mode-badge')).toHaveText('本地知识库模式')
    // 空态引导 + 至少 4 个建议问题 chips（知识库异步加载，先等首个 chip 出现再计数）
    await expect(page.locator('.empty')).toBeVisible()
    await expect(page.locator('.chip').first()).toBeVisible()
    expect(await page.locator('.chip').count()).toBeGreaterThanOrEqual(4)
    // 免责声明存在
    await expect(page.locator('.disclaimer')).toBeVisible()
    await page.screenshot({ path: SHOT('ai-page'), fullPage: true })
  })

  test('提问：命中知识库条目并带来源标注', async ({ page }) => {
    await page.goto(BASE + '/ai')
    await page.locator('.ai-input input').fill('申报书怎么写')
    await page.locator('.ai-input .send').click()
    // AI 气泡出现，且带来自知识库来源标注与「仅供参考」小字
    await expect(page.locator('.msg.ai .b-source', { hasText: '来自知识库' }).first()).toBeVisible()
    await expect(page.locator('.msg.ai .b-note', { hasText: '仅供参考' }).first()).toBeVisible()
  })

  test('建议问题：点 chip 立即收到回答', async ({ page }) => {
    await page.goto(BASE + '/ai')
    const before = await page.locator('.msg.ai').count()
    await page.locator('.chip', { hasText: '安全预案要点' }).click()
    await expect(page.locator('.msg.ai').nth(before)).toContainText('安全')
  })
})
