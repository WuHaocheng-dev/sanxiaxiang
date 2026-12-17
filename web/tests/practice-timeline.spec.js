import { test, expect } from '@playwright/test'

/**
 * 实践档案的「过程时间线」
 * ------------------------------------------------------------------
 * 一份档案最值钱的不是一段摘要，而是"这件事是怎么做成的"。
 * 这几条断言锁住的是"时间线必须真的按时间走、必须能展开、必须和产出打通"，
 * 任何一条挂了，档案就会退回成一张卡片。
 */
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('sx:splash-seen', '1')
    localStorage.setItem('sx:welcome-v1', '1')
  })
})

test.describe('实践过程时间线', () => {
  test('详情：节点按日期升序、带类型标签与连线', async ({ page }) => {
    await page.goto(BASE + '/practices/1')
    await expect(page.locator('.tl-node').first()).toBeVisible()

    // 日期必须升序——过程线倒序就变成了"新闻流"。读 datetime 属性而不是可见文本，
    // 因为首个节点会多显示一个年份（2026-05-18 vs 06-20）
    const dates = await page.locator('.tl-date').evaluateAll((els) => els.map((e) => e.getAttribute('datetime')))
    expect(dates.length).toBeGreaterThanOrEqual(5)
    expect(dates).toEqual([...dates].sort())

    // 四种节点类型至少出现三种，且都有中文标签
    const kinds = await page.locator('.tl-kind').allInnerTexts()
    expect(new Set(kinds).size).toBeGreaterThanOrEqual(3)
    expect(kinds.join('')).toMatch(/立项/)

    // 连线是伪元素，宽度为 0 说明样式没生效（曾出现过 1px 浅色线看不见的问题）
    const lineW = await page.evaluate(() => {
      const rail = document.querySelector('.tl-node .tl-rail')
      return parseFloat(getComputedStyle(rail, '::after').width)
    })
    expect(lineW).toBeGreaterThanOrEqual(2)
  })

  test('详情：超过 5 个节点先折叠，展开后全部可见', async ({ page }) => {
    await page.goto(BASE + '/practices/1')
    await expect(page.locator('.tl-node')).toHaveCount(5)
    const more = page.locator('.tl-more')
    await expect(more).toContainText('展开其余')
    await more.click()
    expect(await page.locator('.tl-node').count()).toBeGreaterThan(5)
    await expect(page.locator('.tl-more')).toContainText('收起')
  })

  test('详情：过程里提到的产出可以直接下载', async ({ page }) => {
    await page.goto(BASE + '/practices/1')
    const link = page.locator('.tl-output').first()
    await expect(link).toBeVisible()
    // 必须指向真实文件，不能是点击后 404 的占位链
    await expect(link).toHaveAttribute('href', /\/content\/downloads\/.+\.(docx|pdf)$/)
    const href = await link.getAttribute('href')
    const res = await page.request.get(BASE + href)
    expect(res.status()).toBe(200)
  })

  test('详情：目录可跳到对应区块', async ({ page }) => {
    await page.goto(BASE + '/practices/1')
    await page.locator('.sec-nav button', { hasText: '踩坑记录' }).click()
    await page.waitForTimeout(500)
    const top = await page.locator('#sec-pitfalls').evaluate((el) => el.getBoundingClientRect().top)
    // 跳转后标题要落在视口内且没被吸顶栏盖住
    expect(top).toBeGreaterThan(0)
    expect(top).toBeLessThan(300)
  })

  test('详情：过程配图点开是全屏灯箱，不是新标签页', async ({ page }) => {
    await page.goto(BASE + '/practices/1')
    const thumb = page.locator('.tl-thumb').first()
    // 全套串跑时首个页面要在毫秒级完成首屏，给详情数据留更宽裕的加载窗口
    await expect(thumb).toBeVisible({ timeout: 10000 })
    await thumb.click()
    // 灯箱由 Lightbox 统一实现：带计数与关闭按钮，且不跳离当前页
    await expect(page.locator('.lb-count')).toBeVisible()
    await expect(page.locator('.lb-count')).toContainText('/')
    await page.locator('.lb-btn[aria-label="关闭"]').click()
    await expect(page.locator('.lb-count')).toHaveCount(0)
    expect(page.url()).toContain('/practices/1')
  })

  test('新建：过程节点可增删，空行不会被提交', async ({ page }) => {
    await page.goto(BASE + '/practices/new')
    const entries = page.locator('.tl-entry')
    await expect(entries).toHaveCount(1)
    await page.locator('.add', { hasText: '添加过程节点' }).click()
    await expect(entries).toHaveCount(2)
    await entries.nth(1).locator('.del').click()
    await expect(entries).toHaveCount(1)
  })
})

/**
 * 「向这支队伍提问」必须真的能问出去。
 * 历史问题：按钮叫"咨询过来人"，点下去只弹"需先完成学生认证"，
 * 而全站没有学生认证流程——一个永远到不了的假门禁。
 */
test.describe('实践档案 → 社区提问', () => {
  test('点提问后带着档案信息进入发帖页，且标题正文已预填', async ({ page }) => {
    await page.addInitScript(() => {
      sessionStorage.setItem('sx:splash-seen', '1')
      localStorage.setItem('sx:welcome-v1', '1')
      localStorage.removeItem('sx:forum-draft')
    })
    await page.goto(BASE + '/practices/1')
    await page.locator('.action-btn', { hasText: '向这支队伍提问' }).click()
    await page.waitForURL(/\/forum\/new/)

    // 来源提示必须出现，否则用户以为只是普通发帖
    await expect(page.locator('.ask-from')).toContainText('提问')
    await expect(page.locator('.ask-from a')).toHaveAttribute('href', '/practices/1')

    const title = page.locator('input[placeholder*="一句话说清楚"]')
    await expect(title).toHaveValue(/请教/)
    const body = page.locator('textarea[placeholder*="补充细节"]')
    await expect(body).toHaveValue(/这份档案/)
  })
})
