#!/usr/bin/env node
/**
 * v1.16.0 冒烟：四季首屏 / 引导重播 / 更新公告弹窗
 * 用法：node scripts/smoke-v116.mjs [devServerUrl]
 */
import { chromium } from 'playwright'

const BASE = process.argv[2] || 'http://127.0.0.1:5188'
let pass = 0
let fail = 0
function ok(name, cond, extra = '') {
  if (cond) { pass++; console.log(`  ✓ ${name}${extra ? ' — ' + extra : ''}`) }
  else { fail++; console.log(`  ✗ ${name}${extra ? ' — ' + extra : ''}`) }
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 420, height: 800 } })

// ---------- 1) 首页：四季首屏 + 低语 ----------
try {
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(() => localStorage.setItem('sx:welcome-v1', '1'))
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('.hero-bg', { timeout: 8000 })
  // 2026-12-10 起首屏图不再是 CSS 背景，改成 <picture> + srcset（要按 DPR 挑 800/1200/1600 档），
  // 所以这里改检查 source 的 srcset，而不是 style 里的 background-image。
  const sources = await page.$eval('.hero-bg', (el) =>
    Array.from(el.querySelectorAll('source'))
      .map((s) => s.getAttribute('srcset') || '')
      .join('|')
  )
  // 11 月 → autumn
  ok('首屏图按季节注入（11月=autumn）', sources.includes('hero-autumn'), sources.slice(0, 90))
  const whisper = await page.locator('.hero-whisper').textContent().catch(() => '')
  ok('四季低语显示', (whisper || '').includes('秋收'), whisper)
  const title = await page.locator('.hero-title').textContent().catch(() => '')
  ok('新主标题', (title || '').includes('后来人的地图'), (title || '').trim().slice(0, 30))
} catch (e) { fail++; console.log('  ✗ 首页检查异常:', e.message.slice(0, 120)) }

// ---------- 2) 引导重播 ----------
try {
  await page.evaluate(() => window.dispatchEvent(new Event('sx:show-welcome')))
  await page.waitForSelector('.welcome', { timeout: 4000 })
  ok('新手引导可重播（事件后浮出）', true)
  // 翻到最后一屏看提示
  await page.locator('.wl-go').click()
  await page.waitForTimeout(450)
  await page.locator('.wl-go').click()
  await page.waitForTimeout(450)
  const hint = await page.locator('.wl-replay-hint').textContent().catch(() => '')
  ok('末屏有「在哪回看」提示', (hint || '').includes('新手引导'), hint)
  await page.locator('.wl-skip').click()
  await page.waitForTimeout(400)
} catch (e) { fail++; console.log('  ✗ 引导重播异常:', e.message.slice(0, 120)) }

// ---------- 3) 更新公告弹窗 ----------
try {
  // dev 环境没有真实 SW 事件，手动派发同一信号验证弹窗链路
  await page.evaluate(() => window.dispatchEvent(new Event('sx:sw-update')))
  await page.waitForSelector('.rn', { timeout: 6000 })
  ok('更新公告弹窗出现', true)
  const rnText = await page.locator('.rn').textContent()
  ok('公告含更新说明', (rnText || '').includes('四季首屏') || (rnText || '').includes('功能改进'), '')
  const btns = await page.locator('.rn-foot button').allTextContents()
  ok('有「继续用当前版本」选项', btns.some((t) => t.includes('继续用当前版本')), btns.join(' | '))
  await page.locator('.rn-btn.ghost').click()
  await page.waitForTimeout(400)
  const gone = (await page.locator('.rn').count()) === 0
  ok('选择暂不后弹窗关闭', gone)
  const dismissed = await page.evaluate(() => localStorage.getItem('sx:update-dismissed'))
  ok('同版本不再重复打扰（已记忆）', Boolean(dismissed), dismissed)
} catch (e) { fail++; console.log('  ✗ 更新公告异常:', e.message.slice(0, 120)) }

await browser.close()
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail ? 1 : 0)
