// 双端截图：375x812（移动）与 1280x800（桌面）
import { chromium } from '@playwright/test'

const BASE = 'http://127.0.0.1:5175'
const browser = await chromium.launch()

async function shot(name, viewport, path) {
  const ctx = await browser.newContext({ viewport })
  const page = await ctx.newPage()
  await page.goto(BASE + path, { waitUntil: 'networkidle' })
  await page.waitForTimeout(300)
  await page.screenshot({ path: `screenshots/${name}.png`, fullPage: true })
  await ctx.close()
  console.log('saved', name)
}

await shot('home-mobile', { width: 375, height: 812 }, '/')
await shot('home-desktop', { width: 1280, height: 800 }, '/')
await shot('articles-mobile', { width: 375, height: 812 }, '/articles')
await shot('articles-desktop', { width: 1280, height: 800 }, '/articles')
await shot('article-detail-mobile', { width: 375, height: 812 }, '/articles/1')

await browser.close()
