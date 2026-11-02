/**
 * 生成品牌图标族：Windows 安装包/程序图标、安装向导侧栏、PWA 图标。
 *
 * 为什么要有这个脚本，而不是手工丢一张 PNG 进去：
 *  1. Windows 图标是「一套尺寸」不是「一张图」。16px 的任务栏/文件列表里，
 *     徽标里 1 像素宽的田埂、金色内描边、两粒次级萤火全部糊成噪点，
 *     所以 16–32px 必须改用简化图形（少元素、粗笔画），这叫图标分级，
 *     不是"同一张图缩小"。
 *  2. NSIS 安装向导的侧栏/页头是 BMP（不接受 PNG），尺寸固定 164×314 / 150×57，
 *     必须是 24 位 BMP 且行宽 4 字节对齐，手工导出极容易踩坑。
 *  3. 图标是二进制产物，进版本库会每次 diff 出巨大二进制；用脚本生成，
 *     改设计只要改这里的一处 SVG。
 *
 * 用法：cd web && node scripts/make-app-icons.mjs
 * 输出：../desktop/build/{icon.ico,icon.png,installerIcon.ico,installerHeaderIcon.ico,
 *                        installerHeader.bmp,installerSidebar.bmp,uninstallerSidebar.bmp}
 *       public/{pwa-192x192,pwa-512x512,pwa-maskable-*,apple-touch-icon}.png
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const WEB = path.resolve(__dirname, '..')
const DESKTOP_BUILD = path.resolve(WEB, '../desktop/build')
const PUBLIC = path.join(WEB, 'public')

const RED_A = '#D4193A'
const RED_B = '#C8102E'
const RED_C = '#9E0B23'
const CREAM = '#FAF7F2'
const GOLD = '#E8A33D'

/* ------------------------------------------------------------------ *
 * 图形：三级梯度（full / mid / tiny）
 *   full ≥64px：远山 + 三道田埂 + 新芽 + 金色内描边 + 萤火光晕与次级微光
 *   mid 32–48px：去远山与描边，田埂加粗，保留光晕
 *   tiny 16–24px：只留两道粗田埂 + 一个萤火点（再多就是噪点）
 * ------------------------------------------------------------------ */

const defs = (uid) => `
  <linearGradient id="${uid}-bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${RED_A}"/>
    <stop offset="0.55" stop-color="${RED_B}"/>
    <stop offset="1" stop-color="${RED_C}"/>
  </linearGradient>
  <linearGradient id="${uid}-land" x1="0" y1="1" x2="0" y2="0">
    <stop offset="0" stop-color="${CREAM}" stop-opacity="0.55"/>
    <stop offset="1" stop-color="${CREAM}"/>
  </linearGradient>
  <radialGradient id="${uid}-halo" cx="0.5" cy="0.5" r="0.5">
    <stop offset="0" stop-color="${GOLD}" stop-opacity="0.9"/>
    <stop offset="0.55" stop-color="${GOLD}" stop-opacity="0.35"/>
    <stop offset="1" stop-color="${GOLD}" stop-opacity="0"/>
  </radialGradient>`

/** 方印底：满画布留 2 单位白边，避免任务栏里贴边裁切 */
const plate = (uid, r = 15) =>
  `<rect x="2" y="2" width="60" height="60" rx="${r}" fill="url(#${uid}-bg)"/>`

const svgFull = () => {
  const uid = 'f'
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <defs>${defs(uid)}</defs>
  ${plate(uid, 15)}
  <rect x="4.6" y="4.6" width="54.8" height="54.8" rx="12.8" fill="none"
        stroke="${GOLD}" stroke-opacity="0.30" stroke-width="0.9"/>
  <path d="M11.5 43.5 h41 v5 h-41 z" fill="url(#${uid}-land)" opacity="0.95"/>
  <path d="M16 36.5 h32 v5 h-32 z" fill="url(#${uid}-land)" opacity="0.76"/>
  <path d="M20.5 29.5 h23 v5 h-23 z" fill="url(#${uid}-land)" opacity="0.58"/>
  <path d="M32 29 v-5.4" stroke="${CREAM}" stroke-width="1.7" stroke-linecap="round" opacity="0.92"/>
  <path d="M32 23.8 c-3.1 0 -4.4 -1.9 -4.4 -3.8 3 0 4.4 1.7 4.4 3.8 z" fill="${CREAM}" opacity="0.92"/>
  <path d="M32 25.4 c3.1 0 4.6 -2.1 4.6 -4.2 -3.2 0 -4.6 1.9 -4.6 4.2 z" fill="${CREAM}" opacity="0.72"/>
  <circle cx="45" cy="18" r="9.5" fill="url(#${uid}-halo)"/>
  <circle cx="45" cy="18" r="3.4" fill="${GOLD}"/>
  <circle cx="45" cy="18" r="1.4" fill="#FFF6E6"/>
  <circle cx="19" cy="20.5" r="1.7" fill="${GOLD}" opacity="0.85"/>
  <circle cx="25.5" cy="12.5" r="1.1" fill="${GOLD}" opacity="0.6"/>
</svg>`
}

const svgMid = () => {
  const uid = 'm'
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <defs>${defs(uid)}</defs>
  ${plate(uid, 15)}
  <path d="M10.5 42.5 h43 v6.5 h-43 z" fill="url(#${uid}-land)" opacity="0.95"/>
  <path d="M15.5 34.5 h33 v6.5 h-33 z" fill="url(#${uid}-land)" opacity="0.78"/>
  <path d="M20.5 26.5 h23 v6.5 h-23 z" fill="url(#${uid}-land)" opacity="0.6"/>
  <circle cx="45" cy="17" r="12.5" fill="url(#${uid}-halo)"/>
  <circle cx="45" cy="17" r="4.6" fill="${GOLD}"/>
  <circle cx="45" cy="17" r="1.9" fill="#FFF6E6"/>
</svg>`
}

const svgTiny = () => {
  const uid = 't'
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <defs>${defs(uid)}</defs>
  ${plate(uid, 16)}
  <rect x="10" y="42" width="44" height="10" fill="${CREAM}" opacity="0.95"/>
  <rect x="17" y="27" width="30" height="10" fill="${CREAM}" opacity="0.72"/>
  <circle cx="45" cy="15.5" r="6" fill="${GOLD}"/>
</svg>`
}

const variantFor = (size) => (size >= 64 ? svgFull() : size >= 32 ? svgMid() : svgTiny())

/** 渲染成 RGBA raw（4× 超采样后缩回目标尺寸，边缘更干净） */
async function renderRGBA(svg, size) {
  const big = Buffer.from(svg)
  const out = await sharp(big, { density: 384 })
    .resize(size * 4, size * 4, { fit: 'fill' })
    .resize(size, size, { fit: 'fill', kernel: 'lanczos3' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return out.data
}

/* ------------------------------------------------------------------ *
 * ICO 容器：32 位 BMP 条目（BGRA + AND 掩码）
 * 为什么不用 PNG 条目：PNG-in-ICO 只有 Vista 以后认，NSIS 会把 ico 原样
 * 塞进 exe 的 ICON 资源，某些工具链/老外壳解析 PNG 条目会得到空白图标。
 * ------------------------------------------------------------------ */
function bmpEntry(rgba, size) {
  const header = Buffer.alloc(40)
  header.writeUInt32LE(40, 0)
  header.writeInt32LE(size, 4)
  header.writeInt32LE(size * 2, 8) // XOR + AND 两层
  header.writeUInt16LE(1, 12)
  header.writeUInt16LE(32, 14)
  header.writeUInt32LE(0, 16)
  header.writeUInt32LE(size * size * 4, 20)

  const xor = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    const srcRow = (size - 1 - y) * size * 4 // BMP 自下而上
    for (let x = 0; x < size; x++) {
      const s = srcRow + x * 4
      const d = (y * size + x) * 4
      xor[d] = rgba[s + 2] // B
      xor[d + 1] = rgba[s + 1] // G
      xor[d + 2] = rgba[s] // R
      xor[d + 3] = rgba[s + 3] // A
    }
  }

  const maskRow = Math.ceil(size / 32) * 4
  const mask = Buffer.alloc(maskRow * size)
  for (let y = 0; y < size; y++) {
    const srcRow = (size - 1 - y) * size * 4
    for (let x = 0; x < size; x++) {
      if (rgba[srcRow + x * 4 + 3] < 8) {
        mask[y * maskRow + (x >> 3)] |= 0x80 >> (x & 7)
      }
    }
  }
  return Buffer.concat([header, xor, mask])
}

async function buildICO(sizes) {
  const entries = []
  for (const size of sizes) {
    const rgba = await renderRGBA(variantFor(size), size)
    entries.push({ size, data: bmpEntry(rgba, size) })
  }
  const dir = Buffer.alloc(6)
  dir.writeUInt16LE(0, 0)
  dir.writeUInt16LE(1, 2) // type = icon
  dir.writeUInt16LE(entries.length, 4)

  let offset = 6 + entries.length * 16
  const dirEntries = []
  for (const e of entries) {
    const b = Buffer.alloc(16)
    b.writeUInt8(e.size >= 256 ? 0 : e.size, 0)
    b.writeUInt8(e.size >= 256 ? 0 : e.size, 1)
    b.writeUInt8(0, 2)
    b.writeUInt8(0, 3)
    b.writeUInt16LE(1, 4)
    b.writeUInt16LE(32, 6)
    b.writeUInt32LE(e.data.length, 8)
    b.writeUInt32LE(offset, 12)
    offset += e.data.length
    dirEntries.push(b)
  }
  return Buffer.concat([dir, ...dirEntries, ...entries.map((e) => e.data)])
}

/* ------------------------------------------------------------------ *
 * 24 位 BMP（NSIS 侧栏/页头要的就是这个）
 * ------------------------------------------------------------------ */
function bmp24(rgba, w, h) {
  const header = Buffer.alloc(54)
  const rowSize = Math.ceil((w * 3) / 4) * 4
  const pixelBytes = rowSize * h
  header.write('BM', 0, 'ascii')
  header.writeUInt32LE(54 + pixelBytes, 2)
  header.writeUInt32LE(54, 10)
  header.writeUInt32LE(40, 14)
  header.writeInt32LE(w, 18)
  header.writeInt32LE(h, 22)
  header.writeUInt16LE(1, 26)
  header.writeUInt16LE(24, 28)
  header.writeUInt32LE(pixelBytes, 34)

  const body = Buffer.alloc(pixelBytes)
  for (let y = 0; y < h; y++) {
    const srcRow = (h - 1 - y) * w * 4
    const dstRow = y * rowSize
    for (let x = 0; x < w; x++) {
      const s = srcRow + x * 4
      const d = dstRow + x * 3
      // 透明底合成到白（NSIS 不支持 BMP 透明，留白比留黑好）
      const a = rgba[s + 3] / 255
      body[d] = Math.round(rgba[s + 2] * a + 255 * (1 - a))
      body[d + 1] = Math.round(rgba[s + 1] * a + 255 * (1 - a))
      body[d + 2] = Math.round(rgba[s] * a + 255 * (1 - a))
    }
  }
  return Buffer.concat([header, body])
}

/* ------------------------------------------------------------------ *
 * 安装向导侧栏/页头：用浏览器画，因为要排中文
 * ------------------------------------------------------------------ */
async function renderHTML(html, w, h, scale = 4) {
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale })
  await page.setContent(html, { waitUntil: 'load' })
  await page.waitForTimeout(120)
  const buf = await page.screenshot({ type: 'png' })
  await browser.close()
  return sharp(buf).resize(w, h, { kernel: 'lanczos3' }).ensureAlpha().raw().toBuffer()
}

const logoInner = (sizePx) => `
  <svg viewBox="0 0 64 64" width="${sizePx}" height="${sizePx}">
    <defs>${defs('p')}</defs>
    ${plate('p', 15)}
    <rect x="4.6" y="4.6" width="54.8" height="54.8" rx="12.8" fill="none"
          stroke="${GOLD}" stroke-opacity="0.22" stroke-width="0.9"/>
      <path d="M11.5 43.5 h41 v5 h-41 z" fill="url(#p-land)" opacity="0.95"/>
    <path d="M16 36.5 h32 v5 h-32 z" fill="url(#p-land)" opacity="0.76"/>
    <path d="M20.5 29.5 h23 v5 h-23 z" fill="url(#p-land)" opacity="0.58"/>
    <path d="M32 29 v-5.4" stroke="${CREAM}" stroke-width="1.7" stroke-linecap="round" opacity="0.92"/>
    <path d="M32 23.8 c-3.1 0 -4.4 -1.9 -4.4 -3.8 3 0 4.4 1.7 4.4 3.8 z" fill="${CREAM}" opacity="0.92"/>
    <path d="M32 25.4 c3.1 0 4.6 -2.1 4.6 -4.2 -3.2 0 -4.6 1.9 -4.6 4.2 z" fill="${CREAM}" opacity="0.72"/>
    <circle cx="45" cy="17.5" r="11.5" fill="url(#p-halo)"/>
    <circle cx="45" cy="18" r="3.4" fill="${GOLD}"/>
    <circle cx="45" cy="18" r="1.4" fill="#FFF6E6"/>
  </svg>`

const SIDEBAR_CSS = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif;
    -webkit-font-smoothing: antialiased;
  }`

const sidebarHTML = (w, h) => `<!doctype html><html><head><meta charset="utf-8"><style>${SIDEBAR_CSS}
  body {
    width: ${w}px; height: ${h}px; position: relative; overflow: hidden;
    background: radial-gradient(120% 90% at 10% 4%, #8E1226 0%, #640C1B 46%, #38060F 100%);
    color: ${CREAM};
  }
  /* 极淡的斜纹：让大片深红不死板，也呼应宣纸质感 */
  .weave {
    position: absolute; inset: 0;
    background-image: repeating-linear-gradient(48deg, rgba(250,247,242,0.05) 0 1px, transparent 1px 7px);
  }
  .glow {
    position: absolute; width: 180px; height: 180px; left: -70px; top: -80px;
    background: radial-gradient(circle, rgba(232,163,61,0.28) 0%, rgba(232,163,61,0) 68%);
  }
  /* 竖向堆叠：164px 宽放不下「徽标 + 横向字标」，横排必然压边 */
  .mark { position: absolute; left: 18px; top: 24px; }
  .title { position: absolute; left: 18px; top: 92px; width: 128px; }
  .title b { display: block; font-size: 13px; font-weight: 700; letter-spacing: 0.6px; }
  .title i { display: block; font-style: normal; font-size: 7.5px; letter-spacing: 2.2px; color: rgba(250,247,242,0.5); margin-top: 5px; }
  .rule { position: absolute; left: 18px; top: 126px; width: 26px; height: 2px; background: ${GOLD}; opacity: 0.8; }
  .slogan { position: absolute; left: 18px; top: 140px; width: 128px; }
  .slogan p { font-size: 10.5px; line-height: 1.9; color: rgba(250,247,242,0.8); letter-spacing: 0.2px; }
  .steps { position: absolute; left: 18px; top: 190px; display: flex; flex-direction: column; gap: 8px; }
  .step { display: flex; align-items: center; gap: 6px; font-size: 9.5px; color: rgba(250,247,242,0.52); letter-spacing: 0.4px; }
  .step .d { width: 3px; height: 3px; border-radius: 50%; background: ${GOLD}; opacity: 0.75; flex: none; }
  .foot { position: absolute; left: 18px; bottom: 18px; width: 126px; }
  .foot .l { height: 1px; background: rgba(250,247,242,0.16); margin-bottom: 6px; }
  .foot span { font-size: 8.5px; letter-spacing: 0.8px; color: rgba(250,247,242,0.42); line-height: 1.65; display: block; }
</style></head><body>
  <div class="weave"></div><div class="glow"></div>
  <div class="mark">${logoInner(54)}</div>
  <div class="title"><b>萤火·乡土青行</b><i>QINGXING</i></div>
  <div class="rule"></div>
  <div class="slogan"><p>把论文写在乡土大地上，<br>把实践留在村民身边。</p></div>
  <div class="steps">
    <div class="step"><span class="d"></span>立项 · 对接</div>
    <div class="step"><span class="d"></span>在地 · 记录</div>
    <div class="step"><span class="d"></span>复盘 · 归档</div>
  </div>
  <div class="foot">
    <div class="l"></div>
    <span>三下乡全国大学生<br>实践交流平台</span>
  </div>
</body></html>`

const headerHTML = (w, h) => `<!doctype html><html><head><meta charset="utf-8"><style>${SIDEBAR_CSS}
  /* 150×57 很窄：徽标 26 + 9 的间距 + 10 的内边距，剩下的 95px 刚好排下 7 个汉字 */
  body { width: ${w}px; height: ${h}px; background: #FFFFFF; display: flex; align-items: center; gap: 9px; padding: 0 10px; }
  .wm { display: flex; flex-direction: column; gap: 3px; }
  .wm b { font-size: 11px; color: #9E0B23; letter-spacing: 0.5px; font-weight: 700; white-space: nowrap; }
  .wm span { font-size: 7.5px; color: #8A8580; letter-spacing: 0.6px; white-space: nowrap; }
</style></head><body>
  ${logoInner(26)}
  <div class="wm"><b>萤火·乡土青行</b><span>三下乡实践交流平台</span></div>
</body></html>`

/* ------------------------------------------------------------------ */

async function main() {
  fs.mkdirSync(DESKTOP_BUILD, { recursive: true })

  // 1) 程序图标（多尺寸，含 16/20/24/32 的简化图形）
  const ico = await buildICO([16, 20, 24, 32, 40, 48, 64, 96, 128, 256])
  fs.writeFileSync(path.join(DESKTOP_BUILD, 'icon.ico'), ico)
  console.log('icon.ico', (ico.length / 1024).toFixed(0) + 'KB')

  // 2) 1024 PNG（文档/商店/README 用）
  await sharp(Buffer.from(svgFull()), { density: 1200 })
    .resize(1024, 1024, { kernel: 'lanczos3' })
    .png()
    .toFile(path.join(DESKTOP_BUILD, 'icon.png'))
  console.log('icon.png 1024')

  // 3) 安装器图标：与程序图标同一套尺寸。
  //    早先只放 16–48，结果安装包在 125%/150% 缩放下缺 20/40/96 三档，
  //    Windows 只能拿邻近尺寸插值，图标边缘发虚。尺寸给全，让系统自己挑。
  for (const name of ['installerIcon.ico', 'uninstallerIcon.ico', 'installerHeaderIcon.ico']) {
    fs.writeFileSync(path.join(DESKTOP_BUILD, name), ico)
  }
  console.log('installer icons')

  // 4) 向导位图（NSIS 只吃 BMP）
  const SW = 164, SH = 314
  const side = await renderHTML(sidebarHTML(SW, SH), SW, SH, 4)
  fs.writeFileSync(path.join(DESKTOP_BUILD, 'installerSidebar.bmp'), bmp24(side, SW, SH))
  fs.writeFileSync(path.join(DESKTOP_BUILD, 'uninstallerSidebar.bmp'), bmp24(side, SW, SH))

  const HW = 150, HH = 57
  const head = await renderHTML(headerHTML(HW, HH), HW, HH, 4)
  fs.writeFileSync(path.join(DESKTOP_BUILD, 'installerHeader.bmp'), bmp24(head, HW, HH))
  console.log('sidebar/header bmp')

  // 5) PWA 图标：与桌面端同源，避免"网页一个标记、安装包另一个标记"
  const targets = [
    ['pwa-192x192.png', 192, 0],
    ['pwa-512x512.png', 512, 0],
    ['apple-touch-icon.png', 180, 0],
    ['pwa-maskable-192.png', 192, 0.2],
    ['pwa-maskable-512.png', 512, 0.2]
  ]
  for (const [name, size, pad] of targets) {
    // maskable 要留 20% 安全边，否则安卓圆形/异形遮罩会切掉方印的角
    const inner = Math.round(size * (1 - pad * 2))
    const innerPng = await sharp(Buffer.from(svgFull()), { density: 900 })
      .resize(inner, inner, { kernel: 'lanczos3' })
      .png()
      .toBuffer()
    const canvas = sharp({
      create: { width: size, height: size, channels: 4, background: pad ? RED_C : { r: 0, g: 0, b: 0, alpha: 0 } }
    })
    await canvas
      .composite([{ input: innerPng, gravity: 'center' }])
      .png({ compressionLevel: 9 })
      .toFile(path.join(PUBLIC, name))
    console.log(name, size)
  }

  // 6) Android 启动器图标（mipmap 全密度）。
  //    之前这一步不存在：PWA/桌面图标是品牌红，APK 里的启动器图标却还是
  //    Capacitor 脚手架的青绿色默认图 —— 用户说的「图标和界面颜色不符」就是它。
  //    三类产物：
  //      ic_launcher.png          方形（API<26 的启动器直接用）
  //      ic_launcher_round.png    圆形遮罩版
  //      ic_launcher_foreground.png  自适应图标前景：透明底 + 安全圆内的徽标元素
  //    自适应图标的背景是 drawable/ic_launcher_background.xml 的品牌红渐变。
  const ANDROID_RES = path.resolve(WEB, 'android/app/src/main/res')
  const MIPMAP = [
    ['mipmap-mdpi', 48, 108],
    ['mipmap-hdpi', 72, 162],
    ['mipmap-xhdpi', 96, 216],
    ['mipmap-xxhdpi', 144, 324],
    ['mipmap-xxxhdpi', 192, 432]
  ]

  // 前景元素画在 108×108 视窗的安全圆（半径 33，圆心 54,54）内，
  // 否则圆形/水滴遮罩会切掉田埂的两端 —— 这是自适应图标最常见的翻车点。
  const svgForeground = () => `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108" width="108" height="108">
    <defs>${defs('a')}</defs>
    <path d="M31 72 h46 v7 h-46 z" fill="url(#a-land)" opacity="0.95"/>
    <path d="M36 62 h36 v7 h-36 z" fill="url(#a-land)" opacity="0.76"/>
    <path d="M41 52 h26 v7 h-26 z" fill="url(#a-land)" opacity="0.58"/>
    <path d="M54 52 v-6" stroke="${CREAM}" stroke-width="2.4" stroke-linecap="round" opacity="0.92"/>
    <path d="M54 45.6 c-4.2 0 -5.9 -2.5 -5.9 -5.1 4 0 5.9 2.3 5.9 5.1 z" fill="${CREAM}" opacity="0.92"/>
    <path d="M54 47.8 c4.2 0 6.2 -2.8 6.2 -5.6 -4.3 0 -6.2 2.5 -6.2 5.6 z" fill="${CREAM}" opacity="0.72"/>
    <circle cx="70" cy="38" r="12" fill="url(#a-halo)"/>
    <circle cx="70" cy="38" r="4.4" fill="${GOLD}"/>
    <circle cx="70" cy="38" r="1.8" fill="#FFF6E6"/>
  </svg>`

  const circleMask = (size) => {
    const maskSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
      <circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`
    return maskSvg
  }

  for (const [dir, size, fgSize] of MIPMAP) {
    const outDir = path.join(ANDROID_RES, dir)
    fs.mkdirSync(outDir, { recursive: true })

    // 方形：整块品牌方印
    await sharp(Buffer.from(svgFull()), { density: 900 })
      .resize(size, size, { kernel: 'lanczos3' })
      .png()
      .toFile(path.join(outDir, 'ic_launcher.png'))

    // 圆形：方印裁圆
    const platePng = await sharp(Buffer.from(svgFull()), { density: 900 })
      .resize(size, size, { kernel: 'lanczos3' })
      .png()
      .toBuffer()
    const mask = await sharp(Buffer.from(circleMask(size))).resize(size, size).png().toBuffer()
    await sharp(platePng)
      .composite([{ input: mask, blend: 'dest-in' }])
      .png()
      .toFile(path.join(outDir, 'ic_launcher_round.png'))

    // 自适应前景：透明底，内容只在安全圆内
    await sharp(Buffer.from(svgForeground()), { density: 900 })
      .resize(fgSize, fgSize, { kernel: 'lanczos3' })
      .png()
      .toFile(path.join(outDir, 'ic_launcher_foreground.png'))

    console.log('android', dir, size)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
