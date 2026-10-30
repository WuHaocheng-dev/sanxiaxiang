# 三下乡全国大学生实践交流平台 · 架构设计（ARCHITECTURE）

> 版本：v0.3（试点版）　最后更新：2026-10-28
> 技术栈：Vue 3 + Vite · Supabase（PostgreSQL / Auth / Storage / RLS）· Cloudflare Pages · 免费 AI API
> 阅读对象：前端 / 后端 / 运维 / 指导老师评审

---

## 0. 平台定位（开篇必读）

**本平台不做管理系统。**

- 官方"创青春"系统承担：团队报备、校团委审核、立项审批、报备校验、证书发放。
- 本平台**刻意不做**：团队报备、立项审批、校团委审核流、打卡签到、信用时长结算。
- 本平台定位：**官方系统无法覆盖的那一层**——经验记录、队伍连接、产出复用。
- 核心价值：**"让每一次实践的经验，成为下一次实践的起点。"**

**P0 核心数据模型 = 实践档案（`practices` / `practice_outputs` / `practice_pitfalls`）**：
- 实践画像：学校 / 队伍 / 主题（支教/调研/助农/红色寻访/其他）/ 地区 / 服务对象 / 时长 / 人数。
- 可复用产出：教案、问卷、访谈提纲、宣传物料、安全预案。
- 踩坑记录：有效做法、无效做法、对接注意、物资经验。
- **免登录即可浏览已发布档案**；登录用户可创建并编辑自己的档案。

其余模块（articles / gallery / forum / resources / dashboard / ai / follows / favorites / teams / events / badges / reports / notifications / audit_logs）围绕实践档案做连接与放大，是 P1/P2，不是核心。

---

## 1. 设计目标与零成本原则

平台面向全国大学生暑期"三下乡"社会实践团队，需要：

1. **零现金启动**：学生项目无预算，全部依赖厂商免费公益额度。
2. **弱网可用**：下乡地点网络差，需 PWA 离线 + 骨架屏 + 懒加载。
3. **内容合规**：UGC（用户发帖）必须经过审核，前置 RLS + 后置关键词过滤。
4. **可水平扩展**：试点跑通后，能在不动代码的前提下切到付费层 / 校内服务器。

**申报口径（写进立项书与结题材料）**：

> 本试点阶段依托 Supabase、Cloudflare、Groq / 阿里云百炼等平台面向学生与开源项目的免费公益额度运行；待覆盖高校与团队规模扩大后，将对接高校信息化办公室算力资源与校团委专项经费支持，平滑迁移至校内私有部署。

---

## 2. 四层金字塔分层架构

自下而上共四层，每层只允许相邻层调用，禁止跨层直连。

```
┌──────────────────────────────────────────────────────────────┐
│  ④ 表现层 Presentation                                        │
│     PWA Service Worker · 移动优先响应式 · 骨架屏 / 懒加载     │
├──────────────────────────────────────────────────────────────┤
│  ③ 应用层 Application（Vue 3 模块化 SPA）                   │
│     home / articles / gallery / forum / resources /          │
│     dashboard / ai  ·  Pinia  ·  vue-router  · services/api.js│
├──────────────────────────────────────────────────────────────┤
│  ② 服务层 Service                                             │
│     Supabase Auth · AI 代理 Worker（隐藏 Key）· 限流中间件    │
├──────────────────────────────────────────────────────────────┤
│  ① 数据层 Data                                                │
│     Supabase PostgreSQL + RLS · Storage（公开图床/私有文件）│
└──────────────────────────────────────────────────────────────┘
```

### 2.1 ① 数据层（Data Layer）

| 组件 | 选型 | 职责 |
| --- | --- | --- |
| 关系数据库 | Supabase PostgreSQL（免费层 500MB） | 用户、帖子、回帖、点赞、资料、AI 对话记录 |
| 行级安全 | PostgreSQL RLS（Row Level Security） | 在数据库侧强制"匿名只读已发布 / 登录可写自己 / 管理员可审核" |
| 对象存储 | Supabase Storage（免费层 1GB） | `post-images`（公开读，图集）、`resource-files`（私有读，signed URL 下发） |
| 数据库扩展 | `pgcrypto`、触发器 | UUID 主键、`updated_at` 自动维护、点赞计数同步 |

> 全部表结构与 RLS 策略见 [`../supabase/schema.sql`](../supabase/schema.sql)，可一次性粘贴执行。

### 2.2 ② 服务层（Service Layer）

| 组件 | 选型 | 职责 |
| --- | --- | --- |
| 认证 | Supabase Auth（邮箱 magic link / 账密 / 可选 OAuth） | 签发 JWT，写入 `auth.uid()` 供 RLS 使用 |
| AI 代理 | Cloudflare Pages Functions（Worker）或 Vercel Serverless | **唯一持有 AI API Key 的地方**；前端只调自己的 `/api/ai` |
| 限流 | 前端节流（debounce） + RLS + Worker 层 IP 计数（KV） | 防止薅接口、防刷帖 |
| 邮件通知 | Supabase Auth 内置 / Resend 免费层 | 注册验证、审核结果通知 |

**为什么 AI Key 不能放前端？** 浏览器打包后任何人都能在 DevTools 看到 `VITE_AI_KEY`，会被刷爆额度。所以前端 → 自己的 Worker → AI 厂商，Key 只存在 Worker 环境变量里。

### 2.3 ③ 应用层（Application Layer）

Vue 3 + Vite SPA，按业务域拆模块，**模块名严格与前端目录一致**：

| 模块目录 | 路由 | 功能 |
| --- | --- | --- |
| `modules/home` | `/` | 首页 Banner、最新动态轮播、数据看板摘要 |
| `modules/articles` | `/articles` | 实践动态列表 + 详情（对应 `posts` 表 `category='article'`） |
| `modules/gallery` | `/gallery` | 成果展厅（`category='gallery'`，图为主） |
| `modules/forum` | `/forum` | 交流社区发帖/回帖/点赞（`category='forum'`） |
| `modules/resources` | `/resources` | 资料库下载（`resources` 表） |
| `modules/dashboard` | `/dashboard` | 数据看板：发帖量、活跃用户、热门关键词 |
| `modules/ai` | `/ai` | 智能助手：实践报告润色、推送选题、答疑 |

**模块注册表机制**（核心约定，前端必须照此实现）：

```js
// src/modules/registry.js
const modules = import.meta.glob('./modules/*/index.js', { eager: true });

export const moduleRegistry = Object.fromEntries(
  Object.entries(modules).map(([path, mod]) => {
    const name = path.match(/\.\/modules\/([^/]+)\//)[1];
    return [name, mod.default];   // default 需导出 { routes, navItem, store }
  })
);
```

这样新增模块只需在 `src/modules/` 下建目录，路由 / 导航 / Store 自动注册，不需要改主入口。

**状态管理**：Pinia，三个 store：
- `useAuthStore`：当前用户、登录态
- `usePostStore`：帖子列表、当前帖子、分页
- `useAppStore`：弱网标志、主题、未读通知

**双模式数据层 `services/api.js`**：

```js
// 默认走 Supabase；离线时回退到 localStorage 队列，联网后回放
import { createClient } from '@supabase/supabase-js';
const supabase = createClient(import.meta.env.VITE_SUPABASE_URL,
                               import.meta.env.VITE_SUPABASE_ANON_KEY);

export const api = {
  async listPosts({ page = 0, status = 'published' }) {
    const { data, error } = await supabase
      .from('posts')
      .select('*, author:profiles(username, avatar_url)')
      .eq('status', status)
      .order('created_at', { ascending: false })
      .range(page * 10, page * 10 + 9);
    if (error && !navigator.onLine) return api.offlineQueue.read('posts'); // 离线兜底
    if (error) throw error;
    return data;
  },
  // ...其他方法同构
};
```

### 2.4 ④ 表现层（Presentation Layer）

| 能力 | 实现 |
| --- | --- |
| PWA | `vite-plugin-pwa`，预缓存 App Shell，离线可读已浏览过的帖子 |
| 响应式 | 移动优先；`sm 640 / md 768 / lg 1024` 三档断点 |
| 弱网策略 | 骨架屏（`<PostSkeleton />`）、图片 `loading="lazy"`、IntersectionObserver 懒加载列表 |
| 主题 | 中国红 `#C8102E` + 山野绿 `#2E5A43` + 米白 `#FAF7F2`，呼应"三下乡"主题 |

---

## 3. 架构图（Mermaid）

### 3.1 分层与请求流

```mermaid
flowchart TB
    subgraph P["④ 表现层 PWA / Vue SPA"]
      H[home]
      A[articles]
      G[gallery]
      F[forum]
      R[resources]
      D[dashboard]
      AI[ai]
    end

    subgraph S["② 服务层"]
      AUTH[Supabase Auth<br/>JWT 签发]
      WORKER[Cloudflare Pages Function<br/>/api/ai 隐藏 Key + 限流]
    end

    subgraph D["① 数据层"]
      PG[(PostgreSQL<br/>+ RLS)]
      STOR[(Supabase Storage<br/>公开图床/私有文件)]
    end

    H & A & G & F & R & D --> AUTH
    H & A & G & F & R & D --> PG
    H & A & G & F & R & D --> STOR
    AI --> WORKER
    WORKER -.->|HTTPS| LLM[Groq / DeepSeek / 通义千问]
    PG --- RLS[(RLS Policies)]
```

### 3.2 模块依赖图

```mermaid
flowchart LR
  home --> articles
  home --> gallery
  articles --> profiles[(profiles 表)]
  gallery --> profiles
  forum --> posts[(posts 表)]
  forum --> replies[(post_replies)]
  forum --> likes[(likes)]
  resources --> resources_t[(resources 表)]
  dashboard --> posts
  dashboard --> replies
  ai --> worker[/Worker 代理/]
  auth[useAuthStore] -.-> home & articles & gallery & forum & resources & dashboard & ai
```

实线 = 直接读表 / 跳转；虚线 = 全局依赖。

---

## 4. 零成本额度对照表（试点期）

| 服务 | 免费额度 | 用途 | 来源 |
| --- | --- | --- | --- |
| Supabase | 500MB 库 / 1GB 存储 / 5 万 MAU / 5GB 出网，最多 2 个活跃项目，7 天不活动暂停 | 数据库 + Auth + Storage | https://supabase.com/pricing |
| Cloudflare Pages | 无限站点 / 无限请求 / 无限带宽；500 次构建/月；Functions 10 万次/日 | 静态托管 + AI 代理 | https://developers.cloudflare.com/pages/platform/limits/ |
| Groq（可选） | 30 请求/分；`llama-3.1-8b-instant` 1.44 万次/日 | AI 助手首选（速度快） | https://groq.com/pricing |
| 阿里云百炼（可选） | 新用户开通后 90 天内千万级 Token 免费额度 | 国内访问更稳的备选 | https://help.aliyun.com/zh/model-studio/model-pricing |
| DeepSeek（备选） | API 按量计费，新账户通常赠送少量体验金；无长期免费层 | 兜底备选 | https://api-docs.deepseek.com/quick_start/pricing |

> 所有额度数字会调整，**以官网为准**；试点期内任何一项超额，立刻切备选厂商，不影响可用性。

---

## 5. 关键非功能决策

1. **不引入后端框架**：Supabase 已经提供 Postgres + Auth + Storage，再写 Node 后端是重复造轮子。
2. **不引入 ORM**：直接用 supabase-js 查询构造器，免费层 QPS 不高，无需优化。
3. **不做实时通知**（v0.1）：Supabase Realtime 免费层有连接数限制，试点期用轮询 + 邮件通知即可。
4. **不做移动端 App**：PWA 已经够学生用，避免双端维护成本。
5. **数据库外键一律 `on delete cascade` 或 `set null`**：避免孤儿数据撑爆 500MB 配额。

---

## 6. 后续演进路线

| 阶段 | 触发条件 | 动作 |
| --- | --- | --- |
| v0.1 试点 | 单校 < 500 用户 | 全部免费层 |
| v0.2 扩校 | 月活接近 5 万 / 存储接近 1GB | Supabase 升 Pro（$25/月），或迁移到校内 PostgreSQL |
| v1.0 平台化 | 对接全国高校团委 | AI 代理切校内 GPU 服务器，Storage 切校内 OSS |
