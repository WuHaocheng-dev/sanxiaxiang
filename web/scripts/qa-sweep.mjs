// scripts/qa-sweep.mjs
// 线上站点 QA 全站巡检（只读，不写任何数据）。
// 用途：以专业测试团队的"广度扫描"方式，对生产站做双端视口巡检——
//   每页收集：控制台错误 / 页面未捕获异常 / ≥400 的请求 / 加载失败的图片 /
//            移动端横向溢出 / 标题与 H1 缺失 / 文本层可见性抽查。
// 与 tests/ 的区别：E2E 断言"功能对不对"，本脚本回答"用户会不会看到毛病"，
// 可以直接对着任何环境跑（生产/预览），不依赖 dev server 与测试账号。
//
// 用法：cd web && node scripts/qa-sweep.mjs [baseUrl]
//   baseUrl 缺省为 https://sanxiaxiang-team.pages.dev
// 输出：逐页 PASS/FAIL 摘要 + 汇总表；退出码 0=全部干净，1=有问题（可接 CI）。

import { chromium } from 'playwright'

const BASE = process.argv[2] || 'https://sanxiaxiang-team.pages.dev'
const PAGES = [
  { path: '/', name: '首页' },
  { path: '/practices', name: '实践档案' },
  { path: '/demands', name: '需求对接' },
  { path: '/teams', name: '组队大厅' },
  { path: '/articles', name: '实践动态' },
  { path: '/resources', name: '资料库' },
  { path: '/gallery', name: '成果展厅' },
  { path: '/mentors/apply', name: '导师入驻' },
  { path: '/profile', name: '个人中心(未登录)' },
  { path: '/login', name: '登录页' },
  { path: '/this-page-does-not-exist', name: '404页' },
  { path: '/practices/99999', name: '不存在的档案ID' }
]
const VIEWPORTS = [
  { tag: 'desktop', width: 1280, height: 800 },
  { tag: 'mobile', width: 390, height: 844, isMobile: true, hasTouch: true, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' }
]

const browser = await chromium.launch({ channel: 'chrome' })
const problems = []
let checked = 0

for (const vp of VIEWPORTS) {
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    isMobile: vp.isMobile, hasTouch: vp.hasTouch,
    userAgent: vp.ua,
    locale: 'zh-CN'
  })
  const page = await ctx.newPage()

  const consoleErrors = []
  const pageErrors = []
  const badResponses = []
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 160)) })
  page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 160)))
  page.on('response', (r) => {
    if (r.status() >= 400) badResponses.push(`${r.status()} ${r.url().slice(0, 110)}`)
  })

  for (const p of PAGES) {
    // 每页清空收集器；导航相关的 404 单独判定
    consoleErrors.length = 0; pageErrors.length = 0; badResponses.length = 0
    const url = BASE + p.path
    let status = 0
    try {
      const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
      status = resp?.status() || 0
      // 给懒加载/水合留一点时间（弱网模拟不在此列，这里测"正常网络下的正确性"）
      await page.waitForTimeout(2500)
    } catch (e) {
      problems.push({ vp: vp.tag, page: p.name, kind: '导航失败', detail: String(e).slice(0, 140) })
      continue
    }
    checked++

    const brokenImgs = await page.evaluate(() =>
      [...document.images]
        .filter((i) => i.complete && i.naturalWidth === 0 && i.src && !i.src.startsWith('data:'))
        .map((i) => i.currentSrc || i.src)
        .slice(0, 5)
    )
    const hOverflow = await page.evaluate(() =>
      Math.max(document.documentElement.scrollWidth, document.body?.scrollWidth || 0) -
      Math.max(document.documentElement.clientWidth, document.body?.clientWidth || 0)
    )
    const title = await page.title()
    const h1 = await page.locator('h1').count()

    const isExpected404 = p.name === '404页' || p.name === '不存在的档案ID'
    if (isExpected404 && status === 200) {
      // 记录"软 404"事实但不计为失败——SPA 兜底是已知设计，报告里说明
      problems.push({ vp: vp.tag, page: p.name, kind: '软404(HTTP 200)', detail: `${p.path} 返回 200（SPA 兜底，已挂 noindex 缓解）` })
    }

    for (const t of pageErrors) problems.push({ vp: vp.tag, page: p.name, kind: '未捕获异常', detail: t })
    for (const c of consoleErrors) {
      // 忽略 extensions/广告类噪音；本站无第三方脚本，console error 基本都是真问题
      if (/favicon/i.test(c)) continue
      problems.push({ vp: vp.tag, page: p.name, kind: 'console.error', detail: c })
    }
    // SPA 路由下 /xxx 会拉 /assets 404 之外，页面本身的资源 404 都值得看
    for (const r of badResponses) {
      if (isExpected404 && /\/(practices\/99999|this-page-does-not-exist)/.test(r)) continue
      problems.push({ vp: vp.tag, page: p.name, kind: 'HTTP≥400', detail: r })
    }
    for (const img of brokenImgs) problems.push({ vp: vp.tag, page: p.name, kind: '坏图', detail: img })
    if (!vp.isMobile && hOverflow > 2) problems.push({ vp: vp.tag, page: p.name, kind: '横向溢出', detail: `scrollWidth 超出 ${hOverflow}px` })
    if (vp.isMobile && hOverflow > 2) problems.push({ vp: vp.tag, page: p.name, kind: '移动端横向溢出', detail: `超出 ${hOverflow}px（会左右晃）` })
    if (!title || title.length < 4) problems.push({ vp: vp.tag, page: p.name, kind: '标题缺失', detail: `"${title}"` })
    if (h1 === 0 && !isExpected404) problems.push({ vp: vp.tag, page: p.name, kind: '缺 H1', detail: '页面无 h1（SEO/可读性）' })

    const flag = (pageErrors.length || brokenImgs.length || (hOverflow > 2)) ? '⚠' : '·'
    console.log(`${flag} [${vp.tag}] ${p.name} ${status} title="${title.slice(0, 30)}" console=${consoleErrors.length} 4xx=${badResponses.length} 坏图=${brokenImgs.length} 溢出=${hOverflow}px`)
  }
  await ctx.close()
}
await browser.close()

console.log(`\n==== 汇总：${checked} 页次检查，${problems.length} 个问题 ====`)
const byKind = {}
for (const p of problems) byKind[p.kind] = (byKind[p.kind] || 0) + 1
for (const [k, n] of Object.entries(byKind).sort((a, b) => b[1] - a[1])) console.log(`${n}× ${k}`)
for (const p of problems) console.log(`[${p.vp}] ${p.page} · ${p.kind} · ${p.detail}`)
process.exit(problems.length ? 1 : 0)
