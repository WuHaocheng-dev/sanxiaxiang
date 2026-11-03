/**
 * 其余写路径体检：实践档案 / 需求 / 私信。
 * 前面几轮只覆盖了发帖、建队、改资料，这三个同样是用户高频动作，
 * 「发不出去」的体感来源往往就在这些没测过的角落。
 */
import { chromium } from 'playwright'

const BASE = process.env.AUDIT_BASE || 'http://127.0.0.1:5199'
const stamp = Date.now()
const EMAIL = `w${String(stamp).slice(-8)}@sx-test.local`
const PASS = 'Audit2026pass'
const NICK = '体检' + String(stamp).slice(-3)

const R = []
const ok = (n, c, d = '') => { R.push({ n, c, d }); console.log(`${c ? '✓' : '✗'} ${n}${d ? ' — ' + d : ''}`) }

const browser = await chromium.launch()
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
page.setDefaultTimeout(45000)

const netErr = []
page.on('response', async (r) => {
  if (r.status() >= 400 && /\/rest\/v1\/|\/storage\/v1\//.test(r.url())) {
    let b = ''
    try { b = (await r.text()).slice(0, 220) } catch {}
    netErr.push(`${r.request().method()} ${r.status()} ${r.url().split('?')[0].slice(-60)} :: ${b}`)
  }
})
const jsErr = []
page.on('pageerror', (e) => jsErr.push(String(e).split('\n')[0].slice(0, 180)))

async function go(path) {
  for (let i = 0; i < 3; i++) {
    try { await page.goto(BASE + path, { waitUntil: 'commit', timeout: 40000 }); return } catch { await page.waitForTimeout(1200) }
  }
}
const wait = (ms = 2000) => page.waitForTimeout(ms)

// ---- 注册并跳过引导 ----
await go('/login')
await page.locator('.seg-btn:has-text("注册")').click()
await wait(400)
await page.locator('input[type="email"]').first().fill(EMAIL)
await page.locator('input[placeholder*="密码"]').first().fill(PASS)
const svg = decodeURIComponent(await page.locator('.cap-img').getAttribute('src'))
const m = svg.match(/(\d+)\s*([+\u00d7])\s*(\d+)/)
await page.locator('.cap-input').fill(String(m[2] === '+' ? +m[1] + +m[3] : +m[1] * +m[3]))
await page.locator('.auth-btn').filter({ hasText: /注册并进入/ }).click()
await wait(4500)
console.log('  注册后 URL:', page.url().replace(BASE, ''), '| 错误:', await page.locator('.auth-err').innerText().catch(() => '(无)'))
if (/onboarding/.test(page.url())) {
  await page.locator('.ob-input').first().fill(NICK)
  await page.locator('.ob-next').click(); await wait(300)
  await page.locator('.ob-input').first().fill('体检大学')
  await page.locator('.ob-next').click(); await wait(300)
  await page.locator('.ob-next').click(); await wait(2500)
}
ok('注册并完成资料', !/login/.test(page.url()), page.url().replace(BASE, ''))

// ---- 1. 发布实践档案 ----
await go('/practices/new')
await wait(1600)
try {
  await page.locator('[data-test="team-name"]').fill('体检实践团')
  await page.locator('[data-test="practice-title"]').fill('体检用实践档案 ' + stamp)
  const ta = page.locator('textarea').first()
  if (await ta.count()) await ta.fill('这是一条自动化体检生成的实践档案，用于确认提交链路是否通畅。')
  // 勾选肖像/合规授权
  const checks = page.locator('input[type="checkbox"]')
  const n = await checks.count()
  for (let i = 0; i < n; i++) await checks.nth(i).check().catch(() => {})
  await wait(300)
  const btn = page.locator('button').filter({ hasText: /提交|保存|发布档案/ }).last()
  await btn.click()
  await wait(4000)
  const t = await page.locator('body').innerText()
  ok('发布实践档案', /已提交|提交成功|等待审核|已发布/.test(t), (t.match(/[^\n]*(失败|错误|不能)[^\n]*/) || [''])[0].slice(0, 80))
} catch (e) {
  ok('发布实践档案', false, String(e).slice(0, 150))
}
await page.screenshot({ path: 'screenshots/p-practice.png', fullPage: true })

// ---- 2. 发布需求 ----
await go('/demands/new')
await wait(1600)
try {
  // 优先用 data-test 锚点，其次按 placeholder 兜底
  await page.locator('[data-test="demand-org"]').fill('体检镇人民政府').catch(() => {})
  await page.locator('[data-test="demand-contact-name"]').fill('体检验收').catch(() => {})
  await page.locator('[data-test="demand-proof"]').fill('91620000MA71XXXX2X').catch(() => {})
  const inputs = page.locator('input')
  const cnt = await inputs.count()
  for (let i = 0; i < cnt; i++) {
    const ph = (await inputs.nth(i).getAttribute('placeholder')) || ''
    if (/手机|座机|电话/.test(ph)) await inputs.nth(i).fill('13800138000').catch(() => {})
    else if (/微信/.test(ph)) await inputs.nth(i).fill('test_wx').catch(() => {})
    else if (/省份/.test(ph)) await inputs.nth(i).fill('甘肃省').catch(() => {})
    else if (/城市/.test(ph)) await inputs.nth(i).fill('陇南市').catch(() => {})
    else if (/区县/.test(ph)) await inputs.nth(i).fill('礼县').catch(() => {})
    else if (/暑期留守儿童/.test(ph)) await inputs.nth(i).fill('体检需求：需要一支队伍来做课业辅导').catch(() => {})
  }
  // 日期：需求必须填起止日期
  const dates = page.locator('input[type="date"]')
  const dc = await dates.count()
  const today = new Date()
  const d1 = today.toISOString().slice(0, 10)
  const d2 = new Date(today.getTime() + 14 * 864e5).toISOString().slice(0, 10)
  for (let i = 0; i < dc; i++) {
    await dates.nth(i).fill(i === 0 ? d1 : d2).catch(() => {})
  }
  const tas = page.locator('textarea')
  const tc = await tas.count()
  for (let i = 0; i < tc; i++) {
    await tas.nth(i).fill('这是自动化体检生成的需求描述，用于确认发布链路是否通畅，内容为测试用途。')
  }
  // 选一个需求类型 chip
  const chip = page.locator('button.chip, .type-chip, [class*="type"] button').first()
  if (await chip.count()) await chip.click().catch(() => {})
  await page.locator('[data-test="demand-consent"]').check().catch(() => {})
  await wait(300)
  await page.locator('button').filter({ hasText: /发布需求|提交|发布/ }).last().click()
  await wait(4000)
  const t = await page.locator('body').innerText()
  const bar = await page.locator('.submit-error, .err-bar, .err').first().innerText().catch(() => '')
  ok('发布需求', /已发布|提交成功|等待核实|已提交/.test(t), `bar=${bar} | ${t.replace(/\s+/g,' ').slice(0, 160)}`)
} catch (e) {
  ok('发布需求', false, String(e).slice(0, 150))
}
await page.screenshot({ path: 'screenshots/p-demand.png', fullPage: true })

// ---- 3. 私信 ----
await go('/messages')
await wait(2000)
try {
  const ta = page.locator('textarea').first()
  const can = await ta.count()
  if (!can) throw new Error('没有输入框（可能没有会话）')
  await ta.fill('体检私信：确认消息发送链路。')
  await page.locator('button').filter({ hasText: /发送/ }).last().click()
  await wait(3000)
  const t = await page.locator('body').innerText()
  ok('发私信', t.includes('体检私信'), '')
} catch (e) {
  ok('发私信', false, String(e).slice(0, 120))
}

console.log('\n--- 网络错误 ---')
netErr.length ? netErr.slice(0, 8).forEach((e) => console.log(e)) : console.log('（无）')
console.log('--- JS 错误 ---')
jsErr.length ? jsErr.slice(0, 6).forEach((e) => console.log(e)) : console.log('（无）')
console.log('\n--- 结果 ---')
R.forEach((r) => console.log(`${r.c ? 'PASS' : 'FAIL'}  ${r.n}  ${r.d}`))
console.log('\n账号:', EMAIL, PASS)

await browser.close()
