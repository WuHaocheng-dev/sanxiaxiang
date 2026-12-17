/**
 * v1.17.1 视觉冒烟：开屏水墨化 + 落印 / 自绘导航图标 / 页脚去绿 / 乡约更名。
 * 输出截图到 scripts/.shots/，人工 + 视觉模型复核。
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5188'
const OUT = 'scripts/.shots'
mkdirSync(OUT, { recursive: true })

const results = []
const ok = (label, cond) => {
  results.push(`${cond ? '✓' : '✗'} ${label}`)
  if (!cond) process.exitCode = 1
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 420, height: 800 } })

// ① 开屏（首次完整版）：清 session 后加载，1.2s 截「描山+起字」，2.05s 截「落印」
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.evaluate(() => sessionStorage.clear())
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForTimeout(1250)
await page.screenshot({ path: `${OUT}/splash-mid.png` })
await page.waitForTimeout(800)
await page.screenshot({ path: `${OUT}/splash-seal.png` })
const splashBg = await page.$eval('#boot-splash', (el) => getComputedStyle(el).backgroundImage).catch(() => '')
ok('开屏底色已换宣纸（含 #FAF6ED）', String(splashBg).includes('FAF6ED') || String(splashBg).includes('faf6ed'))
ok('红印元素存在', (await page.$('#boot-splash .sp-seal')) !== null)
await page.waitForTimeout(1600) // 等开屏退场

// ② 底部导航自绘图标：svg viewBox=24 且来自 fieldIcons（class 无所谓，查 svg 是否内联渲染）
await page.waitForTimeout(600)
const tabIcons = await page.$$eval('nav svg, .tabbar svg, [class*="tab"] svg', (els) => els.length).catch(() => 0)
ok(`底部导航渲染出内联 svg 图标（${tabIcons} 个）`, tabIcons >= 5)

// ③ 首页四入口新文案
const bodyText = await page.evaluate(() => document.body.innerText)
ok('入口出现「村里发榜，等一支队伍来揭」', bodyText.includes('村里发榜'))
ok('入口已无「乡约计划」字样', !bodyText.includes('乡约计划'))

// ④ 首页顶部截图（图标+文案同框）
await page.screenshot({ path: `${OUT}/home-top.png` })

// ⑤ 页脚去绿
const footerBg = await page.$eval('footer.footer', (el) => getComputedStyle(el).backgroundColor).catch(() => '')
function isGreen(rgb) {
  const m = String(rgb).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
  if (!m) return false
  const [, r, g, b] = m.map(Number)
  return g > r + 20 && g > b + 20
}
ok(`页脚背景非绿色（${footerBg}）`, Boolean(footerBg) && !isGreen(footerBg))
await page.$eval('footer.footer', (el) => el.scrollIntoView()).catch(() => {})
await page.waitForTimeout(500)
await page.screenshot({ path: `${OUT}/footer.png` })

// ⑥ 乡约页
await page.goto(`${BASE}/demands`, { waitUntil: 'domcontentloaded' }).catch(() => {})
await page.waitForTimeout(1500)
const demandText = await page.evaluate(() => document.body.innerText)
ok('乡约页标题为「乡约」', /乡约/.test(demandText) && !demandText.includes('乡约计划'))
await page.screenshot({ path: `${OUT}/demands.png` })

console.log(results.join('\n'))
await browser.close()
