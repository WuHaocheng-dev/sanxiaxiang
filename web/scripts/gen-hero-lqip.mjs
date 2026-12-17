/**
 * 生成首屏四季图的「先导图」(LQIP)
 * ------------------------------------------------------------------
 * 产物：web/src/utils/hero-lqip.js —— 四张 24px 宽、模糊、JPEG q45 的 data URI。
 *
 * 为什么需要：首屏图是 LCP 资源，最小也有 90KB，还要跨洋拉。
 * 等它的这段时间里，Hero 原本只是一片空底色；先糊一张 0.5KB 的先导图上去，
 * 用户第一眼就认出「这是一片田野」，真图到位再淡入盖住——
 * 网络耗时没变，等待的观感从「白屏」变成「由虚到实」。
 *
 * 用法：node scripts/gen-hero-lqip.mjs（换了四季原图后重跑一次即可）
 */
import sharp from 'sharp'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const WEB = path.resolve(HERE, '..')
const SEASONS = ['spring', 'summer', 'autumn', 'winter']
const OUT = path.join(WEB, 'src', 'utils', 'hero-lqip.json')

const out = {}
for (const s of SEASONS) {
  const src = path.join(WEB, 'public', 'content', 'gallery', `hero-${s}-1600w.jpg`)
  if (!fs.existsSync(src)) {
    console.error(`缺原图：${src}（先跑 npm run build:images）`)
    process.exit(1)
  }
  const buf = await sharp(src)
    .resize({ width: 24 })
    .blur(1.2)
    .jpeg({ quality: 45, chromaSubsampling: '4:2:0' })
    .toBuffer()
  out[s] = 'data:image/jpeg;base64,' + buf.toString('base64')
  console.log(`  ${s}: ${buf.length} B`)
}

const header = `{
  "_comment": "首屏四季图的先导图(LQIP)：24px 宽、模糊、JPEG q45 的 data URI，每张约 0.3KB。真图到位前先铺这层，等待从白屏变成由虚到实。由 web/scripts/gen-hero-lqip.mjs 生成，勿手改。",
`
// 产出 JSON 而不是 .js：Vue 侧 import、预渲染侧 fs 直读，两边共用一份，不复制不漂移
fs.writeFileSync(OUT, header + JSON.stringify(out, null, 2).replace(/^\{\n/, '').replace(/\n\}$/, '') + '\n}\n', 'utf8')
console.log(`✓ 写入 ${path.relative(WEB, OUT)}（${fs.statSync(OUT).size} B）`)