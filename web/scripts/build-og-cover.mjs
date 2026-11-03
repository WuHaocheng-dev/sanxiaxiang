#!/usr/bin/env node
/**
 * 重建社交分享卡 og-cover.png（1200×630）
 * ------------------------------------------------------------------
 * 为什么用 Playwright 截图而不是设计软件：卡片文案/配色要和站点同源，
 * 改一处文案重跑一次即可，不依赖任何人的电脑装了 PS。
 *
 * 2026-11-03 重制原因：旧卡把「萤火」队名和「重走长征路·赋能苹果乡」
 * 这个具体选题当成了平台招牌——全国平台的分享卡不该替发起队伍代言。
 *
 * 用法：node scripts/build-og-cover.mjs   （产物：public/og-cover.png）
 */
import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = resolve(ROOT, 'public/og-cover.png')
const W = 1200
const H = 630

const html = `<!DOCTYPE html>
<html><head><meta charset="utf8"><style>
  @font-face {
    font-family: 'SX Serif';
    src: url('${pathToFileURL(resolve(ROOT, 'public/fonts/sx-serif-display.woff2')).href}') format('woff2');
    font-weight: 400 900;
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${W}px; height: ${H}px; overflow: hidden; }
  .card {
    width: ${W}px; height: ${H}px; position: relative; overflow: hidden;
    background: #FAF7F2; color: #1F1D1A;
    font-family: 'Microsoft YaHei', 'PingFang SC', sans-serif;
  }
  /* 右侧实景：新首屏图裁一竖条，压绿蒙版，让卡片有「田野」的呼吸 */
  .photo {
    position: absolute; top: 0; right: 0; bottom: 0; width: 420px;
    background: url('${pathToFileURL(resolve(ROOT, 'public/content/gallery/hero-800w.jpg')).href}') center 55%/cover no-repeat;
  }
  .photo::after {
    content: ''; position: absolute; inset: 0;
    background: linear-gradient(90deg, #FAF7F2 0%, rgba(250,247,242,0.12) 30%, rgba(18,26,20,0.18) 100%);
  }
  /* 纸纹：极淡的斜向细线，和站点 hero 同一手法 */
  .card::before {
    content: ''; position: absolute; inset: 0; z-index: 2; pointer-events: none;
    background-image: repeating-linear-gradient(45deg, rgba(31,29,26,0.022) 0 1px, transparent 1px 10px);
  }
  .content { position: absolute; left: 72px; top: 0; bottom: 0; width: 660px; z-index: 3; display: flex; flex-direction: column; justify-content: center; }
  .eyebrow { display: flex; align-items: center; gap: 12px; font-size: 21px; letter-spacing: 0.22em; color: #6B665E; }
  .eyebrow::before { content: ''; width: 34px; height: 5px; background: #C8102E; }
  h1 { font-family: 'SX Serif', 'SimSun', serif; font-size: 108px; letter-spacing: 0.04em; line-height: 1.12; margin: 26px 0 10px; color: #173829; }
  h1 em { font-style: normal; color: #C8102E; }
  .tagline { font-family: 'SX Serif', 'SimSun', serif; font-size: 31px; letter-spacing: 0.1em; color: #43413C; margin-bottom: 34px; }
  .feats { display: flex; gap: 14px; margin-bottom: 40px; }
  .feats span {
    font-size: 20px; letter-spacing: 0.08em; color: #2E5A43;
    border: 1.5px solid rgba(46,90,67,0.4); border-radius: 999px; padding: 8px 20px;
    background: rgba(46,90,67,0.05);
  }
  .foot { font-size: 19px; color: #9A958B; letter-spacing: 0.06em; }
  .foot b { color: #6B665E; font-weight: 600; }
  .seal {
    position: absolute; right: 60px; bottom: 52px; z-index: 4;
    width: 118px; height: 118px; border-radius: 24px; background: #173829;
    display: flex; align-items: center; justify-content: center;
    box-shadow: 0 14px 34px rgba(23,56,41,0.35);
  }
  .seal i {
    font-family: 'SX Serif', 'SimSun', serif; font-style: normal;
    font-size: 84px; color: #FAF7F2; line-height: 1;
  }
</style></head>
<body>
  <div class="card">
    <div class="photo"></div>
    <div class="content">
      <p class="eyebrow">全国大学生三下乡实践交流平台</p>
      <h1>乡土<em>青行</em></h1>
      <p class="tagline">把走过的路，变成后来人的地图</p>
      <div class="feats"><span>实践档案</span><span>成果展厅</span><span>需求对接</span><span>指导同行</span></div>
      <p class="foot"><b>sanxiaxiang-team.pages.dev</b>　·　公益免费 · 先审后发</p>
    </div>
    <div class="seal"><i>乡</i></div>
  </div>
</body></html>`

const tmp = resolve(ROOT, 'node_modules/.og-card.html')
const { writeFileSync } = await import('node:fs')
writeFileSync(tmp, html)

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })
await page.goto(pathToFileURL(tmp).href)
await page.waitForTimeout(600) // 等字体与图片就位
await page.screenshot({ path: OUT, clip: { x: 0, y: 0, width: W, height: H } })
await browser.close()
console.log('og-cover.png 已重建 →', OUT)
