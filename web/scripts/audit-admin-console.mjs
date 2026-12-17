/**
 * 端到端验收：用管理员账号登录线上站点，走一遍
 *   个人中心（入口可见） → 管理后台（免口令） → 认证审核（能看到待审）
 * 用法：ADMIN_EMAIL=x ADMIN_PASSWORD=y node check-admin.mjs
 */
import { chromium } from 'playwright'

const SITE = 'https://sanxiaxiang-team.pages.dev'
const email = process.env.ADMIN_EMAIL
const password = process.env.ADMIN_PASSWORD

const b = await chromium.launch({ args: ['--proxy-server=http://127.0.0.1:51183'] })
const ctx = await b.newContext({ viewport: { width: 420, height: 900 }, deviceScaleFactor: 2 })
const pg = await ctx.newPage()
const errs = []
pg.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)) })
pg.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message.slice(0, 160)))

await pg.goto(`${SITE}/login`, { waitUntil: 'domcontentloaded', timeout: 60000 })
await pg.waitForTimeout(2500)

// 填邮箱密码登录
const mail = pg.locator('input[type="email"], input[autocomplete="username"], input[name="email"]').first()
await mail.fill(email)
const pwd = pg.locator('input[type="password"]').first()
await pwd.fill(password)
await pwd.press('Enter')
await pg.waitForTimeout(4000)
console.log('登录后 URL:', new URL(pg.url()).pathname)

// 1) 个人中心是否出现「管理后台」入口
await pg.goto(`${SITE}/profile`, { waitUntil: 'domcontentloaded' })
await pg.waitForTimeout(3000)
const entry = await pg.getByText('管理后台', { exact: true }).count()
console.log('① 个人中心「管理后台」入口:', entry > 0 ? '✓ 可见' : '✗ 没找到')
await pg.screenshot({ path: 'admin-1-profile.png', fullPage: false })

// 2) 后台是否免口令直接进
await pg.goto(`${SITE}/profile/admin`, { waitUntil: 'domcontentloaded' })
await pg.waitForTimeout(4000)
const gate = await pg.getByText('访问口令').count()
const workbench = await pg.getByText('内容审核工作台').count()
console.log('② 管理后台:', gate > 0 ? '✗ 仍在要口令' : workbench > 0 ? '✓ 直接进入工作台' : '? 未知状态')
await pg.screenshot({ path: 'admin-2-board.png', fullPage: false })

// 3) 认证审核能列出待审
await pg.goto(`${SITE}/profile/admin/verify`, { waitUntil: 'domcontentloaded' })
await pg.waitForTimeout(4000)
const body = await pg.locator('body').innerText()
const hasPerson = body.includes('叶水生')
console.log('③ 认证审核页:', hasPerson ? '✓ 能看到待审记录（叶水生）' : '✗ 没看到待审记录')
await pg.screenshot({ path: 'admin-3-verify.png', fullPage: false })

if (errs.length) console.log('控制台错误:', errs.slice(0, 5))
else console.log('无控制台错误')
await b.close()
