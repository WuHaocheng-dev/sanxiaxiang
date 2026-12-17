/**
 * 线上版互动验收（弱网版）：注册 → 点赞 → 收藏 → 关注 → 查库。
 * 与本地脚本的区别：所有等待都放大，并带重试，避免把「网络慢」误判成「功能坏」。
 */
import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'

const BASE = process.argv[2] || 'https://sanxiaxiang-team.pages.dev'
const EMAIL = `l${Date.now()}@sx-test.local`
const PASS = 'Test123456'
const POST_ID = 1
mkdirSync('shots', { recursive: true })

const sql = (q) => {
  try { return execFileSync('node', ['../scripts/db-query.mjs', q], { encoding: 'utf8', cwd: process.cwd() }).trim() }
  catch (e) { return String(e.stdout || e.message).trim() }
}
const num = (out) => {
  const m = out.match(/\n\s*(-?\d+)/)
  return m ? Number(m[1]) : -1
}
const count = (table, col = 'user_id') =>
  num(sql(`select count(*)::int as n from public.${table} where ${col} = (select id from auth.users where email='${EMAIL}')${col === 'follower_id' ? '::text' : ''}`))

const log = (ok, msg) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
const note = (m) => console.log(`      · ${m}`)

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e).split('\n')[0].slice(0, 140)))

async function open(url, sel, tries = 7) {
  for (let i = 0; i < tries; i++) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 })
      if (sel) await page.waitForSelector(sel, { timeout: 40000 })
      await page.waitForTimeout(2500)
      return true
    } catch (e) {
      if (i === tries - 1) return false
      console.log(`  （重试 ${i + 1}：${String(e.message).split('\n')[0].slice(0, 50)}）`)
    }
  }
  return false
}

async function solveCaptcha() {
  const src = await page.locator('.cap-img').getAttribute('src').catch(() => '')
  const m = decodeURIComponent(src || '').match(/(\d+)\s*([+\u00d7])\s*(\d+)/)
  if (!m) return null
  return m[2] === '+' ? +m[1] + +m[3] : +m[1] * +m[3]
}

/* 1. 注册 */
console.log('\n【1】注册（线上）')
const okLogin = await open(BASE + '/login', '.auth-btn')
log(okLogin, '登录页加载出来了')
if (!okLogin) { await browser.close(); process.exit(1) }

await page.locator('.seg-btn:has-text("注册")').click()
await page.waitForTimeout(800)
await page.locator('input[type="email"]').first().fill(EMAIL)
await page.locator('input[placeholder*="密码"]').first().fill(PASS)
const cap = await solveCaptcha()
if (cap !== null) await page.locator('.cap-input').fill(String(cap))
await page.locator('.auth-btn').filter({ hasText: /注册并进入/ }).click()
await page.waitForTimeout(9000)
const url1 = page.url().replace(BASE, '')
log(!url1.includes('/login'), `注册结果：${url1 || '/'}`)
sql(`update public.profiles set nickname='线上互动' where id=(select id from auth.users where email='${EMAIL}')`)

/* 2. 帖子详情 */
console.log('\n【2】打开发帖详情')
const okDetail = await open(`${BASE}/forum/${POST_ID}`, '.act')
log(okDetail, '详情页与操作按钮加载完成')
if (!okDetail) {
  console.log('页面异常：', errs.slice(0, 3).join(' | '))
  await browser.close(); process.exit(1)
}

/* 3. 点赞 */
console.log('\n【3】点赞')
await page.locator('.act').nth(0).click()
await page.waitForTimeout(10000)
const likes = count('likes')
log(likes >= 1, `likes 表该用户 ${likes} 行`)

/* 4. 收藏 */
console.log('\n【4】收藏')
await page.locator('.act').nth(1).click()
await page.waitForTimeout(10000)
const favs = count('favorites')
log(favs >= 1, `favorites 表该用户 ${favs} 行`)

/* 5. 关注 */
console.log('\n【5】关注作者')
await page.locator('.act').nth(2).click()
await page.waitForTimeout(10000)
const fols = count('follows', 'follower_id')
log(fols >= 1, `follows 表该用户 ${fols} 行`)
const ft = (await page.locator('.act').nth(2).textContent()).trim()
log(/已关注/.test(ft), `按钮文案：${ft}`)

await page.screenshot({ path: 'shots/live-actions.png', fullPage: false })

/* 6. 清理 */
console.log('\n【6】清理')
sql(`delete from public.likes where user_id=(select id from auth.users where email='${EMAIL}');
     delete from public.favorites where user_id=(select id from auth.users where email='${EMAIL}');
     delete from public.follows where follower_id=(select id from auth.users where email='${EMAIL}')::text;
     delete from public.notifications where user_id=(select id from auth.users where email='${EMAIL}');
     delete from public.profiles where id=(select id from auth.users where email='${EMAIL}');
     delete from auth.users where email='${EMAIL}';`)
console.log('清理完成')
console.log('页面异常：', errs.length ? errs.slice(0, 3).join(' | ') : '无')
await browser.close()
