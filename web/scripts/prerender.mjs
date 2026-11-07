#!/usr/bin/env node
/**
 * prerender.mjs —— 给详情页生成「带真实内容的」静态 HTML
 *
 * 为什么需要它：
 *   站点是 SPA，`<div id="app">` 是空的，正文全靠 JS 渲染。
 *   百度、微信分享卡、以及所有不执行 JS 的抓取器，进来只看到一张白页
 *   —— 所以 sitemap 提交了 22 条 URL 也没用，因为每条都是空壳。
 *
 * 做法（不引入 SSR，不动 Vue 代码）：
 *   1. 以 dist/index.html 为模板
 *   2. 从线上库拉已发布内容，为每条生成 dist/<栏目>/<id>/index.html
 *   3. 在模板里替换 <title>/description/og 标签，把正文塞进 #app
 *   4. 浏览器里 Vue 挂载时会整个替换 #app 的内容，用户看到的仍是原版页面
 *
 *   静态文件优先于 SPA 兜底，所以 Cloudflare Pages 会直接命中这些 HTML，
 *   爬虫拿到的就是真内容，且这一步零运行时成本、零函数调用。
 *
 * 用法：
 *   node scripts/prerender.mjs           # 生成（构建后运行）
 *   node scripts/prerender.mjs --dry     # 只打印将要生成什么
 *
 * 失败策略：任何一步出错都只告警、不中断构建（exit 0），
 *           因为预渲染是增益项，不该让发版卡在网络抖动上。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(WEB, 'dist')
const TEMPLATE = path.join(DIST, 'index.html')

const argv = process.argv.slice(2)
const dry = argv.includes('--dry')
const baseIdx = argv.indexOf('--base')
const SITE = ((baseIdx >= 0 ? argv[baseIdx + 1] : process.env.SITE_BASE) || 'https://sanxiaxiang-team.pages.dev').replace(/\/+$/, '')

function loadEnv(file) {
  if (!fs.existsSync(file)) return
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
loadEnv(path.join(WEB, '.env'))
loadEnv(path.join(WEB, '..', '.env.cf'))

const SB_URL = process.env.VITE_SUPABASE_URL
const SB_KEY = process.env.VITE_SUPABASE_ANON_KEY

const esc = (s) =>
  String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]))
const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n - 1) + '…' : t
}
const abs = (u) => (!u ? '' : /^https?:/.test(u) ? u : SITE + (u.startsWith('/') ? u : '/' + u))

async function api(table, query) {
  const res = await fetch(`${SB_URL.replace(/\/+$/, '')}/rest/v1/${table}?${query}`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(25000)
  })
  if (!res.ok) throw new Error(`${table} ${res.status} ${(await res.text()).slice(0, 120)}`)
  return res.json()
}

/** 段落化：把一段纯文本按空行/换行切成 <p>，全部转义 */
function paragraphs(text, limit = 3) {
  return String(text ?? '')
    .split(/\n{2,}|\r\n\r\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, limit)
    .map((s) => `<p>${esc(s)}</p>`)
    .join('\n        ')
}

const STYLE = `
      #app{opacity:1!important;transform:none!important}
      .pr-wrap{max-width:720px;margin:0 auto;padding:44px 20px 72px;background:#FAF7F2;color:#2A2620;
        font-family:"Segoe UI","PingFang SC","Microsoft YaHei",system-ui,sans-serif;line-height:1.75}
      .pr-wrap a{color:#C8102E}
      .pr-kicker{font-size:12.5px;letter-spacing:.14em;color:#8A7F6B;margin:0 0 10px}
      .pr-wrap h1{font-size:26px;line-height:1.4;margin:0 0 14px;font-weight:600}
      .pr-meta{font-size:13px;color:#6B6355;margin:0 0 22px;padding-bottom:18px;border-bottom:1px solid #E7DFD1}
      .pr-facts{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 22px;padding:0;list-style:none}
      .pr-facts li{font-size:12.5px;color:#5D5648;background:#F1EADB;border-radius:20px;padding:4px 11px}
      .pr-wrap p{font-size:15px;margin:0 0 14px}
      .pr-cover{width:100%;height:auto;border-radius:12px;margin:0 0 22px;display:block}
      .pr-back{display:inline-block;margin-top:26px;font-size:14px;text-decoration:none;
        border:1px solid #D8CEBB;border-radius:8px;padding:9px 16px;color:#5D5648}
      .pr-note{font-size:12px;color:#9A9080;margin-top:26px}`

function renderPage(tpl, { title, desc, url, image, kicker, h1, subtitle, body, jsonld }) {
  let html = tpl
  const fullTitle = `${clip(title, 60)} · 乡土青行`
  const safeDesc = clip(desc, 150)
  const img = abs(image) || `${SITE}/og-cover.png`

  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(fullTitle)}</title>`)
  html = html.replace(
    /<meta name="description" content="[^"]*"\s*\/?>/,
    `<meta name="description" content="${esc(safeDesc)}" />`
  )
  const og = (prop, val) =>
    new RegExp(`<meta property="${prop}" content="[^"]*"\\s*/?>`).test(html)
      ? html.replace(new RegExp(`<meta property="${prop}" content="[^"]*"\\s*/?>`), `<meta property="${prop}" content="${esc(val)}" />`)
      : html
  html = og('og:title', fullTitle)
  html = og('og:description', safeDesc)
  html = og('og:url', `${SITE}${url}`)
  html = og('og:image', img)
  html = html
    .replace(/<meta name="twitter:title" content="[^"]*"\s*\/?>/, `<meta name="twitter:title" content="${esc(fullTitle)}" />`)
    .replace(/<meta name="twitter:description" content="[^"]*"\s*\/?>/, `<meta name="twitter:description" content="${esc(safeDesc)}" />`)
    .replace(/<meta name="twitter:image" content="[^"]*"\s*\/?>/, `<meta name="twitter:image" content="${esc(img)}" />`)

  const head = `<link rel="canonical" href="${SITE}${url}" />
    <meta name="sx-prerender" content="1" />
    <style>${STYLE}</style>
    <script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>
  </head>`
  html = html.replace('</head>', head)

  const facts = ''
  const cover = image ? `<img class="pr-cover" src="${esc(abs(image))}" alt="${esc(clip(title, 40))}" />` : ''
  const inner = `<div class="pr-wrap">
      <p class="pr-kicker">${esc(kicker)}</p>
      <h1>${esc(h1)}</h1>
      ${subtitle ? `<p class="pr-meta">${esc(subtitle)}</p>` : ''}
      ${cover}
      ${body}
      <a class="pr-back" href="${esc(url.split('/').slice(0, 2).join('/') || '/')}">← 返回列表</a>
      <p class="pr-note">乡土青行 · 全国大学生三下乡实践交流平台</p>
    </div>`
  html = html.replace('<div id="app"></div>', `<div id="app" class="is-live">${inner}</div>`)
  return html
}

const fmtRange = (a, b) => {
  const f = (d) => (d ? String(d).slice(0, 7).replace('-', '.') : '')
  const x = f(a)
  const y = f(b)
  if (!x) return y
  if (!y || y === x) return x
  return `${x} — ${y}`
}

async function main() {
  if (!SB_URL || !SB_KEY) throw new Error('缺少 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY')
  if (!fs.existsSync(TEMPLATE)) throw new Error('找不到 dist/index.html，请先跑 vite build')
  const tpl = fs.readFileSync(TEMPLATE, 'utf8')

  const jobs = []

  const practices = await api(
    'practices',
    'select=id,title,summary,school,team_name,theme,province,city,start_date,end_date,cover,created_at&status=eq.published&order=id.desc&limit=500'
  )
  for (const p of practices) {
    const url = `/practices/${p.id}`
    jobs.push({
      url,
      out: path.join(DIST, 'practices', String(p.id), 'index.html'),
      opts: {
        title: p.title,
        desc: p.summary || `${p.school}${p.team_name ? ' ' + p.team_name : ''}的三下乡实践档案。`,
        url,
        image: p.cover,
        kicker: `实践档案 · ${p.theme || '三下乡'}`,
        h1: p.title,
        subtitle: [
          p.school,
          p.team_name,
          [p.province, p.city].filter(Boolean).join(' '),
          fmtRange(p.start_date, p.end_date)
        ].filter(Boolean).join(' · '),
        body: paragraphs(p.summary, 2),
        jsonld: {
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: p.title,
          description: clip(p.summary, 150),
          url: SITE + url,
          image: abs(p.cover) || undefined,
          datePublished: p.created_at,
          author: { '@type': 'Organization', name: p.school || '乡土青行' },
          publisher: { '@type': 'Organization', name: '乡土青行' }
        }
      }
    })
  }

  const teams = await api(
    'teams',
    'select=id,name,description,theme,school,province,city,skill_needs,max_members,status,created_at&order=id.desc&limit=500'
  )
  for (const t of teams) {
    const url = `/teams/${t.id}`
    const needs = Array.isArray(t.skill_needs) ? t.skill_needs.join('、') : t.skill_needs
    jobs.push({
      url,
      out: path.join(DIST, 'teams', String(t.id), 'index.html'),
      opts: {
        title: t.name,
        desc: t.description || `${t.school || ''}的三下乡队伍。`,
        url,
        image: '',
        kicker: `组队大厅 · ${t.theme || '三下乡'}`,
        h1: t.name,
        subtitle: [t.school, [t.province, t.city].filter(Boolean).join(' '), t.max_members ? `招 ${t.max_members} 人` : '', needs ? `缺：${needs}` : '']
          .filter(Boolean)
          .join(' · '),
        body: paragraphs(t.description, 3),
        jsonld: {
          '@context': 'https://schema.org',
          '@type': 'Organization',
          name: t.name,
          description: clip(t.description, 150),
          url: SITE + url,
          foundingDate: t.created_at
        }
      }
    })
  }

  const articles = await api(
    'articles',
    'select=id,title,summary,content,author,cover,category,date,created_at&order=id.desc&limit=500'
  )
  for (const a of articles) {
    const url = `/articles/${a.id}`
    jobs.push({
      url,
      out: path.join(DIST, 'articles', String(a.id), 'index.html'),
      opts: {
        title: a.title,
        desc: a.summary || clip(a.content, 150),
        url,
        image: a.cover,
        kicker: `实践投稿${a.category ? ' · ' + a.category : ''}`,
        h1: a.title,
        subtitle: [a.author, a.date ? String(a.date).slice(0, 10) : ''].filter(Boolean).join(' · '),
        body: paragraphs(a.content || a.summary, 3),
        jsonld: {
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: a.title,
          description: clip(a.summary || a.content, 150),
          url: SITE + url,
          image: abs(a.cover) || undefined,
          datePublished: a.date || a.created_at,
          author: { '@type': 'Person', name: a.author || '乡土青行' },
          publisher: { '@type': 'Organization', name: '乡土青行' }
        }
      }
    })
  }

  if (dry) {
    console.log(`→ 将生成 ${jobs.length} 个详情页（域名 ${SITE}）`)
    for (const j of jobs.slice(0, 8)) console.log('   ', j.url, '→', path.relative(DIST, j.out))
    if (jobs.length > 8) console.log(`    … 另有 ${jobs.length - 8} 个`)
    return
  }

  let n = 0
  for (const j of jobs) {
    fs.mkdirSync(path.dirname(j.out), { recursive: true })
    fs.writeFileSync(j.out, renderPage(tpl, j.opts), 'utf8')
    n++
  }
  console.log(`✓ 预渲染 ${n} 个详情页（practices ${practices.length} · teams ${teams.length} · articles ${articles.length}）`)
}

main().catch((e) => {
  console.warn(`⚠ 预渲染跳过：${e.message}`)
  console.warn('  站点仍可正常访问，只是详情页对爬虫仍是空壳。')
  process.exit(0)
})
