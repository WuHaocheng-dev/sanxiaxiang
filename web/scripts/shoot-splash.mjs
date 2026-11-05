#!/usr/bin/env node
/**
 * 开屏截图：serve web/dist，挡住入口 JS（让 app 不挂载、开屏不被收走），
 * 按时间轴抓几帧，用来对比改动前后的视觉。
 *
 * 用法：node scripts/shoot-splash.mjs <输出前缀> [宽度]
 *   node scripts/shoot-splash.mjs before 390
 */
import { chromium } from 'playwright'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const DIST = path.resolve('dist')
const prefix = process.argv[2] || 'shot'
const W = Number(process.argv[3] || 390)
const H = W < 600 ? Math.round(W * 2.05) : 900

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.json': 'application/json'
}

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (p === '/') p = '/index.html'
  const f = path.join(DIST, p)
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
    res.statusCode = 404
    return res.end('not found')
  }
  res.setHeader('content-type', MIME[path.extname(f)] || 'application/octet-stream')
  res.setHeader('cache-control', 'no-store')
  fs.createReadStream(f).pipe(res)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const port = server.address().port

const browser = await chromium.launch({ args: ['--no-proxy-server'] })
const ctx = await browser.newContext({
  viewport: { width: W, height: H },
  deviceScaleFactor: 2,
  isMobile: W < 600,
  hasTouch: W < 600
})
const page = await ctx.newPage()
// 只挡入口与 chunk 的 JS：开屏是纯 CSS + 内联 DOM，不需要脚本就能完整播完
await page.route('**/assets/*.js', (r) => r.abort())

await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' })

const marks = [350, 800, 1400, 2100]
let prev = 0
for (const t of marks) {
  await page.waitForTimeout(t - prev)
  prev = t
  await page.screenshot({ path: `${prefix}-${t}ms.png` })
  console.log(`✓ ${prefix}-${t}ms.png`)
}

await browser.close()
server.close()
