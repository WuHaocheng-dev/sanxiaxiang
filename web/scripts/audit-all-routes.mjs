/**
 * 全站回归：逐路由检查渲染、JS 异常、4xx/5xx。
 * 目的不是截图好看，而是确认「没有一页是白屏或报错的」。
 */
import { chromium } from 'playwright'

const BASE = process.env.AUDIT_BASE || 'http://127.0.0.1:5199'
const EMAIL = process.argv[2]
const PASS = process.argv[3]

// 需要真实 id 的动态路由，从线上库取一条
const ROUTES = [
  '/', '/practices', '/practices/new', '/practices/map',
  '/guide',
  '/articles', '/forum', '/forum/new',
  '/teams', '/teams/new', '/teams/mine', '/teams/calendar',
  '/demands', '/demands/new', '/demands/mine',
  '/gallery', '/resources', '/dashboard', '/ai',
  '/mentors/apply', '/messages', '/notifications',
  '/profile', '/profile/edit', '/profile/my-posts', '/profile/report',
  '/verify', '/privacy', '/agreement',
  '/profile/admin', '/profile/admin/verify', '/profile/admin/demands'
]

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
const page = await ctx.newPage()

// 收集每页的错误（导航时清空）
let bucket = []
page.on('pageerror', (e) => bucket.push('JS: ' + String(e).split('\n')[0].slice(0, 160)))
page.on('console', (m) => { if (m.type() === 'error') bucket.push('CONSOLE: ' + m.text().slice(0, 160)) })
page.on('response', async (res) => {
  if (res.status() >= 400 && /\/rest\/v1\/|\/auth\/v1\/|\/storage\/v1\//.test(res.url())) {
    let b = ''
    try { b = (await res.text()).slice(0, 120) } catch {}
    bucket.push(`HTTP ${res.status()} ${res.url().replace(/^https?:\/\/[^/]+/, '').split('?')[0]} ${b}`)
  }
})

if (EMAIL) {
  await page.goto(BASE + '/login', { waitUntil: 'networkidle' })
  await page.locator('input[type="email"]').first().fill(EMAIL)
  await page.locator('input[placeholder*="密码"]').first().fill(PASS)
  await page.locator('.auth-btn').filter({ hasText: /^登录$/ }).click()
  await page.waitForTimeout(3000)
  console.log('登录:', page.url().replace(BASE, ''))
}

const rows = []
for (const path of ROUTES) {
  bucket = []
  await page.goto(BASE + path, { waitUntil: 'networkidle' }).catch(() => {})
  await page.waitForTimeout(900)
  const info = await page.evaluate(() => {
    const main = document.querySelector('main, #app')
    const text = (main?.innerText || '').replace(/\s+/g, ' ').trim()
    return {
      len: text.length,
      head: text.slice(0, 80),
      // 白屏判定：可见文本过少
      blank: text.length < 24
    }
  })
  const realPath = page.url().replace(BASE, '')
  rows.push({ path, realPath, ...info, errs: bucket.slice(0, 3) })
  const flag = info.blank ? 'BLANK' : (bucket.length ? 'WARN' : 'OK')
  console.log(`${flag.padEnd(5)} ${path.padEnd(26)} -> ${realPath.padEnd(26)} ${info.len}字  ${bucket[0] || ''}`)
}

console.log('\n=== 需要处理的问题 ===')
const bad = rows.filter((r) => r.blank || r.errs.length)
if (!bad.length) console.log('（无）')
bad.forEach((r) => {
  console.log(`\n${r.path} -> ${r.realPath}`)
  console.log('  文本:', r.head || '(空)')
  r.errs.forEach((e) => console.log('  ·', e))
})

await browser.close()
