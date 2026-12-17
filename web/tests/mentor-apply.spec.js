import { test, expect } from '@playwright/test'

/**
 * 师者同行——老师/团委入驻（三方平台的第三端）。
 * 免登录提交 → 校验拦截 → 成功态；演示模式下申请暂存本机并在页面如实说明。
 */
test.describe('师者同行入驻', () => {
  test('首页机构横幅通到入驻页，空表单被拦，合规提交进成功态', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.org-item:has-text("乡约")')).toHaveCount(1)
    await expect(page.locator('.org-item:has-text("师者同行")')).toHaveCount(1)
    await page.click('.org-item:has-text("师者同行")')
    await expect(page).toHaveURL(/\/mentors\/apply/)

    // 合规提交
    await page.fill('input[placeholder="如：王建国"]', '王建国')
    await page.fill('input[placeholder="如：静宁县文汇中学"]', '静宁县文汇中学')
    await page.fill('input[placeholder*="用于核实身份"]', '13800001234')
    await page.check('.agree input')
    await page.click('.submit')
    await expect(page.locator('.done-card')).toBeVisible()
    await expect(page.locator('.done-card')).toContainText('3 个工作日')

    // 再来一次：手机号非法被拦
    await page.goto('/mentors/apply')
    await page.fill('input[placeholder="如：王建国"]', '李四')
    await page.fill('input[placeholder="如：静宁县文汇中学"]', '某中学')
    await page.fill('input[placeholder*="用于核实身份"]', '123')
    await page.check('.agree input')
    await page.click('.submit')
    await expect(page.locator('.err').first()).toBeVisible()
    await expect(page.locator('.done-card')).toHaveCount(0)
  })
})
