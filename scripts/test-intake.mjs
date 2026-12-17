#!/usr/bin/env node
import { loadEnv as loadSecrets } from './lib/secrets.mjs'
/**
 * 小队录入通道自检（对着线上真跑一遍，别等别的队填不出来才发现）
 *
 * 检查四件事：
 *   1. 令牌能查到队伍（GET /api/intake?token=…）
 *   2. 提交能进审核队列（POST JSON，status 必须是 pending）
 *   3. 照片能传上去并回一个可访问的同源地址（POST multipart）
 *   4. 清理：把自检产生的档案删掉，不在线上留垃圾
 *
 * 用法：
 *   node scripts/test-intake.mjs                 # 用第 1 支队的令牌
 *   node scripts/test-intake.mjs --team 3        # 指定队伍
 *   node scripts/test-intake.mjs --keep          # 保留提交，便于人工看审核台效果
 *
 * 需要 .env.cf：SUPABASE_ACCESS_TOKEN / SUPABASE_PROJECT_REF / SITE_URL
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const argOf = (k, d) => {
  const i = argv.indexOf(k)
  return i >= 0 && argv[i + 1] ? argv[i + 1] : d
}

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

const SITE = (process.env.SITE_URL || 'https://sanxiaxiang-team.pages.dev').replace(/\/+$/, '')
const TEAM = Number(argOf('--team', '1'))
const KEEP = argv.includes('--keep')

function sql(q) {
  const out = execFileSync(process.execPath, [path.join(ROOT, 'scripts/db-query.mjs'), '--json', q], {
    encoding: 'utf8',
    env: { ...process.env, HTTP_PROXY: '', HTTPS_PROXY: '', http_proxy: '', https_proxy: '' }
  })
  return JSON.parse(out)
}

const ok = (m) => console.log(`  ✓ ${m}`)
const bad = (m) => { console.log(`  ✗ ${m}`); process.exitCode = 1 }

/* 1. 取令牌 */
const tokRow = sql(`select token from public.team_intake_tokens where team_id = ${TEAM}`)
const token = Array.isArray(tokRow) && tokRow[0] ? tokRow[0].token : null
if (!token) { console.log(`队伍 ${TEAM} 没有录入令牌`); process.exit(1) }
console.log(`\n队伍 ${TEAM} · 令牌 ${token.slice(0, 8)}…  站点 ${SITE}\n`)

const origin = { Origin: SITE, Accept: 'application/json' }

/* 2. GET 预检 */
let teamName = ''
try {
  const res = await fetch(`${SITE}/api/intake?token=${token}`, { headers: origin })
  const data = await res.json()
  if (!res.ok || !data.ok) bad(`打开录入页失败：HTTP ${res.status} ${data.error || ''}`)
  else {
    teamName = data.team?.name || ''
    ok(`链接有效：${teamName}（${data.team?.school || '学校待补'}）`)
  }
} catch (e) {
  bad(`GET 请求异常：${e.message}`)
}

/* 3. 提交（标题带时间戳，方便定位与清理） */
const stamp = Date.now().toString(36)
const payload = {
  token,
  title: `自检投稿 ${stamp} · 请忽略`,
  summary: '这是 scripts/test-intake.mjs 生成的通道自检数据，用于验证「小队免注册录入」链路是否可用。',
  content: '自检正文：如果你在审核台看到这一条，说明录入通道、数据库写入、审核队列三处都是通的。',
  theme: '其他',
  location: '自检地点',
  member_count: 3,
  outputs: '自检产出 1 条',
  pitfalls: '自检踩坑 1 条'
}
let newId = null
try {
  const res = await fetch(`${SITE}/api/intake`, {
    method: 'POST',
    headers: { ...origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })
  const data = await res.json()
  if (!res.ok || !data.ok) bad(`提交失败：HTTP ${res.status} ${data.error || JSON.stringify(data).slice(0, 120)}`)
  else { newId = data.id; ok(`提交成功，已进审核队列（id=${newId}）`) }
} catch (e) {
  bad(`POST 请求异常：${e.message}`)
}

/* 4. 照片上传（1×1 PNG，几十字节，够验证链路） */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)
try {
  const fd = new FormData()
  fd.append('token', token)
  fd.append('file', new Blob([PNG], { type: 'image/png' }), 'probe.png')
  const res = await fetch(`${SITE}/api/intake`, { method: 'POST', headers: origin, body: fd })
  const data = await res.json()
  if (!res.ok || !data.ok) bad(`照片上传失败：HTTP ${res.status} ${data.error || ''}`)
  else {
    const u = data.url
    if (!u.includes('/sb/storage/v1/object/public/media/intake/')) bad(`返回地址不像同源代理地址：${u}`)
    else {
      const img = await fetch(u, { method: 'GET' })
      if (img.ok) ok(`照片可访问（${img.status}）${u.replace(SITE, '')}`)
      else bad(`照片地址打不开：HTTP ${img.status}`)
    }
  }
} catch (e) {
  bad(`上传异常：${e.message}`)
}

/* 5. 清理 */
if (newId && !KEEP) {
  try {
    sql(`delete from public.practices where id = ${Number(newId)} and title like '自检投稿 %'`)
    ok('已清理自检数据')
  } catch {
    bad('自检数据没删掉，请到审核台手动驳回/删除')
  }
} else if (newId) {
  console.log(`\n保留投稿 id=${newId}（--keep），可登录审核台查看「小队自填」标记`)
}

console.log(process.exitCode ? '\n通道有问题，按上面 ✗ 的位置查。\n' : '\n录入通道全通。\n')
