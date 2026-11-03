/**
 * 立项指南页自查：移动端 + 桌面端整页截图，并收集遮挡/溢出/报错。
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const BASE = process.env.AUDIT_BASE || 'http://127.0.0.1:5199'
const OUT = 'shots'
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch()

async function shoot(name, viewport, isMobile) {
  const ctx = await browser.newContext({ viewport, isMobile, deviceScaleFactor: 2 })
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push('JS: ' + String(e).split('\n')[0].slice(0, 140)))
  page.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE: ' + m.text().slice(0, 140)) })

  await page.goto(BASE + '/guide', { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.hero-title', { timeout: 15000 })
  await page.waitForTimeout(900)

  // 展开第一个阶段与第一个选题，检查展开态排版
  await page.click('.stage-head').catch(() => {})
  await page.waitForTimeout(250)
  const firstTopic = await page.$('.topic-head')
  if (firstTopic) await firstTopic.click()
  await page.waitForTimeout(250)

  // 布局体检：横向溢出、超出视口的元素
  const diag = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth
    const over = []
    document.querySelectorAll('body *').forEach((el) => {
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.right > vw + 1.5) {
        over.push(el.className ? el.tagName + '.' + String(el.className).split(' ')[0] : el.tagName)
      }
    })
    return {
      scrollW: document.documentElement.scrollWidth,
      clientW: vw,
      overflow: [...new Set(over)].slice(0, 8),
      height: document.body.scrollHeight,
      stageOpen: !!document.querySelector('.stage.open .stage-list'),
      topicOpen: !!document.querySelector('.topic.open ul'),
      checkTotal: document.querySelectorAll('.check-row').length,
      nowText: document.querySelector('.now-label')?.textContent?.trim()
    }
  })

  await page.screenshot({ path: `${OUT}/guide-${name}.png`, fullPage: true })
  await ctx.close()
  return { name, errs, diag }
}

const results = []
results.push(await shoot('mobile', { width: 390, height: 844 }, true))
results.push(await shoot('desktop', { width: 1280, height: 900 }, false))

for (const r of results) {
  console.log(`\n[${r.name}] 高度 ${r.diag.height}px  滚动宽/视口 ${r.diag.scrollW}/${r.diag.clientW}`)
  console.log('  现在标签:', r.diag.nowText)
  console.log('  阶段展开:', r.diag.stageOpen, ' 选题展开:', r.diag.topicOpen, ' 清单项:', r.diag.checkTotal)
  console.log('  溢出元素:', r.diag.overflow.length ? r.diag.overflow.join(', ') : '无')
  console.log('  报错:', r.errs.length ? r.errs.slice(0, 4).join(' | ') : '无')
}

await browser.close()
