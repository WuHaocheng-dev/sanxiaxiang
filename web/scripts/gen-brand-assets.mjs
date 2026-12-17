/**
 * 品牌资产生成器：同一份 SVG 源 → PWA / iOS / Android 全部尺寸。
 * 用法：node scripts/gen-brand-assets.mjs
 * 依赖：@playwright/test（已在 devDependencies 中）
 */
import { chromium } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pub = path.join(root, 'public')
const res = path.join(root, 'android', 'app', 'src', 'main', 'res')
const out = (p) => path.join(root, p)

const ICON = fs.readFileSync(path.join(pub, 'brand', 'app-icon.svg'), 'utf8')
const SPLASH_LOGO = fs.readFileSync(path.join(pub, 'brand', 'splash-logo.svg'), 'utf8')

/** Android 自适应图标前景：108dp 画布，内容压进 21–87 安全区 */
const FOREGROUND = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">
  <defs>
    <radialGradient id="g" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#F2B45A" stop-opacity="0.5"/>
      <stop offset="1" stop-color="#F2B45A" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <circle cx="72" cy="34" r="14" fill="url(#g)"/>
  <circle cx="72" cy="34" r="4.4" fill="#E8A33D"/>
  <circle cx="72" cy="34" r="1.8" fill="#FFF6E6"/>
  <rect x="28" y="66" width="52" height="4.6" rx="2.3" fill="#FAF7F2" fill-opacity="0.55"/>
  <rect x="32" y="73" width="44" height="4.6" rx="2.3" fill="#FAF7F2" fill-opacity="0.78"/>
  <rect x="36" y="80" width="36" height="5" rx="2.5" fill="#FAF7F2"/>
  <path d="M54 74V52" stroke="#FAF7F2" stroke-width="3.2" stroke-linecap="round"/>
  <path d="M54 58c-7-1-10.5-5.6-10.5-10.8 6 0 10.2 3.7 10.5 10.8z" fill="#9ED3A8"/>
  <path d="M54 54.5c6.4-0.6 10-4.6 10-9.8-5.4 0-9.6 3.2-10 9.8z" fill="#6FB57F"/>
</svg>`

const browser = await chromium.launch()
const page = await browser.newPage({ deviceScaleFactor: 1 })

/** 用浏览器栅格化，保证 SVG 抗锯齿与角标裁切完全一致 */
async function shot(svg, w, h, radius = 0, transparent = false) {
  await page.setViewportSize({ width: w, height: h })
  await page.setContent(
    `<html><body style="margin:0;background:transparent">
       <div id="t" style="width:${w}px;height:${h}px;overflow:hidden;border-radius:${radius}px">${svg}</div>
     </body></html>`
  )
  await page.evaluate(() => {
    const s = document.querySelector('#t svg')
    s.setAttribute('width', '100%')
    s.setAttribute('height', '100%')
    s.style.display = 'block'
  })
  return page.locator('#t').screenshot({ omitBackground: transparent })
}

function write(file, buf) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, buf)
  console.log('✓', path.relative(root, file), `${buf.length} B`)
}

/* ---------- PWA / iOS ---------- */
write(path.join(pub, 'pwa-512x512.png'), await shot(ICON, 512, 512))
write(path.join(pub, 'pwa-192x192.png'), await shot(ICON, 192, 192))
write(path.join(pub, 'pwa-maskable-512.png'), await shot(ICON, 512, 512))
write(path.join(pub, 'pwa-maskable-192.png'), await shot(ICON, 192, 192))
write(path.join(pub, 'apple-touch-icon.png'), await shot(ICON, 180, 180))

/* ---------- Android 旧版图标（48–192） ---------- */
const legacy = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 }
for (const [density, size] of Object.entries(legacy)) {
  const dir = path.join(res, `mipmap-${density}`)
  write(path.join(dir, 'ic_launcher.png'), await shot(ICON, size, size, Math.round(size * 0.2)))
  write(path.join(dir, 'ic_launcher_round.png'), await shot(ICON, size, size, size / 2))
  // 自适应图标前景（透明底，108dp 基准）
  const fg = Math.round((size * 108) / 48)
  write(path.join(dir, 'ic_launcher_foreground.png'), await shot(FOREGROUND, fg, fg, 0, true))
}

/* ---------- Android 启动图（纸底 + 墨线 logo） ---------- */
const splashes = {
  'drawable-port-mdpi': [320, 480],
  'drawable-port-hdpi': [480, 800],
  'drawable-port-xhdpi': [720, 1280],
  'drawable-port-xxhdpi': [960, 1600],
  'drawable-port-xxxhdpi': [1280, 1920],
  'drawable-land-mdpi': [480, 320],
  'drawable-land-hdpi': [800, 480],
  'drawable-land-xhdpi': [1280, 720],
  'drawable-land-xxhdpi': [1600, 960],
  'drawable-land-xxxhdpi': [1920, 1280]
}

function splashInner(w, h) {
  const u = Math.min(w, h)
  return `<div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
         transform:translateY(${-u * 0.015}px)">
      <div style="width:${u * 0.34}px;height:${u * 0.34}px">${SPLASH_LOGO.replace('<svg ', `<svg width="${u * 0.34}" height="${u * 0.34}" `)}</div>
      <div style="margin-top:${u * 0.045}px;font-family:'Songti SC','Noto Serif SC',serif;font-size:${u * 0.088}px;
           letter-spacing:.18em;color:#2E2A24;text-indent:.18em">乡土青行</div>
      <div style="margin-top:${u * 0.022}px;font-size:${u * 0.034}px;letter-spacing:.22em;color:#7A7164;text-indent:.22em">
        让每一次下乡，都被看见</div>
      <div style="margin-top:${u * 0.05}px;width:${u * 0.16}px;height:1px;background:#D69E40;opacity:.5"></div>
    </div>`
}

const PAPER_BG =
  'radial-gradient(120% 100% at 50% 0%, #FAF6ED 0%, #F4EEE1 55%, #EAE1CE 100%)'

function splashHtml(w, h) {
  return `<html><body style="margin:0;width:${w}px;height:${h}px;overflow:hidden;background:${PAPER_BG}">
    <div style="position:relative;width:${w}px;height:${h}px">${splashInner(w, h)}</div>
  </body></html>`
}

for (const [dirName, [w, h]] of Object.entries(splashes)) {
  await page.setViewportSize({ width: w, height: h })
  await page.setContent(splashHtml(w, h))
  // 等字体与 SVG 内联渲染完成
  await page.waitForTimeout(60)
  const buf = await page.screenshot()
  write(path.join(res, dirName, 'splash.png'), buf)
}

/* ---------- 评审用预览图 ---------- */
const sizes = [256, 192, 144, 96, 72, 48]
const cards = sizes
  .map(
    (s) => `<figure style="margin:0;text-align:center">
      <div style="width:${s}px;height:${s}px;border-radius:${Math.round(s * 0.2)}px;overflow:hidden;
           box-shadow:0 10px 24px rgba(90,60,20,.18)">${ICON}</div>
      <figcaption style="margin-top:10px;font:12px/1.6 ui-monospace,monospace;color:#7A7164">${s}px</figcaption>
    </figure>`
  )
  .join('')

await page.setViewportSize({ width: 1180, height: 1020 })
await page.setContent(
  `<html><body style="margin:0;background:#F7F2E7;color:#2E2A24">
    <div style="padding:36px 44px">
      <h1 style="margin:0;font:600 22px/1.4 'Songti SC',serif;letter-spacing:.06em">乡土青行 · 图标系统</h1>
      <p style="margin:6px 0 26px;font-size:13px;color:#7A7164">印底 + 三级梯田 + 一株幼苗 + 一枚萤火；48px 下仍能读出三层田与苗。</p>
      <div style="display:flex;align-items:flex-end;gap:30px">${cards}</div>
      <div style="margin-top:34px;display:flex;gap:36px;align-items:flex-end">
        <figure style="margin:0;text-align:center">
          <div style="width:144px;height:144px;border-radius:50%;overflow:hidden;box-shadow:0 10px 24px rgba(90,60,20,.18)">${ICON}</div>
          <figcaption style="margin-top:10px;font:12px/1.6 ui-monospace,monospace;color:#7A7164">圆形遮罩</figcaption>
        </figure>
        <figure style="margin:0;text-align:center">
          <div style="width:144px;height:144px;background:#C8102E;display:grid;place-items:center;border-radius:14px">${FOREGROUND}</div>
          <figcaption style="margin-top:10px;font:12px/1.6 ui-monospace,monospace;color:#7A7164">自适应前景</figcaption>
        </figure>
        <div style="position:relative;width:320px;height:480px;overflow:hidden;border-radius:16px;background:${PAPER_BG};box-shadow:0 14px 30px rgba(90,60,20,.2)">${splashInner(320, 480)}</div>
        <div style="font-size:12px;line-height:1.9;color:#5E574B">
          <b style="color:#2E2A24">安装/启动图</b><br>
          纸底与首页同材质，开屏到首页不换色；<br>
          logo 占短边 34%，文字二级层级，金色细线收尾。<br><br>
          <b style="color:#2E2A24">自适应图标</b><br>
          前景压进 21–87 安全圈，任何裁切形状都不切苗。
        </div>
      </div>
    </div></body></html>`
)
await page.evaluate(() => {
  document.querySelectorAll('svg').forEach((s) => {
    if (!s.getAttribute('width')) {
      s.setAttribute('width', '100%')
      s.setAttribute('height', '100%')
    }
    s.style.display = 'block'
  })
})
await page.screenshot({ path: out('screenshots/brand-icon-preview.png') })
console.log('✓ screenshots/brand-icon-preview.png')

await browser.close()
