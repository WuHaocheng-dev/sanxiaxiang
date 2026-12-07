#!/usr/bin/env node
/**
 * 备份完整性校验（不连接数据库）
 *
 * 用法：
 *   node scripts/verify-backup.mjs                 # 校验 backups/ 下最新一份
 *   node scripts/verify-backup.mjs backups/db-...  # 校验指定目录
 *   node scripts/verify-backup.mjs --json          # 机器可读输出
 *
 * 它检查的是“这份导出能不能被安全地拿去恢复”：
 *   1. manifest.json 可解析，tables 是对象；
 *   2. 每张表的 .json 文件存在、是数组、行数与 manifest 一致；
 *   3. 关键表存在且文件非空（允许 0 行的表只检查文件存在）。
 * 真正的 restore 仍应在独立 Supabase 项目/本地 Postgres 做；本脚本只做恢复前门禁。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const asJson = args.includes('--json')
const targetArg = args.find(a => !a.startsWith('--'))

function latestBackup() {
  const dir = path.join(ROOT, 'backups')
  if (!fs.existsSync(dir)) return null
  const dirs = fs.readdirSync(dir, { withFileTypes: true })
    .filter(d => d.isDirectory() && d.name.startsWith('db-'))
    .map(d => ({ name: d.name, mtime: fs.statSync(path.join(dir, d.name)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime)
  return dirs.length ? path.join(dir, dirs[0].name) : null
}

const dir = targetArg ? path.resolve(ROOT, targetArg) : latestBackup()
if (!dir || !fs.existsSync(dir)) {
  console.error('✗ 找不到备份目录；先跑 node scripts/backup-db.mjs')
  process.exit(2)
}

const manifestPath = path.join(dir, 'manifest.json')
if (!fs.existsSync(manifestPath)) {
  console.error(`✗ 缺少 ${manifestPath}`)
  process.exit(1)
}

let manifest
try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) }
catch (e) { console.error(`✗ manifest.json 解析失败：${e.message}`); process.exit(1) }

const tables = manifest.tables
if (!tables || typeof tables !== 'object' || Array.isArray(tables)) {
  console.error('✗ manifest.tables 不是对象')
  process.exit(1)
}

const required = ['articles', 'profiles', 'practices', 'posts', 'notifications']
const nonEmpty = new Set(['articles', 'profiles', 'practices'])
const errors = []
const rows = []

for (const [name, expected] of Object.entries(tables)) {
  const file = path.join(dir, `${name}.json`)
  if (!fs.existsSync(file)) {
    errors.push(`${name}: 缺少 ${name}.json`)
    continue
  }
  let data
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')) }
  catch (e) {
    errors.push(`${name}: JSON 解析失败（${e.message}）`)
    continue
  }
  if (!Array.isArray(data)) {
    errors.push(`${name}: 顶层不是数组`)
    continue
  }
  if (data.length !== expected) {
    errors.push(`${name}: 行数 ${data.length} ≠ manifest ${expected}`)
    continue
  }
  rows.push({ table: name, rows: data.length })
}

for (const name of required) {
  if (!(name in tables)) errors.push(`关键表缺失：${name}`)
  else if (nonEmpty.has(name) && tables[name] === 0) errors.push(`关键表为空：${name}（0 行）`)
}

const result = {
  dir: path.relative(ROOT, dir),
  project: manifest.project || null,
  at: manifest.at || null,
  tables: rows.length,
  totalRows: rows.reduce((n, r) => n + r.rows, 0),
  errors
}

if (asJson) {
  console.log(JSON.stringify(result, null, 2))
} else {
  console.log(`备份：${result.dir}`)
  console.log(`项目：${result.project || '未知'}  导出时间：${result.at || '未知'}`)
  console.log(`表：${result.tables} / manifest ${Object.keys(tables).length}  总行数：${result.totalRows}`)
  console.log(errors.length ? `✗ ${errors.length} 项不合格` : '✓ 完整性校验通过（仅文件级，未做实际 restore）')
  for (const e of errors) console.log(`  - ${e}`)
}

if (errors.length) process.exit(1)
