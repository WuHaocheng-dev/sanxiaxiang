/**
 * 分档图变体（全站复用）
 * ------------------------------------------------------------------
 * 「列表给小图、灯箱给大图」是本站图片体系的核心约定：
 *   /content/gallery/g01.jpg
 *     → /content/gallery/build/g01-400w.{webp,jpg}   卡片缩略图
 *     → /content/gallery/build/g01-800w.{webp,jpg}   半屏/详情头图
 *     → /content/gallery/build/g01-1600w.{webp,jpg}  灯箱原图档
 *
 * build/ 分档产物缺失时（没跑 make-image-variants、或字段不是 gNN.jpg），
 * 一律回退到调用方给的原图地址——降级是无感的，不会出 404 白块。
 */

const VARIANTS_RE = /\/content\/gallery\/(?:thumb-)?([^/]+?)\.(jpg|jpeg|png)$/i

/** 由任意图地址解析出三档变体；非画廊图返回 null */
export function imageVariants(src) {
  if (!src || typeof src !== 'string') return null
  const m = src.match(VARIANTS_RE)
  if (!m) return null
  const stem = m[1]
  return {
    small: `/content/gallery/build/${stem}-400w.webp`,
    smallJpg: `/content/gallery/build/${stem}-400w.jpg`,
    mid: `/content/gallery/build/${stem}-800w.webp`,
    large: `/content/gallery/build/${stem}-1600w.webp`,
    largeJpg: `/content/gallery/build/${stem}-1600w.jpg`
  }
}

/** 缩略图地址：有 400w 档用 400w，否则回退（thumb > 原图） */
export function thumbSrc(src, fallback) {
  const v = imageVariants(src)
  return v ? v.small : fallback || src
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
  return v ? v.mid : fallback || src
}

/** 灯箱大图地址：1600w 原档 */
export function fullSrc(src, fallback) {
  const v = imageVariants(src)
  return v ? v.large : fallback || src
}
