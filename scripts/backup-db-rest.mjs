#!/usr/bin/env node
import { loadEnv as loadSecrets } from './lib/secrets.mjs'
/**
 * Supabase 数据库备份（REST 版，不依赖 Management API / PAT）
 *
 * 为什么需要它：GitHub Actions 仓库里只有 SUPABASE_URL 与 service_role key，
 * 没有 sbp_ 管理令牌；PostgREST 用 service_role 可以绕过 RLS 读取全部业务表。
 *
 * 用法：
 *   node scripts/backup-db-rest.mjs                # 备份到 backups/db-<日期>/
 *   node scripts/backup-db-rest.mjs --keep 8       # 只保留最近 8 份
 *
 * 需要环境变量：SUPABASE_URL、SUPABASE_SERVICE_ROLE_KEY
 * 输出：每张表一个 JSON、_auth_users.json、_storage_buckets.json、manifest.json
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const KEEP = Math.max(1, Number(args[args.indexOf('--keep') + 1]) || 8)
const PAGE = 1000

const log = (...a) => console.log(...a)
const die = (m) => { console.error(`✗ ${m}`); process.exit(1) }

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

const BASE = (process.env.SUPABASE_URL || '').replace(/\/+$/, '')
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!BASE || !KEY) die('缺少 SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY')

const headers = {
  apikey: KEY,
  Authorization: `Bearer ${KEY}`,
}

async function request(pathname, accept = 'application/json') {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`${BASE}${pathname}`, {
        headers: { ...headers, Accept: accept },
        signal: AbortSignal.timeout(180000),
      })
      const text = await res.text()
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 240)}`)
      return text ? JSON.parse(text) : null
    } catch (e) {
      if (attempt === 3) throw e
      log(`  重试 ${attempt}/2：${String(e?.message || e).slice(0, 120)}`)
      await new Promise((r) => setTimeout(r, 3000 * attempt))
    }
  }
}

async function allRows(table) {
  const rows = []
  let offset = 0
  while (true) {
    const page = await request(
      `/rest/v1/${encodeURIComponent(table)}?select=*&limit=${PAGE}&offset=${offset}`
    )
    if (!Array.isArray(page)) throw new Error(`${table} 返回的不是数组`)
    rows.push(...page)
    if (page.length < PAGE) break
    offset += PAGE
    if (offset > 200000) throw new Error(`${table} 超过 20 万行，改用 pg_dump`)
  }
  return rows
}

async function authUsers() {
  const users = []
  let page = 1
  while (true) {
    const data = await request(`/auth/v1/admin/users?page=${page}&per_page=${PAGE}`)
    const list = Array.isArray(data) ? data : (data?.users || [])
    users.push(...list)
    if (list.length < PAGE) break
    page++
    if (page > 200) throw new Error('auth.users 超过 20 万，改用 pg_dump')
  }
  return users.map((u) => ({
    id: u.id,
    email: u.email,
    email_confirmed_at: u.email_confirmed_at,
    last_sign_in_at: u.last_sign_in_at,
    created_at: u.created_at,
  }))
}

async function main() {
  const day = new Date().toISOString().slice(0, 10)
  const outDir = path.join(ROOT, 'backups', `db-${day}-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}`)
  await fsp.mkdir(outDir, { recursive: true })

  log(`REST 备份 → ${path.relative(ROOT, outDir)}`)
  const openapi = await request('/rest/v1/', 'application/openapi+json')
  const tables = Object.keys(openapi?.definitions || {}).sort()
  if (!tables.length) die('拿不到表清单：PostgREST OpenAPI 没有 definitions')
  log(`共 ${tables.length} 张表`)

  const manifest = {
    at: new Date().toISOString(),
    project: new URL(BASE).hostname.split('.')[0],
    source: 'postgrest-service-role',
    tables: {},
  }

  for (const table of tables) {
    const rows = await allRows(table)
    await fsp.writeFile(path.join(outDir, `${table}.json`), JSON.stringify(rows, null, 1), 'utf8')
    manifest.tables[table] = rows.length
    log(`  ${table.padEnd(22)} ${rows.length} 行`)
  }

  const users = await authUsers()
  await fsp.writeFile(path.join(outDir, '_auth_users.json'), JSON.stringify(users, null, 1), 'utf8')
  manifest.tables['_auth_users'] = users.length
  log(`  ${'_auth_users'.padEnd(22)} ${users.length} 行（不含密码哈希）`)

  const buckets = await request('/storage/v1/bucket')
  await fsp.writeFile(path.join(outDir, '_storage_buckets.json'), JSON.stringify(buckets, null, 1), 'utf8')
  log(`  ${'_storage_buckets'.padEnd(22)} ${Array.isArray(buckets) ? buckets.length : 0} 个桶`)

  await fsp.writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')
  log(`✓ 备份完成：${path.relative(ROOT, outDir)}`)

  const dirs = (await fsp.readdir(path.join(ROOT, 'backups')))
    .filter((n) => n.startsWith('db-'))
    .sort()
  for (const d of dirs.slice(0, Math.max(0, dirs.length - KEEP))) {
    await fsp.rm(path.join(ROOT, 'backups', d), { recursive: true, force: true })
    log(`  已清理旧备份 ${d}`)
  }
}

main().catch((e) => die(e?.stack || String(e)))
