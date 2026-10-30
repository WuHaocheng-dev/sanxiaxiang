/**
 * teams / profile 模块交互自检脚本（独立运行，不依赖 playwright test runner）
 * MVP 版：含管理后台门禁 + 通过/驳回审核流程。
 * 用法：先启动 dev server（端口 5178），再在 web/ 目录执行：
 *   node scripts/check-teams-profile.mjs
 * 断言全部通过后输出 PASS，并在 web/screenshots/ 下留存关键步骤截图。
 */
import { chromium } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const BASE = process.env.E2E_BASE || 'http://127.0.0.1:5178'
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SHOT_DIR = path.join(__dirname, '..', 'screenshots')
fs.mkdirSync(SHOT_DIR, { recursive: true })

const results = []
function check(name, cond) {
  results.push({ name, ok: Boolean(cond) })
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`)
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })

try {
  // 1. 组队大厅
  await page.goto(BASE + '/teams', { waitUntil: 'networkidle' })
  const cards = await page.locator('.team-card').count()
  check('组队大厅渲染队伍卡片 ≥ 3', cards >= 3)

  // 2. 主题筛选
  await page.locator('.chip', { hasText: '红色寻访' }).click()
  const filtered = await page.locator('.team-card').count()
  check(`主题筛选生效（${cards} → ${filtered}）`, filtered < cards)
  await page.locator('.chip', { hasText: '红色寻访' }).click()

  // 3. 报名加入
  await page.locator('.join-btn').nth(0).click()
  await page.waitForSelector('.joined-btn', { timeout: 4000 })
  check('报名后按钮变为「申请已发送」', true)
  await page.screenshot({ path: path.join(SHOT_DIR, 'check-joined.png') })

  // 4. 队伍详情（点标题链接，避开底部按钮区）
  await page.locator('.team-card').nth(0).locator('.team-name a').click()
  await page.waitForURL(/\/teams\/\d+$/, { timeout: 4000 })
  await page.locator('.member-list li').nth(0).waitFor({ timeout: 4000 })
  check('队伍详情页渲染成员名单', await page.locator('.member-list li').count() >= 1)

  // 5. 活动日历（默认当前月；翻到 2026-08 查看有事件的月份）
  await page.goto(BASE + '/teams/calendar', { waitUntil: 'networkidle' })
  const label = await page.locator('.month-label').textContent()
  check(`日历默认展示当前月（${label.trim()}）`, /2026/.test(label))
  for (let i = 0; i < 2; i++) await page.locator('.nav-btn').nth(0).click() // 回翻两个月 → 2026-08
  await page.waitForSelector('.ev', { timeout: 4000 })
  check('翻月后事件块渲染', await page.locator('.ev').count() >= 1)
  await page.locator('.ev').nth(0).click()
  await page.waitForSelector('.modal-title', { timeout: 3000 })
  check('点击事件弹出详情弹层', true)
  await page.screenshot({ path: path.join(SHOT_DIR, 'check-calendar-modal.png') })
  await page.locator('.close').click()

  // 6. 个人中心（免注册语义：未登录显示「访客」徽标 + 登录引导）
  await page.goto(BASE + '/profile', { waitUntil: 'networkidle' })
  const roleText = await page.locator('.role-badge').textContent()
  check(`身份卡显示访客角色（${roleText.trim()}）`, roleText.includes('访客'))
  check('未登录显示登录引导', (await page.locator('.team-line.dim').textContent()).includes('登录后可发帖子'))

  // 7. 报告页打印按钮
  await page.goto(BASE + '/profile/report', { waitUntil: 'networkidle' })
  await page.waitForSelector('.print-btn', { timeout: 4000 })
  check('报告页出现「打印 / 存 PDF」按钮', await page.locator('.print-btn').count() === 1)
  check('报告标题渲染', (await page.locator('.report-title').textContent()).includes('实践报告'))
  await page.screenshot({ path: path.join(SHOT_DIR, 'check-report.png') })

  // 8. 管理后台：错误密码拒绝
  await page.goto(BASE + '/profile/admin', { waitUntil: 'networkidle' })
  await page.locator('.gate-input').fill('wrongpass')
  await page.locator('.gate-btn').click()
  const gateErr = await page.locator('.gate-msg').textContent()
  check('错误密码被拒绝（口令无效提示）', gateErr.includes('口令无效'))

  // 9. 演示密码进入队列
  await page.locator('.gate-input').fill('admin123')
  await page.locator('.gate-btn').click()
  await page.waitForSelector('.queue-row', { timeout: 4000 })
  check('门禁通过，待审核队列渲染', await page.locator('.queue-row').count() >= 2)

  // 10. 通过第一条（条目出队）+ 驳回第二条（理由必填）
  const rowsBefore = await page.locator('.queue-row').count()
  await page.locator('.approve-btn').nth(0).click()
  await page.waitForTimeout(1500)
  check(`通过后条目出队（${rowsBefore} → ${await page.locator('.queue-row').count()}）`, (await page.locator('.queue-row').count()) === rowsBefore - 1)
  await page.locator('.queue-row').nth(0).click()
  await page.waitForTimeout(400)
  await page.locator('.reject-btn').nth(0).click()
  await page.locator('.reason-input').fill('演示驳回：内容与本平台定位不符，请补充细节后重投。')
  await page.locator('button:has-text("确认驳回")').click()
  await page.waitForTimeout(1500)
  check(`驳回后条目出队（剩 ${await page.locator('.queue-row').count()} 条）`, (await page.locator('.queue-row').count()) === rowsBefore - 2)
  await page.screenshot({ path: path.join(SHOT_DIR, 'check-admin-reviewed.png') })
} catch (e) {
  check('脚本异常中断: ' + e.message, false)
} finally {
  await browser.close()
}

const failed = results.filter((r) => !r.ok)
console.log('----------------------------------------')
console.log(failed.length === 0 ? `ALL PASS（${results.length} 项）` : `${failed.length} 项 FAIL`)
process.exit(failed.length === 0 ? 0 : 1)
