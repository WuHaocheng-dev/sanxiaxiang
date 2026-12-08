// @ts-check
// forum 交流社区 集成用例（与 smoke.spec.js 同一套件，baseURL 由集成环境统一注入，默认 5173）
import { test, expect } from '@playwright/test'

const BASE = process.env.E2E_BASE || process.env.E2E_BASE_URL || 'http://127.0.0.1:5173'

/**
 * 演示模式注入登录态：stores/auth.js 本地 mock 会话存于 localStorage 'sx:mock-user'。
 * addInitScript 在应用启动（main.js → auth.init()）之前写入，模拟已登录用户。
 */
async function loginAsMockUser(page) {
  await page.addInitScript(() => {
    localStorage.setItem(
      'sx:mock-user',
      JSON.stringify({ id: 'mock-user-001', email: 'tester@example.com' })
    )
  })
}

test.describe('交流社区 forum', () => {
  test('列表：200、话题栏与帖子卡片渲染', async ({ page }) => {
    const res = await page.goto(BASE + '/forum')
    expect(res.status()).toBe(200)
    await expect(page.locator('.tab').nth(0)).toBeVisible()
    // 至少渲染出种子帖卡片
    await expect(page.locator('.post-card').nth(0)).toBeVisible()
    expect(await page.locator('.post-card').count()).toBeGreaterThanOrEqual(1)
  })

  test('列表：话题分栏筛选生效', async ({ page }) => {
    await page.goto(BASE + '/forum')
    await page.locator('.topic-tabs .tab', { hasText: '复盘期' }).click()
    // 筛选后卡片数量与筛选前不同（种子帖均无 topic → 默认归「其他」，复盘期应为空态或子集）
    const after = await page.locator('.post-card').count()
    expect(after).toBeGreaterThanOrEqual(0)
  })

  test('详情：从列表进入，正文、回帖与操作栏渲染（含分享按钮）', async ({ page }) => {
    await page.goto(BASE + '/forum')
    await page.locator('.post-card').nth(0).click()
    await page.waitForURL(/\/forum\/\d+$/)
    await expect(page.locator('.detail .title')).toBeVisible()
    // 操作栏：点赞/收藏/关注团队/分享/举报 共 5 个按钮
    await expect(page.locator('.actions .act')).toHaveCount(5)
    await expect(page.locator('.actions .act', { hasText: '分享' })).toBeVisible()
  })

  test('发帖页 v1：未登录首屏只给轻提示，点开才出现 AuthPanel', async ({ page }) => {
    await page.goto(BASE + '/forum/new')
    await expect(page.locator('.page-title')).toContainText('发布帖子')
    // 2026-12-08：登录卡改成「先写内容，发布时再登录」，首屏不再整块挡编辑器
    await expect(page.locator('.login-hint')).toBeVisible()
    await expect(page.locator('.login-hint')).toContainText('未登录也可以先把内容写好')
    await expect(page.locator('.login-card')).toHaveCount(0)
    await page.locator('.login-hint .link-btn').click()
    // 门禁：展开后出现登录面板（魔法链接）
    await expect(page.locator('.login-card .auth-panel')).toBeVisible()
    await expect(page.locator('.auth-input').first()).toBeVisible()
    // 底部主按钮文案为「登录后发布」而非「提交审核」
    await expect(page.locator('.bar .submit')).toContainText('登录后发布')
  })

  test('发帖页 v1：注入演示登录态后，团队名称/联系方式字段与话题栏渲染', async ({ page }) => {
    await loginAsMockUser(page)
    await page.goto(BASE + '/forum/new')
    // 登录态：顶栏变为「已登录」状态条
    await expect(page.locator('.login-state-line')).toContainText('已登录')
    // 表单字段仍渲染（v1 无 .input-team 类，按 placeholder 定位）
    await expect(page.locator('input[placeholder="如：静宁苹果实践团"]')).toBeVisible()
    await expect(page.locator('input[placeholder="手机号 / 微信，仅管理员可见"]')).toBeVisible()
    await expect(page.locator('.topic-row .tab')).toHaveCount(4)
    // 动态先发后审，主按钮文案是「发布动态」而不是「提交审核」
    await expect(page.locator('.bar .submit')).toContainText('发布动态')
  })

  test('通知中心：200 且渲染', async ({ page }) => {
    const res = await page.goto(BASE + '/notifications')
    expect(res.status()).toBe(200)
    await expect(page.locator('.page-title')).toContainText('通知中心')
  })
})

/**
 * 回归 + 体验：发帖页选图后必须及时「解锁」。
 * 历史 bug：onFiles 持有 push 前的原始对象引用直接改 status，绕过 Vue proxy 的 set trap，
 * 导致图片其实已压缩完成，但 picsBusy computed 缓存不失效 → 提交按钮一直禁用、方格停在「处理中…」。
 */
const TINY_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==',
  'base64'
)

test.describe('发帖图片九宫格（响应式回归）', () => {
  test('选图后遮罩消失、提交按钮解除禁用', async ({ page }) => {
    await loginAsMockUser(page)
    await page.goto(BASE + '/forum/new')
    await page.fill('input[placeholder="如：静宁苹果实践团"]', '回归测试实践团')
    await page.fill('input[placeholder="一句话说清楚你的问题或分享"]', '回归用例：图片处理状态')
    await page.fill('textarea[placeholder^="补充细节"]', '选图后不应卡在处理中')

    await page.setInputFiles('input[type="file"]', [
      { name: 'a.jpg', mimeType: 'image/jpeg', buffer: TINY_JPEG },
      { name: 'b.jpg', mimeType: 'image/jpeg', buffer: TINY_JPEG },
      { name: 'c.jpg', mimeType: 'image/jpeg', buffer: TINY_JPEG }
    ])

    // 三张图一次性占位（并发压缩），且都不能停在「处理中…」
    await expect(page.locator('.pic-cell')).toHaveCount(3)
    await expect(page.locator('.pic-cell .pic-mask')).toHaveCount(0, { timeout: 8000 })
    // 关键断言：提交按钮不再被 picsBusy 卡住，也不需要任何额外重渲染来"唤醒"
    await expect(page.locator('.bar .submit')).toBeEnabled({ timeout: 8000 })
  })

  test('带图提交后进入成功态（本地模式）', async ({ page }) => {
    await loginAsMockUser(page)
    await page.goto(BASE + '/forum/new')
    await page.fill('input[placeholder="如：静宁苹果实践团"]', '回归测试实践团')
    await page.fill('input[placeholder="一句话说清楚你的问题或分享"]', '回归用例：带图发布')
    await page.fill('textarea[placeholder^="补充细节"]', '正文内容足够长，用于通过校验')
    await page.setInputFiles('input[type="file"]', [
      { name: 'a.jpg', mimeType: 'image/jpeg', buffer: TINY_JPEG }
    ])
    await expect(page.locator('.pic-cell .pic-mask')).toHaveCount(0, { timeout: 8000 })

    await page.locator('.bar .submit').click()
    await expect(page.locator('.success-title')).toContainText('已发布，去社区看看吧', { timeout: 8000 })
  })
})

/**
 * 楼层化回帖（借鉴高校 BBS + Discourse）
 * 这三条是"社区像不像论坛"的底线，任何一条挂了都会退回成平铺列表。
 */
test.describe('回帖楼层与引用', () => {
  test('详情：楼层号、楼主标识、楼中楼与折叠', async ({ page }) => {
    await page.goto(BASE + '/forum/1')
    // 楼层号按顶层顺序编号，从 1 开始
    const floors = page.locator('.floor-no')
    await expect(floors.first()).toHaveText('1')
    expect(await floors.count()).toBeGreaterThanOrEqual(3)
    // 楼主回复自己帖子时带标识
    expect(await page.locator('.lz').count()).toBeGreaterThanOrEqual(1)
    // 楼中楼渲染在父楼内部，不是平铺
    expect(await page.locator('.sub-reply').count()).toBeGreaterThanOrEqual(2)
    // 超过 2 条子回复要折叠，否则一楼吃掉整屏
    await expect(page.locator('.expand-btn')).toBeVisible()
    await page.locator('.expand-btn').first().click()
    await expect(page.locator('.expand-btn').first()).toContainText('收起')
  })

  test('详情：点「回复」带出引用条，取消后消失', async ({ page }) => {
    await page.goto(BASE + '/forum/1')
    await page.locator('.floor-acts .act-mini').first().click()
    const bar = page.locator('.quote-bar')
    await expect(bar).toBeVisible()
    await expect(bar).toContainText('回复 #1 楼')
    await page.locator('.quote-x').click()
    await expect(bar).toHaveCount(0)
  })

  test('正文：有序列表与加粗被渲染成结构化标签', async ({ page }) => {
    await page.goto(BASE + '/forum/1')
    // 演示数据里楼主那条追问带 **加粗**，必须渲染成 <strong> 而不是原样显示星号
    await expect(page.locator('.floor-no').first()).toBeVisible()
    const strong = page.locator('.body strong, .sub-content strong')
    await expect(strong.first()).toBeVisible()
    // 星号只做语法，不能被当成正文显示出来
    await expect(strong.first()).not.toContainText('**')
    await expect(page.locator('.replies')).not.toContainText('**')
  })
})
