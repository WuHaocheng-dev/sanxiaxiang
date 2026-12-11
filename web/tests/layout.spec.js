/**
 * 双形态布局回归：桌面三栏（左导航+内容+右信息栏） vs 移动（顶栏+4Tab+凸起发布钮）
 * 覆盖场景：用户说"虽然手机用的人多，但电脑版也肯定有人用"——两套布局各自完整。
 */
import { test, expect } from '@playwright/test'

const BASE = 'http://127.0.0.1:5173'

test.describe('双形态布局', () => {
  test('桌面 1440px：侧栏 + 桌面顶栏 + 右信息栏渲染', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(BASE + '/forum')
    await expect(page.locator('.sidebar')).toBeVisible()
    await expect(page.locator('.dtop')).toBeVisible()
    await expect(page.locator('.dtop-search')).toBeVisible()
    await expect(page.locator('.rail-slot')).toBeVisible()
    // 论坛页只出「社区热议 / 论坛热榜」两栏；「你附近」只在首页与档案页出现，
    // 不能为了凑数在论坛页塞定位推荐。
    await expect(page.locator('.rail-card')).toHaveCount(2)
    // 移动端元素在桌面必须隐藏
    await expect(page.locator('.tabbar')).toBeHidden()
    await expect(page.locator('.fab-publish')).toBeHidden()
  })

  test('桌面 1024px：右栏收起，正文与卡片网格不再被压碎', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 })
    await page.goto(BASE + '/practices')
    await expect(page.locator('.rail-slot')).toBeHidden()
    const box = await page.locator('.main').boundingBox()
    expect(box.width).toBeLessThanOrEqual(720 + 8) // --layout-content
    expect(box.width).toBeGreaterThanOrEqual(640)
    // 220px 最小列宽：720px 容器正好排三列；1024 起不再掉成两列大卡
    const cols = await page.locator('.grid').first().evaluate(
      (el) => getComputedStyle(el).gridTemplateColumns.split(' ').length
    )
    expect(cols).toBe(3)
  })

  test('桌面 1280px：正文吃宽，三列网格可用', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto(BASE + '/practices')
    await expect(page.locator('.rail-slot')).toBeHidden()
    const box = await page.locator('.main').boundingBox()
    expect(box.width).toBeGreaterThanOrEqual(800)
    const cols = await page.locator('.grid').first().evaluate(
      (el) => getComputedStyle(el).gridTemplateColumns.split(' ').length
    )
    expect(cols).toBeGreaterThanOrEqual(3)
  })

  test('移动 390px：4 Tab + 中间凸起发布钮，侧栏与桌面顶栏隐藏', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(BASE + '/forum')
    await expect(page.locator('.topbar')).toBeVisible()
    await expect(page.locator('.tabbar .tab-item')).toHaveCount(4)
    await expect(page.locator('.fab-publish')).toBeVisible()
    await expect(page.locator('.sidebar')).toBeHidden()
    await expect(page.locator('.dtop')).toBeHidden()
  })

  test('移动 390px：顶栏搜索入口可打开命令面板', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(BASE + '/')
    const search = page.locator('.topbar button[aria-label="搜索"]')
    await expect(search).toBeVisible()
    await search.click()
    await expect(page.locator('.spotlight')).toBeVisible()
  })

  test('移动 FAB 先问「发什么」，再进对应发布页', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(BASE + '/forum')
    await page.locator('.fab-publish').click()

    // 面板必须给出三类内容，而不是直接跳发帖页
    const sheet = page.locator('.pub-sheet')
    await expect(sheet).toBeVisible()
    await expect(sheet.locator('.pub-item')).toHaveCount(3)

    await sheet.locator('.pub-item', { hasText: '实践动态' }).click()
    await expect(page).toHaveURL(/\/forum\/new$/)
  })

  test('移动 FAB 面板可直接进「发布需求」', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(BASE + '/forum')
    await page.locator('.fab-publish').click()
    await page.locator('.pub-sheet .pub-item', { hasText: '实践地需求' }).click()
    await expect(page).toHaveURL(/\/demands\/new$/)
    await expect(page.locator('h1.title')).toContainText('发布一条需求')
  })

  test('桌面 Cmd+K 打开命令面板，Esc 关闭', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(BASE + '/forum')
    await page.keyboard.press('Control+k')
    await expect(page.locator('.spotlight')).toBeVisible()
    await expect(page.locator('.spotlight-input')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.locator('.spotlight')).toHaveCount(0)
  })

  test('首页「你附近正在发生」区块渲染，未授权定位时给引导', async ({ page }) => {
    await page.goto(BASE + '/')
    await expect(page.locator('.nearby')).toBeVisible()
    await expect(page.locator('.nearby-guide')).toBeVisible()
    // 手动选省兜底可用
    await page.locator('.btn-mini-line').first().click()
    await page.locator('.province-chip', { hasText: '甘肃' }).click()
    // 选省后区块进入有定位状态（有内容列表或「暂无档案」空态都算对）
    await expect(page.locator('.nearby-guide')).toHaveCount(0)
  })
})

/**
 * 信息架构底线：核心模块必须有稳定入口。
 * 之前 /practices（实践档案，P0 模块）在主次导航里都没有入口，
 * 而 /articles 被硬编码成"实践档案"——名字对不上，还被重复占用。
 */
test.describe('导航信息架构', () => {
  test('侧栏：实践档案与组队大厅都在主入口，且指向正确路由', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(BASE + '/')
    const side = page.locator('.side-nav')
    await expect(side.locator('a', { hasText: '实践档案' })).toHaveAttribute('href', '/practices')
    await expect(side.locator('a', { hasText: '组队大厅' })).toHaveAttribute('href', '/teams')
    await expect(side.locator('a', { hasText: '交流社区' })).toHaveAttribute('href', '/forum')
  })

  test('侧栏：做完的模块不再灰显为「筹备中」，全部可点', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(BASE + '/')
    const side = page.locator('.side-nav')
    await expect(side).not.toContainText('筹备中')
    // 每个条目都必须是能跳转的链接，而不是无 href 的占位 div
    const hrefs = await side.locator('a.side-link').evaluateAll((els) => els.map((e) => e.getAttribute('href')))
    expect(hrefs.length).toBeGreaterThanOrEqual(9)
    for (const h of hrefs) expect(h).toMatch(/^\//)
  })

  test('移动底栏：4 个 Tab 标签不溢出、不换行', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(BASE + '/')
    const labels = await page.locator('.tabbar .tab-label').allInnerTexts()
    expect(labels.length).toBe(4)
    // 真正要保证的是"放得下"，不是"字少"：四个字在 390px 下也排得开
    const overflow = await page.locator('.tabbar .tab-label').evaluateAll((els) =>
      els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent)
    )
    expect(overflow).toEqual([])
    for (const l of labels) expect(l.length).toBeLessThanOrEqual(4)
  })

  test('品牌徽标：同页多实例的渐变 id 不重复（否则徽标退化成白块）', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(BASE + '/demands')
    await page.waitForTimeout(400)
    const res = await page.evaluate(() => {
      const marks = [...document.querySelectorAll('.brandlogo .mark')]
      const ids = [...document.querySelectorAll('[id^="yx-"]')].map((e) => e.id)
      const dup = ids.filter((id, i) => ids.indexOf(id) !== i)
      // 取第一个可见徽标的底色填充：必须是渐变引用，不能是 none
      const visible = marks.find((m) => m.getBoundingClientRect().width > 0)
      const fill = visible ? getComputedStyle(visible.querySelector('rect')).fill : ''
      return { count: marks.length, dup: [...new Set(dup)], fill }
    })
    expect(res.count).toBeGreaterThanOrEqual(1)
    expect(res.dup).toEqual([])
    expect(res.fill).toMatch(/url\(/)
  })
})
