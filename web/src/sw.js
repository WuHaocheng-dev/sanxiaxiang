/* 自定义 Service Worker（vite-plugin-pwa injectManifest 模式） */
import { precacheAndRoute, cleanupOutdatedCaches } from 'workbox-precaching'
import { registerRoute, NavigationRoute } from 'workbox-routing'
import { NetworkFirst, StaleWhileRevalidate, CacheFirst } from 'workbox-strategies'
import { ExpirationPlugin } from 'workbox-expiration'

/* ============================================================
 * 顶层容错：任何一段初始化失败，都不许让整个 SW 死掉。
 *
 * 背景（实测）：workbox 的某段初始化在顶层抛错 → 脚本求值失败 →
 * 浏览器直接拒绝注册 → 全站离线能力完全失效。
 * 而 manifest 是好的，用户照样能「添加到主屏幕」，只是打开后
 * 一点缓存都不生效 —— 这种「看起来装好了、实际没生效」的状态最难查。
 *
 * 现在每一段独立兜底：失败只降级对应能力，并把错误打进 SW 控制台，
 * 不影响其余段落（导航兜底、字体缓存、后台同步）。
 * ============================================================ */
function safe(label, fn) {
  try {
    fn()
  } catch (e) {
    console.error(`[sw] ${label} 初始化失败，已降级：`, e)
  }
}

// 预缓存构建产物（由插件注入）
safe('预缓存', () => {
  precacheAndRoute(self.__WB_MANIFEST)
  cleanupOutdatedCaches()
})

/* ============================================================
 * 运行时缓存（injectManifest 下 workbox.runtimeCaching 配置被忽略，
 * 必须在此手动 registerRoute）
 * ============================================================ */

// ① Supabase API：只缓存 GET 读请求，且不做「超时回落」。
//
//    曾经的写法是 NetworkFirst + networkTimeoutSeconds: 3。3 秒一到就返回缓存，
//    而国内到 supabase 的往返经常超过 3 秒 —— 于是用户改完昵称、发完帖子刷新，
//    看到的还是 3 分钟前的旧数据，反馈成「保存没反应」「发帖不能用」。
//    现在：网络请求失败（真断网）才回落缓存，慢就慢一点，绝不用旧数据冒充新数据。
//    写请求（POST/PATCH/PUT/DELETE）完全不进缓存。
//
//    注意匹配范围：生产网页走同源 /sb 反代，hostname 不是 supabase.co，
//    只按 hostname 判断会整条规则失效，必须同时认路径前缀。
const isSupabaseGet = ({ request, url }) =>
  request.method === 'GET' &&
  !url.pathname.includes('/auth/v1/') &&
  !url.pathname.includes('/realtime/') &&
  (url.hostname === 'supabase.co' ||
    url.hostname.endsWith('.supabase.co') ||
    url.pathname.startsWith('/sb/'))

safe('API 读缓存', () => {
  registerRoute(
    isSupabaseGet,
    new NetworkFirst({
      cacheName: 'supabase-api',
      // 不设 networkTimeoutSeconds：宁可等，也不要拿旧数据糊弄用户
      plugins: [new ExpirationPlugin({ maxEntries: 64, maxAgeSeconds: 60 })]
    })
  )
})

// ② 图片：本站 /content/**、/assets/** 与 jsDelivr 外链（sx-images 仓库）统一走
//    StaleWhileRevalidate —— 先给缓存旧图，后台静默更新，弱网不卡首屏。
//    2026-12-10 起站内图片改从 cdn.jsdelivr.net 取（pages.dev 在国内只有 8KB/s），
//    域名变了但缓存策略不变；不加这条会让外链图每次冷启动都重新下。
safe('同域图片缓存', () => {
  registerRoute(
    ({ request, url }) =>
      request.destination === 'image' &&
      (url.pathname.startsWith('/content/') ||
        url.pathname.startsWith('/assets/') ||
        url.hostname === 'cdn.jsdelivr.net' ||
        url.hostname === 'gcore.jsdelivr.net'),
    new StaleWhileRevalidate({
      cacheName: 'local-images',
      plugins: [new ExpirationPlugin({ maxEntries: 160, maxAgeSeconds: 60 * 60 * 24 * 30 })]
    })
  )
})

// ③ 字体（/fonts/*.woff2）：CacheFirst
//    标题用的思源宋体子集有 300KB。它不是构建产物（在 public 里），
//    所以没被 __WB_MANIFEST 收进去；不单独缓存的话，每次冷启动都要重下。
//    字体文件名带内容语义、内容不会变，CacheFirst + 一年过期是安全的。
//    离线且没缓存时浏览器会回落到系统宋体，不影响可读性。
safe('字体缓存', () => {
  registerRoute(
    ({ request, url }) => request.destination === 'font' && url.pathname.startsWith('/fonts/'),
    new CacheFirst({
      cacheName: 'fonts',
      plugins: [new ExpirationPlugin({ maxEntries: 4, maxAgeSeconds: 60 * 60 * 24 * 365 })]
    })
  )
})

// ④ 导航请求（HTML）：同样是 NetworkFirst，但不在超时时回落。
//    旧写法 3 秒回落会让弱网用户拿到上一版 index.html，而它引用的 chunk
//    在发版后已经 404 —— 表现是打开就白屏。宁可多转两秒，也不给旧壳。
safe('导航兜底', () => {
  const navStrategy = new NetworkFirst({
    cacheName: 'nav-html',
    plugins: [
      new ExpirationPlugin({ maxEntries: 32, maxAgeSeconds: 60 * 60 * 24 }),
      {
        /* 离线兜底：网络彻底失败时返回离线页。
           注意 API：workbox v7 的 Strategy 已经移除了 setCatchHandler()
           （v4/v5 时代的老写法），继续用会在顶层抛
           "s.setCatchHandler is not a function" —— 脚本求值失败，
           浏览器直接拒绝注册，全站离线能力整体失效。
           v7 的正确位置是插件的 handlerDidError 回调。 */
        handlerDidError: async () => {
          const fallback = await caches.match('/offline.html')
          return fallback || Response.error()
        }
      }
    ]
  })
  registerRoute(
    new NavigationRoute(navStrategy, {
      // 排除带扩展名的静态资源与 _ 开头路径
      denylist: [/^\/_/, /\/[^/?]+\.[^/]+$/]
    })
  )
})

/* ------------------------------------------------------------
 * Background Sync：离线写操作队列的第二轨
 * Chrome/Edge 在网络恢复时触发 'sync' → 向所有客户端发消息，
 * 由页面侧 offline.js 统一 flush（单一队列来源，幂等键兜底防重）。
 * 注册方式（页面侧）：navigator.serviceWorker.ready.then(reg => reg.sync.register('sx-sync'))
 * ---------------------------------------------------------- */
self.addEventListener('sync', (event) => {
  if (event.tag === 'sx-sync') {
    event.waitUntil(
      self.clients
        .matchAll({ type: 'window' })
        .then((clients) => clients.forEach((c) => c.postMessage({ type: 'SX_OFFLINE_SYNC' })))
    )
  }
})

/* ------------------------------------------------------------
 * PWA 更新策略：不立即接管。检测到新版本时由页面 toast 提示用户确认，
 * 用户点击刷新后页面发来 SKIP_WAITING 消息，此时才 skipWaiting + clientsClaim。
 * ---------------------------------------------------------- */
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting()
    self.clients.claim()
  }
})

/* ------------------------------------------------------------
 * 预留：通知点击处理占位（后续接真实推送时启用）
 *
 * self.addEventListener('notificationclick', (event) => {
 *   event.notification.close()
 *   event.waitUntil(
 *     clients.openWindow(event.notification.data?.url || '/')
 *   )
 * })
 * ---------------------------------------------------------- */
