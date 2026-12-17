import { createRouter, createWebHistory } from 'vue-router'
import NotFound from '../views/NotFound.vue'
import { useNavStore } from '../stores/nav.js'
import { useAuthStore } from '../stores/auth.js'
import bus from '../utils/bus.js'
import { reportError } from '../services/errorReporter.js'

/**
 * 登录守卫白名单：以下路径前缀必须登录（2026-10-29 新增）
 * 说明：读操作全部放开（游客可浏览），写操作（投稿/发布/组队）才要求登录，
 *       避免"想看看就被拦登录"的糟糕首感。
 */
// 说明：刻意不把 /forum/new、/practices/new 放进守卫——投稿页内联登录面板比"拦到登录页
//      再跳回来"体验更好，且丢失草稿的风险更低。真正的需求登录时机是「点提交」，
//      由各页面自行判断（AuthPanel 内联完成）。这里只拦真正的个人中心类路径。
const AUTH_REQUIRED = ['/profile/my-posts', '/profile/settings', '/profile/edit', '/teams/mine', '/teams/new']
// 审核台：必须是 profiles.role in (moderator, admin)
// 注意：管理页实际路径是 /profile/admin，写成 '/admin' 是匹配不到的（startsWith 不比中间段），
// 曾经因此让审核台少了一道前端守卫。
const REVIEWER_REQUIRED = ['/profile/admin', '/review', '/admin']

/** 路由转场方向：下级页 forward、返回上级 back、平级 Tab fade */
function calcDirection(from, to) {
  const a = from?.path || ''
  const b = to?.path || ''
  if (!a) return b === '/' ? 'fade' : 'forward'
  const segA = a.split('/').filter(Boolean).length
  const segB = b.split('/').filter(Boolean).length
  if (segB > segA && b.startsWith(a)) return 'forward'
  if (segB < segA && a.startsWith(b)) return 'back'
  return 'fade'
}

/**
 * 模块自动注册表（懒加载版）：
 * - 各模块 index.js 的路由组件已改为 () => import('./XxxView.vue')，
 *   Rollup 会为每个视图生成独立 chunk，路由切换时才按需拉取（真懒加载）。
 * - 模块 index.js 现在只导出轻量元数据对象（id/navTitle/order + 组件箭头函数），
 *   glob eager:true 聚合元信息不会把任何 .vue 视图拉进首屏 bundle。
 *   （说明：原先 eager:true 会全量打包视图，是因为 index.js 里静态 import 了 .vue；
 *     组件改动态 import 后，注册表保持同步加载即可，无需顶层 await。）
 * - 新增模块只需新建目录，无需修改本文件。
 */
const moduleFiles = import.meta.glob('../modules/*/index.js', { eager: true })

export const modules = Object.values(moduleFiles)
  .map((m) => m.default)
  .filter(Boolean)
  .sort((a, b) => (a.order ?? 99) - (b.order ?? 99))

// 首页默认路由由 home 模块提供；其余模块路由在此聚合
// 把模块级元信息带进 route.meta，方便导航/标题/权限等读取
const routes = []
modules.forEach((mod) => {
  ;(mod.routes || []).forEach((r) => {
    routes.push({
      ...r,
      meta: {
        // 先展开模块自带 meta（如 hideFab / requiresAuth），再补公共字段，
        // 否则每个模块自定义的 meta 都会在这里被吃掉
        ...r.meta,
        title: r.meta?.title,
        module: mod.id,
        navTitle: mod.navTitle,
        order: mod.order
      }
    })
  })
})

// 魔法链接登录回跳页（Supabase OTP redirect 落地）
routes.push({
  path: '/auth/callback',
  name: 'auth-callback',
  component: () => import('../views/AuthCallback.vue'),
  meta: { title: '登录中' }
})

// 独立登录页：所有 "需要登录" 的入口统一回跳到这里，带 redirect 回跳参数
routes.push({
  path: '/login',
  name: 'login',
  component: () => import('../views/LoginView.vue'),
  meta: { title: '登录' }
})

// 首次注册资料补全：昵称、学校、身份标签。未完成前不落盤发表权限
routes.push({
  path: '/onboarding',
  name: 'onboarding',
  component: () => import('../views/OnboardingView.vue'),
  meta: { title: '完善资料', requiresAuth: true }
})

// 兜底路由：尚未由各模块注册的路径统一落到「模块建设中」
routes.push({ path: '/:pathMatch(.*)*', name: 'not-found', component: NotFound, meta: { title: '页面未找到' } })

const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior(_to, _from, savedPosition) {
    return savedPosition || { top: 0 }
  }
})

/**
 * 预渲染页标记：scripts/prerender.mjs 会为详情页生成带正文与真实标题的静态 HTML。
 * 首帧不能让通用路由标题（如「档案详情」）把它覆盖掉，否则搜索引擎与分享卡
 * 拿到的就是一个所有页面都一样的标题；用户一旦在站内导航，就恢复常规逻辑。
 */
const PRERENDERED = typeof document !== 'undefined' && !!document.querySelector('meta[name="sx-prerender"]')

router.afterEach((to, from) => {
  try {
    useNavStore().done()
    bus.emit('route:change', { path: to.fullPath, title: to.meta?.title || '' })
  } catch { /* pinia 未就绪时忽略 */ }
  if (PRERENDERED && !from.name) return
  document.title = to.meta?.title
    ? `${to.meta.title} · 乡土青行`
    : '乡土青行——全国大学生三下乡实践交流平台'
})

/**
 * 全局前置守卫
 * 1. 驱动顶部进度条与转场方向（对他人模块零侵入）
 * 2. 登录守卫：写操作路径未登录 → /login?redirect=xxx，登录后自动回到原页面
 * 3. 审核权限守卫：非 moderator/admin 直接拦回首页，绝不放过一处"假装自己是管理员"的口子
 */
router.beforeEach(async (to, from) => {
  let nav = null
  try { nav = useNavStore() } catch { /* 忽略 */ }
  nav?.start()
  nav?.setDirection(calcDirection(from, to))

  const isReviewerPath = REVIEWER_REQUIRED.some((p) => to.path.startsWith(p))
  // 注意：审核台必须也算「需要登录」，否则下面的 canReview 判断永远执行不到——
  // 早期版本里 /profile/admin 的 meta 没有 requiresAuth，于是请求在这里就直接
  // return true 放行了，任何人手敲地址都能看到管理后台。这是权限链路上的断裂点。
  const needAuth = to.meta?.requiresAuth || isReviewerPath || AUTH_REQUIRED.some((p) => to.path.startsWith(p))
  if (!needAuth) return true

  let auth = null
  try { auth = useAuthStore() } catch { /* 忽略 */ }
  if (!auth) return true
  await auth.waitReady()
  if (!auth.isAuthed) {
    return { path: '/login', query: { redirect: to.fullPath } }
  }
  if (isReviewerPath && !auth.canReview) {
    return { path: '/', query: { denied: to.path } }
  }
  return true
})

router.onError((err) => {
  try { useNavStore().done() } catch { /* 忽略 */ }
  const msg = String(err?.message || err || '')
  const chunkFailed = /Loading chunk|dynamically imported module|Importing a module script failed|ChunkLoadError/i.test(msg)
  reportError(err, { extra: `router:${chunkFailed ? 'chunk' : 'error'}` })
  if (!chunkFailed) return
  /* 发版后旧壳拿不到新 chunk：自动刷新一次换新 index。
     只刷一次，避免 chunk 真缺失时无限循环；第二次明确告诉用户刷新。 */
  try {
    const KEY = 'sx:chunk-reload-v1'
    if (!sessionStorage.getItem(KEY)) {
      sessionStorage.setItem(KEY, '1')
      location.reload()
      return
    }
  } catch { /* 隐私模式无法记标记，直接走提示 */ }
  alert('页面资源已更新，请刷新页面后重试。')
})

export default router
