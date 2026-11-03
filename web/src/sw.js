/* 自定义 Service Worker（vite-plugin-pwa injectManifest 模式） */
import { precacheAndRoute, cleanupOutdatedCaches } from 'workbox-precaching'
import { registerRoute, NavigationRoute } from 'workbox-routing'
import { NetworkFirst, StaleWhileRevalidate, CacheFirst } from 'workbox-strategies'
import { ExpirationPlugin } from 'workbox-expiration'

// 预缓存构建产物（由插件注入）
precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()

/* ============================================================
 * 运行时缓存（injectManifest 下 workbox.runtimeCaching 配置被忽略，
 * 必须在此手动 registerRoute）
 * ============================================================ */

// ① Supabase API：NetworkFirst，3 秒超时回落缓存（弱网/断网读旧数据）
registerRoute(
  ({ url }) => url.hostname === 'supabase.co' || url.hostname.endsWith('.supabase.co'),
  new NetworkFirst({
    cacheName: 'supabase-api',
    networkTimeoutSeconds: 3,
    plugins: [new ExpirationPlugin({ maxEntries: 64, maxAgeSeconds: 60 * 5 })]
  })
)

// ② 同域图片（/content/**、/assets/** 内图片）：StaleWhileRevalidate
//    先展示缓存旧图，后台静默更新，弱网不卡首屏
registerRoute(
  ({ request, url }) =>
    request.destination === 'image' &&
    (url.pathname.startsWith('/content/') || url.pathname.startsWith('/assets/')),
  new StaleWhileRevalidate({
    cacheName: 'local-images',
    plugins: [new ExpirationPlugin({ maxEntries: 128, maxAgeSeconds: 60 * 60 * 24 * 7 })]
  })
)

// ③ 字体（/fonts/*.woff2）：CacheFirst
//    标题用的思源宋体子集有 300KB。它不是构建产物（在 public 里），
//    所以没被 __WB_MANIFEST 收进去；不单独缓存的话，每次冷启动都要重下。
//    字体文件名带内容语义、内容不会变，CacheFirst + 一年过期是安全的。
//    离线且没缓存时浏览器会回落到系统宋体，不影响可读性。
registerRoute(
  ({ request, url }) => request.destination === 'font' && url.pathname.startsWith('/fonts/'),
  new CacheFirst({
    cacheName: 'fonts',
    plugins: [new ExpirationPlugin({ maxEntries: 4, maxAgeSeconds: 60 * 60 * 24 * 365 })]
  })
)

// ④ 导航请求（HTML）：NetworkFirst，断网且无缓存时回落品牌兜底页 offline.html
const navStrategy = new NetworkFirst({
  cacheName: 'nav-html',
  networkTimeoutSeconds: 3,
  plugins: [new ExpirationPlugin({ maxEntries: 32, maxAgeSeconds: 60 * 60 * 24 })]
})
navStrategy.setCatchHandler(async () => {
  const fallback = await caches.match('/offline.html')
  return fallback || Response.error()
})
registerRoute(
  new NavigationRoute(navStrategy, {
    // 排除带扩展名的静态资源与 _ 开头路径
    denylist: [/^\/_/, /\/[^/?]+\.[^/]+$/]
  })
)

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
