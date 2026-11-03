/**
 * 互动三件事是否真的落库（点赞 / 收藏 / 关注作者）
 *
 * 背景：likes / favorites / follows 三张表长期 0 行。
 * 查明原因是服务层只有 localStorage 分支——线上点了只写自己浏览器。
 * 本脚本验证修复后：点一次进库、刷新后状态还在、再点一次出库。
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const BASE = process.argv[2] || 'http://127.0.0.1:5188'
const EMAIL = `i${Date.now()}@sx-test.local`
const PASS = 'Test123456'
const POST_ID = 1
mkdirSync('shots', { recursive: true })

const sql = (q) => {
  try { return execFileSync('node', ['../scripts/db-query.mjs', q], { encoding: 'utf8', cwd: process.cwd() }).trim() }
  catch (e) { return String(e.stdout || e.message).trim() }
}
const count = (table) => {
  const out = sql(`select count(*)::int as n from public.${table} where user_id = (select id from auth.users where email='${EMAIL}')`)
  const m = out.match(/\n\s*(\d+)/)
  return m ? Number(m[1]) : -1
}
const countFollows = () => {
  const out = sql(`select count(*)::int as n from public.follows where follower_id = (select id from auth.users where email='${EMAIL}')::text`)
  const m = out.match(/\n\s*(\d+)/)
  return m ? Number(m[1]) : -1
}

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e).split('\n')[0].slice(0, 140)))
page.on('console', (m) => { if (m.type() === 'error') errs.push('C:' + m.text().slice(0, 140)) })
const log = (ok, msg) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
const note = (m) => console.log(`      · ${m}`)

async function solveCaptcha() {
  const src = await page.locator('.cap-img').getAttribute('src')
  const m = decodeURIComponent(src).match(/(\d+)\s*([+\u00d7])\s*(\d+)/)
  if (!m) return null
  return m[2] === '+' ? +m[1] + +m[3] : +m[1] * +m[3]
}

/* 1. 注册 */
console.log('\n【1】注册')
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3600)
await page.locator('.seg-btn:has-text("注册")').click()
await page.waitForTimeout(600)
await page.locator('input[type="email"]').first().fill(EMAIL)
await page.locator('input[placeholder*="密码"]').first().fill(PASS)
await page.locator('.cap-input').fill(String(await solveCaptcha()))
await page.locator('.auth-btn').filter({ hasText: /注册并进入/ }).click()
await page.waitForTimeout(4500)
log(!page.url().includes('/login'), `注册成功（${page.url().replace(BASE, '')}）`)
sql(`update public.profiles set nickname='互动测试', school='西北农林科技大学' where id=(select id from auth.users where email='${EMAIL}');`)

/* 2. 打开发帖详情 */
console.log('\n【2】打开帖子详情')
await page.goto(`${BASE}/forum/${POST_ID}`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('.act', { timeout: 20000 })
await page.waitForTimeout(2500)

const actCount = await page.locator('.act').count()
note(`操作按钮 ${actCount} 个（点赞/收藏/关注/分享）`)

/* 3. 点赞 */
console.log('\n【3】点赞')
const likeBtn = page.locator('.act').nth(0)
await likeBtn.click()
await page.waitForTimeout(2200)
const likeAfter = count('likes')
log(likeAfter >= 1, `点赞落库：likes 表该用户 ${likeAfter} 行`)
const likeOn = await likeBtn.evaluate((el) => el.classList.contains('on'))
log(likeOn, `按钮进入选中态（on=${likeOn}）`)

/* 4. 收藏 */
console.log('\n【4】收藏')
const favBtn = page.locator('.act').nth(1)
await favBtn.click()
await page.waitForTimeout(2200)
const favAfter = count('favorites')
log(favAfter >= 1, `收藏落库：favorites 表该用户 ${favAfter} 行`)

/* 5. 关注作者 */
console.log('\n【5】关注作者')
const followBtn = page.locator('.act').nth(2)
const beforeFollowText = (await followBtn.textContent()).trim()
await followBtn.click()
await page.waitForTimeout(2200)
const folAfter = countFollows()
log(folAfter >= 1, `关注落库：follows 表该用户 ${folAfter} 行`)
const afterFollowText = (await followBtn.textContent()).trim()
note(`按钮文案：${beforeFollowText} → ${afterFollowText}`)
log(/已关注/.test(afterFollowText), '按钮文案变成「已关注」（字段读对了）')

/* 6. 刷新后状态是否还在 */
console.log('\n【6】刷新后状态保持')
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('.act', { timeout: 20000 })
await page.waitForTimeout(2800)
const onStates = await page.locator('.act').evaluateAll((els) =>
  els.slice(0, 3).map((e) => e.classList.contains('on'))
)
log(onStates[0] === true, `刷新后点赞仍选中（${JSON.stringify(onStates)}）`)
log(onStates[1] === true, '刷新后收藏仍选中')
const ft = (await page.locator('.act').nth(2).textContent()).trim()
log(/已关注/.test(ft), `刷新后仍显示「${ft}」`)
await page.screenshot({ path: 'shots/forum-actions.png', fullPage: true })

/* 7. 再点一次应取消 */
console.log('\n【7】取消')
await page.locator('.act').nth(0).click()
await page.waitForTimeout(1800)
log(count('likes') === 0, '再点一次点赞：likes 已清空')
await page.locator('.act').nth(1).click()
await page.waitForTimeout(1800)
log(count('favorites') === 0, '再点一次收藏：favorites 已清空')
await page.locator('.act').nth(2).click()
await page.waitForTimeout(1800)
log(countFollows() === 0, '再点一次关注：follows 已清空')

/* 8. 清理 */
sql(`delete from public.likes where user_id=(select id from auth.users where email='${EMAIL}');
     delete from public.favorites where user_id=(select id from auth.users where email='${EMAIL}');
     delete from public.follows where follower_id=(select id from auth.users where email='${EMAIL}')::text;
     delete from public.notifications where user_id=(select id from auth.users where email='${EMAIL}');
     delete from auth.users where email='${EMAIL}';`)
console.log('\n清理完成')
console.log('页面异常：', errs.length ? errs.slice(0, 4).join(' | ') : '无')
await browser.close()
