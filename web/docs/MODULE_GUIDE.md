# MODULE_GUIDE —— 三下乡平台前端模块开发契约

> 本文档是后续所有并行模块开发者的**唯一契约**。新模块、新领域、新数据文件必须严格遵循本规范，
> 不得修改共享文件（`src/router/index.js`、`src/services/api.js`、`src/App.vue`、`src/styles/theme.css`）。

项目根目录：`web/`（下文相对路径均相对 `web/`）。

---

## 1. 技术栈与目录约定

- Vue 3（`<script setup>` SFC）+ Vite + vue-router 4 + Pinia
- 数据层：`@supabase/supabase-js`（远端模式自动启用）
- PWA：vite-plugin-pwa（injectManifest，自定义 SW 在 `src/sw.js`）
- **不引入大型 UI 库 / 图表库**：组件手写，图表用纯 CSS/SVG。
- 移动优先；字体系统栈；所有颜色只准引用 `theme.css` 的 CSS 变量。

```
web/
├── index.html                 # SEO head（勿删 meta / og 标签）
├── vite.config.js             # 勿改
├── public/
│   ├── _headers               # Cloudflare Pages 安全响应头
│   ├── robots.txt / sitemap.xml
│   ├── favicon.svg / pwa-192x192.png / pwa-512x512.png
├── src/
│   ├── main.js                # 入口，勿改
│   ├── App.vue                # 全局布局：顶导航 + 抽屉 + 页脚，勿改
│   ├── sw.js                  # Service Worker（含 message 占位）
│   ├── router/index.js         # 自动聚合模块路由，勿改
│   ├── styles/theme.css       # 主题变量与通用类，勿改
│   ├── views/NotFound.vue     # 兜底「模块建设中」页
│   ├── modules/<moduleId>/   # ★ 你要新增的模块都在这里
│   ├── services/
│   │   ├── api.js             # 领域聚合器，勿改
│   │   ├── internal.js       # 内部共享层（supabase 客户端 / 容错数据加载），勿改
│   │   └── domains/<domain>.js# ★ 你要新增的数据领域放这里
│   ├── data/*.json            # 本地示例数据（后续由专职 agent 用真实内容覆盖）
│   └── utils/
│       ├── offline.js         # 弱网操作队列
│       └── bus.js             # 轻量事件总线
├── tests/smoke.spec.js
└── docs/MODULE_GUIDE.md       # 本文档
```

---

## 2. 模块注册表机制（新增模块只加目录，不动共享文件）

每个模块就是 `src/modules/<moduleId>/` 下的一个目录，必须包含 `index.js`：

```js
// src/modules/gallery/index.js
import GalleryView from './GalleryView.vue'

export default {
  id: 'gallery',          // 唯一英文标识，与目录名一致
  name: '成果展厅',
  icon: '🖼️',
  order: 20,              // 排序，数字越小越靠前（home=0, articles=10）
  navTitle: '成果展厅',    // 顶导航显示名；不需要进导航的模块给 null
  routes: [
    {
      path: '/gallery',
      name: 'gallery',
      component: GalleryView,
      meta: { title: '成果展厅' }   // 自动拼接为「标题 · 萤火·乡土青行」
    }
    // 需要详情页就再加 { path: '/gallery/:id', ... }
  ]
}
```

`src/router/index.js` 通过
`import.meta.glob('../modules/*/index.js', { eager: true })` **自动发现并注册**全部模块，
顶导航 `App.vue` 也自动聚合 `navTitle`。**你永远不需要改 router。**

### 新增一个模块的分步清单

1. 新建 `src/modules/<moduleId>/` 目录。
2. 写 `index.js`（照上面模板）+ 页面组件 `<ModuleId>View.vue`（可拆 `components/` 子组件）。
3. 在 `src/services/domains/` 写对应领域（见 §3）；若纯展示可用已有 domain 方法。
4. 需要示例数据时在 `src/data/<domain>.json` 新增文件（schema 见 §4）。
5. `npm run build` 必须通过；`npm run dev` 打开页面自测。
6. 冒烟测试在 `tests/smoke.spec.js` 追加你的关键路径断言（不删既有用例）。

---

## 3. 数据层：动态领域聚合器（页面组件唯一允许的数据入口）

**铁律：页面组件只准 `import api from '../../services/api.js'`，禁止直接 import `src/data/*.json`。**

### 3.1 工作机制

`src/services/api.js` 用
`import.meta.glob('./domains/*.js', { eager: true, import: 'default' })`
把 `domains/` 下每个领域文件导出的方法对象 `Object.assign` 合并为一个 `api` 对象。
你在 `domains/` 下**新建文件即自动注册**，无需改 api.js。

### 3.2 双模式

- 环境变量 `VITE_SUPABASE_URL` 与 `VITE_SUPABASE_ANON_KEY` 都存在 → 自动走 supabase-js 真实表；
- 任一缺失 → 自动回退内存数据源（读 `src/data/*.json`，模拟 200ms 异步）。
- 页面组件**不感知**当前是哪种模式，只调 `api.xxx()`。

### 3.3 已有领域方法清单

| 领域文件 | 方法 | 说明 |
|---|---|---|
| `domains/articles.js` | `getArticles({page,size,category,keyword})` | 返回 `{ list, total }` |
| | `getArticle(id)` | 单篇详情 |
| `domains/stats.js` | `getStats()` | `{volunteerHours,teams,provinces,articlesCount,mediaCount,galleryCount}` |
| `domains/kb.js` | `getKb()` | 知识问答列表 |
| `domains/gallery.js` | `getGallery()` | 展厅列表 |
| `domains/resources.js` | `getResources()` | 资料库列表 |
| `domains/forum.js` | `getForumPosts()` / `getForumPost(id)` | 帖子列表 / 详情 |
| | `createForumPost(payload)` | 发帖 |
| | `likeThread(id)` / `collectThread(id)` / `followAuthor(author)` / `reportThread(id,reason)` | 基础交互（mock，写 localStorage） |

### 3.4 如何写一个新领域（示例：teams）

```js
// src/services/domains/teams.js
import { supabase, getData, remoteOrLocal } from '../internal.js'

export default {
  // 远端模式查 teams 表；本地模式容错读 src/data/teams.json（缺失返回 []）
  getTeams() {
    return remoteOrLocal(
      () => supabase.from('teams').select('*').order('id', { ascending: false }),
      () => getData('teams', [])
    )
  },
  getEvents() {
    return remoteOrLocal(
      () => supabase.from('events').select('*').order('date', { ascending: false }),
      () => getData('events', [])
    )
  }
}
```

要点：
- 一律借助 `internal.js` 的 `remoteOrLocal / getData / supabase`，不要自己 new supabase 客户端。
- `getData(key, fallback)` 自带容错：JSON 文件缺失或为空时返回 fallback（列表类给 `[]`，对象类给 `{}`），页面不报错。后续 `teams.json / events.json / badges.json / map.json` 等新数据文件同理读取。
- 远端表名约定 = 领域名（`teams`、`events`、`forum`…）。

### 3.5 页面组件调用示例

```vue
<script setup>
import { ref, onMounted } from 'vue'
import api from '../../services/api.js'

const list = ref([])
onMounted(async () => {
  const { list: rows } = await api.getArticles({ page: 1, size: 6 })
  list.value = rows
})
</script>
```

---

## 4. 数据 Schema 全表（src/data/*.json）

字段必须与下列完全一致，后续专职 agent 会用真实内容覆盖：

```ts
// articles.json
{ id:number, title:string, summary:string, content:string, // content 以 \n 分段
  author:string, date:"YYYY-MM-DD", category:string, tags:string[], cover:string, source:string }[]

// gallery.json
{ id:number, title:string, image:string, thumb:string, caption:string,
  date:"YYYY-MM-DD", category:string }[]

// resources.json
{ id:number, title:string, type:string, file:string, size:string,
  desc:string, tags:string[], download:string }[]

// forum.json
{ id:number, title:string, content:string, author:string, date:"YYYY-MM-DD",
  replies:{ id:number, author:string, content:string, date:"YYYY-MM-DD" }[],
  status:"open"|"closed"|"pending" }[]

// stats.json（单对象）
{ volunteerHours:number, teams:number, provinces:number,
  articlesCount:number, mediaCount:number, galleryCount:number }

// kb.json
{ id:number, question:string, answer:string, tags:string[] }[]
```

<!--
  展厅图片分档规则（scripts/build-images.mjs，npm run build 前经 prebuild 钩子自动跑）：
  public/content/gallery/g01.jpg 原图保留不动 → public/content/gallery/build/ 生成
    g01-400w.jpg / g01-400w.webp（列表缩略图）
    g01-800w.jpg / g01-800w.webp（srcset 中档补充）
    g01-1600w.jpg / g01-1600w.webp（灯箱大图）
  页面侧：列表 400w webp + srcset(400w,800w)，灯箱 1600w webp；
  构建产物缺失时回退到 gallery.json 的 thumb/image 字段。
-->

---

## 5. 主题与响应式规范

### 5.1 CSS 变量（`src/styles/theme.css`，组件只准引用变量，禁止写死色值）

| 变量 | 值 | 用途 |
|---|---|---|
| `--c-red` | `#C8102E` | 中国红：主色、主按钮、强调 |
| `--c-red-dark` | `#9E0B23` | 按钮 hover |
| `--c-green` | `#2E5A43` | 山野绿：辅助色、标签、页脚 |
| `--c-gold` | `#E8A33D` | 苹果金：点缀高亮 |
| `--c-bg` | `#FAF7F2` | 米白底 |
| `--c-card` | `#FFFFFF` | 卡片底 |
| `--c-text` | `#2B2B2B` | 正文 |
| `--c-text-soft` | `#6B6B6B` | 次要文字 |
| `--c-line` | `#E8E2D8` | 分隔线 |

通用类已内置：`.container`（最大宽 1080 居中）、`.btn` / `.btn-ghost`、`.card`、`.tag`。

### 5.2 断点（移动优先，先写手机样式再媒体查询增强）

- 基线：手机（<640px）单列布局
- `min-width: 640px`：小平板
- `min-width: 768px`：平板（卡片双列、统计四列）
- `min-width: 1024px`：桌面（汉堡菜单自动展开为横向导航）

---

## 6. 命名约定

- 模块目录与 `id`：小写英文，如 `articles`、`gallery`。
- 组件文件：`PascalCase.vue`（`ArticleListView.vue`）；同目录子组件放 `components/`。
- 领域文件：小写英文 = 领域名（`forum.js`）。
- 路由 `name`：小驼峰（`article-detail`）。
- 样式：组件内一律 `<style scoped>`，类名小写连字符。

---

## 7. 弱网队列与事件总线（可选工具）

### 7.1 `src/utils/offline.js` —— 离线写操作队列（IndexedDB）

完整 API 与幂等/双轨重放约定见 **§11**；这里只列快速用法：

```js
import { enqueue, flush, isOffline, pendingCount, onStatusChange } from '../../utils/offline.js'

// 离线时把写操作持久化进 IndexedDB，联网自动按序重放（同 idempotencyKey 自动去重）
await enqueue({ type: 'forum.createPost', payload: { title: '…', content: '…' } })

// UI 显示「离线模式·已排队 N 条」
onStatusChange(({ offline, count }) => { /* 顶部状态条 */ })
```

重放路由：`flush()` 会查找 `window.__offlineHandlers[type]` 注册的处理函数；
新领域如需参与重放，在模块初始化时注册 `window.__offlineHandlers['forum.createPost'] = (payload) => api.createForumPost(payload)`。

### 7.2 `src/utils/bus.js` —— 轻量事件总线（mock 实时通知）

```js
import bus from '../../utils/bus.js'
const off = bus.on('notify', (msg) => toast(msg))
bus.emit('notify', '您有新回复')
// on 返回取消函数，组件卸载时调用 off()
```

---

## 8. PWA 与安全基线（已就绪，勿破坏）

- SW：`src/sw.js`（injectManifest）。已预留 `message` 事件监听与 `notificationclick` 注释占位；后续接真实推送时取消注释并扩展。
- 运行时缓存：supabase 接口 NetworkFirst，图片资源 StaleWhileRevalidate。
- `public/_headers`：CSP（`default-src 'self'`、img 仅 `self/data:/blob:`、frame-ancestors `none`）、X-Frame-Options DENY、nosniff、Referrer-Policy、Permissions-Policy。
- 环境变量样例见 `.env.example`；**严禁把真实密钥提交进仓库**。
- SEO：`index.html` 已含 title / description / og 标签；`public/robots.txt`、`public/sitemap.xml` 占位待集成阶段补全域名。

---

## 9. 验证命令（交付前必跑）

```powershell
npm run build          # 必须通过
npm run dev            # 访问 http://127.0.0.1:5175 自测
npm run test           # Playwright 冒烟（不删既有用例，追加你的）
node scripts/check-offline.mjs   # 离线队列幂等端到端测试
```

红线：只写 `web/` 目录；不硬编码密钥；不引入付费服务；不改动 §1 标注「勿改」的共享文件。

---

## 10. 移动原生范式（大学生以手机为主）

- **导航**：<1024px 底部固定 Tab 栏（≤5 主入口：首页/实践档案/社区/展厅/我的），其余模块自动进「更多」抽屉（注册表 glob 自动聚合）；≥1024px 左侧固定侧栏列出全部模块。
- **触控**：`--touch-target: 44px`，按钮/导航/列表项触控区一律 ≥44px；Tab 栏高 56px 并加 `env(safe-area-inset-bottom)`。
- **返回顶部**：全局悬浮按钮，滚动超 400px 出现，右下固定。
- **卡片流**：首页快捷入口移动端横向滑动（scroll-snap）；文章列表桌面 3 列、移动单列，整卡可点。
- **阅读排版**：详情正文 ≥15px、行高 1.7。

## 11. 离线工程铁律（IndexedDB 队列）

`src/utils/offline.js`（API 全部为异步 Promise，localStorage 已升级 IndexedDB，重启不丢）：

```js
import { enqueue, flush, pendingCount, isOffline, onStatusChange,
         saveDraft, loadDraft, clearDraft } from '@/utils/offline.js'

// 入队：payload.idempotencyKey 缺失时自动生成 UUID；同键重复入队自动去重
await enqueue({ type: 'forum.createPost', payload: { title, content } })

// UI 显示「离线模式·已排队 N 条」
onStatusChange(({ offline, count }) => { /* 顶部状态条 */ })

// 域层注册重放 handler（模块初始化时执行一次）
window.__offlineHandlers = window.__offlineHandlers || {}
window.__offlineHandlers['forum.createPost'] = (payload) => api.createForumPost(payload)

// 表单草稿（刷新不丢）
await saveDraft('forum:new', { title: '…' })
const d = await loadDraft('forum:new')
await clearDraft('forum:new')
```

- **双轨重放**：页面 `online` 事件自动 flush（Firefox/Safari 兜底）+ SW `sync` 事件（Chrome/Edge Background Sync）触发后向客户端发消息再 flush；单一队列来源，幂等键兜底防重。
- **凭证**：mock 无会话；真实模式每次 flush 的 handler 内必须先 `await supabase.auth.getSession()` 取新会话，不信任旧凭证。
- 端到端测试：`node scripts/check-offline.mjs`（CDP setOffline 模拟 → 断言入队去重 → 恢复在线 flush 无重复）。

## 12. 用户内容安全渲染（铁律）

任何用户生成内容（帖子/回帖/档案产出/踩坑）一律：

```vue
import RichText from '@/components/RichText.vue'
<RichText :text="post.content" />
```

`RichText` 内部走 `markdown-it` → `DOMPurify` 白名单消毒（`src/utils/markdown.js`）。**禁止 v-html 直出原文**。

## 13. 下拉刷新

`src/utils/pullrefresh.js`：

```js
import { onMounted, onUnmounted, ref } from 'vue'
import { setupPullRefresh } from '@/utils/pullrefresh.js'
const root = ref(null)
let stop = () => {}
onMounted(() => { stop = setupPullRefresh(root.value, { onRefresh: async () => await reload() }) })
onUnmounted(() => stop())
```

## 14. 行政区划级联（实践档案等表单）

`src/services/domains/regions.js`：`getRegions()` → `[{code,name,level,parent}]`（level: province/city/county，parent 为上级 code）；`getRegionName(code)` 查名。
组件 `src/components/RegionCascader.vue`：省-市-县三级级联，v-model 绑定最末级 code；数据缺失时自动回退普通文本输入。

```vue
import RegionCascader from '@/components/RegionCascader.vue'
<RegionCascader v-model="form.regionCode" />
```

## 15. PWA / iOS 约定

- manifest：start_url `/`、scope `/`、display standalone、theme `#C8102E`、background `#FAF7F2`；SW 已 `skipWaiting + clients.claim`。
- iOS 按二等公民设计：首页顶部可关闭提示条（Safari 分享→添加到主屏幕）；弱网队列仅在线时自动补发，不假装两端一致。
- `public/_headers`：HTML 文档 `Cache-Control: no-cache`（防旧 HTML 引用新 JS 哈希白屏），其余安全头见 §8。
