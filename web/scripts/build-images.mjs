/**
 * 展厅图片构建脚本（npm run build 前自动执行）
 * 输入：public/content/gallery/g*.jpg（原图，保留不动；thumb-* 前缀跳过）
 * 输出：public/content/gallery/<stem>-{400w,800w,1600w}.{jpg,webp}（与原图同级）
 * 命名规则：g01.jpg → g01-400w.jpg / g01-400w.webp / g01-800w.* / g01-1600w.*
 * 注意：不放 build/ 子目录——线上托管会漏发三层深路径（2026-11-01 踩坑）
 */
import sharp from 'sharp'
import { readdir, mkdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.join(root, '..', 'public', 'content', 'gallery')
const OUT = SRC
const WIDTHS = [400, 800, 1600]

await mkdir(OUT, { recursive: true })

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
    const img = sharp(srcPath).resize({ width: w, withoutEnlargement: true })
    const jpg = await img.clone().jpeg({ quality: 80 }).toFile(path.join(OUT, `${stem}-${w}w.jpg`))
    const webp = await img.clone().webp({ quality: 78 }).toFile(path.join(OUT, `${stem}-${w}w.webp`))
    totalOut += jpg.size + webp.size
    count += 2
  }
  console.log(`✓ ${f}`)
}

const fmt = (n) => (n / 1024).toFixed(0) + ' KB'
console.log(`\n生成 ${count} 个文件（${fmt(totalOut)}），原图共 ${files.length} 张（${fmt(totalSrc)}）`)
