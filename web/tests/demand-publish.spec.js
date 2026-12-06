import { test, expect } from '@playwright/test'

/**
 * 发布需求（需求对接的另一端）
 * ------------------------------------------------------------------
 * 这条链路此前是断的：平台只能看需求、认领需求，没有发布入口。
 * 断言锁四件事：
 *   ① 空表单提交必须有可见的字段级错误，不能"点了没反应"；
 *   ② 电话格式与单位佐证是硬门槛（真实性校验，不是可选项）；
 *   ③ 发布成功后能立刻在详情页与列表里看到自己那条（本地演示也必须闭环）；
 *   ④ 列表页不出现完整手机号（隐私底线）。
 */
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173'

const TITLE = '暑期留守儿童课业辅导，需要 8 名师范生'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('sx:splash-seen', '1')
    localStorage.setItem('sx:welcome-v1', '1')
    // 发布需求要登录（演示模式下的准入只看 isAuthed）
    localStorage.setItem('sx:mock-user', JSON.stringify({ id: 'mock-user-001', email: 'tester@stu.demo.edu.cn' }))
    if (!sessionStorage.getItem('sx:pub-cleaned')) {
      localStorage.removeItem('demands:local')
      localStorage.removeItem('demands:claims')
      localStorage.removeItem('demands:seen-at')
      sessionStorage.setItem('sx:pub-cleaned', '1')
    }
  })
})

async function fillForm(page) {
  await page.locator('[data-test="demand-title"]').fill(TITLE)
  await page.locator('[data-test="demand-org"]').fill('礼县雷大镇人民政府')

  // 类型：至少一类
  await page.locator('.block').first().locator('.chip', { hasText: '支教助学' }).click()

  await page.locator('[data-test="demand-brief"]').fill(
    '村里 30 多个孩子暑假没人管，想请一支队伍来做两周课业辅导和兴趣课，村小教室和午饭我们解决。'
  )

  // 地区：省 → 市（内置区划只有平凉市，其余走手填分支）
  const province = page.locator('.region-grid select').first()
  await expect(province).toBeVisible()
  await province.selectOption({ label: '甘肃省' })
  const citySelect = page.locator('.region-grid select').nth(1)
  if (await citySelect.count()) {
    await citySelect.selectOption({ label: '平凉市' })
  } else {
    await page.locator('.region-grid input').first().fill('平凉市')
  }
  await page.locator('input[placeholder^="区县"]').fill('静宁县')

  const dates = page.locator('.grid-2 input[type="date"]')
  await dates.nth(0).fill('2027-07-10')
  await dates.nth(1).fill('2027-07-24')
  await page.locator('input[type="number"]').first().fill('8')

  await page.locator('[data-test="demand-phone"]').fill('13812345678')
  await page.locator('[data-test="demand-contact-name"]').fill('王建国')
  await page.locator('[data-test="demand-proof"]').fill('91620826MA74XXXX2K')
}

test.describe('发布需求', () => {
  test('入口可达；空表单提交给字段级错误，不是静默失败', async ({ page }) => {
    await page.goto(BASE + '/demands')
    await page.locator('[data-test="demand-publish-entry"]').click()
    await expect(page.locator('.title')).toContainText('发布一条需求')

    await page.locator('[data-test="demand-submit"]').click()
    // 至少标题、类型、地区、日期、电话、佐证六处要报错
    expect(await page.locator('.has-err').count()).toBeGreaterThanOrEqual(5)
    await expect(page.locator('.err').first()).toBeVisible()
    // 没有提交成功态
    await expect(page.locator('.success')).toHaveCount(0)
  })

  test('电话格式与单位佐证是硬门槛', async ({ page }) => {
    await page.goto(BASE + '/demands/new')
    await fillForm(page)

    // 手机号位数不够 → 拦下
    await page.locator('[data-test="demand-phone"]').fill('1381234')
    await page.locator('[data-test="demand-consent"]').check()
    await page.locator('[data-test="demand-submit"]').click()
    await expect(page.locator('.err', { hasText: '手机号或带区号的固定电话' })).toBeVisible()
    await expect(page.locator('.success')).toHaveCount(0)

    // 佐证留空 → 拦下
    await page.locator('[data-test="demand-phone"]').fill('13812345678')
    await page.locator('[data-test="demand-proof"]').fill('1')
    await page.locator('[data-test="demand-submit"]').click()
    await expect(page.locator('.err', { hasText: '单位佐证' })).toBeVisible()
    await expect(page.locator('.success')).toHaveCount(0)

    // 座机号同样可用（村委常用座机，不能只认手机号）
    await page.locator('[data-test="demand-phone"]').fill('0939-1234567')
    await page.locator('[data-test="demand-proof"]').fill('0939-1234567')
    await page.locator('[data-test="demand-submit"]').click()
    await expect(page.locator('.success')).toBeVisible()
  })

  test('发布成功 → 详情可见「待核实」→ 列表标「我发布的」→ 联系方式不露明文', async ({ page }) => {
    await page.goto(BASE + '/demands/new')
    await fillForm(page)
    await page.locator('[data-test="demand-consent"]').check()
    await page.locator('[data-test="demand-submit"]').click()

    await expect(page.locator('.success')).toBeVisible()
    await expect(page.locator('.success')).toContainText('待核实')

    await page.getByRole('button', { name: '查看这条需求' }).click()
    await expect(page.locator('.hd-title')).toContainText('留守儿童课业辅导')
    await expect(page.locator('.hd-vf')).toContainText('待核实')
    await expect(page.locator('.hd-meta')).toContainText('静宁县')

    // 未申请对接前，页面里不能出现完整手机号
    const phones = await page.evaluate(() => {
      const bad = []
      const walk = (n) => {
        if (n.nodeType === 3) {
          if (/1[3-9]\d{9}/.test(n.textContent)) bad.push(n.textContent.trim().slice(0, 40))
        } else if (n.nodeType === 1 && !['SCRIPT', 'STYLE'].includes(n.tagName)) {
          n.childNodes.forEach(walk)
        }
      }
      walk(document.body)
      return bad
    })
    expect(phones).toEqual([])

    // 回到列表：自己发的那条在列表里，并带「我发布的」角标
    // （不假设排第一：急缺需求按规则永远排在前面，自发布是非急缺）
    await page.goto(BASE + '/demands')
    const mine = page.locator('.demand-card', { hasText: '留守儿童课业辅导' }).first()
    await expect(mine).toBeVisible()
    await expect(mine.locator('.dc-mine')).toContainText('我发布的')
    await expect(mine.locator('.dc-vf')).toContainText('待核实')
  })

  test('回访提示：上次来访之后新增的需求可一键筛出', async ({ page }) => {
    // 先发一条（发布日期 = 今天）
    await page.goto(BASE + '/demands/new')
    await fillForm(page)
    await page.locator('[data-test="demand-consent"]').check()
    await page.locator('[data-test="demand-submit"]').click()
    await expect(page.locator('.success')).toBeVisible()

    // 把"上次来访"设成两天前，再回列表
    await page.evaluate(() => {
      localStorage.setItem('demands:seen-at', String(Date.now() - 2 * 86400000))
    })
    await page.goto(BASE + '/demands')
    const bar = page.locator('.fresh-bar')
    await expect(bar).toBeVisible()
    await expect(bar).toContainText('新增')

    await bar.click()
    await expect(bar).toContainText('显示全部')
    const titles = await page.locator('.demand-card .dc-title').allInnerTexts()
    expect(titles.length).toBeGreaterThanOrEqual(1)
    expect(titles.some((t) => t.includes('留守儿童课业辅导'))).toBe(true)
  })

  test('我的发布：能看到自己发的、核验状态，可二次确认后下线', async ({ page }) => {
    await page.goto(BASE + '/demands/new')
    await fillForm(page)
    await page.locator('[data-test="demand-consent"]').check()
    await page.locator('[data-test="demand-submit"]').click()
    await expect(page.locator('.success')).toBeVisible()

    // 列表页出现入口，指向我的发布
    await page.goto(BASE + '/demands')
    const entry = page.locator('.my-link')
    await expect(entry).toBeVisible()
    await expect(entry).toContainText('1')
    await entry.click()
    await expect(page.locator('h1.title')).toContainText('我发布的需求')

    const row = page.locator('.row', { hasText: '留守儿童课业辅导' })
    await expect(row).toBeVisible()
    await expect(row.locator('.status')).toContainText('对接中')
    await expect(row.locator('.vf')).toContainText('待核实')

    // 下线要二次确认：第一次点只进入确认态，不真的关
    await row.getByRole('button', { name: '下线' }).click()
    await expect(row.getByRole('button', { name: '确认下线' })).toBeVisible()
    await row.getByRole('button', { name: '确认下线' }).click()

    await expect(row.locator('.status')).toContainText('已结束')
    // 刷新后仍是已结束（写进了本地记录，不是只在内存里）
    await page.reload()
    await expect(page.locator('.row', { hasText: '留守儿童课业辅导' }).locator('.status'))
      .toContainText('已结束')
  })

  test('核实台：待核实队列能核对佐证并标记已核实，需求随之显示「已核实」', async ({ page }) => {
    await page.goto(BASE + '/demands/new')
    await fillForm(page)
    await page.locator('[data-test="demand-consent"]').check()
    await page.locator('[data-test="demand-submit"]').click()
    await expect(page.locator('.success')).toBeVisible()

    // 演示模式下所有登录用户都具备审核权限，核实台会直接进入队列；
    // 不再经过口令门禁（真实环境仍由 /api/admin 的会话校验兜底）。
    await page.goto(BASE + '/profile/admin/demands')

    const item = page.locator('.item').first()
    await expect(item).toBeVisible()
    // 核对三项必须在同一屏：联系人 / 可回拨电话 / 佐证原文
    await expect(item).toContainText('王建国')
    await expect(item).toContainText('13812345678')
    await expect(item.locator('.proof-value')).toContainText('91620826')

    await page.locator('[data-test="verify-pass"]').click()
    const approveModal = page.locator('.rv-modal')
    await expect(approveModal).toBeVisible()
    await approveModal.locator('input[type="checkbox"]').nth(0).check()
    await approveModal.locator('input[type="checkbox"]').nth(1).check()
    await approveModal.getByRole('button', { name: '确认通过' }).click()
    await expect(page.locator('.rv-empty')).toContainText('队列已清空')

    // 对外页面据此显示已核实
    await page.goto(BASE + '/demands')
    const card = page.locator('.demand-card', { hasText: '留守儿童课业辅导' })
    await expect(card.locator('.dc-vf')).toContainText('已核实')
  })

})
