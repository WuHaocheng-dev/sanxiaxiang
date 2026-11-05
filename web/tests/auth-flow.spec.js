import { test, expect } from '@playwright/test'

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173'

/** 注入演示登录态（与既有测试一致的 mock key） */
async function mockLogin(page) {
  await page.addInitScript(() => {
    localStorage.setItem('sx:mock-user', JSON.stringify({ id: 'mock-user-001', email: 'tester@stu.demo.edu.cn' }))
  })
}

test.describe('登录 / 注册真流程', () => {
  test('登录页：品牌标识、价值点、域名快捷补全', async ({ page }) => {
    await page.goto(BASE + '/login')
    await expect(page.locator('.login-card')).toBeVisible()

    // 品牌标识与定位说明
    await expect(page.locator('.login-card .lg-head')).toBeVisible()
    await expect(page.locator('.lg-head img, .lg-head svg').first()).toBeVisible()
    await expect(page.locator('.lg-title')).toContainText('登录后')
    // 讲清楚为什么登录（避免"被拦路"感）
    await expect(page.locator('.lg-benefits li').first()).toContainText('发布实践档案')

    // 只填 QQ 号 → 出现补全建议，点一下才补全（不擅自改写用户输入）
    const emailInput = page.locator('.auth-input').first()
    await emailInput.fill('12345678')
    const chip = page.locator('.suffix-chip', { hasText: '@qq.com' })
    await expect(chip).toBeVisible()
    await chip.click()
    await expect(emailInput).toHaveValue('12345678@qq.com')

    // 密码为空时按钮保持禁用：状态可预期，不是"点了没反应"
    await expect(page.locator('.auth-btn')).toBeDisabled()
  })

  test('演示模式：邮箱 + 密码直接登录并进入资料补全', async ({ page }) => {
    await page.goto(BASE + '/login')
    await page.locator('.auth-input').first().fill('x@y.com')
    await page.locator('.auth-input').nth(1).fill('demo12345')
    await page.locator('.auth-btn').click()
    // 演示模式没有 profiles 行 → needsOnboarding 为真，进入引导页
    await page.waitForURL(/\/onboarding$/, { timeout: 8000 })
    await expect(page.locator('.ob-title')).toContainText('怎么称呼你')
  })

  test('onboarding：未登录访问会被重定向到登录页并带回跳参数', async ({ page }) => {
    await page.goto(BASE + '/onboarding')
    await expect(page).toHaveURL(/\/login\?redirect=\/onboarding/)
  })

  test('onboarding：三步补全后可回到来时页面', async ({ page }) => {
    await mockLogin(page)
    await page.goto(BASE + '/onboarding?redirect=%2Fprofile')

    // Step1 昵称
    await expect(page.locator('.ob-title')).toContainText('怎么称呼你')
    await expect(page.locator('.ob-next')).toBeDisabled()
    await page.click('.chip-btn >> nth=0')
    await expect(page.locator('.ob-next')).toBeEnabled()
    await page.click('.ob-next')

    // Step2 学校 + 身份
    await expect(page.locator('.ob-title')).toContainText('来自哪所学校')
    await page.click('.chip-btn >> nth=0')
    await page.click('.tag-btn >> nth=1')
    await page.click('.ob-next')

    // Step3 关注方向 → 完成
    await expect(page.locator('.ob-title')).toContainText('关注什么')
    await page.click('.ob-tags .tag-btn >> nth=0')
    await page.click('.ob-tags .tag-btn >> nth=1')
    await expect(page.locator('.pv-tags .pv-tag').first()).toBeVisible()
    await page.click('.btn:has-text("开启实践之旅")')

    await page.waitForURL(/\/profile$/, { timeout: 8000 })
    // 资料补全后昵称应出现在个人中心（不再是「未登录」）
    await expect(page.locator('.nickname')).not.toContainText('未登录')
    await expect(page.locator('.role-badge')).toBeVisible()
  })
})
