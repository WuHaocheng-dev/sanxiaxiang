/**
 * 建队 + 发帖 两条主链路
 *
 * 这两条是用户反馈「不能用」的原话指的两个功能。
 * v1.7.0 修过一轮（权限降级），v1.9.0 又把建队收回到「必须已认证」。
 * 本脚本用已认证账号走完整路径：填表 → 提交 → 落库 → 列表可见 → 详情可打开。
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { provisionAccount, signInUI } from './_audit-account.mjs'

const BASE = process.argv[2] || 'http://127.0.0.1:5188'
const EMAIL = `c${Date.now()}@sx-test.local`
const STAMP = Date.now().toString().slice(-5)
const TEAM = `果业助农调研团${STAMP}`
const POST = `果农访谈一般安排在什么时段不打扰人${STAMP}`
mkdirSync('shots', { recursive: true })

const sql = (q) => {
  try { return execFileSync('node', ['../scripts/db-query.mjs', q], { encoding: 'utf8', cwd: process.cwd() }).trim() }
  catch (e) { return String(e.stdout || e.message).trim() }
}
const log = (ok, msg) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
const note = (m) => console.log(`      · ${m}`)
const one = (out) => (out.match(/\n\s*(\d+)\s*$/m) || [])[1]

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e).split('\n')[0].slice(0, 150)))

/* 1. 建号 + 登录 + 认证 */
console.log('\n【1】准备账号并登录')
const pass = await provisionAccount(EMAIL)
const signedIn = await signInUI(page, BASE, EMAIL, pass)
sql(`update public.profiles set nickname='果业小队队长', school='西北农林科技大学',
     verify_status='verified', verify_level='l2', verified_at=now()
     where id=(select id from auth.users where email='${EMAIL}');`)
log(signedIn, '登录成功')
if (!signedIn) {
  note(await page.locator('.auth-err').first().textContent().catch(() => '无错误文案'))
  await browser.close()
  process.exit(1)
}

/* 2. 建队 */
console.log('\n【2】建队')
await page.goto(BASE + '/teams/new', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3500)
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('.btn-submit', { timeout: 20000 })
await page.waitForTimeout(1800)

const gate = await page.$('.gate-bar, .gate-card')
log(!gate, '已认证账号没被拦截横幅挡住')

await page.locator('input[placeholder*="静宁苹果产业调研团"]').fill(TEAM)
await page.locator('input[placeholder*="内蒙古科技大学"]').fill('西北农林科技大学')
await page.locator('input[placeholder*="微信号"]').fill('13800005678')

// 实践省份 / 城市：v1.9 起都改成联动下拉，旧的「平凉」文本框选择器已不存在。
// 先按选项文字找到省份 select，紧随其后的就是实践城市 select。
const selects = page.locator('select')
const provIdx = await page.evaluate(() =>
  [...document.querySelectorAll('select')].findIndex((s) => [...s.options].some((o) => o.text === '陕西省'))
)
if (provIdx >= 0) {
  await selects.nth(provIdx).selectOption({ label: '陕西省' })
  await page.waitForTimeout(900)
  const cityIdx = provIdx + 1
  const cityLabels = await selects.nth(cityIdx).evaluate((el) => [...el.options].map((o) => o.text.trim()))
  const city = cityLabels.find((t) => t.includes('陇南'))
  if (city) {
    await selects.nth(cityIdx).selectOption({ label: city })
    note(`实践地区：陕西省 / ${city}`)
  } else {
    note(`实践城市下拉无「陇南」（${cityLabels.slice(0, 5).join('/')}），选第一个可用项`)
    const first = cityLabels.find((t) => t && t !== '请选择城市' && t !== '先选省份')
    if (first) await selects.nth(cityIdx).selectOption({ label: first })
  }
} else note('没有省份下拉，跳过')

const intro = await page.$('textarea')
if (intro) {
  await intro.fill('依托当地苹果产业，调研种植、分级、物流与售价四个环节，找出农户增收的卡点。')
  note('已填队伍简介')
}

const btn = await page.locator('.btn-submit').first()
const btnText = (await btn.textContent()).trim()
note(`按钮文案：${btnText}`)
log(!/去认证/.test(btnText), '按钮是可提交状态（不是「去认证后建队」）')

await btn.click()
await page.waitForTimeout(9000)

const urlAfter = page.url()
const teamId = (urlAfter.match(/\/teams\/(\d+)/) || [])[1]
log(Boolean(teamId), `提交后跳到队伍详情（${urlAfter.replace(BASE, '') || '未跳转'}）`)

const teamRow = sql(`select id || ' / ' || name from public.teams where name='${TEAM}'`)
log(teamRow.includes(TEAM), '队伍已落库')
await page.screenshot({ path: 'shots/team-created.png', fullPage: true })

if (teamId) {
  const detailText = await page.textContent('body')
  log(String(detailText).includes(TEAM), '详情页显示队伍名')
  const errOnPage = await page.$('.not-found, .empty-state')
  if (errOnPage) note('详情页出现空态，可能数据没读到')
}

// 列表页
await page.goto(BASE + '/teams', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(4000)
const listText = await page.textContent('body')
log(String(listText).includes(TEAM), '组队大厅列表能看到新队伍')

/* 3. 发帖 */
console.log('\n【3】发帖')
await page.goto(BASE + '/forum/new', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(4000)
await page.waitForSelector('.input-title', { timeout: 20000 })

// 话题：点第一个可选 chip
const chip = await page.$('[class*="topic"] button, .chip, .tag')
if (chip) { await chip.click().catch(() => {}); note('已选话题标签') }

// 团队名称是必填项，漏填只会在提交后报一句「请填写团队名称」
await page.locator('.input-team').fill('果业助农调研团')
await page.locator('.input-title').fill(POST)
await page.locator('textarea').first().fill('去年我们在礼县做了两周走访，上午十点前和傍晚六点后家里才有人。中午在地头，访谈容易被打断。想问问大家一般怎么排时间。')
const submitBtn = await page.locator('.btn.submit').first()
await submitBtn.click()
await page.waitForTimeout(9000)

note(`提交后 URL：${page.url().replace(BASE, '')}`)
const ls = await page.evaluate(() => {
  const raw = localStorage.getItem('forum:runtime:posts')
  let n = 0, first = ''
  try { const a = JSON.parse(raw); n = a.length; first = a[0]?.title || '' } catch {}
  return { has: Boolean(raw), n, first, online: navigator.onLine, lsKeys: Object.keys(localStorage).filter(k => /forum|offline|queue/i.test(k)) }
})
note(`localStorage：online=${ls.online} runtimePosts=${ls.n} 首条=${ls.first} keys=${ls.lsKeys.join(',')}`)
const btnState = await page.locator('.btn.submit').first().textContent().catch(() => '')
note(`提交按钮现在是：${String(btnState).trim()}`)
const bodySnip = await page.textContent('body').catch(() => '')
note(`页面片段：${String(bodySnip).replace(/\s+/g, ' ').slice(0, 100)}`)
const recent = sql(`select id || ' | ' || left(title, 26) as r from public.posts order by created_at desc limit 3`)
console.log(recent.split('\n').filter(l => l.includes('|')).map(l => '      ' + l.trim()).join('\n'))
// left(title,20) 会把尾部的流水号截掉，断言因此永远匹配不上
const postRow = sql(`select id || ' / ' || title from public.posts where title like '%${STAMP}%'`)
log(postRow.includes(String(STAMP)), '帖子已落库')
if (postRow.includes(String(STAMP))) {
  const pid = (postRow.match(/(\d+)\s*\/ /) || [])[1]
  note(`新帖 id=${pid}`)
  await page.goto(`${BASE}/forum/${pid}`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(4000)
  const pt = await page.textContent('body')
  log(String(pt).includes('上午十点前'), '帖子详情能打开并显示正文')
  await page.screenshot({ path: 'shots/post-created.png', fullPage: true })
}

/* 4. 清理 */
console.log('\n【4】清理')
sql(`delete from public.posts where title like '%${STAMP}%';
     delete from public.team_members where team_id in (select id from public.teams where name='${TEAM}');
     delete from public.teams where name='${TEAM}';
     delete from public.profiles where id=(select id from auth.users where email='${EMAIL}');
     delete from auth.users where email='${EMAIL}';`)
console.log('清理完成')
console.log('\n页面异常：', errs.length ? errs.slice(0, 3).join(' | ') : '无')
await browser.close()
