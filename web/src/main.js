import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import './styles/theme.css'
// 动效基座：时长/缓动/关键帧/通用类等全局 tokens，须早于业务样式
import './styles/motion.css'
// 布局体系：四档断点、三栏栅格、命令面板、移动 FAB。须早于组件局部样式
import './styles/desktop.css'
// 审核台公共层：管理后台 / 认证审核 / 需求核实三页共用一套校样台视觉
import './styles/review.css'
import { useAuthStore } from './stores/auth.js'
import GlobalOverlays from './components/ui/GlobalOverlays.vue'
import { startRealtime, stopRealtime } from './composables/useRealtime.js'
import { vReveal } from './directives/reveal.js'
import { setupAppBack } from './utils/appBack.js'
import { installErrorReporter, reportError } from './services/errorReporter.js'
import { loadSeeds, isRemoteMode } from './services/internal.js'
import { installTracking } from './utils/track.js'

// PWA 注册与更新提示由 App.vue 统一处理（onNeedRefresh → toast → 用户确认后 skipWaiting）

/* 错误上报要在一切业务代码之前装好：
   挂载阶段崩了、路由懒加载失败、Promise 没人 catch，都得能记下来。
   在此之前线上是完全「哑」的 —— 用户白屏，我们不知道。 */
installErrorReporter()

const pinia = createPinia()
const app = createApp(App).use(pinia).use(router)
/* 根级兜底：组件渲染/生命周期抛错时先记录，再由 ErrorBoundary 决定是否接管视图。
   没有这一层，错误只会进控制台，用户看到的是白屏。 */
app.config.errorHandler = (err, _inst, info) => {
  // 仍然上报，但保留控制台线索：右栏这类“局部组件崩了”不会白屏，
  // 只会在 DOM 里留一个空位；没有控制台日志很难发现。
  console.error('[vue]', err, info)
  reportError(err, { extra: `vue:${info || 'unknown'}` })
}
// 全站可用的滚动揭示指令：v-reveal / v-reveal="120"
app.directive('reveal', vReveal)

// 安卓返回键：原生侧调用 window.__appBack()，由路由决定是否回退
setupAppBack()

/* 提前探测数据库走哪条通道（直连 / 同源反代）。
   不 await：和 Vue 挂载并行跑，首屏数据请求到来时通常已经有结果，
   避免第一个请求把探测时间算进用户等待。 */
import('./services/internal.js').then((m) => m.warmUpNet?.()).catch(() => {})

/* ---------------- 图片加载失败全局兜底 ----------------
   按当前地址的类型选最可靠的一跳，每张图最多兜底一次：
   ⓪ jsDelivr 外链失败 → 回本站同源副本（public/content 原图仍在发布产物里，同源在 CSP 白名单内）；
   ① Supabase 直连 → 改成同源 /sb 反代重试（运营商中途开始 SNI 阻断时就靠这一步）；
   ② 同源分档图（g18-800w.webp 等）404 → 回落原图 g18.jpg。
   捕获阶段监听：img 的 error 事件不冒泡，必须用 capture 才接得住。 */
window.addEventListener('error', (e) => {
  const el = e.target
  if (!el || el.tagName !== 'IMG' || el.dataset.fbDone) return
  const cur = el.currentSrc || el.src || ''
  el.dataset.fbDone = '1'
  Promise.all([
    import('./services/internal.js'),
    import('./utils/image-variants.js')
  ]).then(([{ forceProxyUrl }, { variantToOriginal }]) => {
    // ⓪ jsDelivr 外链失败 → 同源副本。映射与 img-cdn.js 的 cdnImg() 严格互逆：
    //    CDN 是 gh/<owner>/<repo>@<ref>/gallery/x → 同源是 /content/gallery/x。
    //    分档图直接回同源原图、一次到位：CDN 缺档和整体不可达从 error 事件上分不出来，
    //    同源分档可能同样缺失（新增图没跑 build:images 时），原图一定存在。
    const cdn = cur.match(/^https:\/\/cdn\.jsdelivr\.net\/gh\/[^/]+@[^/]+\/(.+)$/i)
    if (cdn) {
      const so = '/content/' + cdn[1]
      el.src = variantToOriginal(so) || so
      return
    }
    // 已经在反代上（/sb/...）就别再套一层，直接走分档图回落
    const proxied = /\/sb\//.test(cur) ? '' : forceProxyUrl(cur)
    if (proxied) {
      el.src = proxied
      return
    }
    const orig = variantToOriginal(cur)
    if (orig) el.src = orig
  }).catch(() => {})
}, true)

/* ---------------- Service Worker 注册 ----------------
   此前靠 vite-plugin-pwa 的 virtual:pwa-register 间接注册，但 injectManifest
   策略下它被 tree-shake 掉了 —— 产物里一处 serviceWorker.register 都没有，
   Service Worker 从来没注册成功过。后果是三样东西全是空壳：
     离线缓存（offline.html 永远不会被自动使用）
     Background Sync 离线写队列（sync 事件没有接收方）
     新版本提示（永远检测不到 updatefound）
   这里显式注册，注册失败也不影响任何业务功能。

   2026-11-05：vite.config.js 里已设 injectRegister: null，
   插件不再自动注入 registerSW.js —— 两处都注册同一个 SW 时
   updatefound 可能触发两次，「有更新」的弹窗会连弹两次。
   现在这里是唯一的注册入口。 */
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  /* 同一次发版只提示一次。
     updatefound 与「注册时 reg.waiting 已存在」这两条路径可能同时成立
     （比如标签页开着的时候发了版），不去重用户会看到两个一样的弹窗。 */
  let updateNotified = false
  const notifyUpdate = () => {
    if (updateNotified) return
    updateNotified = true
    window.dispatchEvent(new CustomEvent('sx:sw-update'))
  }

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' })
      .then((reg) => {
        // 已经有新版本在等着 → 立刻通知页面弹提示
        if (reg.waiting) notifyUpdate()
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing
          if (!nw) return
          nw.addEventListener('statechange', () => {
            // 已安装且此前有 controller，说明是「更新」而非「首次安装」
            if (nw.state === 'installed' && navigator.serviceWorker.controller) {
              notifyUpdate()
            }
          })
        })
        /* 标签页长时间开着时，浏览器不会自动发现新版本。
           回到前台时主动查一次 —— 用户「切回来发现已经更新了」就靠这一下。
           visibilitychange 比 polling 更省电，也比等浏览器周期检查更快。 */
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState !== 'visible') return
          reg.update().catch(() => { /* 检查失败不影响使用 */ })
        })
      })
      .catch((e) => {
        console.warn('[pwa] Service Worker 注册失败：', e)
      })
  })
}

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

/* 启动编排：演示模式必须先把种子数据同步就绪（列表靠它渲染），
   远端模式则后台静默加载、不拖首屏。种子 JSON 已从主入口包剥离为独立懒加载块。 */
async function bootstrap() {
  try {
    if (isRemoteMode) loadSeeds()
    else await loadSeeds()
  } catch { /* 种子加载失败不阻塞启动，读路径各自有兜底 */ }
  installTracking(router)
  app.mount('#app')
  mountOverlays()
}
bootstrap()

// 页面卸载时释放 Realtime 连接（多数浏览器会自行回收，这里做显式兜底）
window.addEventListener('pagehide', () => {
  try { stopRealtime() } catch { /* 忽略 */ }
}, { once: true })

/* ---------------- 开屏退场编排 ----------------
   完整版动画收尾节奏（按 index.html 内联 CSS）：
     梯田到 610ms、幼苗 780ms、萤火 3.4s 循环
     字标 seal 动画 1660ms 开始 → seal+ripple 到 2400ms
     所以 SPLASH_MIN 必须 ≥ 2400 才不会截断 seal
   会话内二次进入走快速版（只有字标 + seal）→ 最短 780ms
   上限由两个防线兜住：
     main.js 硬上限 2600ms（load 事件没触发时的保险）
     splash-guard.js 兜底 2800ms（整个 main.js 崩了也不会永久挡屏）
   所有计时从「进入页面」起算，而不是从 mount 起算——
   否则慢网下动画会被拉长成 3 秒，先让动画按时播完再等数据。 */
const bootStart = performance.now()
const SPLASH_MIN = document.documentElement.classList.contains('splash-fast') ? 780 : 2400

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
    if (performance.now() - bootStart > 2600) dismissSplash()
  }
}, 2600)
