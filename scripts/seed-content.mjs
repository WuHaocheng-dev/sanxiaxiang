#!/usr/bin/env node
import { loadEnv as loadSecrets } from './lib/secrets.mjs'
/**
 * 把 web/src/data/*.json 的编辑内容灌进 Supabase（一次性 / 可重复执行）
 *
 * 背景：站点是「远端优先 + 本地兜底」——远端能连通时用库里的数据，连不通才回落本地 JSON。
 * 库是新建的空库时，远端会「成功返回空数组」，页面就直接白了（不会触发兜底）。
 * 所以建库后必须把编辑内容 seed 进去，让两边一致。
 *
 * 用法：
 *   node scripts/seed-content.mjs                 # 写线上（走同源反代，绕 supabase.co 阻断）
 *   node scripts/seed-content.mjs --dry-run       # 只打印将要写入的行数
 *   node scripts/seed-content.mjs --base https://xxx.pages.dev/sb
 *
 * 需要 .env.cf 里的 SUPABASE_ACCESS_TOKEN（用于取 secret key）。
 */
import { readFileSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DATA = resolve(ROOT, 'web/src/data')
const DRY = process.argv.includes('--dry-run')
const ARG_BASE = (() => {
  const i = process.argv.indexOf('--base')
  return i > 0 ? process.argv[i + 1] : ''
})()

function loadEnv() {
  const p = resolve(ROOT, '.env.cf')
  if (!existsSync(p)) return
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim()
  }
}
loadEnv()
loadSecrets()

const SB_TOKEN = process.env.SUPABASE_ACCESS_TOKEN
const REF = process.env.SUPABASE_PROJECT_REF || 'your-supabase-project-ref'
const BASE = ARG_BASE || process.env.SEED_BASE || `https://${process.env.CF_PROJECT || 'sanxiaxiang-team'}.pages.dev/sb`

/** 内容归属人：取库里第一个 profile（resources.uploader_id / teams.creator_id 都是 NOT NULL 外键） */
let OWNER_ID = null
const json = (f) => JSON.parse(readFileSync(resolve(DATA, `${f}.json`), 'utf8'))
const asList = (v) => (Array.isArray(v) ? v : [])
const bytes = (s) => {
  const m = String(s || '').match(/([\d.]+)\s*(KB|MB|GB|B)?/i)
  if (!m) return null
  const n = Number(m[1])
  const unit = (m[2] || 'B').toUpperCase()
  return Math.round(n * { B: 1, KB: 1024, MB: 1048576, GB: 1073741824 }[unit])
}

/* ---------- 各表映射 ---------- */
function buildRows() {
  const out = {}

  out.articles = json('articles').map((a, i) => ({
    id: Number(a.id) || i + 1,
    title: a.title,
    summary: a.summary ?? null,
    content: a.content ?? '',
    cover: a.cover ?? null,
    author: a.author ?? null,
    category: a.category ?? null,
    date: a.date || null,
    source: a.source ?? null,
    tags: asList(a.tags)
  }))

  out.gallery = json('gallery').map((g, i) => ({
    id: Number(g.id) || i + 1,
    title: g.title ?? null,
    image: g.image,
    thumb: g.thumb ?? null,
    caption: g.caption ?? null,
    date: g.date || null,
    category: g.category ?? null
  }))

  out.resources = json('resources').map((r, i) => ({
    id: Number(r.id) || i + 1,
    uploader_id: OWNER_ID,
    title: r.title,
    type: r.type ?? null,
    file_url: r.file || r.download || null,
    description: r.desc ?? null,
    file_size: bytes(r.size),
    status: 'published'
  }))

  // events.event_type 有枚举约束（launch/training/competition/deadline/other），
  // 仓库里写的是中文业务词，这里做一次显式映射，别让中文直接撞约束。
  const EVENT_TYPE = {
    申报: 'deadline', 提交: 'deadline', 评审: 'competition',
    培训: 'training', 会议: 'other', 展示: 'other', 实践: 'launch', 出征: 'launch'
  }
  out.events = json('events').map((e, i) => ({
    id: Number(e.id) || i + 1,
    title: e.title,
    event_type: EVENT_TYPE[e.type] || 'other',
    event_date: e.date ? `${e.date}T00:00:00+08:00` : null,
    location: e.location ?? null,
    organizer: e.host ?? null,
    description: e.desc ?? null
  }))

  out.regions = json('regions').map((r) => ({
    code: r.code,
    name: r.name,
    level: r.level ?? null,
    parent: r.parent ?? null
  }))

  out.teams = json('teams').map((t, i) => ({
    id: Number(t.id) || i + 1,
    creator_id: OWNER_ID,
    name: t.name,
    description: (t.intro ?? '').slice(0, 500) || null,
    region: t.provinceName ?? null,
    theme: asList(t.themes)[0] ?? null,
    status: t.status === 'active' ? 'active' : (t.status || 'active')
  }))

  /* 实践档案：pitfalls / outputs / timeline 在库里是 jsonb，本地 JSON 直接搬 */
  out.practices = json('practices').map((p, i) => ({
    id: Number(p.id) || i + 1,
    title: p.title,
    school: p.school,
    team_name: p.teamName,
    theme: p.theme,
    province_code: p.province || null,
    city_code: p.city || null,
    province: p.provinceName || null,
    city: p.cityName || null,
    location: p.location || null,
    service_target: p.serviceTarget || null,
    start_date: p.startDate || null,
    end_date: p.endDate || null,
    duration_hours: Number(p.durationHours) || null,
    member_count: Number(p.memberCount) || null,
    status: p.status === 'published' ? 'published' : 'pending',
    cover: p.cover || null,
    summary: p.summary || null,
    outputs: asList(p.outputs),
    pitfalls: asList(p.pitfalls),
    timeline: asList(p.timeline),
    created_by: OWNER_ID,
    published_at: p.status === 'published' ? `${p.startDate || '2026-07-01'}T00:00:00+08:00` : null
  }))

  /* 交流社区主帖：category=forum */
  out.posts = json('forum').map((f, i) => ({
    id: Number(f.id) || i + 1,
    title: f.title,
    content: f.content,
    category: 'forum',
    topic: f.topic || null,
    status: 'published',
    is_pinned: f.pinned === true || f.pinned === 'True',
    author_id: OWNER_ID,
    replies_count: asList(f.replies).length,
    created_at: f.date ? `${f.date}T09:00:00+08:00` : undefined,
    published_at: f.date ? `${f.date}T09:00:00+08:00` : undefined
  }))

  const m = json('map')
  out.map = [{
    id: 1,
    year: Number(m.year) || new Date().getFullYear(),
    provinces: asList(m.provinces),
    total_teams: Number(m.totalTeams) || 0,
    total_volunteers: Number(m.totalVolunteers) || 0,
    total_hours: Number(m.totalHours) || 0
  }]

  const s = json('stats')
  out.stats = [{
    id: 1,
    volunteer_hours: Number(s.volunteerHours) || 0,
    teams: Number(s.teams) || 0,
    provinces: Number(s.provinces) || 0,
    articles_count: Number(s.articlesCount) || 0,
    media_count: Number(s.mediaCount) || 0,
    gallery_count: Number(s.galleryCount) || 0
  }]

  // 主题分布：按 practice / article 的主题标签聚合，不再手工维护
  const themeCount = new Map()
  for (const a of json('articles')) asList(a.tags).forEach((t) => themeCount.set(t, (themeCount.get(t) || 0) + 1))
  out.subject_dist = [...themeCount.entries()]
    .sort((x, y) => y[1] - x[1])
    .slice(0, 12)
    .map(([name, value], i) => ({ id: i + 1, name, value }))

  return out
}

/* ---------- 取 secret key（走 Management API，不在仓库里存明文） ---------- */
async function secretKey() {
  const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys?reveal=true`, {
    headers: { Authorization: `Bearer ${SB_TOKEN}` }
  })
  if (!r.ok) throw new Error(`取 key 失败 HTTP ${r.status}`)
  const keys = await r.json()
  const k = keys.find((x) => x.type === 'secret' && /^sb_secret_/.test(x.api_key || '')) ||
    keys.find((x) => x.name === 'service_role')
  if (!k) throw new Error('没有 secret key')
  return k.api_key
}

let KEY = ''
async function rest(table, { method = 'GET', body, prefer = '' } = {}) {
  const r = await fetch(`${BASE}/rest/v1/${table}`, {
    method,
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${KEY}`,
      'Content-Type': 'application/json',
      ...(prefer ? { Prefer: prefer } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  })
  const text = await r.text()
  if (!r.ok) throw new Error(`${table} → HTTP ${r.status} ${text.slice(0, 200)}`)
  return text
}

KEY = await secretKey()

/* 先取一个 profile 作为内容归属人 */
{
  const probe = await fetch(`${BASE}/rest/v1/profiles?select=id&order=created_at.asc&limit=1`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` }
  })
  const arr = await probe.json().catch(() => [])
  if (Array.isArray(arr) && arr[0]?.id) OWNER_ID = arr[0].id
  else {
    console.error('✗ 库里没有任何 profile 行，先注册一个账号再 seed（resources.uploader_id / teams.creator_id 是必填外键）')
    process.exit(3)
  }
}

const rows = buildRows()
console.log(`\n目标 ${BASE}\n${DRY ? '（dry-run，不写库）\n' : ''}`)
let total = 0
for (const [t, list] of Object.entries(rows)) {
  console.log(`  ${t.padEnd(13)} ${String(list.length).padStart(3)} 行`)
  total += list.length
}
console.log(`  合计 ${total} 行\n`)

if (DRY) process.exit(0)
if (!SB_TOKEN) {
  console.error('✗ .env.cf 里缺 SUPABASE_ACCESS_TOKEN')
  process.exit(2)
}

for (const [t, list] of Object.entries(rows)) {
  if (!list.length) continue
  // 先清空再写：这几张是「编辑内容」，以仓库 JSON 为准，不做合并
  // PostgREST 拒绝无条件的 DELETE（21000），必须带过滤条件
  const clearFilter = t === 'regions' ? 'code=not.is.null' : 'id=not.is.null'
  await rest(`${t}?${clearFilter}`, { method: 'DELETE', prefer: 'return=minimal' })
    .catch((e) => console.log(`    ${t} 清空跳过：${e.message}`))
  // 分批写，单次请求过大容易 413
  for (let i = 0; i < list.length; i += 200) {
    await rest(t, { method: 'POST', body: list.slice(i, i + 200), prefer: 'return=minimal' })
  }
  console.log(`  ✓ ${t} 写入 ${list.length} 行`)
}

console.log('\n完成。刷新站点即可看到远端数据。\n')
