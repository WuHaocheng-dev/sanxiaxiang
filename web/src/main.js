import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import './styles/theme.css'
// 动效基座：时长/缓动/关键帧/通用类等全局 tokens，须早于业务样式
import './styles/motion.css'
// 布局体系：四档断点、三栏栅格、命令面板、移动 FAB。须早于组件局部样式
import './styles/desktop.css'
import { useAuthStore } from './stores/auth.js'
import GlobalOverlays from './components/ui/GlobalOverlays.vue'
import { startRealtime, stopRealtime } from './composables/useRealtime.js'
import { vReveal } from './directives/reveal.js'
import { setupAppBack } from './utils/appBack.js'

// PWA 注册与更新提示由 App.vue 统一处理（onNeedRefresh → toast → 用户确认后 skipWaiting）

const pinia = createPinia()
const app = createApp(App).use(pinia).use(router)
// 全站可用的滚动揭示指令：v-reveal / v-reveal="120"
app.directive('reveal', vReveal)

// 安卓返回键：原生侧调用 window.__appBack()，由路由决定是否回退
setupAppBack()

// 安卓返回键：原生侧调用 window.__appBack()，由路由决定是否回退
setupAppBack()

/* ---------------- 图片加载失败全局兜底 ----------------
   两级回退，每张图最多两次：
   ① 历史数据里的绝对 supabase.co 地址 → 改写成同源 /sb 地址重试（绕 SNI 阻断 + CSP）；
   ② 分档图（g18-800w.webp 等）404 → 回落原图 g18.jpg。
   捕获阶段监听：img 的 error 事件不冒泡，必须用 capture 才接得住。 */
window.addEventListener('error', (e) => {
  const el = e.target
  if (!el || el.tagName !== 'IMG' || el.dataset.fbDone) return
  const cur = el.currentSrc || el.src || ''
  el.dataset.fbDone = '1'
  Promise.all([
    import('./services/internal.js'),
    import('./utils/image-variants.js')
  ]).then(([{ rewriteRemoteUrl }, { variantToOriginal }]) => {
    const proxied = rewriteRemoteUrl(cur)
    if (proxied && proxied !== cur) {
      el.src = proxied
      return
    }
    const orig = variantToOriginal(cur)
    if (orig) el.src = orig
  }).catch(() => {})
}, true)

/**
 * 全局浮层：路由进度条 / 实时「有新内容」气泡 / 在线人数徽标。
 * 以独立 app 实例挂载到 body，不侵入 App.vue——并行开发时避免布局层冲突。
 */
function mountOverlays() {
  try {
    const host = document.createElement('div')
    host.id = 'global-overlays'
    document.body.appendChild(host)
    createApp(GlobalOverlays).use(pinia).mount(host)
  } catch (e) {
    console.warn('[app] 全局浮层挂载失败，已跳过', e)
  }
}

// 恢复登录会话（魔法链接 / 演示身份），不阻塞首屏渲染
const auth = useAuthStore()
auth.init().finally(() => {
  // 实时通道依赖会话模式，等会话探测完成后再拉起
  try { startRealtime() } catch { /* 本地模式或订阅失败均忽略 */ }
})

app.mount('#app')
mountOverlays()

// 页面卸载时释放 Realtime 连接（多数浏览器会自行回收，这里做显式兜底）
window.addEventListener('pagehide', () => {
  try { stopRealtime() } catch { /* 忽略 */ }
}, { once: true })

/* ---------------- 开屏退场编排 ----------------
   完整版动画约 1.55s 收尾，留 350ms 让人读完字标再揭开 → 最短 1900ms。
   会话内二次进入走快速版（只有字标）→ 最短 620ms，不重复强迫观看。
   上限由 index.html 的内联兜底脚本（2.6s）兜住，脚本异常也不会挡屏。
   所有计时从「进入页面」起算，而不是从 mount 起算——否则慢网下动画会被拉长成 3 秒。 */
const bootStart = performance.now()
const SPLASH_MIN = document.documentElement.classList.contains('splash-fast') ? 620 : 1900

function dismissSplash() {
  const el = document.getElementById('boot-splash')
  const appEl = document.getElementById('app')
  if (appEl) appEl.classList.add('is-live')
  if (!el) return
  el.classList.add('is-done')
  const remove = () => el.remove()
  el.addEventListener('transitionend', remove, { once: true })
  // 减少动效 / 过渡被禁用时不会触发 transitionend，补一个兜底
  setTimeout(remove, 900)
  try { sessionStorage.setItem('sx:splash-seen', '1') } catch { /* 忽略 */ }
}

function scheduleDismiss() {
  const wait = Math.max(0, SPLASH_MIN - (performance.now() - bootStart))
  setTimeout(dismissSplash, wait)
}
if (document.readyState === 'complete') scheduleDismiss()
else window.addEventListener('load', scheduleDismiss, { once: true })
// 极端情况：load 事件因某个资源挂住迟迟不触发，用 DOMContentLoaded 后的硬上限先揭开
setTimeout(() => {
  if (document.getElementById('boot-splash')?.classList.contains('is-done') === false) {
    if (performance.now() - bootStart > 2400) dismissSplash()
  }
}, 2400)
