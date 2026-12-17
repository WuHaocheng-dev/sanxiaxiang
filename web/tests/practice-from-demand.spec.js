import { test, expect } from '@playwright/test'

/**
 * 需求对接 → 立项建档（跨模块链路）
 * ------------------------------------------------------------------
 * 这是平台从"信息"走到"事迹"的那一步：队伍认领了村里的需求，之后交的档案
 * 必须能和那条需求对上。断在这里，需求方永远不知道"谁接了我的活、做得怎么样"。
 *
 * 断言三件事：
 *   ① 认领后给出立项入口，且带去需求 id；
 *   ② 新建页把已知信息填好（标题/服务对象/时间窗），人只补团队自己的部分；
 *   ③ 预填不会把人已经写的内容冲掉。
 */
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('sx:splash-seen', '1')
    localStorage.setItem('sx:welcome-v1', '1')
    // addInitScript 每次导航都重跑，清理只做一次，否则测'刷新后草稿还在'会被自己清掉
    if (!sessionStorage.getItem('sx:pfd-cleaned')) {
      localStorage.removeItem('demands:claims')
      sessionStorage.setItem('sx:pfd-cleaned', '1')
    }
  })
})

async function claim(page, id = '1') {
  await page.goto(`${BASE}/demands/${id}`)
  await page.getByRole('button', { name: '申请对接' }).first().click()
  await page.locator('.sheet .f-input').first().fill('兰州大学园艺调研团')
  await page.locator('.sheet .f-textarea').fill('4 人，园艺专业，驻点两周')
  await page.getByRole('button', { name: '提交申请' }).click()
  await expect(page.locator('.ac-done')).toContainText('已提交')
}

test('认领后带着需求立项：入口带 id，预填标题/服务对象/时间窗', async ({ page }) => {
  await claim(page)

  const start = page.getByRole('link', { name: /带着这份需求立项/ })
  await expect(start).toBeVisible()
  await start.click()

  await page.waitForURL(/\/practices\/new\?demand=1/)
  // 来源提示必须在，否则用户不知道自己正在为哪条需求建档
  const banner = page.locator('.from-demand')
  await expect(banner).toBeVisible()
  await expect(banner).toContainText('礼县')

  // 标题用「县 + 类型」拼出来，比空着让人从零想标题快得多
  await expect(page.locator('[data-test="practice-title"]')).toHaveValue(/礼县/)
  // 服务对象 = 发布方，正是需求方最想看到的那一行
  await expect(page.locator('input[placeholder*="留守儿童 40 人"]')).toHaveValue(/农业农村局|村|合作社|小学|中学/)
  // 时间窗直接沿用需求上的约定
  const startDate = page.locator('input[type="date"]').first()
  await expect(startDate).not.toHaveValue('')
})

test('预填不覆盖用户已经写下的内容', async ({ page }) => {
  await page.goto(`${BASE}/practices/new?demand=2`)
  const title = page.locator('[data-test="practice-title"]')
  await expect(title).not.toHaveValue('')

  // 模拟用户改写后，再次进入同页（草稿恢复路径）
  await title.fill('我自己写的标题')
  await page.waitForTimeout(1000) // 等草稿防抖落盘
  await page.reload()
  await expect(title).toHaveValue('我自己写的标题')

  await page.evaluate(() => localStorage.clear())
})

test('需求不存在时静默降级，不阻断建档', async ({ page }) => {
  await page.goto(`${BASE}/practices/new?demand=99999`)
  await expect(page.locator('[data-test="practice-title"]')).toBeVisible()
  await expect(page.locator('.from-demand')).toHaveCount(0)
  // 页面仍然可用，不白屏
  await expect(page.getByRole('heading', { name: /新建实践档案/ })).toBeVisible()
})
