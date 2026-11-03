/**
 * 写路径体检 v2：真实注册 → 补全资料 → 发帖 → 建队 → 改昵称 → 回个人页校验
 * 用 placeholder 定位（注册态密码框 type=text），并自动解析算式验证码。
 */
import { chromium } from 'playwright'

const BASE = process.env.AUDIT_BASE || 'http://127.0.0.1:5199'
const stamp = Date.now()
const EMAIL = `audit${stamp}@sx-test.local`
const PASS = 'Audit2026pass'
const NICK = '改名体检' + String(stamp).slice(-4)

const results = []
function step(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`)
}

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } })
const page = await ctx.newPage()

const netErrors = []
page.on('response', async (res) => {
  const u = res.url()
  if (!/\/rest\/v1\/|\/auth\/v1\/|\/storage\/v1\//.test(u)) return
  if (res.status() >= 400) {
    let body = ''
    try { body = (await res.text()).slice(0, 500) } catch { /* ignore */ }
    netErrors.push({ url: u.replace(/^https?:\/\/[^/]+/, ''), status: res.status(), body, method: res.request().method() })
  }
})
const consoleErrors = []
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 400)) })
page.on('pageerror', (e) => consoleErrors.push('PAGEERROR: ' + String(e).slice(0, 400)))

async function solveCaptcha() {
  const src = await page.locator('.cap-img').getAttribute('src')
  const svg = decodeURIComponent(src)
  const m = svg.match(/(\d+)\s*([+\u00d7])\s*(\d+)/)
  if (!m) return null
  const a = +m[1], b = +m[3]
  return m[2] === '+' ? a + b : a * b
}

async function settle(ms = 2500) {
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(ms)
}

// ---------- 1. 注册 ----------
await page.goto(BASE + '/login', { waitUntil: 'networkidle' })
await page.locator('.seg-btn:has-text("注册")').click()
await page.waitForTimeout(500)
try {
  await page.locator('input[type="email"]').first().fill(EMAIL)
  await page.locator('input[placeholder*="密码"]').first().fill(PASS)
  const ans = await solveCaptcha()
  await page.locator('.cap-input').fill(String(ans))
  await page.locator('.auth-btn').filter({ hasText: /注册并进入/ }).click()
  await settle(3000)
  const url = page.url()
  step('注册', !url.includes('/login'), `ans=${ans} url=${url}`)
} catch (e) {
  step('注册', false, String(e).slice(0, 300))
}
await page.screenshot({ path: 'screenshots/a1-register.png', fullPage: false })

// ---------- 2. onboarding ----------
if (/onboarding/.test(page.url())) {
  try {
    await page.locator('input').nth(0).fill('体检同学')
    const school = page.locator('input').nth(1)
    if (await school.count()) await school.fill('体检大学')
    await page.locator('button').filter({ hasText: /完成|保存|进入|开始/ }).last().click()
    await settle(2500)
    step('补全资料', !/onboarding/.test(page.url()), `url=${page.url()}`)
  } catch (e) {
    step('补全资料', false, String(e).slice(0, 300))
  }
} else {
  step('补全资料', true, '未触发（注册表单未含资料项）')
}
await page.screenshot({ path: 'screenshots/a2-onboarding.png', fullPage: false })

// ---------- 3. 发帖 ----------
await page.goto(BASE + '/forum/new', { waitUntil: 'networkidle' })
await settle(1200)
await page.screenshot({ path: 'screenshots/a3-compose.png', fullPage: true })
try {
  const titleSel = page.locator('input[type="text"]').first()
  const hasTitle = await titleSel.count()
  if (!hasTitle) throw new Error('投稿页没有标题输入框')
  await titleSel.fill('体检帖 ' + new Date().toISOString().slice(0, 16))
  const ta = page.locator('textarea').first()
  await ta.fill('这是一条自动化体检产生的帖子，用于确认发布链路是否通。')
  await page.waitForTimeout(300)
  const submit = page.locator('button').filter({ hasText: /^发布|提交审核|发布帖|投稿/ }).last()
  const btnText = await submit.innerText().catch(() => '?')
  await submit.click()
  await settle(4000)
  const bodyText = await page.locator('body').innerText()
  const errLine = (bodyText.match(/(未通过|需要认证|请先.{0,10}认证|无权限|失败|不能发布|请完善)[^\n]{0,40}/) || [])[0] || ''
  step('发帖', !page.url().includes('/new'), `按钮="${btnText}" url=${page.url()} ${errLine ? '提示: ' + errLine : ''}`)
} catch (e) {
  step('发帖', false, String(e).slice(0, 300))
}
await page.screenshot({ path: 'screenshots/a4-after-post.png', fullPage: true })

// ---------- 4. 建队 ----------
await page.goto(BASE + '/teams/new', { waitUntil: 'networkidle' })
await settle(1200)
await page.screenshot({ path: 'screenshots/a5-team-new.png', fullPage: true })
try {
  const t = page.locator('input[type="text"]').first()
  if (!(await t.count())) throw new Error('建队页没有名称输入框')
  await t.fill('体检小队' + String(stamp).slice(-4))
  const ta = page.locator('textarea').first()
  if (await ta.count()) await ta.fill('自动化体检用队伍，稍后清理。')
  const submit = page.locator('button').filter({ hasText: /^创建|创建队伍|建队|提交/ }).last()
  const bt = await submit.innerText().catch(() => '?')
  await submit.click()
  await settle(3500)
  const bodyText = await page.locator('body').innerText()
  const errLine = (bodyText.match(/(未通过|需要认证|请先.{0,10}认证|无权限|失败|不能创建|请完善)[^\n]{0,40}/) || [])[0] || ''
  step('建队', !page.url().includes('/new'), `按钮="${bt}" url=${page.url()} ${errLine ? '提示: ' + errLine : ''}`)
} catch (e) {
  step('建队', false, String(e).slice(0, 300))
}
await page.screenshot({ path: 'screenshots/a6-after-team.png', fullPage: true })

// ---------- 5. 改昵称 ----------
await page.goto(BASE + '/profile/edit', { waitUntil: 'networkidle' })
await settle(1500)
await page.screenshot({ path: 'screenshots/a7-profile-edit.png', fullPage: true })
try {
  const nick = page.locator('input').filter({ hasNot: page.locator('[readonly]') }).nth(1)
  const nickInput = page.locator('input[maxlength="20"]').first()
  await nickInput.fill(NICK)
  await page.locator('button').filter({ hasText: /保存/ }).last().click()
  await settle(3000)
  const txt = await page.locator('body').innerText()
  step('改昵称', txt.includes('已保存'), txt.includes('已保存') ? '提示已保存' : '无保存提示：' + txt.slice(0, 150).replace(/\n/g, ' '))
} catch (e) {
  step('改昵称', false, String(e).slice(0, 300))
}

// ---------- 6. 落库校验 ----------
await page.goto(BASE + '/profile', { waitUntil: 'networkidle' })
await settle(2000)
const pt = await page.locator('body').innerText()
step('昵称落库', pt.includes(NICK), pt.includes(NICK) ? '个人页显示 ' + NICK : '个人页未见新昵称')
await page.screenshot({ path: 'screenshots/a8-profile.png', fullPage: true })

console.log('\n===== 网络错误（4xx/5xx） =====')
if (!netErrors.length) console.log('（无）')
netErrors.forEach((e) => console.log(`[${e.method} ${e.status}] ${e.url}\n    ${e.body}`))

console.log('\n===== 控制台错误 =====')
if (!consoleErrors.length) console.log('（无）')
consoleErrors.slice(0, 12).forEach((e) => console.log('· ' + e))

console.log('\n===== 汇总 =====')
results.forEach((r) => console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}  ${r.detail}`))
console.log('\n测试账号:', EMAIL, '/', PASS, ' 昵称:', NICK)

await browser.close()
