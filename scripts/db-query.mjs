#!/usr/bin/env node
import { loadEnv as loadSecrets } from './lib/secrets.mjs'
/**
 * 在线上库执行一条只读/可写 SQL（走 Supabase Management API 的 /database/query）
 *
 * 用法：
 *   node scripts/db-query.mjs "select count(*) from public.practices"
 *   node scripts/db-query.mjs --file supabase/xxx.sql
 *   node scripts/db-query.mjs --json "select id,title from public.practices limit 3"
 *
 * 为什么绕 Management API：国内连不上 db.<ref>.supabase.co:5432，pg_dump/psql 都用不了；
 * api.supabase.com 可通，SQL 端点能等价执行。
 *
 * 需要 SUPABASE_ACCESS_TOKEN（sbp_ 开头）、SUPABASE_PROJECT_REF。
 * 令牌优先读进程环境 / .env.cf，其次读 %USERPROFILE%\.sx-secrets\env.dpapi。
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
if (!PAT || !REF) {
  console.error('✗ 缺少 SUPABASE_ACCESS_TOKEN / SUPABASE_PROJECT_REF（写在 .env.cf）')
  process.exit(1)
}

const argv = process.argv.slice(2)
const asJson = argv.includes('--json')
const fileIdx = argv.indexOf('--file')
const sql = fileIdx >= 0
  ? fs.readFileSync(path.resolve(ROOT, argv[fileIdx + 1]), 'utf8')
  : argv.filter((a) => !a.startsWith('--')).join(' ')

if (!sql.trim()) {
  console.error('用法：node scripts/db-query.mjs [--json] [--file 路径] "SQL"')
  process.exit(2)
}

const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${PAT}`,
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({ query: sql })
})

const text = await res.text()
if (!res.ok) {
  console.error(`✗ HTTP ${res.status}\n${text.slice(0, 800)}`)
  process.exit(1)
}

let rows
try { rows = JSON.parse(text) } catch { console.log(text); process.exit(0) }

if (asJson) {
  console.log(JSON.stringify(rows, null, 2))
} else if (Array.isArray(rows)) {
  if (!rows.length) { console.log('(0 rows)'); process.exit(0) }
  const cols = Object.keys(rows[0])
  const w = cols.map((c) => Math.min(40, Math.max(c.length, ...rows.map((r) => String(r[c] ?? '').length))))
  console.log(cols.map((c, i) => c.padEnd(w[i])).join(' | '))
  console.log(w.map((n) => '-'.repeat(n)).join('-+-'))
  for (const r of rows) console.log(cols.map((c, i) => String(r[c] ?? '').slice(0, w[i]).padEnd(w[i])).join(' | '))
  console.log(`(${rows.length} rows)`)
} else {
  console.log(JSON.stringify(rows, null, 2))
}
