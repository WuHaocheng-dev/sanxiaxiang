/** 首页「从这开始」横幅 + 快捷入口 2×2：确认桌面端对齐、移动端不溢出。 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const BASE = process.env.AUDIT_BASE || 'http://127.0.0.1:5199'
mkdirSync('shots', { recursive: true })
const browser = await chromium.launch()

for (const [name, vp, mobile] of [
  ['home-desktop', { width: 1280, height: 900 }, false],
  ['home-mobile', { width: 390, height: 844 }, true]
]) {
  const ctx = await browser.newContext({ viewport: vp, isMobile: mobile, deviceScaleFactor: 2 })
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push(String(e).split('\n')[0].slice(0, 120)))
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.entry-card', { timeout: 15000 })
  await page.waitForTimeout(1600)

  const info = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.entry-card')].map((c) => {
      const r = c.getBoundingClientRect()
      return { top: Math.round(r.top), w: Math.round(r.width) }
    })
    const s = document.querySelector('.start-strip').getBoundingClientRect()
    return {
      cards,
      rows: [...new Set(cards.map((c) => c.top))].length,
      stripH: Math.round(s.height),
      stripW: Math.round(s.width),
      scrollW: document.documentElement.scrollWidth,
      clientW: document.documentElement.clientWidth
    }
  })
  console.log(`[${name}] 卡片 ${JSON.stringify(info.cards)} 行数 ${info.rows} 横幅 ${info.stripW}×${info.stripH} 页面宽 ${info.scrollW}/${info.clientW} 报错 ${errs[0] || '无'}`)

  const clip = await page.evaluate(() => {
    const a = document.querySelector('.start-strip').getBoundingClientRect()
    const b = document.querySelector('.entry-rail').getBoundingClientRect()
    const top = a.top + window.scrollY - 10
    return { x: a.x - 4, y: top, width: a.width + 8, height: (b.bottom - a.top) + 30 }
  })
  await page.screenshot({ path: `shots/${name}-entries.png`, fullPage: true, clip })
  await ctx.close()
}
await browser.close()
