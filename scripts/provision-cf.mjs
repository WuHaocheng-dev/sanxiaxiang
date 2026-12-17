#!/usr/bin/env node
import { loadEnv as loadSecrets } from './lib/secrets.mjs'
/**
 * 一键给 Cloudflare Pages 项目补齐运行时依赖
 *
 * 背景：deploy-cf.mjs 只负责「部署产物」。但 Pages Functions（functions/api/*、functions/sb/*）
 * 需要环境变量与 KV 绑定才能工作，缺失时的表现很隐蔽：
 *   /api/submit-post → 403 forbidden（SITE_URL 未配置，Origin 校验必然不过）
 *   /api/admin-me    → 503
 *   /sb/*            → 500 SUPABASE_URL 未配置
 *
 * 本脚本把这些一次性配好，且可重复执行（幂等）：
 *   1. 建 KV 命名空间 RL_KV / SENSITIVE_WORDS_KV（已存在则复用）
 *   2. 从 Supabase Management API 读取 service_role key
 *   3. PATCH Pages 项目 production 环境：SITE_URL / SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY
 *      / ADMIN_PASSWORD（可选） + kv_namespaces 绑定
 *
 * 用法：node scripts/provision-cf.mjs [--dry-run]
 *
 * .env.cf 需要的键：
 *   CF_API_TOKEN            （Pages:Edit、Account Settings:Read、Workers KV Storage:Edit）
 *   CF_ACCOUNT_ID           可选
 *   CF_PROJECT              可选，默认 sanxiaxiang-team
 *   SITE_URL                可选，默认 https://<CF_PROJECT>.pages.dev
 *   SUPABASE_ACCESS_TOKEN   个人令牌（sbp_ 开头，通过环境变量或 .env.cf 提供），用于读取项目 URL 与 key
 *   SUPABASE_PROJECT_REF    可选，默认取账号下第一个项目
 *   ADMIN_PASSWORD          可选，后台口令（不填则沿用线上已有的）
 */
import { readFileSync, existsSync, appendFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CF_API = 'https://api.cloudflare.com/client/v4'
const DRY = process.argv.includes('--dry-run')

/* ---------- env ---------- */
function loadEnv() {
  for (const f of ['.env.cf', '.env.cf.local']) {
    const p = resolve(ROOT, f)
    if (!existsSync(p)) continue
    for (const line of readFileSync(p, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
    }
  }
}
loadEnv()
loadSecrets()

const log = (...a) => console.log(...a)
const ok = (...a) => console.log('  ✓', ...a)
const warn = (...a) => console.log('  !', ...a)
function die(msg) {
  console.error('\n✗ ' + msg + '\n')
  process.exit(1)
}

const TOKEN = process.env.CF_API_TOKEN
const PROJECT = process.env.CF_PROJECT || 'sanxiaxiang-team'
const SB_TOKEN = process.env.SUPABASE_ACCESS_TOKEN
if (!TOKEN) die('缺少 CF_API_TOKEN（写进 .env.cf）')
if (!SB_TOKEN) die('缺少 SUPABASE_ACCESS_TOKEN（sbp_ 开头的个人令牌）')

async function cf(path, init = {}) {
  const r = await fetch(CF_API + path, {
    ...init,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
      ...(init.headers || {})
    }
  })
  const text = await r.text()
  let body
  try { body = JSON.parse(text) } catch { body = { raw: text } }
  if (!r.ok || body.success === false) {
    const e = body.errors?.[0]
    throw new Error(`CF ${path} → HTTP ${r.status} ${e ? `[${e.code}] ${e.message}` : text.slice(0, 200)}`)
  }
  return body.result
}

async function sbApi(path) {
  const r = await fetch('https://api.supabase.com/v1' + path, {
    headers: { Authorization: `Bearer ${SB_TOKEN}` }
  })
  if (!r.ok) throw new Error(`Supabase ${path} → HTTP ${r.status} ${(await r.text()).slice(0, 200)}`)
  return r.json()
}

/* ---------- 1. 账号 ---------- */
async function accountId() {
  if (process.env.CF_ACCOUNT_ID) return process.env.CF_ACCOUNT_ID
  const list = await cf('/accounts?per_page=1')
  if (!list?.length) die('读不到账号列表，请确认令牌含 Account Settings:Read')
  return list[0].id
}

/* ---------- 2. KV ---------- */
async function ensureKv(acc, title) {
  const list = await cf(`/accounts/${acc}/storage/kv/namespaces?per_page=100`)
  const hit = (list || []).find((n) => n.title === title)
  if (hit) {
    ok(`KV ${title} 已存在 ${hit.id}`)
    return hit.id
  }
  if (DRY) {
    warn(`[dry-run] 将创建 KV ${title}`)
    return 'dry-run-namespace-id'
  }
  const created = await cf(`/accounts/${acc}/storage/kv/namespaces`, {
    method: 'POST',
    body: JSON.stringify({ title })
  })
  ok(`KV ${title} 已创建 ${created.id}`)
  return created.id
}

/* ---------- 3. Supabase ---------- */
async function supabaseTarget() {
  const projects = await sbApi('/projects')
  if (!projects?.length) die('Supabase 账号下没有项目')
  const ref = process.env.SUPABASE_PROJECT_REF
  const p = ref ? projects.find((x) => x.ref === ref) : projects[0]
  if (!p) die(`找不到 Supabase 项目 ${ref}`)
  if (p.status && p.status !== 'ACTIVE_HEALTHY') warn(`Supabase 项目状态 ${p.status}`)
  // 新版 secret key（sb_secret_）优先；缺失时回落到 legacy service_role JWT
  const keys = await sbApi(`/projects/${p.ref}/api-keys?reveal=true`)
  // 优先 legacy 的 service_role JWT（eyJ…）：
  //   新版 sb_secret_ 密钥 PostgREST 认，但 Storage 会回 "Invalid Compact JWS"，
  //   照片上传直接 502。legacy JWT 两边都通，所以默认取它。
  const secret =
    keys.find((k) => k.name === 'service_role' && /^eyJ/.test(k.api_key || '')) ||
    keys.find((k) => k.type === 'secret' && /^sb_secret_/.test(k.api_key || '')) ||
    keys.find((k) => k.name === 'service_role' && k.api_key)
  if (!secret?.api_key) die('读不到 service_role / secret key，请确认令牌权限')
  return { url: `https://${p.ref}.supabase.co`, key: secret.api_key, name: p.name, region: p.region }
}

/* ---------- main ---------- */
const acc = await accountId()
log(`\nCloudflare 账号 ${acc}`)
log(`Pages 项目   ${PROJECT}\n`)

const rlKv = await ensureKv(acc, 'RL_KV')
const swKv = await ensureKv(acc, 'SENSITIVE_WORDS_KV')

const sb = await supabaseTarget()
ok(`Supabase ${sb.name}  ${sb.region}  ${sb.url}`)

const SITE_URL = (process.env.SITE_URL || `https://${PROJECT}.pages.dev`).replace(/\/+$/, '')

const envVars = {
  SITE_URL: { value: SITE_URL },
  SUPABASE_URL: { value: sb.url },
  SUPABASE_SERVICE_ROLE_KEY: { value: sb.key }
}

/* 后台口令与 JWT 签名密钥：没有就随机生成一份，并写回 .env.cf 方便下次复用。
   注意 —— 换 ADMIN_JWT_SECRET 会让已登录的后台会话失效，只是要求重新输口令，无副作用。 */
const generated = {}
function ensureSecret(key, len = 32) {
  if (process.env[key]) return process.env[key]
  const buf = crypto.getRandomValues(new Uint8Array(len))
  const val = Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('')
  generated[key] = val
  return val
}
envVars.ADMIN_PANEL_TOKEN = { value: ensureSecret('ADMIN_PANEL_TOKEN', 12) }
envVars.ADMIN_JWT_SECRET = { value: ensureSecret('ADMIN_JWT_SECRET', 32) }

const payload = {
  deployment_configs: {
    production: {
      env_vars: envVars,
      kv_namespaces: {
        RL_KV: { namespace_id: rlKv },
        SENSITIVE_WORDS_KV: { namespace_id: swKv }
      }
    }
  }
}

if (DRY) {
  log('\n[dry-run] 将 PATCH：')
  log(JSON.stringify({
    deployment_configs: {
      production: {
        env_vars: Object.fromEntries(Object.entries(envVars).map(([k, v]) => [k, /KEY|SECRET|TOKEN|PASSWORD/.test(k) ? '<hidden>' : v.value])),
        kv_namespaces: payload.deployment_configs.production.kv_namespaces
      }
    }
  }, null, 2))
  process.exit(0)
}

await cf(`/accounts/${acc}/pages/projects/${PROJECT}`, { method: 'PATCH', body: JSON.stringify(payload) })
ok(`环境变量与 KV 绑定已写入 ${PROJECT}/production`)

if (Object.keys(generated).length) {
  appendFileSync(resolve(ROOT, '.env.cf'), '\n' + Object.entries(generated).map(([k, v]) => `${k}=${v}`).join('\n') + '\n')
  log('\n本次新生成的密钥（已追加到 .env.cf，请自行保存）：')
  for (const [k, v] of Object.entries(generated)) log(`  ${k} = ${v}`)
}

log('\n下一步：重新部署一次，Functions 才会拿到新的 env：')
log('  node scripts/deploy-cf.mjs --pages-only\n')
