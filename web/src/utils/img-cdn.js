/**
 * 图片外链（jsDelivr 加速）
 * ------------------------------------------------------------------
 * 为什么这么做：站点本体在 *.pages.dev 上，从国内访问这条链路实测只有
 * 8–9 KB/s（同一分钟测别的域名有 60–100 KB/s），一张 70KB 的首屏图要 8 秒，
 * 手机上基本等不到。而 cdn.jsdelivr.net 直接读 GitHub 公开仓库，
 * 实测 78–104 KB/s，同样的图 1 秒内到位。所以图片走外链、页面留在 Pages。
 *
 * 为什么单独开一个仓库：主仓库（sanxiaxiang）是私有的，jsDelivr 只能读公开
 * 仓库。于是把「只有图片、没有一行代码、没有任何密钥」的产物推到公开的
 * sx-images 仓库，私有仓库那边一个字都不动。
 *
 * 注意：换图之后 jsDelivr 有缓存，URL 里带分支名（@main）时会滞后几分钟；
 * 要立刻生效就把 IMG_CDN 里的 @main 换成具体 commit sha。
 */
export const IMG_CDN = 'https://cdn.jsdelivr.net/gh/WuHaocheng-dev/sx-images@main'

/** 把站内图片路径换成 CDN 地址；非 /content/ 的一律原样返回 */
export function cdnImg(src) {
  if (typeof src !== 'string') return src
  if (src.startsWith('/content/gallery/')) return IMG_CDN + src.slice('/content'.length)
  return src
}

/** srcset 字符串里每个 URL 都换一遍："/a 400w, /b 800w" */
export function cdnSrcset(srcset) {
  if (typeof srcset !== 'string') return srcset
  return srcset
    .split(',')
    .map((part) => {
      const seg = part.trim()
      if (!seg) return seg
      const sp = seg.indexOf(' ')
      const url = sp === -1 ? seg : seg.slice(0, sp)
      const desc = sp === -1 ? '' : seg.slice(sp)
      return cdnImg(url) + desc
    })
    .join(', ')
}