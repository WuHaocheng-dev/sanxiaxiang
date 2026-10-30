/**
 * 演示模式真机全链路验收（practices + forum）。
 * 用法：先启动 dev server（5173，注入 VITE_SITE_ADMIN_TOKEN），再：
 *   node scripts/e2e-acceptance.mjs
 * 每步打印 PASS/FAIL 与实际表现；末尾汇总退出码。
 */
import { chromium } from 'playwright'
import { writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BASE = process.env.E2E_BASE || 'http://127.0.0.1:5173'
const TOKEN = process.env.E2E_ADMIN_TOKEN || 'e2e-admin-token'

const results = []
function record(step, ok, note = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} | ${step} | ${note}`)
  results.push({ step, ok })
}

// 生成一张真实 PNG 供带图发帖用
const pngB64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const tmpDir = mkdtempSync(join(tmpdir(), 'e2e-'))
const pngPath = join(tmpDir, 'fixture.png')
writeFileSync(pngPath, Buffer.from(pngB64, 'base64'))

const PRACTICE_TITLE = '验收E2E暑期支教档案'
const FORUM_TITLE = 'E2E验收帖：经验分享会场地申请复盘'

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
page.on('pageerror', (e) => console.log('  [pageerror]', e.message))

try {
  // ① 演示身份一键登录
  await page.goto(BASE + '/forum/new')
  await page.waitForSelector('.auth-input', { timeout: 8000 })
  await page.fill('.auth-input', 'demo@stu.imust.edu.cn')
  await page.click('.auth-btn')
  await page.waitForSelector('input[placeholder*="静宁苹果实践团"]', { timeout: 8000 })
  record('① 演示身份一键登录', true, 'compose form 已出现，演示身份生效')

  // ② 提交实践档案（先故意 end<start 验证拦截）
  await page.goto(BASE + '/practices/new')
  await page.waitForSelector('[data-test="team-name"]', { timeout: 8000 })
  await page.fill('[data-test="team-name"]', '验收E2E实践团')
  await page.fill('[data-test="practice-title"]', PRACTICE_TITLE)
  await page.locator('input[type=date]').nth(0).fill('2026-08-01')
  await page.locator('input[type=date]').nth(1).fill('2026-07-01') // end < start，故意错误
  await page.fill('input[placeholder="例：293"]', '40')
  await page.fill('input[placeholder="例：12"]', '12')
  await page.fill('textarea[placeholder*="一两句话"]', 'E2E摘要：暑期支教 21 天实践记录。')
  await page.fill('input[placeholder*="微信号"]', 'e2e-contact')
  await page.check('[data-test="consent"]')
  await page.click('.submit-btn')
  await page.waitForTimeout(400)
  const badCount = await page.locator('.err', { hasText: '结束日期不能早于开始日期' }).count()
  record('②a end<start 校验拦截', badCount > 0, '拦截提示出现')
  // 修正日期后提交成功
  await page.locator('input[type=date]').nth(1).fill('2026-08-20')
  await page.click('.submit-btn')
  await page.waitForSelector('.success h1', { timeout: 8000 })
  record('②b 档案提交成功（待审核）', true, await page.locator('.success h1').textContent())

  // ③ /profile/admin 看到 pending 档案并通过
  await page.goto(BASE + '/profile/admin')
  await page.waitForSelector('.gate-card', { timeout: 8000 })
  await page.fill('.gate-input', TOKEN)
  await page.click('.gate-btn')
  await page.waitForSelector('.queue-row', { timeout: 8000 })
  const pRow = page.locator('.queue-row', { hasText: PRACTICE_TITLE })
  record('③a 后台可见 pending 档案', (await pRow.count()) > 0, `匹配行数=${await pRow.count()}`)
  await pRow.locator('.approve-btn').click()
  await page.waitForTimeout(600)
  record('③b 通过该档案', true, 'approve 点击完成')

  // ④ /practices 公共列表确认 published 可见
  await page.goto(BASE + '/practices')
  await page.waitForTimeout(900)
  const listText = await page.locator('.page').textContent()
  record('④ 公共列表可见 published 档案', listText.includes(PRACTICE_TITLE), '')

  // ⑤ 我的投稿：待审 → 已发布
  await page.goto(BASE + '/profile/my-posts')
  await page.waitForTimeout(600)
  const myText = (await page.locator('.list').textContent().catch(() => '')) || ''
  record(
    '⑤ 我的投稿 待审→已发布',
    myText.includes(PRACTICE_TITLE) && myText.includes('已发布'),
    `含标题=${myText.includes(PRACTICE_TITLE)} 含已发布=${myText.includes('已发布')}`
  )

  // ⑥ 发帖 → 后台通过 → /forum 列表可见 → 我的投稿状态
  await page.goto(BASE + '/forum/new')
  await page.waitForSelector('input[placeholder*="静宁苹果实践团"]', { timeout: 8000 })
  await page.fill('input[placeholder*="静宁苹果实践团"]', '验收E2E团队')
  await page.fill('input[placeholder="一句话说清楚你的问题或分享"]', FORUM_TITLE)
  await page.fill('textarea[placeholder*="补充细节"]', 'E2E内容：分享会申请流程复盘，含排期与预算。')

  // ⑥a 带图发帖（已知 forum 域 bug：压缩完成后 picsBusy computed 不失效，按钮永不禁用解除）
  await page.setInputFiles('input[type=file]', pngPath)
  await page.waitForTimeout(8000)
  const submitDisabled = await page.locator('.btn.submit').isDisabled()
  const picMask = await page.locator('.pic-mask').allTextContents().catch(() => [])
  if (submitDisabled) {
    record(
      '⑥a 带图发帖提交',
      false,
      `submit 按钮持续禁用，pic-mask=${JSON.stringify(picMask)}（forum 域 bug：onFiles 改原始对象 status，picsBusy computed 不失效；实测压缩本身已完成）`
    )
    // 删掉图片，走纯文本路径把后端审核链路跑完
    await page.locator('.pic-del').first().click()
    await page.waitForTimeout(400)
  } else {
    record('⑥a 带图发帖提交', true, '按钮已解除禁用')
  }

  await page.click('.btn.submit')
  await page.waitForSelector('a:has-text("查看我的投稿")', { timeout: 8000 })
  record('⑥a2 发帖提交成功', true, '成功态出现')

  await page.goto(BASE + '/profile/admin')
  await page.waitForSelector('.queue-row', { timeout: 8000 })
  const fRow = page.locator('.queue-row', { hasText: FORUM_TITLE })
  record('⑥b 后台可见 pending 帖子', (await fRow.count()) > 0, `匹配行数=${await fRow.count()}`)
  await fRow.locator('.approve-btn').click()
  await page.waitForTimeout(600)

  await page.goto(BASE + '/forum')
  await page.waitForTimeout(800)
  const forumText = await page.locator('.page').textContent()
  record('⑥c /forum 列表帖子可见', forumText.includes(FORUM_TITLE), '')

  await page.goto(BASE + '/profile/my-posts')
  await page.waitForTimeout(600)
  const myText2 = (await page.locator('.list').textContent().catch(() => '')) || ''
  record(
    '⑥d 我的投稿帖子状态正确',
    myText2.includes(FORUM_TITLE) && myText2.includes('已发布'),
    `含标题=${myText2.includes(FORUM_TITLE)} 含已发布=${myText2.includes('已发布')}`
  )
} catch (e) {
  record('脚本未预期异常', false, e.message)
} finally {
  await browser.close()
}

const failed = results.filter((r) => !r.ok)
console.log(`\n===== 汇总：${results.length - failed.length}/${results.length} 通过 =====`)
process.exit(failed.length ? 1 : 0)
