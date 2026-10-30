/**
 * practices 模块交互验证脚本（node 直接跑，不走 playwright test runner）
 *
 * 用法：
 *   1. 先起服：npm run dev -- --port 5179
 *   2. 再跑：node scripts/check-practices.mjs
 *
 * 覆盖：列表 200 → 主题筛选 → 进详情（有数据时）→ 图谱切换 → 新建档案提交（断言"待审核"）。
 * 关键步骤截图写入 web/screenshots/。全部通过退出码 0。
 */
import { chromium } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const BASE = process.env.CHECK_BASE || 'http://127.0.0.1:5179'
const SHOT_DIR = path.resolve(fileURLToPath(new URL('../screenshots', import.meta.url)))

const results = []
function report(name, ok, note = '') {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} - ${name}${note ? ' ｜ ' + note : ''}`)
}

const browser = await chromium.launch()

try {
  // ---------- 桌面上下文 ----------
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })

  // 1. 列表 200 + 价值主张 + chips
  const res = await page.goto(BASE + '/practices', { waitUntil: 'networkidle' })
  report('GET /practices 200', res.status() === 200, `status=${res.status()}`)
  await page.waitForSelector('.chips .chip')
  const chips = await page.locator('.chips .chip').count()
  report('主题筛选 chips 渲染（全部+5主题=6）', chips === 6, `实际 ${chips}`)

  // 2. 主题筛选交互
  await page.locator('.chips .chip', { hasText: '支教' }).click()
  const onChip = await page.locator('.chips .chip.on').textContent()
  report('主题筛选切换（支教 chips 高亮）', onChip.includes('支教'))
  await page.screenshot({ path: path.join(SHOT_DIR, 'check-list-desktop.png'), fullPage: true })

  // 3. 进详情：先回到"全部"主题再数卡片
  await page.locator('.chips .chip', { hasText: '全部' }).click()
  await page.waitForTimeout(400)
  const cardCount = await page.locator('.practice-card').count()
  if (cardCount > 0) {
    await page.locator('.practice-card').nth(0).click()
    await page.waitForURL(/\/practices\/\d+$/, { timeout: 5000 })
    await page.locator('.profile').waitFor({ timeout: 5000 })
    const hasProfile = await page.locator('.profile').count()
    const titles = await page.locator('.block-title').allTextContents()
    report('进详情：URL 正确 + ①实践画像渲染', hasProfile === 1, page.url())
    report(
      '详情三区块：②产出 + ③踩坑标题存在',
      titles.some((t) => t.includes('可复用产出')) && titles.some((t) => t.includes('踩坑记录')),
      titles.join(' / ')
    )
    await page.screenshot({ path: path.join(SHOT_DIR, 'check-detail-desktop.png'), fullPage: true })
  } else {
    await page.goto(BASE + '/practices/1')
    const emptyText = await page.locator('.state').textContent()
    report('进详情：无数据时空态不报错', emptyText?.includes('未找到该档案') ?? false, '/practices/1 渲染空态')
  }

  // 4. 经验图谱切换
  await page.goto(BASE + '/practices/map', { waitUntil: 'networkidle' })
  const mapTitle = await page.locator('.title').textContent()
  report('图谱页：经验图谱渲染', mapTitle.includes('经验图谱'))
  const themeCards = await page.locator('.theme-card').count()
  const emptyShown = await page.locator('.empty').count()
  report('图谱：聚合矩阵或空态引导文案', themeCards > 0 || emptyShown > 0, `themeCards=${themeCards}, empty=${emptyShown}`)
  await page.screenshot({ path: path.join(SHOT_DIR, 'check-map-desktop.png'), fullPage: true })

  await page.close()

  // ---------- 移动上下文（375×812） ----------
  const m = await browser.newPage({ viewport: { width: 375, height: 812 } })

  // 5. 移动端单列卡片流
  await m.goto(BASE + '/practices', { waitUntil: 'networkidle' })
  report('移动列表：价值主张横幅渲染', await m.locator('.hero-sub').isVisible())
  await m.screenshot({ path: path.join(SHOT_DIR, 'check-list-mobile.png'), fullPage: true })

  // 6. 新建档案提交 → 断言"待审核"（MVP：仅团队名称必填；合规：肖像授权必勾）
  await m.goto(BASE + '/practices/new', { waitUntil: 'networkidle' })
  // 6a. 未勾选肖像授权时提交按钮禁用
  const disabledBefore = await m.locator('.submit-btn').isDisabled()
  report('合规：未勾选肖像授权时提交按钮禁用', disabledBefore)
  await m.check('[data-test="consent"]')
  // 6b. 勾选后按钮解禁；空团队名提交应被必填校验拦截
  const enabledAfter = await m.locator('.submit-btn').isEnabled()
  report('合规：勾选肖像授权后提交按钮解禁', enabledAfter)
  await m.locator('.submit-btn').click()
  const errShown = await m.locator('.err').count()
  report('表单校验：团队名称为空被拦截', errShown > 0, `errCount=${errShown}`)
  // 6c. 填团队名称后提交（其余选填）
  await m.fill('[data-test="team-name"]', 'check-practices 自动化验证团')
  await m.locator('.submit-btn').click()
  await m.waitForSelector('.success', { timeout: 8000 })
  const successText = await m.locator('.success').textContent()
  report('新建档案提交：显示"已提交，待审核（先审后发）"', successText.includes('待审核'), successText.replace(/\s+/g, ' ').slice(0, 60))
  // 6d. 返回列表应出现个人待审核提示区（提示区异步加载，等待其出现）
  await m.locator('.success .btn').click()
  await m.waitForURL(/\/practices$/)
  await m.locator('.notice').waitFor({ timeout: 5000 }).catch(() => {})
  const notice = await m.locator('.notice').count()
  report('列表页：个人待审核提示区显示', notice > 0, `noticeCount=${notice}`)
  await m.screenshot({ path: path.join(SHOT_DIR, 'check-new-mobile.png'), fullPage: true })

  // 7. 模拟管理员审核通过：把暂存区该档案置 published，刷新后公共列表应可见
  await m.evaluate(() => {
    const key = 'practices:pending-submissions'
    const list = JSON.parse(localStorage.getItem(key) || '[]')
    list.forEach((x) => { x.status = 'published' })
    localStorage.setItem(key, JSON.stringify(list))
  })
  await m.goto(BASE + '/practices', { waitUntil: 'networkidle' })
  const approvedVisible = await m.locator('.practice-card', { hasText: 'check-practices 自动化验证团' }).count()
  report('运行时档案经审核通过后公共列表可见', approvedVisible > 0, `cardCount=${approvedVisible}`)

  await m.close()
} catch (e) {
  report('脚本执行异常', false, e.message)
} finally {
  await browser.close()
}

const failed = results.filter((r) => !r.ok)
console.log('———')
console.log(`合计 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`)
process.exit(failed.length ? 1 : 0)
