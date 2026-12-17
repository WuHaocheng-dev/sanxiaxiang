/**
 * 验收脚本共用的测试账号准备器（2026-11-25 新增）
 *
 * 背景：2026-11-05 起线上关闭自助注册（disable_signup=true），
 * 旧验收脚本还在点「注册」tab —— 6/8 项因此从「跑不动」直接失败，
 * 不是产品坏了，是验收入口过时。这里按 smoke.mjs 既有的做法，
 * 走 Management API 取 service_role，再借站点同源 /sb 调 GoTrue Admin API
 * 建号 / 重设密码，最后仍然用真实界面登录，保持端到端语义。
 *
 * 不落盘密码、不复用固定口令；每次运行换一组随机密码。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function loadEnv() {
  const f = path.join(ROOT, '.env.cf')
  if (!fs.existsSync(f)) return
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
loadEnv()

/** 链路抖动时 fetch 偶发 `fetch failed`，重试几次再放弃（只读/幂等才重试） */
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
  throw new Error(`${opts?.method || 'GET'} ${url} 连续 ${attempts} 次失败：${last?.message || last}`)
}

/**
 * 建立一个已确认邮箱的测试账号（存在则重设密码），返回本次随机密码。
 */
export async function provisionAccount(email) {
  const pat = process.env.SUPABASE_ACCESS_TOKEN
  const ref = process.env.SUPABASE_PROJECT_REF
  if (!pat || !ref) throw new Error('缺少 SUPABASE_ACCESS_TOKEN / SUPABASE_PROJECT_REF（.env.cf）')

  const mgmt = (p) => `https://api.supabase.com/v1/projects/${ref}${p}`
  const mgmtHeaders = { Authorization: `Bearer ${pat}`, 'Content-Type': 'application/json' }

  const kr = await retryFetch(mgmt('/api-keys?reveal=true'), { headers: { Authorization: `Bearer ${pat}` } })
  if (!kr.ok) throw new Error(`取 service_role 失败 HTTP ${kr.status}`)
  const keys = await kr.json()
  const sr = keys.find((k) => k.type === 'secret' || k.name === 'service_role')?.api_key
  if (!sr) throw new Error('没找到 service_role key')

  const qr = await retryFetch(mgmt('/database/query'), {
    method: 'POST', headers: mgmtHeaders,
    body: JSON.stringify({ query: `select id from auth.users where email = '${email}' limit 1` })
  })
  if (!qr.ok) throw new Error(`查测试账号失败 HTTP ${qr.status}`)
  const rows = await qr.json()
  const id = Array.isArray(rows) ? rows[0]?.id : null

  const password = `Audit-${randomBytes(12).toString('hex')}!9`
  const site = (process.env.SITE_URL || 'https://sanxiaxiang-team.pages.dev').replace(/\/+$/, '')
  const base = `${site}/sb/auth/v1/admin/users`
  const headers = { apikey: sr, Authorization: `Bearer ${sr}`, 'Content-Type': 'application/json' }
  const r = await retryFetch(id ? `${base}/${id}` : base, {
    method: id ? 'PUT' : 'POST', headers,
    body: JSON.stringify(id
      ? { password, email_confirm: true, ban_duration: 'none' }
      : { email, password, email_confirm: true })
  })
  if (!r.ok) throw new Error(`准备测试账号失败 HTTP ${r.status}: ${(await r.text()).slice(0, 140)}`)
  return password
}

/**
 * 用真实登录界面建立会话。登录页没有验证码（验证码只在已关闭的注册 tab 下）。
 */
export async function signInUI(page, baseUrl, email, password) {
  await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.auth-panel input.auth-input', { timeout: 20000 })
  await page.waitForTimeout(600)
  const inputs = page.locator('.auth-panel input.auth-input')
  await inputs.nth(0).fill(email)
  await inputs.nth(1).fill(password)
  await page.locator('.auth-panel .auth-btn').first().click()
  try {
    await page.waitForFunction(() => !location.pathname.startsWith('/login'), null, { timeout: 12000 })
  } catch {
    return false
  }
  return true
}
