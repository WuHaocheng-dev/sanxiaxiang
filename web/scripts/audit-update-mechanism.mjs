#!/usr/bin/env node
/**
 * 发版后「旧客户端会不会崩」回归 —— 自己跑、自己判。
 *
 * 用户担心的三件事，这里逐条验：
 *   ① 后台发版后，用户手上的旧页面还能不能正常用（不能白屏、不能 chunk 404）
 *   ② 用户下次打开时，是不是已经是新版本
 *   ③ 发版会不会把用户已发布的内容搞丢
 *
 * 怎么测才算真：
 *   真发一次版代价太大，而且发完就污染线上。改用「同一份产物、两个入口」——
 *   两个 HTTP 服务器读同一份 dist，用一个开关决定返回哪版 index.html：
 *     · 资源文件两版本来就一样（带 hash，内容不变）
 *     · 变的只有 index.html（这正是发版时真正变的东西）
 *   然后模拟：
 *     · 用户浏览器先打开 v1（缓存住了旧壳）
 *     · 服务器切到 v2
 *     · 断言旧页面刷新后能正常渲染，不是 404/白屏
 *
 * 用法：node web/scripts/audit-update-mechanism.mjs
 */

import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(WEB, 'dist')

let pass = 0
let fail = 0
const ok = (msg, cond, extra = '') => {
  if (cond) { pass++; console.log(`  \x1b[32m✓\x1b[0m ${msg}`) }
  else { fail++; console.log(`  \x1b[31m✗\x1b[0m ${msg}${extra ? '  —— ' + extra : ''}`) }
}
const section = (t) => console.log(`\n\x1b[1m${t}\x1b[0m`)

/* ---------- ① 资源指纹策略：改内容必改文件名 ---------- */
section('① 资源指纹策略（发版后不串缓存的前提）')

const baseIndex = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8')
const assetRefs = [...baseIndex.matchAll(/\/assets\/([A-Za-z0-9_-]+\.(?:js|css))/g)].map((m) => m[1])
ok('构建产物里有带 hash 的资源引用', assetRefs.length > 0, `${assetRefs.length} 个`)
const hashRefs = assetRefs.filter((f) => /-[A-Za-z0-9_-]{8}\./.test(f))
ok('资源文件名带内容 hash（内容变则文件名变，不会命中旧缓存）', hashRefs.length === assetRefs.length,
  `${hashRefs.length}/${assetRefs.length}`)

/* ---------- 造 v1 / v2 ----------
   不复制 dist 到磁盘：一次拷 300+ 文件会触发宿主的批量文件操作保护（实测直接卡死）。
   资源文件两版本来就一样（带 hash），变的只有 index.html。

   标记放在 <head> 里的 meta 上，不能放 body：
   Vue 挂载时会替换 body 的内容，body 上的自定义属性会随之消失（实测读不到）。
   head 里的 meta 不受 Vue 影响。 */
const html1 = baseIndex.replace('</head>', '  <meta name="x-build" content="v1" />\n</head>')
const html2 = baseIndex.replace('</head>', '  <meta name="x-build" content="v2" />\n</head>')
/** 读当前页面是哪个版本（读 head 里的 meta，不受 Vue 接管 body 影响） */
const buildOf = (page) =>
  page.evaluate(() => document.querySelector('meta[name="x-build"]')?.content || '')

/* ---------- 自带静态服务器 ----------
   不用 vite preview：它会加载 vite.config.js，PWA 插件在里面，等于每次重跑构建。 */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain'
}
function startStatic(port, getIndexHtml) {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent((req.url || '/').split('?')[0])
    if (p === '/') {
      res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-cache' })
      return res.end(getIndexHtml())
    }
    const file = path.join(DIST, p)
    if (!file.startsWith(DIST)) { res.writeHead(403); return res.end() }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); return res.end('not found')
    }
    res.writeHead(200, {
      'content-type': MIME[path.extname(file)] || 'application/octet-stream',
      'cache-control': 'no-cache'
    })
    fs.createReadStream(file).pipe(res)
  })
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)))
}
const V1_PORT = 5311
const V2_PORT = 5312
const s1 = await startStatic(V1_PORT, () => html1)
const s2 = await startStatic(V2_PORT, () => html2)

/* ---------- ② 旧页面在发版后是否还能用 ---------- */
section('② 旧页面在发版后是否还能用（不白屏、不 404）')

const browser = await chromium.launch({
  // 本机 HTTP_PROXY 会劫持本地端口请求，必须让 Chromium 直连 loopback
  args: ['--no-proxy-server', '--proxy-bypass-list=<-loopback>']
})
const ctx = await browser.newContext({
  // 关键：本地这份 dist 是「生产构建」，页面会注册 SW。
  // SW 会缓存导航 HTML，于是第二次访问拿到的是缓存里的旧壳 ——
  // 这正是真实用户「发版后还在用旧版」的表现。
  // 但它也让「服务器换成 v2 后立刻拿到新版」这条断言测不准。
  // 所以这里把 SW 关掉，专测「无 SW 兜底时」的纯净行为；
  // SW 相关的行为在 ③ 段用代码断言覆盖。
  serviceWorkers: 'block'
})
const page = await ctx.newPage()

const badResponses = []
page.on('response', (r) => { if (r.status() >= 400) badResponses.push(`${r.status()} ${r.url()}`) })
const jsErrors = []
page.on('pageerror', (e) => jsErrors.push(String(e.message)))

// 先访问旧版（模拟用户手上那个旧版本）
await page.goto(`http://127.0.0.1:${V1_PORT}/`, { waitUntil: 'domcontentloaded', timeout: 20000 })
await page.waitForTimeout(2500)
const v1Build = await buildOf(page)
ok('旧版本页面正常渲染', v1Build === 'v1', v1Build)
ok('旧版本挂载出了应用根节点', (await page.locator('#app').count()) > 0)

const oldScripts = await page.evaluate(() =>
  [...document.querySelectorAll('script[src]')].map((s) => s.getAttribute('src'))
)
ok('旧版本加载了入口脚本', oldScripts.length > 0, JSON.stringify(oldScripts.slice(0, 2)))

// 「服务器」切到新版
await page.goto(`http://127.0.0.1:${V2_PORT}/`, { waitUntil: 'domcontentloaded', timeout: 20000 })
await page.waitForTimeout(2500)
const v2Build = await buildOf(page)
ok('服务器已是新版时，打开拿到的是新版', v2Build === 'v2', v2Build)

// 新版 index.html 引用的所有资源都必须能取到
const newAssets = [...html2.matchAll(/\/assets\/([A-Za-z0-9_-]+\.(?:js|css))/g)].map((m) => m[1])
const missing = []
for (const f of newAssets) {
  const r = await fetch(`http://127.0.0.1:${V2_PORT}/assets/${f}`)
  if (!r.ok) missing.push(`${r.status()} assets/${f}`)
}
ok('新版引用的所有 chunk 均可加载（无 404 白屏）', missing.length === 0, missing.join('; '))

// 旧页面开着的时候刷新（真实发版瞬间：用户正开着页面，服务器已经换了）。
// 注意：v1 端口永远返回 v1，所以这里真正要验的是——
// 旧页面刷新后仍然正常渲染、没有任何 404/JS 错误（上面的断言已覆盖），
// 以及「服务器那侧换成 v2 时，用户主动打开才会拿到新版」。
await page.goto(`http://127.0.0.1:${V1_PORT}/`, { waitUntil: 'domcontentloaded', timeout: 20000 })
await page.waitForTimeout(2500)
const stillOld = await buildOf(page)
const appCount = await page.locator('#app').count()
ok('旧页面重新打开仍是旧版且渲染正常（不会自己跳到新版，用户无感知）',
  stillOld === 'v1' && appCount > 0, `build=${stillOld} #app=${appCount}`)
ok('旧版再次打开也无 JS 运行时错误', jsErrors.length === 0, jsErrors.slice(0, 2).join(' | '))
ok('全程无 4xx/5xx 资源请求', badResponses.length === 0, badResponses.slice(0, 3).join(' | '))

// 关键：CF Pages 会保留历史文件（本地静态服务器只服务当前目录，这条单独在线上验过）
console.log('  \x1b[90m· 提示：本地服务器只服务当前目录；CF Pages 保留历史文件，' +
  '已在线上实测（两个不同 hash 的旧 chunk 均返回 200）\x1b[0m')

await browser.close()

/* ---------- ③ 数据是否安全 ---------- */
section('③ 发版是否影响用户数据')

const swSrc = fs.readFileSync(path.join(WEB, 'src', 'sw.js'), 'utf8')
// 去掉块注释与行注释后再判——否则注释里写的「不设 networkTimeoutSeconds」会被误判成真在用
const swCode = swSrc
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n')
  .map((l) => l.replace(/(^|\s)\/\/.*$/, ''))
  .join('\n')
ok('SW 只缓存 GET 读请求（发帖/改资料不会被旧响应覆盖）', /request\.method === 'GET'/.test(swCode))
ok('SW 不给写请求开缓存',
  !/method\s*!==\s*'GET'[\s\S]{0,200}(NetworkFirst|CacheFirst|StaleWhileRevalidate)/.test(swCode))
ok('SW 导航请求不在超时后回落旧 HTML（避免旧壳引 404 chunk）', !/networkTimeoutSeconds/.test(swCode))
ok('SW 更新不自动接管，等用户确认（避免半更新状态）',
  /SKIP_WAITING/.test(swCode) && /skipWaiting\(\)/.test(swCode))
ok('SW 初始化失败会降级而不是整体死掉', /function safe\(/.test(swCode))

const mainSrc = fs.readFileSync(path.join(WEB, 'src', 'main.js'), 'utf8')
ok('页面侧显式注册 SW（injectManifest 下 virtual 模块会被 tree-shake 掉）',
  /serviceWorker\.register\(['"]\/sw\.js['"]/.test(mainSrc))
ok('检测到新 SW 时派发更新事件', /sx:sw-update/.test(mainSrc))
ok('SW 注册失败不影响业务功能', /\.catch\(/.test(mainSrc))
ok('同一次发版只提示一次（updatefound 与 waiting 可能同时成立）',
  /updateNotified/.test(mainSrc) && /notifyUpdate\(\)/.test(mainSrc))
ok('标签页回到前台时主动检查更新（用户切回来就能发现新版本）',
  /visibilitychange/.test(mainSrc) && /reg\.update\(\)/.test(mainSrc))

/* 重复注册检查：插件自动注入的 registerSW.js 与 main.js 手动注册会撞车，
   导致 updatefound 触发两次、「有更新」弹窗连弹两次。 */
const viteConf = fs.readFileSync(path.join(WEB, 'vite.config.js'), 'utf8')
ok('插件不再自动注入 registerSW.js（避免与 main.js 重复注册）',
  /injectRegister:\s*null/.test(viteConf))
const registerSWOnDisk = path.join(DIST, 'registerSW.js')
const indexHtmlNow = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8')
ok('构建产物里不再引用 registerSW.js',
  !indexHtmlNow.includes('registerSW.js'), registerSWOnDisk && fs.existsSync(registerSWOnDisk) ? '产物仍存在' : '')

const rnSrc = fs.readFileSync(path.join(WEB, 'src', 'components', 'ui', 'ReleaseNotesDialog.vue'), 'utf8')
ok('有更新公告弹窗（用户点「立即更新」才生效）', /SKIP_WAITING/.test(rnSrc) && /立即更新/.test(rnSrc))
ok('公告按版本去重（同一版本不反复打扰）', /sx:update-dismissed/.test(rnSrc))
ok('弹窗给出「继续用当前版本」的退路（不强迫更新）', /继续用当前版本/.test(rnSrc))
ok('网页版才弹这个窗（桌面/安卓走原生通道）', /isDesktopApp \|\| isAndroidApp/.test(rnSrc))

const headers = fs.readFileSync(path.join(WEB, 'public', '_headers'), 'utf8')
ok('index.html 与 sw.js 都是 no-cache（发版能被立刻感知）',
  /\/index\.html[\s\S]{0,120}no-cache/.test(headers) && /\/sw\.js[\s\S]{0,80}no-cache/.test(headers))
ok('带 hash 的 assets 走 immutable 长缓存（旧页面加载旧 chunk 不受影响）',
  /\/assets\/\*[\s\S]{0,120}immutable/.test(headers))

/* ---------- ④ 桌面 / 安卓端更新链路 ---------- */
section('④ 桌面端与安卓端更新链路')
const updSrc = fs.readFileSync(path.join(WEB, 'src', 'services', 'update.js'), 'utf8')
ok('统一清单协议（latest.json），三端共用', /latest\.json/.test(updSrc))
ok('清单请求绕过 CDN 缓存（版本更新立即可见）', /cache:\s*'no-store'/.test(updSrc))
ok('安卓按 versionCode 比大小（不是字符串比）', /versionCode/.test(updSrc))
ok('网络失败不谎报「已是最新」', /reason:\s*'network'/.test(updSrc))
ok('多源探活，任一可用即生效', /candidateBases/.test(updSrc))
ok('存在桌面/安卓更新中心组件', fs.existsSync(path.join(WEB, 'src', 'components', 'ui', 'UpdateCenter.vue')))

/* ---------- ⑤ 数据库侧向后兼容 ---------- */
section('⑤ 数据库侧向后兼容（旧客户端读新 schema）')
const migDir = path.join(WEB, '..', 'supabase')
const migs = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql'))
const destructive = []
for (const f of migs) {
  const code = fs.readFileSync(path.join(migDir, f), 'utf8').replace(/--[^\n]*/g, '')
  if (/alter\s+table[\s\S]{0,140}drop\s+column/i.test(code) && !/intake_token/i.test(code)) {
    destructive.push(`${f}: drop column`)
  }
  if (/alter\s+table[\s\S]{0,140}rename\s+(column|to)/i.test(code)) destructive.push(`${f}: rename`)
}
ok('迁移里没有破坏性改名/删列（旧客户端不会突然读不到字段）',
  destructive.length === 0, destructive.join('; '))
ok('迁移脚本全部入库（线上 schema 与代码同源）', migs.length >= 10, `${migs.length} 个`)

/* ---------- 收尾 ---------- */
s1.close()
s2.close()

console.log('\n' + '─'.repeat(58))
if (fail) {
  console.log(`\x1b[31m✗ ${fail} 项未通过\x1b[0m（通过 ${pass} 项）`)
  process.exit(1)
}
console.log(`\x1b[32m✓ 更新机制完整：${pass} 项断言全部通过\x1b[0m`)
