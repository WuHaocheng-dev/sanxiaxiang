// @ts-check
import { test, expect } from '@playwright/test'

// 集成阶段由 playwright webServer 统一启动 dev（5173），这里用相对路径
const SHOT = (name) => `screenshots/${name}.png`

test.describe('成果展厅 gallery', () => {
  test('展厅：头部、分类筛选、卡片渲染', async ({ page }) => {
    const res = await page.goto('/gallery')
    expect(res.status()).toBe(200)
    await expect(page.locator('.hero-title')).toContainText('成果展厅')
    // 至少渲染示例卡片
    await expect(page.locator('.cell').nth(0)).toBeVisible()
    // 点击分类筛选（若存在）
    const chip = page.locator('.chip', { hasNotText: '全部' }).nth(0)
    if (await chip.count()) {
      await chip.click()
      await expect(page.locator('.chip.on')).not.toHaveText('全部')
    }
    await page.screenshot({ path: SHOT('gallery-test'), fullPage: true })
  })

  test('灯箱：点开全屏查看、方向键切换、ESC 关闭', async ({ page }) => {
    await page.goto('/gallery')
    await page.locator('.cell').nth(0).click()
    // 全屏容器与图片
    await expect(page.locator('.lb')).toBeVisible()
    await expect(page.locator('.lb-img')).toBeVisible()
    // 计数为「第几张 / 总数」
    await expect(page.locator('.lb-count')).toContainText('/')
    const before = await page.locator('.lb-count').innerText()
    await page.screenshot({ path: SHOT('gallery-lightbox') })
    // 方向键右切：计数必须变化（验证真的换图，而不是只有壳子）
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('.lb-count')).not.toHaveText(before)
    // ESC 关闭后容器从 DOM 移除，且背景滚动锁已释放
    await page.keyboard.press('Escape')
    await expect(page.locator('.lb')).toHaveCount(0)
    expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden')
  })
})
