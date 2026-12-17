/**
 * 滚动揭示指令 v-reveal
 * ------------------------------------------------------------------
 * 卡片进入视口时上浮浮现，是"内容在生长"的感觉来源之一。与一次性入场动画
 * （.u-stagger）的区别：它跟随滚动，用户在长列表里往下划时持续有回应。
 *
 * 用法：
 *   <div v-reveal>…</div>
 *   <div v-reveal="120">…</div>          // 延迟 120ms
 *   <div v-reveal="{ delay: 80, y: 18, once: false }">…</div>
 *
 * 工程约束（都是踩过的坑）：
 *   - 用 IntersectionObserver，不用 scroll 事件监听（后者在低端机上直接掉帧）
 *   - 首次观测时若元素已在视口内，不做位移，只淡入——避免"打开页面就抖一下"
 *   - 减少动效时直接跳过，不注册观察器
 *   - 组件卸载必须 disconnect，否则 SPA 路由切换会泄漏观察器
 *   - 只改 transform/opacity，绝不改 height/top，避免触发重排
 */

const REDUCED = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

let observer = null
const registry = new WeakMap()

function ensureObserver() {
  if (observer) return observer
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const meta = registry.get(entry.target)
        if (!meta) continue
        if (entry.isIntersecting) {
          const { delay, once } = meta
          entry.target.style.transitionDelay = `${delay}ms`
          entry.target.classList.add('is-revealed')
          if (once) {
            observer.unobserve(entry.target)
            registry.delete(entry.target)
          }
        } else if (!meta.once) {
          entry.target.style.transitionDelay = '0ms'
          entry.target.classList.remove('is-revealed')
        }
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.06 }
  )
  return observer
}

function normalize(value) {
  if (typeof value === 'number') return { delay: value, y: 14, once: true }
  if (typeof value === 'string') return { delay: parseInt(value, 10) || 0, y: 14, once: true }
  return { delay: 0, y: 14, once: true, ...(value || {}) }
}

export const vReveal = {
  mounted(el, binding) {
    if (REDUCED()) return
    const { delay, y, once } = normalize(binding.value)
    el.classList.add('reveal')
    el.style.setProperty('--reveal-y', `${y}px`)
    registry.set(el, { delay, once })

    // 首屏元素：不位移，只让它在挂载时淡入，避免页面刚打开就"晃"
    const rect = el.getBoundingClientRect()
    const inView = rect.top < (window.innerHeight || 0) * 0.96 && rect.bottom > 0
    if (inView) {
      el.classList.add('reveal--instant')
      requestAnimationFrame(() => {
        el.classList.add('is-revealed')
        registry.delete(el)
      })
      return
    }
    ensureObserver().observe(el)
  },
  unmounted(el) {
    try { observer?.unobserve(el) } catch { /* 忽略 */ }
    registry.delete(el)
  }
}

export default vReveal
