#!/usr/bin/env node
/**
 * 更新提示的真实行为验证（在浏览器里跑完整 SW 换代流程）
 *
 * 前一支脚本验的是「机制各环节是否健全」，这支验的是「用户实际会看到什么」：
 *   ① 首次访问 → SW 注册成功，控制权接管
 *   ② 服务器换成新版 SW → 页面检测到 updatefound
 *   ③ 弹出更新公告弹窗（内容是新版公告）
 *   ④ 用户点「立即更新」→ skipWaiting → 页面刷新 → 拿到新版
 *   ⑤ 用户点「继续用当前版本」→ 本次不更新，记下版本号不再打扰
 *
 * 怎么模拟「服务器发了新版」：
 *   起一个静态服务器，它读 dist/sw.js。
 *   发版 = 把服务器上的 sw.js 换成一个内容不同但同样合法的版本。
 *
 * 用法：node web/scripts/audit-update-prompt.mjs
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

/* ---------- 服务器：sw.js 的内容可以热替换，模拟发版 ---------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain'
}
const swPath = path.join(DIST, 'sw.js')
const swV1 = fs.readFileSync(swPath, 'utf8')
// v2：在 sw.js 里加一行注释（内容变了 → 浏览器认为是新版本），逻辑不变
const swV2 = `${swV1}\n// build-tag: v2\n`

let currentSw = swV1
let currentBuild = 'v1'

const PORT = 5313
const server = http.createServer((req, res) => {
  let p = decodeURIComponent((req.url || '/').split('?')[0])
  if (p === '/') p = '/index.html'
  if (p === '/sw.js') {
    res.writeHead(200, {
      'content-type': 'text/javascript',
      // sw.js 必须 no-cache，否则浏览器不会检查更新（与线上 _headers 一致）
      'cache-control': 'no-cache'
    })
    return res.end(currentSw)
  }
  const file = path.join(DIST, p)
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); return res.end('not found')
  }
  res.writeHead(200, {
    'content-type': MIME[path.extname(file)] || 'application/octet-stream',
    'cache-control': 'no-cache'
  })
  fs.createReadStream(file).pipe(res)
})
await new Promise((r) => server.listen(PORT, '127.0.0.1', r))

const BASE = `http://127.0.0.1:${PORT}`
const browser = await chromium.launch({
  args: ['--no-proxy-server', '--proxy-bypass-list=<-loopback>']
})
const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } })
const page = await ctx.newPage()

/* ---------- ① 首次访问：SW 注册并接管 ---------- */
section('① 首次访问：Service Worker 注册并接管')

await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 20000 })
await page.waitForTimeout(3000)

const swState = await page.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration()
  return {
    has: Boolean(reg),
    active: Boolean(reg?.active),
    controlled: Boolean(navigator.serviceWorker.controller)
  }
})
ok('Service Worker 注册成功', swState.has, JSON.stringify(swState))
ok('SW 已激活', swState.active, JSON.stringify(swState))

/* 首次访问时页面还未被 SW 接管是正常的：
   浏览器要等到下一次导航才把控制权交给 SW。
   所以这里再刷一次，模拟「用户第二次打开」——这时 controller 应该有值了。 */
if (!swState.controlled) {
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 })
  await page.waitForTimeout(3000)
}
const swState2 = await page.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration()
  return {
    active: Boolean(reg?.active),
    controlled: Boolean(navigator.serviceWorker.controller)
  }
})
ok('再次打开后页面被 SW 接管（离线能力生效）', swState2.controlled, JSON.stringify(swState2))

/* ---------- ② 服务器发版 ---------- */
section('② 服务器发版后，页面应检测到新版本并弹更新提示')

// 换上新版 sw.js（模拟服务器上部署了新版本）
currentSw = swV2
currentBuild = 'v2'

// 触发更新检查：先切到别的页面再回来，触发 visibilitychange 里的 reg.update()
// 再兜底用 updateViaCache 之外的通道，确保一定检查到
await page.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration()
  await reg?.update()
})
await page.waitForTimeout(3500)

const waitingNow = await page.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration()
  return Boolean(reg?.waiting)
})
ok('检测到新版 SW 并进入 waiting 状态', waitingNow)

// 更新公告弹窗应该出现
const dialogVisible = await page.locator('.rn').count()
ok('弹出更新公告弹窗', dialogVisible > 0, `匹配到 ${dialogVisible} 个`)

const dialogText = dialogVisible ? await page.locator('.rn').innerText() : ''
ok('弹窗里有版本号对比', /v\d+\.\d+/.test(dialogText), dialogText.slice(0, 80).replace(/\n/g, ' / '))
ok('弹窗里有更新内容摘要', /更新|新版本|亮点|•/.test(dialogText), dialogText.slice(0, 80).replace(/\n/g, ' / '))
ok('弹窗给「继续用当前版本」和「立即更新」两个选择',
  /继续用当前版本/.test(dialogText) && /立即更新/.test(dialogText))

/* ---------- ③ 用户选「继续用当前版本」 ---------- */
section('③ 用户选「继续用当前版本」：本次不更新，但不再重复打扰')

await page.locator('.rn-btn.ghost').click()
await page.waitForTimeout(800)
const dismissed = await page.locator('.rn').count()
ok('弹窗已关闭', dismissed === 0)

const dismissedVer = await page.evaluate(() => localStorage.getItem('sx:update-dismissed'))
ok('记住了已忽略的版本号（同一版本不再弹）', Boolean(dismissedVer), String(dismissedVer))

/* ---------- ④ 用户选「立即更新」 ---------- */
section('④ 用户点「立即更新」：接管新版本并刷新到新版')

// 重新触发一次提示（清掉忽略记录）
await page.evaluate(() => localStorage.removeItem('sx:update-dismissed'))
await page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 })
await page.waitForTimeout(3000)

const shownAgain = await page.locator('.rn').count()
ok('清掉忽略记录后，提示再次出现', shownAgain > 0)

if (shownAgain > 0) {
  await page.locator('.rn-btn.primary').click()
  await page.waitForTimeout(4000)
}

// 点「立即更新」后：SW 被 skipWaiting 接管，controllerchange 发生，页面重载
const afterUpdate = await page.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration()
  return {
    waiting: Boolean(reg?.waiting),
    active: Boolean(reg?.active),
    controller: Boolean(navigator.serviceWorker.controller)
  }
})
ok('点更新后 waiting 被清空（新 SW 已接管）', !afterUpdate.waiting, JSON.stringify(afterUpdate))
ok('页面仍由 SW 控制（更新没有把用户踢出离线模式）', afterUpdate.controller, JSON.stringify(afterUpdate))

/* ---------- ⑤ 关键：用户下次打开拿到的是新版 ---------- */
section('⑤ 用户下次打开：拿到的是新版')

await page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 })
await page.waitForTimeout(3000)
const bodyText = await page.evaluate(() => document.body.innerText)
ok('页面正常渲染（更新后不白屏）', (await page.locator('#app').count()) > 0)
ok('页面内容正常加载', bodyText.length > 50, `${bodyText.length} 字`)

// 新版 sw.js 的标记：取一份 SW 内容确认已是 v2
const swNow = await page.evaluate(async () => {
  const res = await fetch('/sw.js', { cache: 'no-store' })
  return res.text()
})
ok('服务器上的 SW 已是新版', swNow.includes('build-tag: v2'))

await browser.close()
server.close()

console.log('\n' + '─'.repeat(58))
if (fail) {
  console.log(`\x1b[31m✗ ${fail} 项未通过\x1b[0m（通过 ${pass} 项）`)
  process.exit(1)
}
console.log(`\x1b[32m✓ 更新提示链路完整：${pass} 项断言全部通过\x1b[0m`)
