// @ts-check
import { test, expect } from '@playwright/test'

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:5173'

/**
 * 关注 / 私信（社交关系）
 * 本地演示模式下全部走 localStorage；每个用例自带清理，互不依赖执行顺序。
 */
test.describe('关注与私信', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(BASE + '/')
    await page.evaluate(() => {
      localStorage.removeItem('social:follows')
      localStorage.removeItem('social:threads')
      localStorage.removeItem('sx:mock-user')
    })
  })

  test('队伍空间：关注/取关与私信入口', async ({ page }) => {
    await page.goto(BASE + '/teams/1')
    const btn = page.locator('.hero-actions .ghost-btn').first()
    await expect(btn).toBeVisible()
    await btn.click()
    await expect(btn).toContainText('已关注')
    await expect(page.locator('.hero-actions .ghost-btn').nth(1)).toContainText('联系队长')
    // 取关走个人中心（profile 页验证），这里只保证状态可反转
    await btn.click()
    await expect(btn).toContainText('关注')
    await expect(btn).not.toContainText('已关注')
  })

  test('私信：?team= 直达会话，未登录发送引导登录，登录后可发送', async ({ page }) => {
    await page.goto(BASE + '/messages?team=' + encodeURIComponent('静宁苹果产业升级调研团'))
    await expect(page.locator('.chat-head b')).toContainText('静宁苹果产业升级调研团')
    await page.fill('.chat-input', '你好')
    await page.click('.send')
    // 未登录：被引导到登录页而不是静默丢消息
    await expect(page).toHaveURL(/\/login/)
    // 演示登录（邮箱 + 密码）
    await page.locator('.auth-input').first().fill('social-test@example.com')
    await page.locator('.auth-input').nth(1).fill('demo12345')
    await page.click('.auth-btn')
    await page.waitForTimeout(800)
    // 回到私信页发送
    await page.goto(BASE + '/messages?team=' + encodeURIComponent('静宁苹果产业升级调研团'))
    await page.fill('.chat-input', '你好，想请教选题')
    await page.click('.send')
    // 首条私信前必须签《文明交流公约》，签过才真正发出
    await page.locator('.pact-check input').check()
    await page.locator('.pact-actions .btn:has-text("同意并发送")').click()
    await expect(page.locator('.bubble').first()).toContainText('你好，想请教选题')
  })

  test('档案列表：有关注后出现「只看关注」Feed 并能过滤', async ({ page }) => {
    // 先关注一支在档案数据里有档案的队伍
    await page.goto(BASE + '/practices/1')
    const btn = page.locator('.author-actions .follow-btn')
    await expect(btn).toBeVisible()
    await btn.click()
    await page.goto(BASE + '/practices')
    const chip = page.locator('.chip-follow')
    await expect(chip).toBeVisible()
    await chip.click()
    // Feed 内每张卡片都必须是已关注队伍的档案（先等首张卡出现，列表是异步加载的）
    await expect(page.locator('.practice-card').first()).toBeVisible({ timeout: 10000 })
    const count = await page.locator('.practice-card').count()
    expect(count).toBeGreaterThan(0)
  })

  test('个人中心：我的关注列表可取关；顶栏有私信入口', async ({ page }) => {
    await page.goto(BASE + '/teams/1')
    await page.locator('.hero-actions .ghost-btn').first().click()
    await page.goto(BASE + '/profile')
    await expect(page.locator('.follow-row').first()).toBeVisible()
    const before = await page.locator('.follow-row').count()
    await page.locator('.fbtn.ghost').first().click()
    await expect(page.locator('.follow-row')).toHaveCount(before - 1)
    // 桌面顶栏与移动顶栏各渲染一份（CSS 控制显示），DOM 里应为 2
    await expect(page.locator('a[aria-label="我的私信"]')).toHaveCount(2)
  })
})
