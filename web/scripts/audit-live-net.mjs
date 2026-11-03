/**
 * 线上验证 v1.11.0 的网络改动：
 *   ① 页面是否真的走了「直连优先」
 *   ② 首屏数据要多久
 *   ③ 图片有没有因为 CSP 改动裂开
 *   ④ 核心路由是否还正常
 */
import { chromium } from 'playwright'

const BASE = 'https://sanxiaxiang-team.pages.dev'
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })
const page = await ctx.newPage()

const logs = []
const fails = []
page.on('console', (m) => {
  const t = m.text()
  if (/\[net\]/.test(t)) logs.push(t)
  if (m.type() === 'error' && /supabase|sb\/|CSP|Content Security/i.test(t)) fails.push(t.slice(0, 160))
})
page.on('requestfailed', (r) => {
  if (/supabase|pages\.dev/.test(r.url())) fails.push(`FAILED ${r.url().slice(0, 90)} ${r.failure()?.errorText}`)
})

const log = (ok, msg) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)

console.log('\n【1】首屏与通道选择')
const t0 = Date.now()
let docMs = 0
for (let i = 0; i < 3; i++) {
  try {
    const res = await page.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 90000 })
    docMs = Date.now() - t0
    log(res.status() === 200, `首页返回 ${res.status()}，文档就绪 ${docMs}ms`)
    break
  } catch (e) {
    if (i === 2) throw e
    console.log(`  （重试 ${i + 1}：${String(e.message).split('\n')[0].slice(0, 60)}）`)
  }
}
await page.waitForSelector('.start-strip', { timeout: 30000 }).catch(() => {})
await page.waitForTimeout(4000)

const netLine = logs.find((l) => /Supabase/.test(l)) || ''
log(Boolean(netLine), `通道决策：${netLine || '（没有输出，可能没走到探测）'}`)

console.log('\n【2】首屏数据耗时（帖子列表，实测一次 API 往返）')
const apiMs = await page.evaluate(async () => {
  // 直接用页面里已加载的 supabase 客户端不方便，这里测裸请求：与运行时同一条链路
  const t = performance.now()
  await fetch('/api/geo?level=provinces').catch(() => {})
  return Math.round(performance.now() - t)
})
console.log(`      · 同源接口往返 ${apiMs}ms（参考值）`)

console.log('\n【3】图片是否裂开')
const imgStats = await page.evaluate(() => {
  const imgs = [...document.images]
  return {
    total: imgs.length,
    broken: imgs.filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.src.slice(0, 90)),
    hosts: [...new Set(imgs.map((i) => { try { return new URL(i.src).host } catch { return '?' } }))]
  }
})
log(imgStats.broken.length === 0, `图片 ${imgStats.total} 张，裂开 ${imgStats.broken.length} 张（域名：${imgStats.hosts.join(', ') || '无'}）`)
if (imgStats.broken.length) console.log('      · ' + imgStats.broken.slice(0, 3).join('\n      · '))

console.log('\n【4】核心路由')
for (const p of ['/', '/forum', '/teams', '/demands', '/guide', '/gallery', '/mentors/apply', '/messages']) {
  const r = await page.goto(BASE + p, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => null)
  log(Boolean(r && r.status() === 200), `${p} → ${r ? r.status() : 'timeout'}`)
}

console.log('\n【5】异常')
console.log('  ', fails.length ? fails.slice(0, 6).join('\n   ') : '无')
await browser.close()
