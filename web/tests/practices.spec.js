// 实践档案（practices）模块冒烟用例 —— 风格对齐 smoke.spec.js
// 集成套件运行时由编排方统一拉起 dev server（base 与 smoke 一致）。
// 注意：档案数据由内容 agent 填充，本套件对「数据为空」容错——
//       结构类断言（横幅/筛选 chips/表单）必过；依赖数据存在的步骤做条件断言。
import { test, expect } from '@playwright/test'

// 默认走集成套件标准 5173；本地单跑可用 PLAYWRIGHT_BASE 指定端口（如 5183）
const BASE = process.env.PLAYWRIGHT_BASE || 'http://127.0.0.1:5173'
const SHOT = (name) => `screenshots/${name}.png`

test.describe('实践档案 P0 模块', () => {
  test('列表页：价值主张横幅与主题筛选 chips', async ({ page }) => {
    const res = await page.goto(BASE + '/practices')
    expect(res.status()).toBe(200)
    await expect(page.locator('.hero-sub')).toContainText('让每一次实践的经验，成为下一次实践的起点')
    // 全部 + 支教/调研/助农/红色寻访/其他 = 6 个 chips（限定筛选工具条内，避免与卡片内 .chip 混淆）
    await expect(page.locator('.chips .chip')).toHaveCount(6)
    // 切换主题筛选
    await page.locator('.chips .chip', { hasText: '支教' }).click()
    await expect(page.locator('.chips .chip.on')).toContainText('支教')
    await page.screenshot({ path: SHOT('practices-list'), fullPage: true })
  })

  test('图谱页：经验图谱聚合视图渲染', async ({ page }) => {
    await page.goto(BASE + '/practices/map')
    await expect(page.locator('.title')).toContainText('经验图谱')
    // 空态引导文案或聚合矩阵，二者至少出现一个
    const hasEmpty = await page.locator('.empty').count()
    const hasMatrix = await page.locator('.theme-card').count()
    expect(hasEmpty + hasMatrix).toBeGreaterThanOrEqual(1)
    await page.screenshot({ path: SHOT('practices-map'), fullPage: true })
  })

  test('新建页：移动原生表单渲染（含肖像授权必勾）', async ({ page }) => {
    await page.goto(BASE + '/practices/new')
    await expect(page.locator('.title')).toContainText('新建实践档案')
    await expect(page.locator('[data-test="practice-title"]')).toBeVisible()
    await expect(page.locator('.submit-btn')).toContainText('审核后展示')
    // 合规：未勾选肖像授权时提交按钮禁用，勾选后解禁
    await expect(page.locator('[data-test="consent"]')).toBeVisible()
    await expect(page.locator('.submit-btn')).toBeDisabled()
    await page.check('[data-test="consent"]')
    await expect(page.locator('.submit-btn')).toBeEnabled()
    await page.screenshot({ path: SHOT('practices-new'), fullPage: true })
  })

  test('详情页：有数据时三区块渲染（无数据时验证空态不报错）', async ({ page }) => {
    await page.goto(BASE + '/practices')
    // 等待列表就绪（200ms mock 延迟）再计数，避免误判空态
    await page.waitForSelector('.practice-card', { timeout: 5000 }).catch(() => {})
    const cardCount = await page.locator('.practice-card').count()
    if (cardCount > 0) {
      await page.locator('.practice-card').nth(0).click()
      await page.waitForURL(/\/practices\/\d+$/)
      await expect(page.locator('.profile')).toBeVisible()       // ① 实践画像
      // 区块数量会随数据变化（有过程才渲染过程），所以按标题内容定位，不按下标
      await expect(page.locator('.block-title', { hasText: '可复用产出' })).toBeVisible()
      await expect(page.locator('.block-title', { hasText: '踩坑记录' })).toBeVisible()
      await expect(page.locator('.action-btn').nth(0)).toContainText('复制分享链接')
      await page.screenshot({ path: SHOT('practices-detail'), fullPage: true })
    } else {
      // 数据真缺失：先等空态 .state 出现再断言，避免命中"档案加载中…"中间态
      await page.goto(BASE + '/practices/1')
      await expect(page.locator('.state')).toContainText('未找到该档案', { timeout: 8000 })
    }
  })
})

/**
 * 回归：本地模式「审批通过的运行时档案」必须在公共列表与详情页同时可见。
 * 历史 bug：filterLocal 只读种子 json，practices:pending-submissions 里 status=published
 * 的记录列表看不到；getPractice 也只查种子，即便列表能看到，点进去仍是「未找到该档案」。
 */
test.describe('实践档案 · 运行时档案可见性（回归）', () => {
  const RUNTIME_ID = 1730200000000
  const seedApproved = async (page) => {
    await page.addInitScript(({ id }) => {
      localStorage.setItem(
        'practices:pending-submissions',
        JSON.stringify([
          {
            id,
            status: 'published',
            title: '回归用例：静宁苹果产业链调研',
            teamName: '回归测试实践团',
            school: '测试大学',
            theme: '调研',
            province: '620000',
            city: '620800',
            summary: '审批通过后应出现在公共列表',
            date: '2026-10-01'
          }
        ])
      )
    }, { id: RUNTIME_ID })
  }

  test('列表可见 + 详情可打开', async ({ page }) => {
    await seedApproved(page)
    await page.goto(BASE + '/practices')
    const card = page.locator('.practice-card', { hasText: '回归测试实践团' })
    await expect(card).toBeVisible({ timeout: 8000 })

    await card.click()
    await page.waitForURL(new RegExp(`/practices/${RUNTIME_ID}$`))
    await expect(page.locator('.profile')).toBeVisible()
    await expect(page.locator('.detail')).toContainText('回归用例：静宁苹果产业链调研')
    // 不应落到「未找到该档案」空态
    await expect(page.locator('.state', { hasText: '未找到该档案' })).toHaveCount(0)
  })

  test('省份筛选：中文名与 6 位代码等价命中', async ({ page }) => {
    await seedApproved(page)
    // 记录里存的是 620000（甘肃），URL 传中文「甘肃」也要能筛出来
    await page.goto(BASE + '/practices?province=甘肃')
    await expect(page.locator('.practice-card', { hasText: '回归测试实践团' })).toBeVisible({ timeout: 8000 })

    // 反向：记录存中文名时，用代码筛选同样命中（此处借种子/运行时同一套归一逻辑验证代码路径）
    await page.goto(BASE + '/practices?province=620000')
    await expect(page.locator('.practice-card', { hasText: '回归测试实践团' })).toBeVisible({ timeout: 8000 })
  })
})

/**
 * 实践档案提交后进入审核队列：pending 档案不进公共列表，但作者本人打开详情能看到「审核中」提示。
 * 历史 bug：getPractice 只查种子 → 点进自己的待审档案直接「未找到该档案」，用户以为提交丢了。
 */
test('待审档案：列表不出现、详情可见且提示审核中', async ({ page }) => {
  const PENDING_ID = 1730300000000
  await page.addInitScript(({ id }) => {
    localStorage.setItem(
      'practices:pending-submissions',
      JSON.stringify([
        {
          id,
          status: 'pending',
          title: '待审用例：支教课程设计',
          teamName: '待审测试团',
          school: '测试大学',
          theme: '支教',
          province: '620000'
        }
      ])
    )
  }, { id: PENDING_ID })

  await page.goto(BASE + '/practices')
  await expect(page.locator('.practice-card', { hasText: '待审测试团' })).toHaveCount(0)

  await page.goto(BASE + `/practices/${PENDING_ID}`)
  await expect(page.locator('.pending-note')).toContainText('还在审核中')
  await expect(page.locator('.detail')).toContainText('待审用例：支教课程设计')
})



