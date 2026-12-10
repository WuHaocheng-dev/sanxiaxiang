#!/usr/bin/env node
/**
 * 一处看清所有凭据：名字、放在哪、多长、干什么用的。
 * 只打印长度和首尾，永远不打印完整值 —— 免得日志、截图、录屏变成泄露现场。
 *
 * 用法：
 *   node scripts/secrets-status.mjs            本地清单（.env.cf + DPAPI 仓）
 *   node scripts/secrets-status.mjs --remote   额外核对 Cloudflare Pages 线上是否齐全
 */
import fs from 'node:fs'
import { REPO_ENV, VAULT_FILE, readVaultObject } from './lib/secrets.mjs'

const REMOTE = process.argv.includes('--remote')

/** 每个键是干嘛的 —— 半年后回来看不用猜 */
const PURPOSES = {
  CF_ACCOUNT_ID: 'Cloudflare 账号 ID（定位 Pages 项目）',
  CF_API_TOKEN: 'Cloudflare 部署令牌：Pages 发布 + 账号/项目读',
  SUPABASE_PROJECT_REF: 'Supabase 项目 ref（拼 *.supabase.co 域名）',
  SUPABASE_ACCESS_TOKEN: 'Supabase 管理 API：读/换 anon、service_role',
  FUNC_SUPABASE_SERVICE_ROLE_KEY: '服务端专用，绕过 RLS → 线上 SUPABASE_SERVICE_ROLE_KEY',
  SUPABASE_ANON_KEY: '前端匿名键（按设计就是公开的）',
  FUNC_BREVO_API_KEY: 'Brevo 发信 → 线上 BREVO_API_KEY',
  FUNC_MAIL_FROM: '发件地址（学生邮箱）',
  MAIL_FROM: '线上发件地址',
  GH_REPO: 'GitHub Releases 所在仓库',
  FUNC_DL_REPO: '下载代理回源的仓库',
  GH_TOKEN: 'GitHub 个人令牌：推送代码 / 传 Releases（repo + workflow）',
  GITHUB_TOKEN: '同上（publish-release.mjs 认这个名字）',
  ADMIN_JWT_SECRET: '管理后台 JWT 签名密钥',
  ADMIN_PANEL_TOKEN: '管理后台进门口令',
  SMOKE_EMAIL: '冒烟测试账号邮箱',
  SMOKE_PASSWORD: '冒烟测试账号密码',
  FUNC_SITE_ORIGINS: '允许的前端来源（CORS）',
  FUNC_DL_BRANCH: '下载资产所在分支',
  SITE_URL: '站点地址',
}

const SECRET_RE = /(?:TOKEN|KEY|SECRET|PASSWORD|PASS)$/i
const PUBLIC_BY_DESIGN = new Set(['SUPABASE_ANON_KEY'])

function parseEnvFile(file) {
  if (!fs.existsSync(file)) return {}
  const out = {}
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return out
}

const fromRepo = parseEnvFile(REPO_ENV)
const fromVault = readVaultObject()
const names = [...new Set([...Object.keys(fromRepo), ...Object.keys(fromVault)])].sort()

const seen = (n) => (fromRepo[n] !== undefined && fromVault[n] !== undefined ? '仓库+仓' : fromVault[n] !== undefined ? '加密仓' : '仓库明文')
const val = (n) => fromVault[n] ?? fromRepo[n] ?? ''
const width = (s, n) => s + ' '.repeat(Math.max(0, n - [...s].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 2 : 1), 0)))
const w = (s) => [...s].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 2 : 1), 0)

console.log(`\n凭据清单（仓库明文 ${Object.keys(fromRepo).length} 项 / 加密仓 ${Object.keys(fromVault).length} 项）`)
console.log(`加密仓：${VAULT_FILE}${fs.existsSync(VAULT_FILE) ? '' : '  ← 不存在'}\n`)

const cols = [26, 8, 6, 6]
console.log(width('变量', cols[0]) + width('存放', cols[1]) + width('长度', cols[2]) + '用途')
console.log('-'.repeat(96))
let plainSecrets = 0
for (const n of names) {
  const v = String(val(n))
  const where = seen(n)
  const isSecret = SECRET_RE.test(n) && !PUBLIC_BY_DESIGN.has(n)
  if (isSecret && where !== '加密仓') plainSecrets++
  const mark = isSecret ? (where === '加密仓' ? '🔒' : '⚠️ ') : '  '
  console.log(`${mark}${width(n, cols[0])}${width(where, cols[1])}${width(String(v.length), cols[2])}${PURPOSES[n] || ''}`)
}

console.log('')
if (plainSecrets) {
  console.log(`⚠️  ${plainSecrets} 个敏感项还在仓库明文里：把它们留在 .env.cf，跑 node scripts/secure-env.mjs 收进加密仓。`)
} else {
  console.log('✓ 敏感项全部在 DPAPI 加密仓，仓库里只剩非敏感配置。')
}

/** .gitignore 兜底检查：配置文件就算以后被写回，也不该能进版本库 */
const gi = fs.existsSync('.gitignore') ? fs.readFileSync('.gitignore', 'utf8') : ''
const mustIgnore = ['.env', '.env.cf', '.env.local']
const missing = mustIgnore.filter((p) => !new RegExp(`^\\s*${p.replace('.', '\\.')}\\s*$`, 'm').test(gi))
if (missing.length) console.log(`⚠️  .gitignore 缺少：${missing.join('、')} —— 现在补上`)
else console.log('✓ .gitignore 已覆盖 .env / .env.cf / .env.local')

if (!REMOTE) process.exit(0)

/* ---------- 线上核对 ---------- */
const token = fromVault.CF_API_TOKEN || fromRepo.CF_API_TOKEN || process.env.CF_API_TOKEN
const acc = fromVault.CF_ACCOUNT_ID || fromRepo.CF_ACCOUNT_ID || process.env.CF_ACCOUNT_ID
const project = 'sanxiaxiang-team'
if (!token || !acc) {
  console.log('\n(缺少 CF_API_TOKEN / CF_ACCOUNT_ID，跳过线上核对)')
  process.exit(0)
}

const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acc}/pages/projects/${project}`, {
  headers: { Authorization: `Bearer ${token}` },
  signal: AbortSignal.timeout(20000),
})
const json = await res.json().catch(() => ({}))
if (!res.ok) {
  console.log(`\n线上核对失败：HTTP ${res.status}`)
  process.exit(0)
}
const envVars = json?.result?.deployment_configs?.production?.env_vars || {}
const online = Object.keys(envVars)
const empty = online.filter((k) => !envVars[k]?.value)
console.log(`\n线上 Pages 环境变量 ${online.length} 个：${online.sort().join(', ')}`)
if (empty.length) console.log(`⚠️  值为空：${empty.join(', ')}（这个键存在但没值，接口会当成没配置）`)
else console.log('✓ 线上每个键都有值')

// .env.cf/vault 里以 FUNC_ 开头的，应该都能在线上找到对应键
const expected = Object.keys({ ...fromRepo, ...fromVault })
  .filter((k) => k.startsWith('FUNC_'))
  .map((k) => k.slice(5))
const notOnline = expected.filter((k) => !online.includes(k))
if (notOnline.length) console.log(`!  本地有但线上没有：${notOnline.join(', ')}（下次部署会补上）`)
else console.log('✓ 本地 FUNC_* 项线上全部就位')