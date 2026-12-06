// teams 模块集成测试：组队大厅 / 队伍详情 / 活动日历
// 运行时通过 E2E_BASE 指定 dev server（集成阶段默认 5173）
import { test, expect } from '@playwright/test'

const BASE = process.env.E2E_BASE || 'http://127.0.0.1:5173'

test.describe('teams 组队大厅与活动日历', () => {
  test('大厅：列表渲染、主题筛选、报名加入', async ({ page }) => {
    const res = await page.goto(BASE + '/teams')
    expect(res.status()).toBe(200)
    await expect(page.locator('.team-card').nth(0)).toBeVisible()
    const total = await page.locator('.team-card').count()
    expect(total).toBeGreaterThanOrEqual(3)

    // 主题筛选：选「红色寻访」，列表应收窄
    await page.locator('.chip', { hasText: '红色寻访' }).click()
    const filtered = await page.locator('.team-card').count()
    expect(filtered).toBeLessThan(total)

    // 报名加入：直接加入 →「已在队里」；需队长确认 →「等待队长确认」
    await page.locator('.join-btn').nth(0).click()
    await expect(
      page.locator('.joined-btn, .pending-btn').first()
    ).toContainText(/已在队里|等待队长确认/)
    await page.screenshot({ path: 'screenshots/teams-e2e-list.png', fullPage: true })
  })

  test('队伍详情：成员渲染 + 日历：月视图与事件弹层', async ({ page }) => {
    await page.goto(BASE + '/teams/1')
    await expect(page.locator('.team-name')).toBeVisible()
    await expect(page.locator('.member-list li').nth(0)).toBeVisible()

    await page.goto(BASE + '/teams/calendar')
    await expect(page.locator('.month-label')).toContainText(/2026/)
    // 等待月视图网格加载完成（mock 数据有约 200ms 延迟，避免在"加载中"时数 .cell 得到 0）
    await page.waitForSelector('.cell', { timeout: 8000 })
    await expect(page.locator('.cell').nth(0)).toBeVisible()
    expect(await page.locator('.cell').count()).toBeGreaterThanOrEqual(28)
    // 事件散落在 2026 年，不能假设当前月一定有活动；向前找最近一个有事件的月份
    const ev = page.locator('.ev').first()
    for (let i = 0; i < 24 && !(await ev.isVisible().catch(() => false)); i++) {
      await page.locator('.nav-btn').nth(0).click()
      await page.waitForTimeout(60)
    }
    await expect(ev).toBeVisible()
    await ev.click()
    await expect(page.locator('.modal-title')).toBeVisible()
    await page.screenshot({ path: 'screenshots/teams-e2e-calendar.png', fullPage: true })
  })
})
