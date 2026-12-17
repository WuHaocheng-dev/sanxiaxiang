// @ts-check
import { test, expect } from '@playwright/test'

// 集成阶段由 playwright webServer 统一启动 dev（5173），这里用相对路径
const SHOT = (name) => `screenshots/${name}.png`

test.describe('数据大屏 dashboard', () => {
  test('大屏：大数字、季节指示、SVG 地图节点存在', async ({ page }) => {
    const res = await page.goto('/dashboard')
    expect(res.status()).toBe(200)
    await expect(page.locator('.hero-title')).toContainText('全国实践数据大屏')
    // 三组大数字卡片
    await expect(page.locator('.bn')).toHaveCount(3)
    // 四个实践季格子
    await expect(page.locator('.season')).toHaveCount(4)
    // SVG 地图轮廓 path 存在
    await expect(page.locator('.map path').nth(0)).toBeAttached()
    // 省级数据点至少渲染示例点
    await expect(page.locator('.dot').nth(0)).toBeAttached()
    // 数据口径说明
    await expect(page.locator('.disclaimer')).toContainText('平台已收录')
    await page.screenshot({ path: SHOT('dashboard-test'), fullPage: true })
  })
})
