// @ts-check
import { test, expect } from '@playwright/test'

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:5173'

test.describe('新人专区 newcomer', () => {
  test('首两段结构完整：六问、两种形式、组队四步', async ({ page }) => {
    const res = await page.goto(BASE + '/newcomer')
    expect(res.status()).toBe(200)
    await expect(page).toHaveTitle(/新人/)

    await expect(page.locator('.toc a')).toHaveCount(12)
    await expect(page.locator('#understand')).toBeVisible()
    await expect(page.locator('#understand .fact')).toHaveCount(6)
    await expect(page.locator('#understand .form-card')).toHaveCount(2)
    await expect(page.locator('#start .qs-card')).toHaveCount(2)
    await expect(page.locator('#start .qs-steps li')).toHaveCount(4)

    await expect(page.locator('#understand')).toContainText('一分钟看懂')
    await expect(page.locator('#start')).toContainText('刚知道要组队')
  })

  test('页内导航能跳到拆出的段落，移动端不横向溢出', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(BASE + '/newcomer')

    await page.locator('.toc a', { hasText: '先搞懂' }).click()
    await expect(page).toHaveURL(/#understand$/)
    await expect(page.locator('#understand')).toBeInViewport()

    await page.locator('.toc a', { hasText: '刚知道' }).click()
    await expect(page).toHaveURL(/#start$/)
    await expect(page.locator('#start')).toBeInViewport()

    const overflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(1)

    const columns = await page.locator('#understand .fact-grid').evaluate(el =>
      getComputedStyle(el).gridTemplateColumns.split(' ').length)
    expect(columns).toBe(1)
  })
})
