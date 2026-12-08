#!/usr/bin/env node
import { loadEnv as loadSecrets } from './lib/secrets.mjs'
/**
 * 一次性运维脚本：确保某个邮箱是「已验证 + admin 角色」，并把密码重设为指定值。
 *
 * 用法（密码/邮箱都走环境变量，不落盘、不进 shell history 的可见参数）：
 *   ADMIN_EMAIL=xxx@qq.com ADMIN_PASSWORD='******' node scripts/reset-admin-account.mjs
 *
 * 为什么不用 SQL 直接改 auth.users：
 *   密码字段是 bcrypt 哈希，得用 Supabase 的 Admin API 生成；直接写库容易写出登不上的账号。
 * 为什么走 Management API 拿 service_role：
 *   项目 .env.cf 只有 SUPABASE_ACCESS_TOKEN（sbp_，可直接打 api.supabase.com），
 *   没有 service_role key；Admin API 需要后者。管理接口可以用 sbp_ 令牌把它取出来。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function loadEnv() {
  const f = path.join(ROOT, '.env.cf')
  if (!fs.existsSync(f)) return
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
loadEnv()
loadSecrets()

const PAT = process.env.SUPABASE_ACCESS_TOKEN
const REF = process.env.SUPABASE_PROJECT_REF
const EMAIL = (process.env.ADMIN_EMAIL || '').trim()
const PASSWORD = process.env.ADMIN_PASSWORD || ''

if (!PAT || !REF) {
  console.error('✗ 缺少 SUPABASE_ACCESS_TOKEN / SUPABASE_PROJECT_REF')
  process.exit(1)
}
if (!EMAIL || !PASSWORD) {
  console.error('✗ 需要 ADMIN_EMAIL 与 ADMIN_PASSWORD')
  process.exit(1)
}
if (PASSWORD.length < 8) {
  console.error('✗ 密码太短（Supabase 默认要求 ≥ 6，这里按 ≥ 8 把关）')
  process.exit(1)
}

const mgmt = (p) => `https://api.supabase.com/v1/projects/${REF}${p}`

async function getServiceKey() {
  const res = await fetch(mgmt('/api-keys?reveal=true'), {
    headers: { Authorization: `Bearer ${PAT}` }
  })
  if (!res.ok) throw new Error(`取 api-keys 失败 HTTP ${res.status}: ${await res.text()}`)
  const keys = await res.json()
  const sr = keys.find((k) => k.type === 'secret' || k.name === 'service_role')
  if (!sr) throw new Error(`没找到 service_role，返回：${JSON.stringify(keys).slice(0, 300)}`)
  return sr.api_key
}

async function main() {
  const serviceKey = await getServiceKey()
  /* 国内网络对 *.supabase.co 做过 SNI 阻断（TLS 握手中途 RST），直连必失败。
     站点自己有一个同源反代 /sb/*（functions/sb/[[path]].js，白名单含 auth/v1），
     会把 Authorization/apikey 原样带给 Supabase，所以这里借它走管理接口。 */
  const siteBase = (process.env.SITE_URL || 'https://sanxiaxiang-team.pages.dev').replace(/\/+$/, '')
  const authBase = `${siteBase}/sb/auth/v1`
  const H = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' }

  // 1. 按邮箱找到已有用户（Admin API 支持 email 过滤）
  const look = await fetch(`${authBase}/admin/users?page=1&per_page=200`, { headers: H })
  if (!look.ok) throw new Error(`列用户失败 HTTP ${look.status}: ${await look.text()}`)
  const list = await look.json()
  let user = (list.users || []).find((u) => (u.email || '').toLowerCase() === EMAIL.toLowerCase())

  // 2. 没有就建，有就重置密码 + 强制邮箱已验证 + 解封
  if (!user) {
    const create = await fetch(`${authBase}/admin/users`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({ email: EMAIL, password: PASSWORD, email_confirm: true })
    })
    if (!create.ok) throw new Error(`建用户失败 HTTP ${create.status}: ${await create.text()}`)
    user = await create.json()
    console.log(`✓ 已新建账号 ${EMAIL}  (${user.id})`)
  } else {
    const upd = await fetch(`${authBase}/admin/users/${user.id}`, {
      method: 'PUT',
      headers: H,
      body: JSON.stringify({ password: PASSWORD, email_confirm: true, ban_duration: 'none' })
    })
    if (!upd.ok) throw new Error(`更新用户失败 HTTP ${upd.status}: ${await upd.text()}`)
    console.log(`✓ 已重置密码并确认邮箱 ${EMAIL}  (${user.id})`)
  }

  // 3. 补 profiles：确保 role=admin（username 必填唯一，用邮箱前缀兜底）
  const username = (EMAIL.split('@')[0] || 'admin').slice(0, 24)
  const sql = `
    insert into public.profiles (id, username, role)
    values ('${user.id}'::uuid, '${username.replace(/'/g, "''")}', 'admin')
    on conflict (id) do update set role = 'admin', updated_at = now();
    select id, username, role from public.profiles where id = '${user.id}'::uuid;
  `
  const q = await fetch(mgmt('/database/query'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${PAT}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql })
  })
  if (!q.ok) throw new Error(`写 profiles 失败 HTTP ${q.status}: ${await q.text()}`)
  const rows = await q.json()
  console.log(`✓ profiles 已就位：${JSON.stringify(rows).slice(0, 200)}`)

  // 4. 用 anon key 真登录一次，证明这组凭据真的能进（比看数据库可靠）
  const anonKey = (await (await fetch(mgmt('/api-keys?reveal=true'), {
    headers: { Authorization: `Bearer ${PAT}` }
  })).json()).find((k) => k.type === 'publishable' || k.name === 'anon')?.api_key
  if (anonKey) {
    const signin = await fetch(`${authBase}/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: EMAIL, password: PASSWORD })
    })
    if (signin.ok) {
      const s = await signin.json()
      console.log(`✓ 登录验证通过：已签发 access_token（${String(s.access_token || '').length} 字符）`)
    } else {
      console.error(`✗ 登录验证失败 HTTP ${signin.status}: ${await signin.text()}`)
      process.exitCode = 1
    }
  }
}

main().catch((e) => {
  console.error('✗', e.message)
  process.exit(1)
})
