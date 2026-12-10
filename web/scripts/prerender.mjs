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
/* 构建脚本跑在国内网络，直连 *.supabase.co 会被 SNI 阻断（时好时坏，13:03 能通、13:16 就 fetch failed）。
   线上站点的 /sb 是同一套 REST 的同源反代（Cloudflare 边缘出口），拿它做兜底。 */
const SB_PROXY = `${SITE}/sb`
let sbBase = SB_URL
let usingProxy = false

async function sbFetch(pathAndQuery, init = {}) {
  const url = `${sbBase.replace(/\/+$/, '')}${pathAndQuery}`
  try {
    return await fetch(url, init)
  } catch (e) {
    if (usingProxy || !SB_PROXY) throw e
    usingProxy = true
    sbBase = SB_PROXY
    console.log(`   · 直连失败（${e.message}），改走同源反代 ${SB_PROXY}`)
    return await fetch(`${sbBase}${pathAndQuery}`, init)
  }
}

async function api(table, query) {
  const res = await sbFetch(`/rest/v1/${table}?${query}`, {
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(25000)
  })
  if (!res.ok) throw new Error(`${table} ${res.status} ${(await res.text()).slice(0, 120)}`)
  return res.json()
}

const esc = (s) =>
  String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]))
const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n - 1) + '…' : t
}
const abs = (u) => (!u ? '' : /^https?:/.test(u) ? u : SITE + (u.startsWith('/') ? u : '/' + u))

/**
 * 首屏先导图（LQIP）：与 Vue 侧共用 src/utils/hero-lqip.json。
 * 读不到就退回空串——只少一层糊图，预渲染不会因此失败。
 */
const HERO_LQIP = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(WEB, 'src', 'utils', 'hero-lqip.json'), 'utf8'))
  } catch {
    return {}
  }
})()
const lqipOf = (season) => (typeof HERO_LQIP[season] === 'string' ? HERO_LQIP[season] : '')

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

/* ───────────── 首页 ─────────────
 * 详情页那套「塞正文进 #app」搬到首页有个麻烦：首页首屏是 Hero + 卡片，
 * 样式全在组件的 scoped CSS 里（编译后带 data-v hash），静态 HTML 命中不了。
 * 所以这里自带一小段 .ph-* 样式，复刻 Hero 的关键尺寸与配色——
 * 全局 CSS 变量（--fs-hero / --font-display / --c-red）由构建产物的 <link> 提供，
 * 拿不到时用硬编码兜底值，保证离线也能看清。
 *
 * 另外把首屏数据写进 <script type="application/json" id="sx-boot">：
 * 不是 type="text/javascript"，所以不会被 CSP 的 script-src 'self' 拦，也不会执行，
 * 前端 HomeView 挂载时 JSON.parse 一下就能跳过三个接口的串行等待。
 */
const SEASONS = [
  { key: 'spring', from: 3, to: 5, line: '春天下种，先组队，先立题' },
  { key: 'summer', from: 6, to: 8, line: '盛夏，正是下乡的季节' },
  { key: 'autumn', from: 9, to: 11, line: '秋收了，把田野的答案带回来' },
  { key: 'winter', from: 12, to: 2, line: '冬藏经验，开春再出发' }
]

function currentSeason() {
  const m = new Date().getMonth() + 1
  return SEASONS.find((s) => (s.from <= s.to ? m >= s.from && m <= s.to : m >= s.from || m <= s.to)) || SEASONS[2]
}

/** 带 count 的 REST 查询：只取 1 行，从 Content-Range 里读总数 */
async function countRows(table) {
  const res = await sbFetch(`/rest/v1/${table}?select=id`, {
    headers: {
      apikey: SB_KEY,
      Authorization: `Bearer ${SB_KEY}`,
      Prefer: 'count=exact',
      Range: '0-0'
    },
    signal: AbortSignal.timeout(25000)
  })
  if (!res.ok) throw new Error(`${table} count ${res.status}`)
  const range = res.headers.get('content-range') || ''
  const total = Number(range.split('/')[1])
  return Number.isFinite(total) ? total : 0
}

const HOME_CSS = `
      #app{opacity:1!important;transform:none!important}
      .ph-hero{position:relative;overflow:hidden;color:#fff;background:#16241B;
        padding:76px 0 0;isolation:isolate}
      /* 先导图铺在真图之下：真图要跨洋拉 90KB+，这层 0.3KB 内联、随 HTML 一起到，
         首屏永远不会是空底色。真图盖上来时两者色调一致，看不出接缝。 */
      .ph-lqip{position:absolute;inset:-6%;z-index:-3;background-position:center 58%;
        background-size:cover;background-repeat:no-repeat;filter:blur(16px);transform:scale(1.06)}
      /* 与 Vue 侧 .hero-bg 同一套 <picture>：同档位、同格式，Vue 接管时命中同一份缓存，
         不会出现「预渲染下一份、挂载后再下一份」。 */
      .ph-bg{position:absolute;inset:-3%;z-index:-2;display:block;margin:0}
      .ph-bg img{width:100%;height:100%;object-fit:cover;object-position:center 58%;display:block}
      .ph-hero::after{content:'';position:absolute;inset:0;z-index:-1;
        background:linear-gradient(100deg,rgba(13,18,13,.84) 0%,rgba(14,19,14,.64) 48%,rgba(13,20,14,.3) 100%)}
      .ph-inner{max-width:1080px;margin:0 auto;padding:0 24px;position:relative;z-index:2}
      .ph-eyebrow{display:flex;align-items:center;gap:10px;margin:0 0 18px;font-size:12px;
        letter-spacing:.2em;color:rgba(255,255,255,.72)}
      .ph-eyebrow::before{content:'';width:6px;height:6px;flex:none;background:#C8102E;
        box-shadow:0 0 0 1px rgba(255,255,255,.35),0 0 12px 2px rgba(200,16,46,.55)}
      .ph-eyebrow::after{content:'';width:34px;height:1px;flex:none;
        background:linear-gradient(90deg,rgba(255,255,255,.42),transparent)}
      .ph-title{max-width:14em;margin:0 0 14px;color:#fff;font-weight:600;
        font-family:'SX Serif','Noto Serif SC','Source Han Serif SC',serif;
        font-size:clamp(30px,4.2vw,46px);line-height:1.34;letter-spacing:.02em;text-wrap:balance}
      .ph-whisper{margin:0 0 14px;font-size:14px;letter-spacing:.14em;color:rgba(240,194,123,.78)}
      .ph-slogan{margin:0 0 30px;font-size:14.5px;letter-spacing:.1em;color:rgba(255,255,255,.72)}
      .ph-slogan i{color:#B5822F;font-style:normal;margin:0 6px}
      .ph-actions{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin:0 0 44px}
      .ph-cta,.ph-quiet{display:inline-flex;align-items:center;height:46px;border-radius:10px;
        text-decoration:none;font-size:15px;padding:0 26px}
      .ph-cta{background:#fff;color:#2A2620;font-weight:500}
      .ph-quiet{border:1px solid rgba(255,255,255,.26);color:#fff;padding:0 22px;font-size:14.5px}
      .ph-link{display:inline-flex;align-items:center;height:46px;padding:0 10px;
        color:rgba(255,255,255,.76);text-decoration:none;font-size:14px}
      .ph-stats{display:flex;flex-wrap:wrap;gap:0 44px;margin:0;padding:22px 0 26px;
        border-top:1px solid rgba(255,255,255,.16);list-style:none}
      .ph-stats div{display:flex;flex-direction:column;gap:4px}
      .ph-stats dt{font-size:12.5px;letter-spacing:.12em;color:rgba(255,255,255,.56);margin:0}
      .ph-stats dd{margin:0;font-size:26px;font-weight:600;color:#fff;
        font-family:'SX Serif','Noto Serif SC',serif}
      .ph-stats dd i{font-size:12.5px;font-style:normal;margin-left:3px;color:rgba(255,255,255,.6)}
      @media (max-width:640px){
        .ph-hero{padding:54px 0 0}
        .ph-stats{gap:0 28px}
        .ph-stats dd{font-size:22px}
      }`

function renderHome(tpl, { counts, latest, season }) {
  // 防重入：dist/index.html 被本函数覆盖过之后，再跑一次会把静态块套进静态块。
  // vite build 会清空 dist，正常流程不会发生；这里只是兜底。
  if (tpl.includes('id="sx-boot"')) return tpl
  const num = (n) => (Number.isFinite(n) ? String(n) : '—')
  const cards = (latest || [])
    .map(
      (a) => `<a class="ph-card" href="/articles/${esc(a.id)}">
          <span class="ph-date">${esc(a.date || '')}</span>
          <b class="ph-t">${esc(clip(a.title, 46))}</b>
          <span class="ph-s">${esc(clip(a.summary, 90))}</span>
        </a>`
    )
    .join('\n        ')

  // 首屏图走 jsDelivr（公开的 sx-images 仓库）：*.pages.dev 在国内只有 8KB/s，
  // jsDelivr 有 78–104KB/s。这里的地址必须和 HomeView 里 cdnImg() 拼出的完全一致，
  // 否则预渲染这张图和 Vue 接管后请求的那张是两个 URL，等于下两遍。
  const heroCdn = 'https://cdn.jsdelivr.net/gh/WuHaocheng-dev/sx-images@main/gallery'
  const inner = `<div class="ph-home">
      <section class="ph-hero">
        <div class="ph-lqip" style="background-image:url('${esc(lqipOf(season.key))}')" aria-hidden="true"></div>
        <picture class="ph-bg" aria-hidden="true">
          <source type="image/avif" srcset="${heroCdn}/hero-${esc(season.key)}-800w.avif 800w, ${heroCdn}/hero-${esc(season.key)}-1200w.avif 1200w, ${heroCdn}/hero-${esc(season.key)}-1600w.avif 1600w" sizes="100vw" />
          <source type="image/webp" srcset="${heroCdn}/hero-${esc(season.key)}-800w.webp 800w, ${heroCdn}/hero-${esc(season.key)}-1200w.webp 1200w, ${heroCdn}/hero-${esc(season.key)}-1600w.webp 1600w" sizes="100vw" />
          <img src="${heroCdn}/hero-${esc(season.key)}-1600w.jpg" alt="" fetchpriority="high" decoding="async" />
        </picture>
        <div class="ph-inner">
          <p class="ph-eyebrow">全国大学生三下乡实践交流平台</p>
          <h1 class="ph-title">把走过的路，<br />变成后来人的地图</h1>
          <p class="ph-whisper">${esc(season.line)}</p>
          <p class="ph-slogan">找队友<i>·</i>找项目<i>·</i>找往届做法</p>
          <div class="ph-actions">
            <a class="ph-cta" href="/teams/new">创建队伍</a>
            <a class="ph-quiet" href="/demands">找项目</a>
            <a class="ph-link" href="/practices">看往届档案 →</a>
          </div>
          <dl class="ph-stats">
            <div><dt>实践档案</dt><dd>${num(counts.practices)}<i>篇</i></dd></div>
            <div><dt>实践动态</dt><dd>${num(counts.articles)}<i>篇</i></dd></div>
            <div><dt>展厅照片</dt><dd>${num(counts.gallery)}<i>张</i></dd></div>
            <div><dt>资料模板</dt><dd>${num(counts.resources)}<i>份</i></dd></div>
          </dl>
        </div>
      </section>
      <section class="ph-list">
        <h2>最新实践动态</h2>
        <div class="ph-cards">
        ${cards}
        </div>
        <a class="ph-more" href="/articles">查看全部 →</a>
      </section>
    </div>`

  const boot = JSON.stringify({ counts, latest: latest || [] }).replace(/</g, '\\u003c')
  const extraCss = `.ph-home{background:#FAF7F2;color:#2A2620}
      .ph-list{max-width:1080px;margin:0 auto;padding:44px 24px 64px}
      .ph-list h2{font-size:19px;margin:0 0 18px;font-weight:600}
      .ph-cards{display:grid;gap:14px;grid-template-columns:repeat(auto-fill,minmax(240px,1fr))}
      .ph-card{display:flex;flex-direction:column;gap:8px;padding:18px;border-radius:14px;
        background:#fff;border:1px solid #EDE6D8;text-decoration:none;color:inherit}
      .ph-date{font-size:12px;color:#8A7F6B;letter-spacing:.06em}
      .ph-t{font-size:15.5px;line-height:1.5;font-weight:600}
      .ph-s{font-size:13px;color:#6B6355;line-height:1.6;
        display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
      .ph-more{display:inline-block;margin-top:18px;font-size:14px;color:#C8102E;text-decoration:none}
      ${HOME_CSS.replace(/\{season\}/g, season.key)}`

  let html = tpl
  html = html.replace('</head>', `    <style>${extraCss}</style>
  </head>`)
  html = html.replace(
    '<div id="app"></div>',
    `<script type="application/json" id="sx-boot">${boot}</script><div id="app" class="is-live">${inner}</div>`
  )
  return html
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

  /* 首页放在最后写：上面所有详情页都以 dist/index.html 为模板，
     这里把它整份替换成「静态首屏 + 预注入数据」的版本。 */
  try {
    const [latest, cArticles, cGallery, cResources] = await Promise.all([
      api('articles', 'select=*&order=date.desc&limit=6'),
      countRows('articles').catch(() => 0),
      countRows('gallery').catch(() => 0),
      countRows('resources').catch(() => 0)
    ])
    const counts = { practices: practices.length, articles: cArticles, gallery: cGallery, resources: cResources }
    const html = renderHome(tpl, { counts, latest, season: currentSeason() })
    fs.writeFileSync(TEMPLATE, html, 'utf8')
    console.log(
      `✓ 首页已预渲染（首屏 Hero + 数据预注入：${counts.practices} 份档案 / ${counts.articles} 篇动态 / ${counts.gallery} 张 / ${counts.resources} 份，最新 ${latest.length} 条）`
    )
  } catch (e) {
    console.warn(`⚠ 首页预渲染跳过：${e.message}`)
  }
}

main().catch((e) => {
  console.warn(`⚠ 预渲染跳过：${e.message}`)
  console.warn('  站点仍可正常访问，只是详情页对爬虫仍是空壳。')
  process.exit(0)
})
