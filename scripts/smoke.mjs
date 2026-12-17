#!/usr/bin/env node
import { loadEnv as loadSecrets } from './lib/secrets.mjs'
/**
 * 线上冒烟自检（真实浏览器）
 *
 * 检查的是「用户实际会遇到的三件事」，不是单元测试：
 *   ① 首屏能开、没有 CSP / JS 报错；
 *   ② Supabase 走同源 /sb 反代，且没有任何请求打到 *.supabase.co
 *      （国内 supabase.co 被 SNI 阻断，一旦有直连就等于登录不可用）；
 *   ③ /login 页能用真实账号登录，拿到 auth-token。
 *      站点 2026-11-05 起改为邀请制（disable_signup=true、前端隐藏注册入口），
 *      所以不再注册新号，改用 Admin API 准备一个固定测试账号后走真实登录表单。
 *
 * 用法：
 *   node scripts/smoke.mjs                       # 默认站点
 *   node scripts/smoke.mjs https://example.com   # 指定站点
 *
 * 可选环境变量：
 *   SMOKE_EMAIL / SMOKE_PASSWORD   已有账号，填了就跳过 Admin API 准备步骤
 *   自动准备账号需要环境变量或 .env.cf 中的 SUPABASE_ACCESS_TOKEN / SUPABASE_PROJECT_REF
 *   （由 scripts/lib/secrets.mjs 读取；不再依赖仓库 .env.cf）
 */
import { readFileSync, existsSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { resolve, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** 读 KEY=VALUE 环境文件，不覆盖已有环境变量 */
function loadEnvFile(file) {
  const p = resolve(ROOT, file)
  if (!existsSync(p)) return
  for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
loadEnvFile('.env.cf')
loadSecrets()
loadEnvFile('web/.env')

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
const BOT_EMAIL = 'smoke-bot@sx-test.local'

function anonKey() {
  const p = resolve(ROOT, 'web/.env')
  if (!existsSync(p)) return ''
  const m = readFileSync(p, 'utf8').match(/^VITE_SUPABASE_ANON_KEY=(.*)$/m)
  return m ? m[1].trim() : ''
}

const results = []
const pass = (t, extra = '') => { results.push(['✓', t, extra]); console.log('  ✓', t, extra) }
const fail = (t, extra = '') => { results.push(['✗', t, extra]); console.log('  ✗', t, extra) }

/** 从 data:image/svg+xml 里还原算式并求值（验证码是纯前端算式 SVG，仅注册模式有） */
function solveCaptcha(src) {
  const svg = decodeURIComponent(src.replace(/^data:image\/svg\+xml[^,]*,/, ''))
  const m = svg.match(/>(\d+)\s*([+×])\s*(\d+)\s*=/)
  if (!m) return null
  const [, a, op, b] = m
  return op === '+' ? Number(a) + Number(b) : Number(a) * Number(b)
}

/**
 * Management API 偶发 `fetch failed`（11-12/11-15/11-16/11-22 都出现过）：
 * 脱离浏览器单跑同一请求又全通，是 undici 在建连阶段超时，不是凭据失效。
 * 只对这里用到的只读/幂等请求重试，写请求仍然只发一次，避免重复建号。
 */
async function retryFetch(url, opts, attempts = 3) {
  let last
  for (let i = 0; i < attempts; i++) {
    try {
      return await fetch(url, { ...opts, signal: AbortSignal.timeout(20000) })
    } catch (e) {
      last = e
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, 700 * (i + 1)))
    }
  }
  throw last
}

/**
 * 准备固定测试账号：不存在就建，存在就重设密码。
 * 走 Management API 取 service_role，再由本机 Node 直连项目 GoTrue Admin API。
 * 不能借站点 /sb 反代：反代明确禁止 /auth/v1/admin/**，否则等于把管理接口
 * 暴露给浏览器。这里只在服务端脚本里直连，密钥不进前端。
 */
async function ensureTestAccount() {
  const pat = process.env.SUPABASE_ACCESS_TOKEN
  const ref = process.env.SUPABASE_PROJECT_REF
  if (!pat || !ref) return { error: '缺少 SUPABASE_ACCESS_TOKEN / SUPABASE_PROJECT_REF（环境变量或 .env.cf）' }
  const mgmt = (p) => `https://api.supabase.com/v1/projects/${ref}${p}`
  const mgmtHeaders = { Authorization: `Bearer ${pat}`, 'Content-Type': 'application/json' }
  try {
    const kr = await retryFetch(mgmt('/api-keys?reveal=true'), {
      headers: { Authorization: `Bearer ${pat}` }
    })
    if (!kr.ok) return { error: `取 service_role 失败 HTTP ${kr.status}` }
    const keys = await kr.json()
    // 优先新体系 secret key（2026-12 轮换），legacy service_role 仅作回退；
    // 旧 legacy 停用后这里仍能工作。
    const sr = keys.find((k) => k.type === 'secret')?.api_key
      || keys.find((k) => k.name === 'service_role')?.api_key
    if (!sr) return { error: '没找到 service_role key' }
    const adminHeaders = { apikey: sr, Authorization: `Bearer ${sr}`, 'Content-Type': 'application/json' }

    const qr = await retryFetch(mgmt('/database/query'), {
      method: 'POST', headers: mgmtHeaders,
      body: JSON.stringify({ query: `select id from auth.users where email = '${BOT_EMAIL}' limit 1` })
    })
    if (!qr.ok) return { error: `查测试账号失败 HTTP ${qr.status}` }
    const rows = await qr.json()
    const id = Array.isArray(rows) ? rows[0]?.id : null
    const password = `Smoke-${randomBytes(9).toString('hex')}!9`
    const base = `https://${ref}.supabase.co/auth/v1/admin/users`
    const r = id
      ? await fetch(`${base}/${id}`, {
          method: 'PUT', headers: adminHeaders, signal: AbortSignal.timeout(20000),
          body: JSON.stringify({ password, email_confirm: true, ban_duration: 'none' })
        })
      : await fetch(base, {
          method: 'POST', headers: adminHeaders, signal: AbortSignal.timeout(20000),
          body: JSON.stringify({ email: BOT_EMAIL, password, email_confirm: true })
        })
    if (!r.ok) return { error: `准备测试账号失败 HTTP ${r.status}: ${(await r.text()).slice(0, 140)}` }
    return { email: BOT_EMAIL, password }
  } catch (e) {
    return { error: String(e?.message || e) }
  }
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

/** 导航失败不能抛栈直接退出：重试一次，仍失败就记成失败用例 */
async function navigate(url, opts, label) {
  let last
  for (let i = 0; i < 2; i++) {
    try {
      return await page.goto(url, opts)
    } catch (e) {
      last = e
      await page.waitForTimeout(1500)
    }
  }
  fail(label, `导航失败（重试 2 次）：${String(last?.message || last)}`)
  return null
}

console.log(`\n冒烟目标 ${SITE}\n`)

/* ① 首屏 */
const t0 = Date.now()
const resp = await navigate(SITE, { waitUntil: 'domcontentloaded', timeout: 45000 }, '首页导航失败')
const cold = Date.now() - t0
if (resp) (resp.status() === 200 ? pass('首页 200', `${cold}ms`) : fail('首页状态异常', String(resp.status())))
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

/* ③ 登录页：邀请制用固定账号真登录；老版本（注册入口还在）保留原注册流程 */
let creds = { email: process.env.SMOKE_EMAIL || '', password: process.env.SMOKE_PASSWORD || '' }
if (!creds.email || !creds.password) {
  const prepared = await ensureTestAccount()
  creds = prepared.error ? { email: '', password: '', error: prepared.error } : prepared
}
if (creds.error) fail('测试账号不可用', `${creds.error}（或设置 SMOKE_EMAIL / SMOKE_PASSWORD）`)

const loginPage = await navigate(`${SITE}/login`, { waitUntil: 'networkidle', timeout: 45000 }, '登录页导航失败')
if (!loginPage) {
  fail('登录流程未完成', '登录页打不开')
} else {
  const regTab = page.getByRole('tab', { name: '注册' }).first()
  if (await regTab.count()) {
    /* 兼容尚未关闭自助注册的旧部署：注册 + 图片验证码 + 会话 */
    const email = `smoke-${Date.now()}@example.com`
    await regTab.click()
    const inputs = page.locator('.auth-panel input.auth-input')
    const n = await inputs.count()
    if (n >= 2) {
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
        const token = await waitForAuthToken()
        token ? pass('注册并登录成功', `${email} → ${token}`) : fail('注册未拿到会话', await authError())
      }
    } else {
      fail('登录表单字段数异常', String(n))
    }
  } else {
    /* 邀请制：入口必须隐藏，且要给出「联系管理员开通」的提示 */
    await page.locator('.invite-note').count()
      ? pass('自助注册已关闭（邀请制提示可见）')
      : fail('未找到邀请制提示')

    if (!creds.email || !creds.password) {
      fail('登录未执行', '无可用测试账号')
    } else {
      const inputs = page.locator('.auth-panel input.auth-input')
      const n = await inputs.count()
      if (n < 2) {
        fail('登录表单字段数异常', String(n))
      } else {
        await inputs.nth(0).fill(creds.email)
        await inputs.nth(1).fill(creds.password)
        await page.locator('.auth-panel .auth-btn').first().click()
        const token = await waitForAuthToken()
        token ? pass('登录成功', `${creds.email} → ${token}`) : fail('登录未拿到会话', await authError())
      }
    }
  }
}

async function readAuthToken() {
  return page.evaluate(() => {
    for (const k of Object.keys(localStorage)) {
      if (/auth-token/.test(k) && localStorage.getItem(k)) return k
    }
    return ''
  })
}
/** 登录成功后 supabase-js 才写 localStorage；弱网下 6 秒可能只等到旧错误文案 */
async function waitForAuthToken(ms = 20000) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    const token = await readAuthToken()
    if (token) return token
    await page.waitForTimeout(1000)
  }
  return ''
}
async function authError() {
  return page.locator('.auth-err').first().textContent().catch(() => '无错误文案')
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
