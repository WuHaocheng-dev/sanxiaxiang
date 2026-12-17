/** 抓取开屏动画关键帧：每次新建页面只截一帧，避免截图耗时导致时间漂移。 */
import { chromium } from '@playwright/test'

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173'
const marks = [250, 700, 1200, 1700, 2200]

const browser = await chromium.launch()

for (const [i, t] of marks.entries()) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' })
  const start = await page.evaluate(() => performance.now())
  await page.waitForTimeout(Math.max(0, t - start))
  const at = await page.evaluate(() => Math.round(performance.now()))
  await page.screenshot({ path: `screenshots/splash-${String(i + 1).padStart(2, '0')}.png` })
  console.log('✓', `splash-${i + 1}`, `约 ${at}ms`)
  await page.close()
}

// 退场衔接
const app = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
await app.goto(BASE + '/', { waitUntil: 'domcontentloaded' })
await app.waitForTimeout(3400)
await app.screenshot({ path: 'screenshots/splash-06-app.png' })
console.log('✓ splash-06-app')

await browser.close()
