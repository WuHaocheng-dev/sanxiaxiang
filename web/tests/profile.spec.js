// profile 模块集成测试（MVP）：个人中心（免注册占位）/ 徽章墙 / tabs / 报告页 / 管理后台登录与审核
// 注意：正确口令绝不写进页面文案；测试通过 E2E_ADMIN_TOKEN 环境变量注入，
//       本地固定测试口令与启动 dev server 时注入的 VITE_SITE_ADMIN_TOKEN 保持一致。
import { test, expect } from '@playwright/test'

const BASE = process.env.E2E_BASE || 'http://127.0.0.1:5173'
const ADMIN_TOKEN = process.env.E2E_ADMIN_TOKEN || 'e2e-admin-token'

test.describe('profile 个人中心（MVP）', () => {
  test('个人中心：未登录态身份区/数据栏/菜单，登录后昵称与投稿列表，报告页打印按钮', async ({ page }) => {
    const res = await page.goto(BASE + '/profile')
    expect(res.status()).toBe(200)
    // 未登录态
    await expect(page.locator('.role-badge')).toContainText('访客')
    await expect(page.locator('.nickname')).toContainText('未登录')
    await expect(page.locator('.login-btn').first()).toBeVisible()
    // 未登录不显示数据栏（全 0 的统计只会让人觉得这里没人）
    await expect(page.locator('.stat-cell')).toHaveCount(0)
    // 隐私政策收在「更多」分组里
    await page.locator('.menu-row.more-row').click()
    await expect(page.locator('.menu-row', { hasText: '隐私政策' })).toBeVisible()
    await expect(page.locator('.menu-row', { hasText: '用户协议' })).toBeVisible()
    // 去 AI 味：旧占位文案全部移除
    const bodyText = await page.locator('body').textContent()
    expect(bodyText).not.toContain('占位数据')
    expect(bodyText).not.toContain('后续开放')
    expect(bodyText).not.toContain('信誉分')

    // 弹登录 sheet → 演示登录 → 昵称变为邮箱
    await page.locator('.login-btn').first().click()
    await expect(page.locator('.sheet .auth-input').first()).toBeVisible()
    await page.locator('.sheet .auth-input').first().fill('student@stu.imust.edu.cn')
    await page.locator('.sheet .auth-input').nth(1).fill('demo12345')
    await page.locator('.sheet .auth-btn').click()
    // 演示模式用邮箱前缀做昵称（student@… → student）
    await expect(page.locator('.nickname')).toContainText('student')
    // 登录后出现 编辑团队名 / 退出登录
    await expect(page.locator('.menu-row', { hasText: '退出登录' })).toBeVisible()
    // 登录后才有真实数据栏（4 格）
    await expect(page.locator('.stat-cell')).toHaveCount(4)
    // 内嵌投稿列表 chips
    await expect(page.locator('.chip', { hasText: '待审核' })).toBeVisible()

    await page.goto(BASE + '/profile/report')
    await expect(page.locator('.report-title')).toContainText('实践报告')
    await expect(page.locator('.print-btn')).toContainText('打印')
    await page.screenshot({ path: 'screenshots/profile-e2e-report.png', fullPage: true })
  })

  test('管理后台：演示模式登录流、通过一条待审、页面与 bundle 无明文口令', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    // 审核台要求已登录（演示模式下 canReview/isAdmin 均放行）
    await page.addInitScript(() => {
      localStorage.setItem('sx:mock-user', JSON.stringify({ id: 'mock-user-001', email: 'admin@demo.local' }))
    })
    await page.goto(BASE + '/profile/admin')
    await expect(page.locator('.gate-card')).toBeVisible()

    // 无后端时落入演示模式横幅
    await expect(page.locator('.demo-banner')).toContainText('演示模式')

    // 页面 HTML 与全部 JS bundle 不得出现旧硬编码口令 admin123
    const html = await page.content()
    expect(html).not.toContain('admin123')
    const bodyText = await page.locator('body').textContent()
    expect(bodyText).not.toContain('admin123')
    const srcs = await page.$$eval('script[src]', els => els.map(e => e.getAttribute('src')).filter(Boolean))
    for (const src of srcs) {
      const txt = await (await page.request.get(new URL(src, BASE).href)).text()
      expect(txt, `bundle ${src} 不得包含 admin123`).not.toContain('admin123')
    }

    // 错误口令
    await page.locator('.gate-input').fill('wrongpass')
    await page.locator('.gate-btn').click()
    await expect(page.locator('.gate-msg')).toContainText('口令')

    // 正确口令（测试环境注入）
    await page.locator('.gate-input').fill(ADMIN_TOKEN)
    await page.locator('.gate-btn').click()
    await expect(page.locator('.queue-row').nth(0)).toBeVisible()

    // 宽屏双栏工作台容器存在
    await expect(page.locator('.workbench')).toBeVisible()
    await expect(page.locator('.preview-pane')).toBeVisible()

    // 驳回必须填理由：空理由 → 内联报错
    await page.locator('.reject-btn').nth(0).click()
    await expect(page.locator('.reason-input')).toBeVisible()
    await page.locator('.reason-input').fill('')
    await page.locator('.reason-actions .btn', { hasText: '确认驳回' }).click()
    await expect(page.locator('.reason-error')).toContainText('驳回必须填写理由')
    await page.locator('.reason-actions .btn', { hasText: '取消' }).click()

    // 通过第一条
    await page.locator('.approve-btn').nth(0).click()
    // 切到「全部」状态可见已通过标记
    await page.locator('.status-btn', { hasText: '全部' }).click()
    await expect(page.locator('.done-chip').nth(0)).toContainText('已发布')
    await page.screenshot({ path: 'screenshots/profile-e2e-admin.png', fullPage: true })
  })


  test('实践里程：四段由真实数据点亮，未完成段给下一步而不是"未解锁"', async ({ page }) => {
    // 先造一份有过程节点与产出的档案，再进个人中心
    await page.addInitScript(() => {
      localStorage.setItem('practices:pending-submissions', JSON.stringify([{
        id: 9001, title: '里程测试档案', status: 'published',
        timeline: [{ date: '2026-07-10', title: '对接' }, { date: '2026-07-12', title: '入户' }],
        outputs: [{ id: 1, title: '问卷' }, { id: 2, title: '教案' }]
      }]))
      localStorage.setItem('demands:claims', JSON.stringify([{ demandId: '1', at: Date.now() }]))
    })
    await page.goto(BASE + '/profile')

    const card = page.locator('.mile-card')
    await expect(card).toBeVisible()
    await expect(card.locator('.mile')).toHaveCount(4)

    // 四段全部命中：有档案 → 立项；有申请 → 对接；有两节点 → 执行；有产出 → 归档
    expect(await card.locator('.mile.done').count()).toBe(4)
    await expect(card.locator('.mile-count')).toContainText('4')

    // 完成段展示证据，不是"已完成"三个空洞字
    await expect(card.locator('.mile', { hasText: '立项' })).toContainText('已建档')
    await expect(card.locator('.mile', { hasText: '对接' })).toContainText('已申请')

    // 不允许出现"未解锁/敬请期待"这类门禁话术
    await expect(card).not.toContainText('未解锁')
    await expect(card).not.toContainText('敬请期待')
  })
})
