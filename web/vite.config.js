import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'
import fs from 'node:fs'

const ROOT = new URL('./', import.meta.url)
const pkg = JSON.parse(fs.readFileSync(new URL('package.json', ROOT), 'utf8'))

function readAndroidVersion() {
  try {
    const gradle = fs.readFileSync(new URL('android/app/build.gradle', ROOT), 'utf8')
    return {
      code: Number((gradle.match(/versionCode\s+(\d+)/) || [])[1] || 0),
      name: (gradle.match(/versionName\s+"([^"]+)"/) || [])[1] || pkg.version
    }
  } catch {
    return { code: 0, name: pkg.version }
  }
}
const androidVer = readAndroidVersion()

// https://vitejs.dev/config/
export default defineConfig({
  define: {
    // 注意：versionName（android/app/build.gradle）优先于 package.json——
    // 网页版展示的版本号以 gradle 为准，发版时两处都要改（或只改 gradle）。
    // 只改 package.json 不会生效（2026-11-03 踩坑：1.16.0 曾因此静默失效）。
    __APP_VERSION__: JSON.stringify(androidVer.name || pkg.version),
    __APP_VERSION_CODE__: JSON.stringify(androidVer.code),
    __APP_BUILD__: JSON.stringify(
      new Date().toISOString().slice(0, 16).replace('T', ' ')
    )
  },
  plugins: [
    vue(),
    VitePWA({
      // 检测到新版本时弹 toast，用户确认后再 skipWaiting（App.vue 处理）
      registerType: 'prompt',
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      includeAssets: ['favicon.svg'],
      /* 不让插件自动注入 registerSW.js（injectRegister: 'auto' 的默认行为）。
         原因：main.js 里已经显式注册了一遍 /sw.js，两处都注册同一个 SW 时，
         updatefound 可能被触发两次 —— 用户会看到「有更新」的弹窗连弹两次，
         而且两处注册用的参数不同（插件的带 scope:'/'，main.js 的不带），
         存在竞态：谁先完成注册、谁拿到 waiting 是不确定的。
         统一由 main.js 注册，行为可预期，也便于在那一处挂更新提示。 */
      injectRegister: null,
      /* PWA 图标由浏览器按 manifest 请求，不塞进 Workbox 预缓存（4 个 PNG 约 248KB）。 */
      includeManifestIcons: false,
      manifest: {
        /* 这两个字段决定「装到手机桌面后叫什么名字」——
            之前 short_name 是「三下乡平台」、name 还带着「萤火·」，
            用户装完看到的图标名和应用内的品牌名不一致，就是测评里
            「软件名与进去的名字不符」的源头之一。short_name 上限 12 字，
            「乡土青行」四个字在桌面上不会被截断。 */
        name: '乡土青行 · 全国大学生三下乡实践交流平台',
        short_name: '乡土青行',
        description: '找队友、找项目、找往届做法。乡村需求与大学生实践队伍在这里对接，公益免费。',
        lang: 'zh-CN',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: '#C8102E',
        background_color: '#F7F3EA',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'pwa-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ],
        shortcuts: [
          { name: '实践档案', short_name: '档案', url: '/articles', description: '浏览实践投稿动态' },
          { name: '发新动态', short_name: '发帖', url: '/forum', description: '进入交流社区发帖' }
        ],
        screenshots: [
          { src: 'pwa-mobile-screenshot.png', sizes: '375x812', type: 'image/png', form_factor: 'narrow', label: '移动端首页' },
          { src: 'pwa-desktop-screenshot.png', sizes: '1280x800', type: 'image/png', form_factor: 'wide', label: '桌面端首页' }
        ]
      },
      // injectManifest 模式下 runtimeCaching 配置不生效，
      // 运行时缓存（Supabase API / 同域图片 / 导航兜底）统一在 src/sw.js 手动 registerRoute。
      workbox: {
        /* 2026-12-03：去掉 png；并关闭 includeManifestIcons，避免插件仍把
           4 个 PWA 图标塞回预缓存。 */
        globPatterns: ['**/*.{js,css,html,svg,woff2,ico}']
      }
    })
  ],
  server: {
    host: '127.0.0.1',
    port: 5180
  },
  build: {
    target: 'es2020',
    /* 手动分包：此前是单包 510KB（gzip 179KB），任何一次改文案都会让整包哈希失效，
       用户回访要重下全部 JS。按"变化频率"切开：
         vue    框架与路由 —— 除非升级框架，否则永不变
         icons  图标集     —— 只有新增图标才变
         supabase 客户端   —— 随依赖升级才变
       业务代码留在 index，改页面只影响它自己。 */
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return
          if (id.includes('@supabase') || id.includes('postgrest')) return 'supabase'
          if (id.includes('lucide-vue-next')) return 'icons'
          if (id.includes('/vue/') || id.includes('@vue/') || id.includes('vue-router') || id.includes('pinia')) {
            return 'vue'
          }
          return 'vendor'
        }
      }
    },
    // 单块上限 500KB 的告警在分包后应该自然消失；留 600 只是防止依赖变大时又炸
    chunkSizeWarningLimit: 600
  }
})
