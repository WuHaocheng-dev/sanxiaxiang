#!/usr/bin/env node
import { loadEnv as loadSecrets } from './lib/secrets.mjs'
/**
 * 生成 sitemap.xml + robots.txt
 *
 * 为什么要有这个脚本：
 *   web/public/sitemap.xml 与 robots.txt 长期是 `example.com` 占位符，
 *   上线后搜索引擎拿到的是一张指向不存在域名的地图，等于零收录。
 *   手写 sitemap 又会随着档案/队伍/需求增加而立刻过期，所以改成从线上库拉取。
 *
 * 用法：
 *   node scripts/gen-sitemap.mjs                       # 写入 web/public/
 *   node scripts/gen-sitemap.mjs --dry                 # 只统计，不落盘
 *   node scripts/gen-sitemap.mjs --base https://xxx.cn # 换域名（备案后用它）
 *
 * 依赖：只读 web/.env 里的 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY，
 *       走 PostgREST 公开读接口（受 RLS 保护，只能读到匿名可读的行），
 *       不引入任何 npm 依赖，不上报、不打印密钥。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PUBLIC_DIR = path.join(ROOT, 'web', 'public')

const argv = process.argv.slice(2)
const dry = argv.includes('--dry')
const baseIdx = argv.indexOf('--base')
const BASE = (baseIdx >= 0 ? argv[baseIdx + 1] : process.env.SITE_BASE) || 'https://sanxiaxiang-team.pages.dev'

function loadEnv(file) {
  if (!fs.existsSync(file)) return
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
loadEnv(path.join(ROOT, 'web', '.env'))
loadEnv(path.join(ROOT, '.env.cf'))
loadSecrets()

const SB_URL = process.env.VITE_SUPABASE_URL
const SB_KEY = process.env.VITE_SUPABASE_ANON_KEY
if (!SB_URL || !SB_KEY) {
  console.error('✗ 缺少 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY（写在 web/.env）')
  process.exit(1)
}

const clean = (s) => String(s || '').replace(/\/+$/, '')
const SITE = clean(BASE)

const STATIC_PAGES = [
  ['/', '1.0', 'daily'],
  ['/practices', '0.9', 'daily'],
  ['/teams', '0.9', 'daily'],
  ['/demands', '0.8', 'daily'],
  ['/articles', '0.8', 'weekly'],
  ['/gallery', '0.7', 'weekly'],
  ['/resources', '0.7', 'weekly'],
  ['/forum', '0.6', 'daily']
]

/** 从 PostgREST 拉一页 id 列表；失败不抛，返回空并在汇总里标红 */
async function fetchRows(table, query) {
  const url = `${clean(SB_URL)}/rest/v1/${table}?${query}`
  try {
    const res = await fetch(url, {
      headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(20000)
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      console.warn(`  ! ${table} 返回 ${res.status} ${body.slice(0, 120)}`)
      failed = true
      return []
    }
    return await res.json()
  } catch (e) {
    console.warn(`  ! ${table} 拉取失败：${e.message}`)
    failed = true
    return []
  }
}

const isDate = (v) => /^\d{4}-\d{2}-\d{2}/.test(String(v || ''))

let failed = false

async function main() {
  console.log(`→ 站点域名：${SITE}`)
  const sections = [
    { table: 'articles', path: '/articles', query: 'select=id,created_at,date&order=id.desc&limit=2000' },
    { table: 'practices', path: '/practices', query: 'select=id,created_at&status=eq.published&order=id.desc&limit=2000' },
    { table: 'teams', path: '/teams', query: 'select=id,created_at&order=id.desc&limit=2000' },
    { table: 'demands', path: '/demands', query: 'select=id,created_at&order=id.desc&limit=2000' }
  ]

  const urls = STATIC_PAGES.map(([p, pri, freq]) => ({ loc: SITE + p, priority: pri, changefreq: freq }))
  const counts = {}

  for (const s of sections) {
    const rows = await fetchRows(s.table, s.query)
    counts[s.table] = rows.length
    for (const r of rows) {
      if (r.id === null || r.id === undefined) continue
      urls.push({
        loc: `${SITE}${s.path}/${encodeURIComponent(r.id)}/`,
        lastmod: isDate(r.created_at) ? String(r.created_at).slice(0, 10) : (isDate(r.date) ? r.date : undefined),
        priority: '0.6',
        changefreq: 'monthly'
      })
    }
  }

  const today = new Date().toISOString().slice(0, 10)
  const body = urls
    .map((u) => {
      const parts = [`    <loc>${escapeXml(u.loc)}</loc>`]
      if (u.lastmod) parts.push(`    <lastmod>${u.lastmod}</lastmod>`)
      if (u.changefreq) parts.push(`    <changefreq>${u.changefreq}</changefreq>`)
      if (u.priority) parts.push(`    <priority>${u.priority}</priority>`)
      return `  <url>\n${parts.join('\n')}\n  </url>`
    })
    .join('\n')

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<!-- 由 scripts/gen-sitemap.mjs 生成（${today}），请勿手改 -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>
`

  const robots = `User-agent: *
Allow: /
Disallow: /profile
Disallow: /review
Disallow: /api/

Sitemap: ${SITE}/sitemap.xml
`

  console.log('→ 收录条目：', Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(' · '))
  console.log(`→ 合计 ${urls.length} 条 URL`)

  // 一个内容都拉不到、同时又发生过请求失败：多半是断网或密钥失效，
  // 此时写盘等于用「只剩静态页」的残缺 sitemap 覆盖上一版可用的文件。
  const totalRows = Object.values(counts).reduce((a, b) => a + b, 0)
  if (failed && totalRows === 0) {
    console.error('✗ 数据源全部拉取失败，已保留原 sitemap.xml（未覆盖）')
    process.exit(1)
  }

  if (dry) {
    console.log('（--dry：不写文件）')
    console.log(sitemap.split('\n').slice(0, 14).join('\n'))
    return
  }

  fs.mkdirSync(PUBLIC_DIR, { recursive: true })
  fs.writeFileSync(path.join(PUBLIC_DIR, 'sitemap.xml'), sitemap, 'utf8')
  fs.writeFileSync(path.join(PUBLIC_DIR, 'robots.txt'), robots, 'utf8')
  console.log('✓ 已写入 web/public/sitemap.xml 与 web/public/robots.txt')
}

function escapeXml(s) {
  return String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]))
}

main().catch((e) => {
  console.error('✗ 生成失败：', e.message)
  process.exit(1)
})
