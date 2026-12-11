/**
 * 分档图变体（全站复用）
 * ------------------------------------------------------------------
 * 「列表给小图、灯箱给大图」是本站图片体系的核心约定：
 *   /content/gallery/g01.jpg
 *     → /content/gallery/g01-400w.{webp,jpg}   卡片缩略图
 *     → /content/gallery/g01-800w.{webp,jpg}   半屏/详情头图
 *     → /content/gallery/g01-1600w.{webp,jpg}  灯箱原图档
 *
 * 分档产物缺失时（没跑 build:images、或字段不是 gNN.jpg），
 * 一律回退到调用方给的原图地址——降级是无感的，不会出 404 白块。
 *
 * 路径约定（2026-11-01）：分档图与原图同级存放（/content/gallery/g18-800w.webp），
 * 不再放 build/ 子目录——线上静态托管会漏发三层深目录，二级路径实测可靠。
 */

import { cdnImg } from './img-cdn.js'

const VARIANTS_RE = /\/content\/gallery\/(?:thumb-)?([^/]+?)\.(jpg|jpeg|png)$/i

/** 由任意图地址解析出三档变体（已带 CDN 前缀）；非画廊图返回 null */
export function imageVariants(src) {
  if (!src || typeof src !== 'string') return null
  const m = src.match(VARIANTS_RE)
  if (!m) return null
  const stem = m[1]
  // 分档图自身（g18-800w.jpg）不再二次解析，防止拼出 g18-800w-400w 这类坏地址
  if (/-\d+w$/.test(stem)) return null
  return {
    small: cdnImg(`/content/gallery/${stem}-400w.webp`),
    smallJpg: cdnImg(`/content/gallery/${stem}-400w.jpg`),
    mid: cdnImg(`/content/gallery/${stem}-800w.webp`),
    large: cdnImg(`/content/gallery/${stem}-1600w.webp`),
    largeJpg: cdnImg(`/content/gallery/${stem}-1600w.jpg`)
  }
}

/** 缩略图地址：有 400w 档用 400w，否则回退（thumb > 原图） */
export function thumbSrc(src, fallback) {
  const v = imageVariants(src)
  return v ? v.small : cdnImg(fallback || src)
}

/** 缩略图 srcset：400w + 800w 两档，交给浏览器按 DPR/视口挑 */
export function thumbSrcset(src) {
  const v = imageVariants(src)
  if (!v) return undefined
  return `${v.small} 400w, ${v.mid} 800w`
}

/** 半屏头图地址（详情页 hero、卡片大封面） */
export function midSrc(src, fallback) {
  const v = imageVariants(src)
  return v ? v.mid : cdnImg(fallback || src)
}

/** 灯箱大图地址：1600w 原档 */
export function fullSrc(src, fallback) {
  const v = imageVariants(src)
  return v ? v.large : cdnImg(fallback || src)
}

/**
 * 分档图地址 → 原图地址（img 加载失败的全局兜底用）。
 * /content/gallery/g18-800w.webp → /content/gallery/g18.jpg；非分档图返回 null。
 *
 * 注意：返回值故意不走 cdnImg() —— 这个函数只被 main.js 的错误兑底调用，
 * 而兑底语义是「当前这个地址加载失败了」，如果 CDN 整体不可达，
 * 兑底再跳回另一张 CDN 图只会再失败一次。原图必须落在本站同源副本上
 * （public/content/gallery 的原图仍在发布产物里），才真正兑得住。
 */
export function variantToOriginal(src) {
  if (!src || typeof src !== 'string') return null
  const m = src.match(/\/content\/gallery\/([^/]+?)-\d+w\.(?:webp|jpg)(?:\?.*)?$/i)
  if (!m) return null
  return `/content/gallery/${m[1]}.jpg`
}
