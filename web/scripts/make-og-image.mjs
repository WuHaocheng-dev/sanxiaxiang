#!/usr/bin/env node
/**
 * 生成 1200×630 的社交分享大图（Open Graph / 微信 / 微博 / 推特都用这张）。
 *
 * 为什么不用图片生成模型：分享卡要的是**字准、版式稳**，AI 出图中文字形几乎一定是错的。
 * 这里用 HTML + 无头 Chromium 截图，字体走系统，改文案只改这个文件。
 *
 * 用法：node scripts/make-og-image.mjs
 * 产物：web/public/og-cover.png（1200×630）
 */
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<style>
  @page { margin: 0 }
  * { margin: 0; padding: 0; box-sizing: border-box }
  body {
    width: 1200px; height: 630px; overflow: hidden;
    font-family: "Source Han Sans SC", "Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif;
    background: #FAF8F4; color: #1F1D1A; position: relative;
  }
  /* 极淡等高线质感：只在左上角出现，别抢主体 */
  .topo {
    position: absolute; inset: -120px auto auto -160px; width: 760px; height: 760px; opacity: .10;
    background-image: repeating-radial-gradient(circle at 30% 30%, transparent 0 38px, #2E5A43 38px 39px);
    border-radius: 50%;
  }
  .grid {
    position: absolute; inset: 0;
    background-image: linear-gradient(90deg, rgba(31,29,26,.045) 1px, transparent 1px);
    background-size: 60px 100%;
  }
  .wrap { position: relative; display: flex; height: 100%; padding: 64px 72px 56px; }
  .left { width: 700px; display: flex; flex-direction: column; }
  .kicker { display: inline-flex; align-items: center; gap: 10px; font-size: 19px; letter-spacing: .18em; color: #2E5A43; font-weight: 700 }
  .kicker i { width: 34px; height: 3px; background: #C8102E; display: inline-block; border-radius: 2px }
  h1 { font-size: 86px; line-height: 1.1; letter-spacing: .02em; margin: 26px 0 0; font-weight: 800 }
  h1 em { font-style: normal; color: #C8102E }
  .sub { margin-top: 20px; font-size: 27px; color: #45403A; letter-spacing: .06em }
  .rule { width: 92px; height: 4px; background: #C8873A; border-radius: 2px; margin: 30px 0 0 }
  .desc { margin-top: 24px; font-size: 20px; line-height: 1.75; color: #6B665E; max-width: 620px }
  .stats { margin-top: auto; display: flex; gap: 14px }
  .stat { background: #fff; border: 1px solid #EAE5DC; border-radius: 16px; padding: 14px 20px 12px; box-shadow: 0 1px 3px rgba(31,29,26,.05) }
  .stat b { display: block; font-size: 30px; color: #2E5A43; letter-spacing: .01em }
  .stat span { font-size: 14px; color: #928C82; letter-spacing: .1em }
  .right { flex: 1; position: relative; display: flex; align-items: center; justify-content: center }
  .seal {
    width: 300px; height: 300px; border-radius: 26px; background: #2E5A43;
    display: flex; align-items: center; justify-content: center; position: relative;
    box-shadow: 0 30px 60px -28px rgba(46,90,67,.55);
  }
  .seal::after {
    content: ""; position: absolute; inset: 12px; border: 1.5px solid rgba(250,248,244,.42); border-radius: 18px;
  }
  .seal span { font-family: "Source Han Serif SC", "Noto Serif SC", "STSong", serif; font-size: 170px; color: #FAF8F4; font-weight: 700; line-height: 1 }
  .seal-note { position: absolute; bottom: -54px; font-size: 16px; letter-spacing: .32em; color: #928C82 }
  .domain { position: absolute; right: 72px; bottom: 34px; font-size: 17px; letter-spacing: .08em; color: #928C82 }
</style></head><body>
  <div class="topo"></div><div class="grid"></div>
  <div class="wrap">
    <div class="left">
      <div class="kicker"><i></i>全国大学生三下乡实践交流平台</div>
      <h1>萤火·乡土<em>青行</em></h1>
      <div class="sub">重走长征路 · 赋能苹果乡</div>
      <div class="rule"></div>
      <p class="desc">实践档案 · 成果展厅 · 需求对接 · 指导同行<br>把一支队伍的经验，变成一群队伍可复用的方法</p>
      <div class="stats">
        <div class="stat"><b>3 省</b><span>已点亮</span></div>
        <div class="stat"><b>583 h</b><span>累计服务</span></div>
        <div class="stat"><b>28 人</b><span>在册队员</span></div>
        <div class="stat"><b>公益</b><span>零成本试点</span></div>
      </div>
    </div>
    <div class="right">
      <div class="seal"><span>乡</span></div>
      <div class="seal-note">SANXIAXIANG</div>
    </div>
  </div>
  <div class="domain">sanxiaxiang-team.pages.dev</div>
</body></html>`

async function main() {
  const { chromium } = await import(
    pathToFileURL(path.join(WEB, 'node_modules', 'playwright', 'index.mjs')).href
  )
  const out = path.join(WEB, 'public', 'og-cover.png')
  const tmpHtml = path.join(WEB, '.og-tmp.html')
  fs.writeFileSync(tmpHtml, HTML, 'utf8')

  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })
  await page.goto(pathToFileURL(tmpHtml).href, { waitUntil: 'load' })
  await page.waitForTimeout(300)
  await page.screenshot({ path: out, type: 'png' })
  await browser.close()
  fs.unlinkSync(tmpHtml)

  const kb = (fs.statSync(out).size / 1024).toFixed(0)
  console.log(`✓ ${path.relative(WEB, out)}  1200×630  ${kb} KB`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
