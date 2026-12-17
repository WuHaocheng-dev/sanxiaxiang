// @ts-check
import { test, expect } from '@playwright/test'

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:5173'
const SHOT = (name) => `screenshots/${name}.png`

test.describe('三下乡平台冒烟', () => {
  test('首页：200、快捷入口、内容量叙事渲染', async ({ page }) => {
    const res = await page.goto(BASE + '/')
    expect(res.status()).toBe(200)
    await expect(page).toHaveTitle(/乡土青行/)
    // 校内试点定位：不再使用「全国平台」表述
    await expect(page.locator('.hero-eyebrow')).toContainText('大学生三下乡实践交流平台')
    await expect(page.locator('.hero-title')).toContainText('把走过的路，变成后来人的地图')
    // 校内试点提示：首屏之后必须能一眼看到，且服务/账号/内容边界写清楚
    const pilot = page.locator('.pilot')
    await expect(pilot).toBeVisible()
    await expect(pilot).toContainText('校内试点')
    await expect(pilot).toContainText('本校及合作院校师生')
    await expect(pilot).toContainText('账号由发起人邀请开通')
    await expect(pilot).toContainText('先发后审')
    // 主 CTA 跳到建队页
    await expect(page.locator('.hero-actions .hero-cta')).toContainText('创建队伍')
    await expect(page.locator('.hero-actions .hero-cta')).toHaveAttribute('href', '/teams/new')
    // 主 CTA 在深色 Hero 上必须是可读的：标题与按钮不能继承正文深色
    await expect(page.locator('.hero-title')).toHaveCSS('color', 'rgb(255, 255, 255)')
    // 快捷入口卡片（收窄后 4 个）
    await expect(page.locator('.entry-card')).toHaveCount(4)
    // 内容量改为 Hero 内的一条数据带（4 组：档案、动态、展厅、资料）
    await expect(page.locator('.hero-stats .hs')).toHaveCount(4)
    // 最新档案至少渲染 1 条
    await expect(page.locator('.article-card').nth(0)).toBeVisible()
    await page.screenshot({ path: SHOT('home'), fullPage: true })
  })

  test('实践动态：列表渲染与筛选', async ({ page }) => {
    await page.goto(BASE + '/articles')
    // 信息流卡片真实标记：.article-list > .article-item（内含 .cover 渐变封面带）
    await expect(page.locator('.article-item').nth(0)).toBeVisible()
    expect(await page.locator('.article-item').count()).toBeGreaterThanOrEqual(3)
    // 分类筛选（按钮已从数据动态聚合）：点真实存在的「实践纪实」
    await page.locator('.cat-btn', { hasText: '实践纪实' }).click()
    // 列表收窄：当前数据中「实践纪实」共 2 篇
    expect(await page.locator('.article-item').count()).toBe(2)
    await expect(page.locator('.article-item').nth(0)).toContainText('实践纪实')
    await page.screenshot({ path: SHOT('articles'), fullPage: true })
  })

  test('动态详情：从列表跳转并渲染', async ({ page }) => {
    await page.goto(BASE + '/articles')
    await page.locator('.article-item').nth(0).click()
    await page.waitForURL(/\/articles\/\d+$/)
    await expect(page.locator('.detail .title')).toBeVisible()
    await expect(page.locator('.detail .content')).toBeVisible()
    await page.screenshot({ path: SHOT('article-detail'), fullPage: true })
  })
})
