#!/usr/bin/env node
/**
 * 线上冒烟自检（真实浏览器）
 *
 * 检查的是「用户实际会遇到的三件事」，不是单元测试：
 *   ① 首屏能开、没有 CSP / JS 报错；
 *   ② Supabase 走的是同源 /sb 反代，且没有任何请求打到 *.supabase.co
 *      （国内 supabase.co 被 SNI 阻断，一旦有直连就等于登录不可用）；
 *   ③ /login 页能真的注册出一个账号（含图片验证码），拿到 auth-token。
 *
 * 用法：
 *   node scripts/smoke.mjs                       # 默认站点
 *   node scripts/smoke.mjs https://example.com   # 指定站点
 */
import { readFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** playwright 装在 web/ 下，从 scripts/ 直接 import 解析不到，这里显式按路径加载 */
async function loadPlaywright() {
  try {
    return await import('playwright')
  } catch {
    const p = resolve(ROOT, 'web/node_modules/playwright/index.mjs')
    if (!existsSync(p)) {
      console.error('\n✗ 没找到 playwright，先执行：cd web && npm i -D playwright\n')
      process.exit(2)
    }
    return await import(pathToFileURL(p).href)
  }
}
const { chromium } = await loadPlaywright()
const SITE = (process.argv[2] || 'https://sanxiaxiang-team.pages.dev').replace(/\/+$/, '')
const DIRECT_HOST = 'supabase.co'

function anonKey() {
  const p = resolve(ROOT, 'web/.env')
  if (!existsSync(p)) return ''
  const m = readFileSync(p, 'utf8').match(/^VITE_SUPABASE_ANON_KEY=(.*)$/m)
  return m ? m[1].trim() : ''
}

const results = []
const pass = (t, extra = '') => { results.push(['✓', t, extra]); console.log('  ✓', t, extra) }
const fail = (t, extra = '') => { results.push(['✗', t, extra]); console.log('  ✗', t, extra) }

/** 从 data:image/svg+xml 里还原算式并求值（验证码是纯前端算式 SVG） */
function solveCaptcha(src) {
  const svg = decodeURIComponent(src.replace(/^data:image\/svg\+xml[^,]*,/, ''))
  const m = svg.match(/>(\d+)\s*([+×])\s*(\d+)\s*=/)
  if (!m) return null
  const [, a, op, b] = m
  return op === '+' ? Number(a) + Number(b) : Number(a) * Number(b)
}

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
const page = await ctx.newPage()

const consoleErrors = []
const directHits = []
const proxyHits = []
page.on('console', (m) => {
  const t = m.text()
  if (m.type() === 'error' && !/favicon|Failed to load resource: the server responded with a status of 404/i.test(t)) {
    consoleErrors.push(t)
  }
  if (/Content Security Policy|Refused to/i.test(t)) consoleErrors.push('[CSP] ' + t)
})
page.on('request', (r) => {
  const u = r.url()
  if (u.includes(DIRECT_HOST)) directHits.push(u)
  if (u.includes('/sb/')) proxyHits.push(u)
})

console.log(`\n冒烟目标 ${SITE}\n`)

/* ① 首屏 */
const t0 = Date.now()
const resp = await page.goto(SITE, { waitUntil: 'domcontentloaded', timeout: 45000 })
const cold = Date.now() - t0
resp?.status() === 200 ? pass('首页 200', `${cold}ms`) : fail('首页状态异常', String(resp?.status()))
await page.waitForTimeout(2500)
const h1 = (await page.locator('h1').first().textContent().catch(() => '')) || ''
h1.trim() ? pass('首屏内容已渲染', h1.trim().slice(0, 24)) : fail('首屏空白')

/* ② 同源反代可用（浏览器上下文，顺带验证 CSP/CORS） */
const key = anonKey()
const probe = await page.evaluate(async (k) => {
  try {
    const r = await fetch('/sb/auth/v1/health', { headers: { apikey: k } })
    return { status: r.status, body: (await r.text()).slice(0, 60) }
  } catch (e) {
    return { status: 0, body: String(e) }
  }
}, key)
probe.status === 200 ? pass('/sb 反代健康检查', probe.body) : fail('/sb 反代不可用', JSON.stringify(probe))

/* ③ 登录页真实注册 */
const email = `smoke-${Date.now()}@example.com`
await page.goto(`${SITE}/login`, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {})
const regTab = page.getByRole('tab', { name: '注册' }).first()
if (await regTab.count()) {
  await regTab.click()
  const inputs = page.locator('.auth-panel input.auth-input')
  const n = await inputs.count()
  if (n >= 2) {
    // 顺序：邮箱 / 密码 / (注册) 确认密码 / 验证码
    await inputs.nth(0).fill(email)
    await inputs.nth(1).fill('Smoke!2345678')
    if (n >= 3) await inputs.nth(2).fill('Smoke!2345678')
    const capSrc = await page.locator('.cap-img').getAttribute('src')
    const ans = solveCaptcha(capSrc || '')
    if (ans === null) {
      fail('验证码算式解析失败')
    } else {
      await page.locator('.cap-input').fill(String(ans))
      await page.locator('.auth-btn').first().click()
      await page.waitForTimeout(6000)
      const token = await page.evaluate(() => {
        for (const k of Object.keys(localStorage)) {
          if (/auth-token/.test(k) && localStorage.getItem(k)) return k
        }
        return ''
      })
      token ? pass('注册并登录成功', `${email} → ${token}`) : fail('注册未拿到会话', await page.locator('.auth-err').first().textContent().catch(() => '无错误文案'))
    }
  } else {
    fail('登录表单字段数异常', String(n))
  }
} else {
  fail('未找到「注册」标签页')
}

/* ④ 直连检测 */
directHits.length === 0
  ? pass('无任何 supabase.co 直连', `同源 /sb 请求 ${proxyHits.length} 次`)
  : fail(`出现 ${directHits.length} 次 supabase.co 直连`, directHits.slice(0, 3).join(' , '))

consoleErrors.length === 0
  ? pass('无控制台错误')
  : fail(`控制台错误 ${consoleErrors.length} 条`, consoleErrors.slice(0, 3).join(' | '))

await browser.close()

const failed = results.filter((r) => r[0] === '✗')
console.log(`\n${failed.length ? '✗ 冒烟未通过' : '✓ 冒烟全部通过'}  ${results.length - failed.length}/${results.length}\n`)
process.exit(failed.length ? 1 : 0)
