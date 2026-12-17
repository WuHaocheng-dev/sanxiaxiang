/**
 * 线上点赞到底发生了什么：把 XHR/fetch 的请求与响应全打出来。
 * 只做一件事——看清楚「点了之后发了什么、回了什么」。
 */
import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'

const BASE = 'https://sanxiaxiang-team.pages.dev'
const EMAIL = `D${Date.now()}@sx-test.local`
const PASS = 'Test123456'

const sql = (q) => {
  try { return execFileSync('node', ['../scripts/db-query.mjs', q], { encoding: 'utf8', cwd: process.cwd() }).trim() }
  catch (e) { return String(e.stdout || e.message).trim() }
}

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })
const page = await ctx.newPage()

const net = []
page.on('response', async (r) => {
  const u = r.url()
  if (!/supabase|\/sb\/|\/rest\/v1\/|\/auth\/v1\//.test(u)) return
  let body = ''
  if (r.request().method() !== 'GET') {
    try { body = (await r.text()).slice(0, 200) } catch {}
  }
  net.push(`${r.request().method()} ${r.status()} ${u.replace(/^https?:\/\/[^/]+/, '').split('?')[0]} ${body}`)
})
page.on('console', (m) => {
  const t = m.text()
  if (/net\]|remoteOrLocal|Error|错误|失败/.test(t)) console.log(`  [console.${m.type()}] ${t.slice(0, 180)}`)
})
page.on('pageerror', (e) => console.log('  [pageerror]', String(e).split('\n')[0].slice(0, 180)))

async function open(url, sel) {
  for (let i = 0; i < 8; i++) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 })
      if (sel) await page.waitForSelector(sel, { timeout: 40000 })
      await page.waitForTimeout(2500)
      return true
    } catch {
      console.log(`  （导航重试 ${i + 1}）`)
    }
  }
  return false
}

console.log('\n[1] 注册')
if (!(await open(BASE + '/login', '.auth-btn'))) { await browser.close(); process.exit(1) }
await page.locator('.seg-btn:has-text("注册")').click()
await page.waitForTimeout(1000)
await page.locator('input[type="email"]').first().fill(EMAIL)
await page.locator('input[placeholder*="密码"]').first().fill(PASS)
const src = await page.locator('.cap-img').getAttribute('src').catch(() => '')
const m = decodeURIComponent(src || '').match(/(\d+)\s*([+\u00d7])\s*(\d+)/)
if (m) await page.locator('.cap-input').fill(String(m[2] === '+' ? +m[1] + +m[3] : +m[1] * +m[3]))
await page.locator('.auth-btn').filter({ hasText: /注册并进入/ }).click()
await page.waitForTimeout(10000)
console.log('  注册后位置：', page.url().replace(BASE, ''))


console.log('\n[2] 打开帖子详情')
if (!(await open(`${BASE}/forum/1`, '.act'))) { console.log('详情页打不开'); await browser.close(); process.exit(1) }
net.length = 0

console.log('\n[3] 点赞 —— 观察网络')
await page.locator('.act').nth(0).click()
await page.waitForTimeout(12000)
console.log('  请求序列：')
net.forEach((l) => console.log('    ' + l))

console.log('\n[4] 库里有没有')
const chk = (t, col) => sql(`select count(*)::int as n from public.${t} where ${col} = (select id from auth.users where email='${EMAIL}')${col === 'follower_id' ? '::text' : ''}`)
console.log('  likes   :', chk('likes', 'user_id').split('\n').filter(Boolean).slice(0, 3).join(' '))
console.log('  原始输出：', chk('likes', 'user_id').slice(0, 120).replace(/\n/g, ' | '))

console.log('\n[5] 清理')
sql(`delete from public.likes where user_id = (select id from auth.users where email='${EMAIL}');
     delete from public.favorites where user_id = (select id from auth.users where email='${EMAIL}');
     delete from public.follows where follower_id = (select id from auth.users where email='${EMAIL}')::text;
     delete from public.notifications where user_id = (select id from auth.users where email='${EMAIL}');
     delete from public.profiles where id = (select id from auth.users where email='${EMAIL}');
     delete from auth.users where email='${EMAIL}';`)
console.log('  清理完成')
await browser.close()
