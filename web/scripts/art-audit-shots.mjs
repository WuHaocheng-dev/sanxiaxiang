import { chromium } from 'playwright'
const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173'
const OUT = process.env.OUT || '../artshots'
import fs from 'node:fs'
fs.mkdirSync(OUT, { recursive: true })
const pages = [
  ['home', '/'],
  ['practices', '/practices'],
  ['practice-detail', '/practices/1/'],
  ['forum', '/forum'],
  ['demands', '/demands'],
  ['teams', '/teams'],
  ['profile', '/profile'],
  ['gallery', '/gallery']
]
const viewports = [
  ['desk', { width: 1440, height: 900 }],
  ['mob', { width: 390, height: 844, isMobile: true, hasTouch: true }]
]
const browser = await chromium.launch({ channel: 'chrome' })
for (const [tag, vp] of viewports) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch, deviceScaleFactor: 1 })
  await ctx.addInitScript(() => {
    sessionStorage.setItem('sx:splash-seen', '1')
    localStorage.setItem('sx:welcome-v1', '1')
  })
  const page = await ctx.newPage()
  for (const [name, path] of pages) {
    try {
      await page.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 20000 })
      await page.waitForTimeout(1200)
      await page.screenshot({ path: `${OUT}/${tag}-${name}.png`, fullPage: false })
      console.log('shot', tag, name)
    } catch (e) { console.log('FAIL', tag, name, e.message) }
  }
  await ctx.close()
}
await browser.close()
