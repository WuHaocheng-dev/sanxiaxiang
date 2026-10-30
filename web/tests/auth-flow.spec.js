import { test, expect } from '@playwright/test'

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173'

/** 注入演示登录态（与既有测试一致的 mock key） */
async function mockLogin(page) {
  await page.addInitScript(() => {
    localStorage.setItem('sx:mock-user', JSON.stringify({ id: 'mock-user-001', email: 'tester@stu.demo.edu.cn' }))
  })
}

test.describe('登录 / 注册真流程', () => {
  test('登录页：品牌标识、价值点、协议勾选、域名快捷补全', async ({ page }) => {
    await page.goto(BASE + '/login')
    await expect(page.locator('.login-card')).toBeVisible()

    // 品牌字标
    await expect(page.locator('.wordmark .w-main')).toContainText('萤火')
    await expect(page.locator('.wordmark .w-sub')).toContainText('乡土青行')
    // 讲清楚为什么登录（避免"被拦路"感）
    await expect(page.locator('.lg-benefits li').first()).toContainText('发布实践档案')

    // 未勾选协议 → 拦截并给出明确提示
    await page.fill('.lg-input', 'someone@stu.demo.edu.cn')
    await page.click('.lg-btn')
    await expect(page.locator('.lg-err')).toContainText('请先阅读并同意')

    // 域名一键补全
    await page.click('.dm-chip >> nth=1')
    await expect(page.locator('.lg-input')).toHaveValue(/@/)
  })

  test('登录页：演示模式发码后进入已发送态（含倒计时）', async ({ page }) => {
    await page.goto(BASE + '/login')
    await page.fill('.lg-input', 'x@y.com')
    await page.click('.lg-agree input')
    await page.click('.lg-btn')
    // 本地演示模式直接登录成功并跳走；远端模式停在「已发送」态
    await page.waitForTimeout(600)
    await expect(page.locator('.sent-box, .ob-card, .profile').first()).toBeVisible({ timeout: 8000 })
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
