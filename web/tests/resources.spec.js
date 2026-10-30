// @ts-check
// resources 资料库 集成用例（baseURL 由集成环境统一注入，默认 5173）
import { test, expect } from '@playwright/test'

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:5173'

test.describe('资料库 resources', () => {
  test('页面 200、分类标签与资料卡渲染', async ({ page }) => {
    const res = await page.goto(BASE + '/resources')
    expect(res.status()).toBe(200)
    await expect(page.locator('.tab').nth(0)).toBeVisible()
    await expect(page.locator('.res-card').nth(0)).toBeVisible()
    expect(await page.locator('.res-card').count()).toBeGreaterThanOrEqual(1)
  })

  test('分类筛选 + type 徽章存在', async ({ page }) => {
    await page.goto(BASE + '/resources')
    await page.locator('.tab', { hasText: '安全方案' }).click()
    const cards = await page.locator('.res-card').count()
    expect(cards).toBeGreaterThanOrEqual(1)
    await expect(page.locator('.b-type').nth(0)).toBeVisible()
  })

  test('搜索过滤', async ({ page }) => {
    await page.goto(BASE + '/resources')
    await page.locator('.search input').fill('安全')
    await page.locator('.search button').click()
    await expect(page.locator('.res-card').nth(0)).toContainText(/安全|预案/)
  })
})
