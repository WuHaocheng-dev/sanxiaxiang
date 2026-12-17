/**
 * 展厅图片构建脚本（npm run build 前自动执行）
 * 输入：public/content/gallery/g*.jpg（原图，保留不动；thumb-* 前缀跳过）
 * 输出：public/content/gallery/<stem>-{400w,800w,1600w}.{jpg,webp,avif}（与原图同级）
 * 命名规则：g01.jpg → g01-400w.jpg / g01-400w.webp / g01-400w.avif …
 * 注意：不放 build/ 子目录——线上托管会漏发三层深路径（2026-11-01 踩坑）
 *
 * 2026-12-10 加了两件事（起因：从国内打开首页，首屏大图要 7 秒才出现）：
 *   ① AVIF 档：同一张 1600w，webp 216KB → avif 109KB；手机上按 1200w 取，只要 68KB。
 *      在同一条跨洋链路上这是「3 秒 → 1 秒」的差别，比任何代码调优都直接。
 *   ② 首屏四季图单独补 1200w 档：<picture> 的 sizes=100vw + srcset 让手机
 *      在 390×3 的屏上正好选中 1200w，不再被迫吃 1600w。
 */
import sharp from 'sharp'
import { readdir, mkdir, stat } from 'node:fs/promises'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.join(root, '..', 'public', 'content', 'gallery')
const OUT = SRC
const WIDTHS = [400, 800, 1600]
const FORCE = process.env.FORCE_IMAGES === '1'
const HERO_SEASONS = ['spring', 'summer', 'autumn', 'winter']
const HERO_WIDTHS = [800, 1200, 1600]

await mkdir(OUT, { recursive: true })

async function exists(p) {
  try { await stat(p); return true } catch { return false }
}

const files = (await readdir(SRC)).filter(
  (f) => /^g\d+\.jpg$/i.test(f) // 只处理 g01.jpg 这类原图，跳过 thumb-* 与 build/
)

let totalSrc = 0
let totalOut = 0
let count = 0

for (const f of files) {
  const srcPath = path.join(SRC, f)
  const stem = f.replace(/\.jpg$/i, '')
  totalSrc += (await stat(srcPath)).size
  for (const w of WIDTHS) {
    const jpgPath = path.join(OUT, `${stem}-${w}w.jpg`)
    const webpPath = path.join(OUT, `${stem}-${w}w.webp`)
    const avifPath = path.join(OUT, `${stem}-${w}w.avif`)
    if (!FORCE && await exists(jpgPath) && await exists(webpPath) && await exists(avifPath)) {
      count += 3
      continue
    }
    const img = sharp(srcPath).resize({ width: w, withoutEnlargement: true })
    const jpg = await img.clone().jpeg({ quality: 80 }).toFile(jpgPath)
    const webp = await img.clone().webp({ quality: 78 }).toFile(webpPath)
    const avif = await img.clone().avif({ quality: 50, effort: 4 }).toFile(avifPath)
    totalOut += jpg.size + webp.size + avif.size
    count += 3
  }
  console.log(`✓ ${f}`)
}

// 首屏四季图：源就是已经存在的那张 1600w jpg，重新切三档并补 avif/webp
for (const s of HERO_SEASONS) {
  const srcPath = path.join(SRC, `hero-${s}-1600w.jpg`)
  if (!fs.existsSync(srcPath)) {
    console.log(`! 跳过 hero-${s}：缺 hero-${s}-1600w.jpg`)
    continue
  }
  for (const w of HERO_WIDTHS) {
    const webpPath = path.join(OUT, `hero-${s}-${w}w.webp`)
    const avifPath = path.join(OUT, `hero-${s}-${w}w.avif`)
    if (!FORCE && await exists(webpPath) && await exists(avifPath)) {
      count += 2
      continue
    }
    const img = sharp(srcPath).resize({ width: w, withoutEnlargement: true })
    const webp = await img.clone().webp({ quality: 78 }).toFile(webpPath)
    const avif = await img.clone().avif({ quality: 50, effort: 4 }).toFile(avifPath)
    totalOut += webp.size + avif.size
    count += 2
  }
  console.log(`✓ hero-${s}（800/1200/1600 · webp+avif）`)
}

const fmt = (n) => (n / 1024).toFixed(0) + ' KB'
console.log(`\n生成 ${count} 个文件（${fmt(totalOut)}），原图共 ${files.length} 张（${fmt(totalSrc)}）`)