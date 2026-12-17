/**
 * 线上验收：立项指南能进、能勾、能存；首页横幅可点。
 * 线上网络慢，用 'commit' + 重试，不用 networkidle。
 */
import { chromium } from 'playwright'

const BASE = 'https://sanxiaxiang-team.pages.dev'
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e).split('\n')[0].slice(0, 140)))

const log = (ok, msg) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)

// 1) 首页横幅
// 线上走 SW 时 navigation preload 会替换文档：用 domcontentloaded 而不是 commit，
// 否则可能读到被替换掉的那个空壳文档（#app 还没挂载）
async function open(url, sel) {
  for (let i = 0; i < 6; i++) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 })
      await page.waitForSelector(sel, { state: 'attached', timeout: 20000 })
      await page.waitForTimeout(800)
      return
    } catch (e) {
      if (i === 5) throw e
      console.log(`  （第 ${i + 1} 次未就绪，重试：${String(e.message).split('\n')[0].slice(0, 60)}）`)
    }
  }
}
await open(BASE + '/', '.start-strip')
log(true, '首页出现「先看立项指南」横幅')

// 2) 点横幅进指南页
// 点击后必须等真正换页，否则读到的是上一页的 DOM
await Promise.all([
  page.waitForURL('**/guide', { waitUntil: 'domcontentloaded', timeout: 30000 }),
  page.click('.start-strip')
])
await page.waitForSelector('.hero-title', { state: 'attached', timeout: 20000 })
await page.waitForTimeout(400)
const title = await page.textContent('.hero-title')
log(title.includes('立项指南'), `横幅跳转到指南页（标题：${title.trim()}）`)

// 3) 时间轴五段
const stages = await page.$$eval('.stage', (els) => els.length)
log(stages === 5, `时间轴 ${stages} 个阶段（应为 5）`)

// 4) 当前月份提示是动态的
const nowLabel = (await page.textContent('.now-label')).trim()
log(/现在 · \d+ 月/.test(nowLabel), `「现在」标签动态取月份：${nowLabel}`)

// 5) 勾选一项 → 计数变化 → 刷新后仍在
const before = (await page.textContent('.block-sub b')).trim()
await page.click('.check-row >> nth=0')
await page.waitForTimeout(300)
const after = (await page.textContent('.block-sub b')).trim()
log(before === '0/12' && after === '1/12', `勾选后计数 ${before} → ${after}`)

await open(BASE + '/guide', '.check-row')
const persisted = (await page.textContent('.block-sub b')).trim()
log(persisted === '1/12', `刷新后勾选仍在：${persisted}`)

// 6) 选题可展开
await page.click('.topic-head >> nth=1')
await page.waitForTimeout(250)
const topicOpen = await page.$eval('.topic.open', (el) => !!el.querySelector('li')).catch(() => false)
log(topicOpen, '选题可以展开看到具体题目')

// 7) 侧栏/抽屉里有「立项指南」入口
const drawerHasGuide = await page.evaluate(async () => {
  const btns = [...document.querySelectorAll('button, a')]
  return btns.some((b) => (b.textContent || '').trim() === '立项指南')
})
log(drawerHasGuide, '导航里能找到「立项指南」')

// 8) 其它入口无回归
for (const p of ['/forum', '/teams', '/guide']) {
  const res = await page.goto(BASE + p, { waitUntil: 'domcontentloaded' })
  log(res.status() === 200, `${p} 返回 ${res.status()}`)
}

console.log('\n页面异常：', errs.length ? errs.slice(0, 3).join(' | ') : '无')
await browser.close()
