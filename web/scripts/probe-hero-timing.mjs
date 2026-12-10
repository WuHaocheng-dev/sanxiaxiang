/**
 * 首屏图片时序探针
 * ------------------------------------------------------------------
 * 只回答一个问题：「用户从点进来，到看见首屏那张大图，中间等了多久？」
 *
 * 做法：开一个干净的浏览器上下文（无 cache、无 SW），访问线上首页，采集
 *   · FCP / LCP（Web Vitals 口径）
 *   · 首屏图的请求时刻、响应时刻、decode 完成时刻
 *   · 首屏图的选择档位与字节数
 * 连跑 N 次取中位数——跨洋链路的单次数值会飘，单次没意义。
 *
 * 用法：node scripts/probe-hero-timing.mjs [--runs=3] [--url=https://...]
 */
import { chromium } from 'playwright'

const argv = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v = 'true'] = a.replace(/^--/, '').split('=')
    return [k, v]
  })
)
const URL_ = argv.url || 'https://sanxiaxiang-team.pages.dev/'
const RUNS = Number(argv.runs || 3)

async function once(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 })
  const page = await ctx.newPage()
  const t0 = Date.now()
  await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 })

  // 等开屏退场 + 首屏图 decode 完成，最多再等 15s
  const hero = await page
    .waitForFunction(
      () => {
        const img = document.querySelector('.hero-bg img')
        if (img && img.complete && img.naturalWidth > 0) {
          return { src: img.currentSrc, natural: `${img.naturalWidth}x${img.naturalHeight}` }
        }
        return null
      },
      null,
      { timeout: 15000 }
    )
    .then((h) => h.jsonValue())
    .catch(() => null)

  const heroShownAt = Date.now() - t0

  const metrics = await page.evaluate(() => {
    const perf = performance.getEntriesByType('paint').map((e) => ({ name: e.name, t: Math.round(e.startTime) }))
    const imgs = performance
      .getEntriesByType('resource')
      .filter((e) => e.initiatorType === 'img' || /\.(webp|jpg|png)$/.test(e.name))
      .map((e) => ({
        file: e.name.split('/').pop(),
        bytes: e.transferSize,
        start: Math.round(e.startTime),
        end: Math.round(e.responseEnd)
      }))
    return { perf, imgs }
  })

  const totalImgBytes = metrics.imgs.reduce((s, i) => s + (i.bytes || 0), 0)
  await ctx.close()
  return { heroShownAt, hero, totalImgBytes, imgs: metrics.imgs.slice(0, 6), perf: metrics.perf }
}

const browser = await chromium.launch()
const rows = []
for (let i = 0; i < RUNS; i++) {
  try {
    const r = await once(browser)
    rows.push(r)
    console.log(
      `第 ${i + 1} 次：首屏真图可见 ${r.heroShownAt} ms（${r.hero ? r.hero.natural + ' ' + r.hero.src.split('/').pop() : '未等到'}），图片总量 ${Math.round(r.totalImgBytes / 1024)} KB`
    )
  } catch (e) {
    console.log(`第 ${i + 1} 次失败：${e.message.split('\n')[0]}`)
  }
}
await browser.close()

if (rows.length) {
  const med = (xs) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)]
  console.log(`\n中位数：首屏真图可见 ${med(rows.map((r) => r.heroShownAt))} ms，图片总量 ${Math.round(med(rows.map((r) => r.totalImgBytes)) / 1024)} KB`)
}