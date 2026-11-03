/**
 * 验收脚本：注册 → 首次补全 → 改昵称 → 发帖 → 建队 → 回个人页核对
 * 全程记录 4xx/5xx 与页面提示，作为「能不能用」的最终判据。
 */
import { chromium } from 'playwright'

const BASE = process.env.AUDIT_BASE || 'http://127.0.0.1:5199'
const stamp = Date.now()
const EMAIL = `v17${String(stamp).slice(-8)}@sx-test.local`
const PASS = 'Audit2026pass'
const NICK = '验收同学' + String(stamp).slice(-3)

const R = []
const ok = (n, c, d = '') => { R.push({ n, c, d }); console.log(`${c ? '✓' : '✗'} ${n}${d ? ' — ' + d : ''}`) }

const browser = await chromium.launch()
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
const netErr = []
page.on('response', async (res) => {
  if (res.status() >= 400 && /\/rest\/v1\/|\/auth\/v1\/|\/storage\/v1\//.test(res.url())) {
    let b = ''
    try { b = (await res.text()).slice(0, 260) } catch {}
    netErr.push(`${res.request().method()} ${res.status()} ${res.url().replace(/^https?:\/\/[^/]+/, '')} :: ${b}`)
  }
})
const jsErr = []
page.on('pageerror', (e) => jsErr.push(String(e).slice(0, 200)))

const settle = async (ms = 2200) => {
  await page.waitForLoadState('load').catch(() => {})
  await page.waitForTimeout(ms)
}

/* 1. 注册（现在密码框是 type=password） */
await page.goto(BASE + '/login', { waitUntil: 'load' })
await page.locator('.seg-btn:has-text("注册")').click()
await page.waitForTimeout(400)
await page.locator('input[type="email"]').first().fill(EMAIL)
const pwType = await page.locator('input[placeholder*="密码"]').first().getAttribute('type')
await page.locator('input[placeholder*="密码"]').first().fill(PASS)
const capSvg = decodeURIComponent(await page.locator('.cap-img').getAttribute('src'))
const m = capSvg.match(/(\d+)\s*([+\u00d7])\s*(\d+)/)
const ans = m[2] === '+' ? +m[1] + +m[3] : +m[1] * +m[3]
await page.locator('.cap-input').fill(String(ans))
await page.locator('.auth-btn').filter({ hasText: /注册并进入/ }).click()
await settle(3200)
ok('注册', !page.url().includes('/login'), `pw-type=${pwType} url=${page.url().replace(BASE, '')}`)

/* 2. onboarding 应被强制触发，且昵称框为空 */
const onOnboarding = /onboarding/.test(page.url())
ok('新用户进引导', onOnboarding, page.url().replace(BASE, ''))
if (onOnboarding) {
  await page.waitForTimeout(600)
  const nickVal = await page.locator('.ob-input').first().inputValue()
  ok('默认昵称不预填', nickVal === '', `预填值="${nickVal}"`)
  await page.locator('.ob-input').first().fill(NICK)
  await page.locator('.ob-next').click()
  await page.waitForTimeout(400)
  await page.locator('.ob-input').first().fill('验收大学')
  await page.locator('.ob-next').click()
  await page.waitForTimeout(400)
  await page.locator('.ob-next').click()
  await settle(2800)
  ok('完成引导', !/onboarding/.test(page.url()), page.url().replace(BASE, ''))
}

/* 3. 个人页应显示昵称，不是邮箱 */
await page.goto(BASE + '/profile', { waitUntil: 'load' })
await settle(1800)
const pTxt = await page.locator('body').innerText()
ok('个人页显示昵称', pTxt.includes(NICK), pTxt.includes(NICK) ? NICK : '未见昵称')
ok('个人页不暴露邮箱', !pTxt.includes(EMAIL), pTxt.includes(EMAIL) ? '仍在显示邮箱' : '已隐藏')
await page.screenshot({ path: 'screenshots/v1-profile.png', fullPage: true })

/* 4. 发帖 */
await page.goto(BASE + '/forum/new', { waitUntil: 'load' })
await settle(1200)
const composeTitle = '验收帖 ' + new Date().toISOString().slice(11, 16)
await page.locator('input[placeholder*="一句话"]').first().fill(composeTitle)
await page.locator('textarea').first().fill('这是 v1.7.0 验收脚本生成的帖子，用于确认普通用户（未认证）也能发布。')
await page.locator('input[placeholder*="静宁"]').first().fill('验收小队')
await page.waitForTimeout(300)
const submitBtn = page.locator('button').filter({ hasText: /提交审核|发布/ }).last()
await submitBtn.click()
await settle(4000)
const afterPost = await page.locator('body').innerText()
const postOk = !page.url().includes('/forum/new') || /已提交|发布成功|等待审核/.test(afterPost)
ok('未认证用户发帖', postOk, `url=${page.url().replace(BASE, '')}`)
await page.screenshot({ path: 'screenshots/v1-after-post.png', fullPage: true })

/* 5. 帖子在列表里能找到（自己的待审帖） */
await page.goto(BASE + '/forum', { waitUntil: 'load' })
await settle(2000)
const listTxt = await page.locator('body').innerText()
ok('列表能看到自己的帖子', listTxt.includes(composeTitle), listTxt.includes(composeTitle) ? '已出现' : '列表里找不到')
await page.screenshot({ path: 'screenshots/v1-forum.png', fullPage: true })

/* 6. 建队（资料已完整：昵称+学校） */
await page.goto(BASE + '/teams/new', { waitUntil: 'load' })
await settle(1200)
const teamName = '验收小队' + String(stamp).slice(-3)
await page.locator('input[placeholder*="静宁苹果"]').first().fill(teamName)
await page.locator('input[placeholder*="内蒙古科技"]').first().fill('验收大学')
await page.selectOption('select', { index: 1 }).catch(() => {})
const ta = page.locator('textarea').first()
if (await ta.count()) await ta.fill('验收脚本创建，用于确认资料完整的普通用户可以直接建队。')
await page.waitForTimeout(300)
await page.locator('button').filter({ hasText: /^创建队伍|创建/ }).last().click()
await settle(4000)
ok('资料完整即可建队', /\/teams\/\d+/.test(page.url()), `url=${page.url().replace(BASE, '')}`)
await page.screenshot({ path: 'screenshots/v1-team.png', fullPage: true })

/* 7. 改昵称 + 校验落库 */
await page.goto(BASE + '/profile/edit', { waitUntil: 'load' })
await settle(1500)
const newNick = '改名后' + String(stamp).slice(-3)
await page.locator('input[maxlength="20"]').first().fill(newNick)
const saveBar = page.locator('.save-bar .btn-submit')
const barVisible = await saveBar.isVisible()
await saveBar.click()
await settle(2500)
const editTxt = await page.locator('body').innerText()
ok('保存按钮在视口内可点', barVisible, barVisible ? '固定在底部' : '不可见')
ok('改昵称提示已保存', editTxt.includes('已保存'), editTxt.includes('已保存') ? 'ok' : '无提示')
await page.screenshot({ path: 'screenshots/v1-edit.png', fullPage: true })

await page.goto(BASE + '/profile', { waitUntil: 'load' })
await settle(1800)
const p2 = await page.locator('body').innerText()
ok('个人页昵称真的变了', p2.includes(newNick), p2.includes(newNick) ? newNick : '还是旧值')
await page.screenshot({ path: 'screenshots/v1-profile-2.png', fullPage: true })

console.log('\n--- 网络错误 ---')
netErr.length ? netErr.forEach((e) => console.log(e)) : console.log('（无）')
console.log('\n--- JS 错误 ---')
jsErr.length ? jsErr.forEach((e) => console.log(e)) : console.log('（无）')
console.log('\n--- 结果 ---')
R.forEach((r) => console.log(`${r.c ? 'PASS' : 'FAIL'}  ${r.n}  ${r.d}`))
console.log('\n账号:', EMAIL, '/', PASS, '昵称:', newNick)

await browser.close()
