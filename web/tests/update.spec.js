// @ts-check
import { test, expect } from '@playwright/test'

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:5173'

test.describe('更新体系与右栏去重', () => {
  test('网页环境：不出现桌面/安卓的更新卡片', async ({ page }) => {
    await page.goto(BASE + '/')
    // 更新中心靠 window.sxDesktop / Capacitor 判定环境，纯网页必须完全不渲染，
    // 否则会对着浏览器用户弹一个「无法自我更新」的框。
    await expect(page.locator('.uc')).toHaveCount(0)
  })

  test('桌面右栏：三个区块之间不重复推荐同一条内容', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(BASE + '/')
    // 右栏数据是异步拉的，先等第一条出现再统计，否则会统计到空数组
    await expect(page.locator('.rail .rail-item-title').first()).toBeVisible()
    const titles = await page.locator('.rail .rail-item-title').allTextContents()
    expect(titles.length).toBeGreaterThan(0)
    const uniq = new Set(titles.map((t) => t.trim()))
    expect(uniq.size).toBe(titles.length)
  })

  test('右栏元信息：不显示「0 浏览 / 0 赞」这类空数据', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(BASE + '/')
    await expect(page.locator('.rail .rail-meta').first()).toBeVisible()
    const metas = await page.locator('.rail .rail-meta').allTextContents()
    for (const m of metas) {
      expect(m).not.toMatch(/^0 浏览/)
      expect(m).not.toContain('0 浏览 · 0 赞')
    }
  })

  test('侧栏：不再用「即将上线」角标暴露未完成', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(BASE + '/')
    await expect(page.locator('.soon-badge')).toHaveCount(0)
    await expect(page.locator('.side-soon-label')).toHaveCount(1)
  })
})
