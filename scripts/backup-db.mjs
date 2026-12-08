#!/usr/bin/env node
import { loadEnv as loadSecrets } from './lib/secrets.mjs'
/**
 * Supabase 数据库备份（免 pg_dump，走 Management API）
 *
 * 背景：免费版没有自动备份；国内网络又连不上 db.<ref>.supabase.co（5432 直连），
 * pg_dump 跑不了。好在 api.supabase.com 是通的 —— 这里直接用 SQL 端点把每张表
 * 整表拉成 JSON 落盘。数据量在几十万行以内都够用；真到那个量级再上 pg_dump + 代理。
 *
 * 用法：
 *   node scripts/backup-db.mjs                # 备份到 backups/db-<日期>/
 *   node scripts/backup-db.mjs --keep 8       # 只保留最近 8 份（默认 8）
 *
 * 需要 SUPABASE_ACCESS_TOKEN（sbp_ 开头）与 SUPABASE_PROJECT_REF；
 * 令牌走 scripts/lib/secrets.mjs（进程环境 / .env.cf / DPAPI 密钥仓）。
 */
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const KEEP = Math.max(1, Number(args[args.indexOf('--keep') + 1]) || 8)

const log = (...a) => console.log(...a)
const die = (m) => { console.error(`✗ ${m}`); process.exit(1) }

/* ---------- 读配置 ---------- */
function loadEnv() {
  const f = path.join(ROOT, '.env.cf')
  if (fs.existsSync(f)) {
    for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  }
}
loadEnv()
loadSecrets()
const PAT = process.env.SUPABASE_ACCESS_TOKEN
const REF = process.env.SUPABASE_PROJECT_REF
if (!PAT || !REF) die('缺少 SUPABASE_ACCESS_TOKEN / SUPABASE_PROJECT_REF（写在 .env.cf）')

const API = `https://api.supabase.com/v1/projects/${REF}/database/query`

async function sql(query) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(API, {
        method: 'POST',
        headers: { Authorization: `Bearer ${PAT}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query }),
        signal: AbortSignal.timeout(180000)
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`)
      return await res.json()
    } catch (e) {
      if (attempt === 3) throw e
      log(`  重试 ${attempt}/2：${String(e?.message || e).slice(0, 120)}`)
      await new Promise((r) => setTimeout(r, 3000 * attempt))
    }
  }
}

async function main() {
  const day = new Date().toISOString().slice(0, 10)
  const outDir = path.join(ROOT, 'backups', `db-${day}-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}`)
  await fsp.mkdir(outDir, { recursive: true })

  /* 1. 表清单（排除分区子表与视图） */
  const tables = await sql(
    `select table_name from information_schema.tables
     where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`
  )
  if (!Array.isArray(tables)) die(`拿不到表清单：${JSON.stringify(tables).slice(0, 200)}`)
  log(`共 ${tables.length} 张表 → ${path.relative(ROOT, outDir)}`)

  /* 2. 整表导出 */
  const manifest = { at: new Date().toISOString(), project: REF, tables: {} }
  for (const { table_name } of tables) {
    const rows = await sql(`select * from public."${table_name}"`)
    const file = path.join(outDir, `${table_name}.json`)
    await fsp.writeFile(file, JSON.stringify(rows, null, 1), 'utf8')
    manifest.tables[table_name] = Array.isArray(rows) ? rows.length : 0
    log(`  ${table_name.padEnd(18)} ${manifest.tables[table_name]} 行`)
  }

  /* 3. 用户表（auth.users 只导关键字段，密码哈希不导） */
  const users = await sql(
    `select id, email, email_confirmed_at, last_sign_in_at, created_at from auth.users`
  )
  await fsp.writeFile(path.join(outDir, '_auth_users.json'), JSON.stringify(users, null, 1), 'utf8')
  manifest.tables['_auth_users'] = Array.isArray(users) ? users.length : 0
  log(`  ${'_auth_users'.padEnd(18)} ${manifest.tables['_auth_users']} 行（不含密码哈希）`)

  /* 4. Storage 桶清单（对象本体不导，media 桶的图重传成本低） */
  const buckets = await sql(`select id, name, public, file_size_limit, created_at from storage.buckets`)
  await fsp.writeFile(path.join(outDir, '_storage_buckets.json'), JSON.stringify(buckets, null, 1), 'utf8')

  await fsp.writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')
  const sizeMB = (await dirSize(outDir)) / 1048576
  log(`✓ 备份完成：${path.relative(ROOT, outDir)}（${sizeMB.toFixed(1)} MB）`)

  /* 5. 清理旧备份 */
  const dirs = (await fsp.readdir(path.join(ROOT, 'backups')))
    .filter((n) => n.startsWith('db-'))
    .sort()
  for (const d of dirs.slice(0, Math.max(0, dirs.length - KEEP))) {
    await fsp.rm(path.join(ROOT, 'backups', d), { recursive: true, force: true })
    log(`  已清理旧备份 ${d}`)
  }
}

async function dirSize(dir) {
  let n = 0
  for (const ent of await fsp.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name)
    n += ent.isDirectory() ? await dirSize(p) : (await fsp.stat(p)).size
  }
  return n
}

main().catch((e) => die(e?.stack || String(e)))
