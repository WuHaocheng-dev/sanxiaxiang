/**
 * 安卓硬件返回键的前端处理（配合 MainActivity.onBackPressed）
 *
 * 原理：原生侧拦下返回键后调用 window.__appBack()，
 *   返回 true  = 前端已经处理（路由回退），原生不动；
 *   返回 false = 已在一级页，原生进入「再按一次退出」的两秒窗口。
 *
 * 为什么不让前端直接退出：网页没有权限结束 Activity，
 * 只有原生 finish() 能退出，所以分工必须是「前端判断、原生执行」。
 */
import router from '../router/index.js'
import bus from './bus.js'

/** 底部导航的一级页：在这些页按返回 = 想退出 App */
const ROOT_PATHS = new Set([
  '/', '/practices', '/forum', '/demands', '/profile',
  '/gallery', '/resources', '/messages', '/mentors', '/articles'
])

export function setupAppBack() {
  if (typeof window === 'undefined') return

  window.__appBack = () => {
    const cur = router.currentRoute.value
    if (!cur || !cur.name) return false
    if (ROOT_PATHS.has(cur.path)) return false

    // history.state.back 是 vue-router 4 记录的上一页路径；
    // 直接打开深链（从微信/群聊点进来）时它是 null，此时回首页而不是退出
    if (window.history.state?.back) {
      router.back()
      return true
    }
    router.replace('/')
    return true
  }

  window.__toastBack = () => {
    bus.emit('notify', '再按一次返回键退出')
  }
}
