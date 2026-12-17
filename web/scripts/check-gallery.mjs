/**
 * 交互自检脚本（独立运行，不依赖 playwright test runner）：
 *   node scripts/check-gallery.mjs
 * 访问 /gallery：分类筛选 → 点开灯箱 → ESC 关闭；
 * 访问 /dashboard：确认 SVG 地图节点存在。关键步骤截图到 web/screenshots/。
 */
import { chromium } from '@playwright/test'

const BASE = process.env.BASE || 'http://127.0.0.1:5176'
// 相对 web/ 运行目录；playwright 按 process.cwd() 解析
const SHOT = (name) => `screenshots/${name}.png`

const browser = await chromium.launch()
const results = []
function check(name, ok, extra = '') {
  results.push({ name, ok, extra })
  console.log(`${ok ? 'PASS' : 'FAIL'} - ${name}${extra ? '  ' + extra : ''}`)
}

// ---------- Gallery ----------
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const res = await page.goto(BASE + '/gallery', { waitUntil: 'networkidle' })
check('GET /gallery 200', res.status() === 200, `status=${res.status()}`)

await page.waitForSelector('.cell', { timeout: 8000 })
const cells = await page.locator('.cell').count()
check('展厅卡片渲染', cells >= 1, `cells=${cells}`)

const chipText = await page.locator('.chip').nth(1).textContent().catch(() => null)
if (chipText) {
  await page.locator('.chip').nth(1).click()
  const on = await page.locator('.chip.on').textContent()
  check('分类筛选切换', on === chipText.trim(), `on=${on}`)
  await page.locator('.chip.on').click() // 复位
} else {
  check('分类筛选切换', false, 'no category chips')
}

await page.locator('.cell').nth(0).click()
await page.waitForSelector('.lb', { timeout: 3000 })
check('灯箱打开', true)
await page.screenshot({ path: SHOT('gallery-lightbox-check') })

await page.keyboard.press('ArrowRight')
const count = await page.locator('.lb-count').textContent().catch(() => '')
check('灯箱右切', cells <= 1 || count.trim().startsWith('2 /'), `count=${count.trim()}`)

await page.keyboard.press('Escape')
await page.waitForSelector('.lb', { state: 'detached', timeout: 3000 })
check('ESC 关闭灯箱', true)
await page.close()

// ---------- Dashboard ----------
const dp = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const dres = await dp.goto(BASE + '/dashboard', { waitUntil: 'networkidle' })
check('GET /dashboard 200', dres.status() === 200, `status=${dres.status()}`)

await dp.waitForSelector('.dot', { timeout: 8000 })
const dots = await dp.locator('.dot').count()
check('地图 SVG 数据点存在', dots >= 1, `dots=${dots}`)
await dp.waitForSelector('.season', { timeout: 5000 })
const seasons = await dp.locator('.season').count()
check('实践季指示条 4 格', seasons === 4, `seasons=${seasons}`)
await dp.screenshot({ path: SHOT('dashboard-check') })
await dp.close()

await browser.close()
const failed = results.filter((r) => !r.ok)
console.log(`\n==== ${results.length - failed.length}/${results.length} passed ====`)
process.exit(failed.length ? 1 : 0)
