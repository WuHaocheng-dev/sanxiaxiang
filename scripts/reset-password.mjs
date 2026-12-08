#!/usr/bin/env node
import { loadEnv as loadSecrets } from './lib/secrets.mjs'
/**
 * 运维脚本：给「已经存在」的账号重设密码。
 *
 *   TARGET_EMAIL=xxx@qq.com NEW_PASSWORD='******' node scripts/reset-password.mjs
 *
 * 与 reset-admin-account.mjs 的区别：
 *   那个是给管理员用的（会顺带把 role 改成 admin、找不到就建号）；
 *   这个只改密码，绝不碰 role / profiles，找不到账号直接报错退出，
 *   避免手滑建出一个假账号，也避免把普通同学误提权。
 *
 * 密码/邮箱走环境变量，不落盘、不作为命令行可见参数。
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
const EMAIL = (process.env.TARGET_EMAIL || '').trim()
const PASSWORD = process.env.NEW_PASSWORD || ''

if (!PAT || !REF) {
  console.error('✗ 缺少 SUPABASE_ACCESS_TOKEN / SUPABASE_PROJECT_REF')
  process.exit(1)
}
if (!EMAIL || !PASSWORD) {
  console.error('✗ 需要 TARGET_EMAIL 与 NEW_PASSWORD')
  process.exit(1)
}
/* 下限对齐 Supabase 的 min length（默认 6），不额外加码：
   站长给人设的临时密码可能偏短，卡死反而办不成事，只在长度不足时报错。 */
if (PASSWORD.length < 6) {
  console.error('✗ 密码太短：Supabase 要求至少 6 位')
  process.exit(1)
}
if (PASSWORD.length < 10) {
  console.warn('⚠ 这个密码偏短（' + PASSWORD.length + ' 位），建议让他登录后自己改掉')
}

const mgmt = (p) => `https://api.supabase.com/v1/projects/${REF}${p}`

async function serviceKey() {
  const res = await fetch(mgmt('/api-keys?reveal=true'), {
    headers: { Authorization: `Bearer ${PAT}` }
  })
  if (!res.ok) throw new Error(`取 api-keys 失败 HTTP ${res.status}: ${await res.text()}`)
  const keys = await res.json()
  const sr = keys.find((k) => k.type === 'secret' || k.name === 'service_role')
  if (!sr) throw new Error('没找到 service_role key')
  return { sr: sr.api_key, anon: keys.find((k) => k.type === 'publishable' || k.name === 'anon')?.api_key }
}

async function main() {
  const { sr: serviceKeyVal, anon } = await serviceKey()

  /* 直连 Supabase Auth Admin API。国内网络曾用站点 /sb/* 反代兜底，
     但反代只白名单了公开 auth 路径，admin/users 会被 403；这里直接走项目域名。 */
  const authBase = `https://${REF}.supabase.co/auth/v1`
  const H = { apikey: serviceKeyVal, Authorization: `Bearer ${serviceKeyVal}`, 'Content-Type': 'application/json' }

  // 1. 只查，不建
  const look = await fetch(`${authBase}/admin/users?page=1&per_page=200`, { headers: H })
  if (!look.ok) throw new Error(`列用户失败 HTTP ${look.status}: ${await look.text()}`)
  const list = await look.json()
  const user = (list.users || []).find((u) => (u.email || '').toLowerCase() === EMAIL.toLowerCase())
  if (!user) {
    console.error(`✗ 账号不存在：${EMAIL}（本脚本只重置，不新建）`)
    process.exit(1)
  }
  console.log(`→ 目标账号 ${EMAIL} (${user.id})，上次登录 ${user.last_sign_in_at || '从未'}`)

  // 2. 重设密码 + 确保邮箱已验证、未被封
  const upd = await fetch(`${authBase}/admin/users/${user.id}`, {
    method: 'PUT',
    headers: H,
    body: JSON.stringify({ password: PASSWORD, email_confirm: true, ban_duration: 'none' })
  })
  if (!upd.ok) throw new Error(`更新失败 HTTP ${upd.status}: ${await upd.text()}`)
  console.log('✓ 密码已重置，邮箱标记为已验证，账号未封禁')

  // 3. 真登录一次，证明这组凭据可用（比看数据库字段可靠）
  if (anon) {
    const signin = await fetch(`${authBase}/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: anon, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: EMAIL, password: PASSWORD })
    })
    if (!signin.ok) {
      console.error(`✗ 登录验证失败 HTTP ${signin.status}: ${await signin.text()}`)
      process.exitCode = 1
      return
    }
    const s = await signin.json()
    console.log(`✓ 登录验证通过，已签发 access_token（${String(s.access_token || '').length} 字符）`)
  }

  // 4. 打印当前身份，确认没被脚本顺手改坏
  const q = await fetch(mgmt('/database/query'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${PAT}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: `select p.role, p.verify_status, p.username from public.profiles p where p.id = '${user.id}'::uuid`
    })
  })
  if (q.ok) console.log(`→ 资料未改动：${JSON.stringify(await q.json())}`)
}

main().catch((e) => {
  console.error('✗', e.message)
  process.exit(1)
})
