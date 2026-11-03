/**
 * 认证页 / 建队页 未认证态自查（v1.9.0 写权限分级）
 *
 * 要验证的三件事：
 *   1. 新注册用户进 /verify 能看到「学校邮箱」卡片，且通道未开通时是降级文案而不是空白
 *   2. 未认证进 /teams/new 看到的是红牌「建队需要先完成认证」，按钮写「去认证后建队」
 *   3. 未认证进 /forum/new 不受影响（发帖必须仍然可用）
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const BASE = process.env.AUDIT_BASE || 'http://127.0.0.1:5199'
const EMAIL = `u${Date.now()}@sx-test.local`
const PASS = 'Test123456'
mkdirSync('shots', { recursive: true })

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e).split('\n')[0].slice(0, 140)))

const log = (ok, msg) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)

/** 注册表单带算式验证码（防机器人），从 SVG 里把两个数抠出来算 */
async function solveCaptcha() {
  const src = await page.locator('.cap-img').getAttribute('src')
  const svg = decodeURIComponent(src)
  const m = svg.match(/(\d+)\s*([+\u00d7])\s*(\d+)/)
  if (!m) return null
  const a = +m[1], b = +m[3]
  return m[2] === '+' ? a + b : a * b
}

// —— 注册 ——
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3500)
await page.locator('.seg-btn:has-text("注册")').click()
await page.waitForTimeout(600)
await page.locator('input[type="email"]').first().fill(EMAIL)
await page.locator('input[placeholder*="密码"]').first().fill(PASS)
const ans = await solveCaptcha()
await page.locator('.cap-input').fill(String(ans))
await page.locator('.auth-btn').filter({ hasText: /注册并进入/ }).click()
await page.waitForTimeout(4000)

const urlAfterSignup = page.url()
log(!urlAfterSignup.includes('/login'), `注册后离开登录页（${urlAfterSignup.replace(BASE, '')}）`)

// —— 认证页 ——
await page.goto(BASE + '/verify', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3000)

const mailCard = await page.$('.mail-card')
log(Boolean(mailCard), '认证页出现「用学校邮箱认证」卡片')

const offNote = await page.$('.mc-off-note')
const mailInput = await page.$('.mail-card input[type="email"]')
log(Boolean(offNote) || Boolean(mailInput),
  offNote ? '通道未开通时给出降级说明（而不是整块消失）' : '通道已开通，显示邮箱输入框')

const titleText = await page.textContent('.page-title').catch(() => '')
log(String(titleText).includes('身份认证'), `页面标题正确（${String(titleText).trim()}）`)

await page.screenshot({ path: 'shots/verify-unverified.png', fullPage: true })

// —— 建队页：必须是红牌，而不是"填完才报错" ——
await page.goto(BASE + '/teams/new', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(2500)
const gateText = await page.textContent('.gate-bar, .gate-card').catch(() => '')
log(/认证/.test(String(gateText)) && !/立刻可用/.test(String(gateText)), `建队页明确要求认证：${String(gateText).trim().slice(0, 44)}`)

const btnText = await page.textContent('.btn-submit').catch(() => '')
log(String(btnText).includes('去认证'), `建队按钮文案变成「${String(btnText).trim()}」`)
await page.screenshot({ path: 'shots/teams-new-unverified.png', fullPage: true })

// —— 发帖页：不受影响 ——
await page.goto(BASE + '/forum/new', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(2500)
const forumGate = await page.textContent('.gate-bar, .gate-card').catch(() => '')
log(!/要求先认证|需要先认证/.test(String(forumGate)), '发帖页没有被认证拦住（分级的关键）')

// —— 认证通过后必须放行（把测试账号直接置为 verified，模拟邮箱验证成功） ——
const dbq = (sql) => {
  try {
    return execFileSync('node', ['../scripts/db-query.mjs', '--json', sql], {
      cwd: process.cwd(),
      encoding: 'utf8',
      env: { ...process.env }
    })
  } catch (e) {
    return String(e.stdout || e.message)
  }
}

dbq(`select set_config('app.verify_write','on',false);
     update public.profiles set verify_status='verified', verify_level='l2', verify_method='school_email', verified_at=now()
      where id = (select id from auth.users where email='${EMAIL}');
     select set_config('app.verify_write','off',false);`)

await page.goto(BASE + '/teams/new', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3000)
const gateAfter = await page.$('.gate-bar, .gate-card')
log(!gateAfter, '认证后建队页不再显示拦截横幅（被正确放行）')
const btnAfter = await page.textContent('.btn-submit').catch(() => '')
log(/创建队伍/.test(String(btnAfter)), `认证后按钮恢复为「${String(btnAfter).trim()}」`)
await page.screenshot({ path: 'shots/teams-new-verified.png', fullPage: true })

console.log('\n页面异常：', errs.length ? errs.slice(0, 3).join(' | ') : '无')
console.log('测试账号：', EMAIL)
await browser.close()
