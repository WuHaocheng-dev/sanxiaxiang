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

// 备用镜像：gcore.jsdelivr.net 与主域同路径、同仓库，国内部分链路更稳。
// 仅在主域图片加载失败时由全局 error 监听自动切换，正常情况下不增加请求。
export const IMG_CDN_FALLBACK = 'https://gcore.jsdelivr.net/gh/WuHaocheng-dev/sx-images@main'
const PRIMARY_HOST = 'cdn.jsdelivr.net'
const FALLBACK_HOST = 'gcore.jsdelivr.net'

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

/**
 * 主 CDN 抖动兜底：图片加载失败时把 cdn.jsdelivr.net 换成 gcore.jsdelivr.net。
 * - 用捕获阶段监听（img 的 error 不冒泡），对动态插入的图片也生效；
 * - 每张图只切换一次（dataset.cdnFallback），备用域再失败就不再重试，避免死循环；
 * - 同时改写 srcset，保证浏览器按宽度候选重新请求时也走备用域。
 */
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  document.addEventListener(
    'error',
    (event) => {
      const el = event.target
      if (!el || el.tagName !== 'IMG') return
      const current = el.currentSrc || el.src || ''
      if (!current.includes(PRIMARY_HOST) || el.dataset.cdnFallback === '1') return

      el.dataset.cdnFallback = '1'
      const swap = (u) => u.replace(`https://${PRIMARY_HOST}/`, `https://${FALLBACK_HOST}/`)

      if (el.srcset) {
        el.srcset = el.srcset
          .split(',')
          .map((part) => {
            const seg = part.trim()
            if (!seg) return seg
            const sp = seg.indexOf(' ')
            const url = sp === -1 ? seg : seg.slice(0, sp)
            const desc = sp === -1 ? '' : seg.slice(sp)
            return swap(url) + desc
          })
          .join(', ')
      }
      el.src = swap(current)
    },
    true
  )
}
