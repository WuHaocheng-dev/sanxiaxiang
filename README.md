# 三下乡全国大学生实践交流平台

> 面向全国大学生暑期"三下乡"社会实践团队的公益交流平台。
> 技术栈：Vue 3 + Vite · Supabase（PostgreSQL / Auth / Storage / RLS）· Cloudflare Pages · 免费 AI API。
> 全部依赖免费公益额度运行，零现金启动。

---

## 当前状态（v0.4 MVP）

- **10 个业务模块全部实现**：home / articles / gallery / practices / forum / resources / dashboard / teams / profile / ai。
- **数据库 19 张表**，RLS + CHECK + UNIQUE + 触发器齐备；schema.sql 可一次性粘贴执行。
- **PWA 离线队列 / 弱网兜底 / 安全头 / 图片压缩** 已落地。
- **MVP 硬上线死线：2026-11-04**——先交付"列表浏览 + 提交表单 + 后台审核"三页；无账号体系，提交 = 团队名称 + 可选联系方式。
- **待用户操作入口**：[`docs/SUPABASE_SETUP.md`](./docs/SUPABASE_SETUP.md)（云账号开通）+ [`docs/LAUNCH_CHECKLIST.md`](./docs/LAUNCH_CHECKLIST.md)（一站式打勾清单）。

---

## 目录结构

```
sanxiaxiang-platform/
├── docs/                                  # 架构、安全、部署、运营文档
│   ├── ARCHITECTURE.md                    # 四层金字塔架构 + Mermaid 图
│   ├── SECURITY.md                        # CSP/RLS/限流/审核流/信誉分/合规
│   ├── DEPLOY.md                          # Cloudflare Pages/R2/Functions/备份
│   ├── SUPABASE_SETUP.md                  # 云账号开通 12 步
│   ├── LAUNCH_CHECKLIST.md                # ⭐ 上线打勾清单（一站式）
│   ├── FUNCTIONAL_DESIGN.md               # 功能设计对照
│   ├── OPERATIONS.md                      # 日常运营手册
│   ├── ai-integration.md                  # AI 代理接入说明
│   ├── architecture-diagram.html          # 浏览器可直接打开的架构图
│   └── functional-design.html             # 功能设计可视化
├── web/                                   # Vue 3 前端工程
│   └── src/modules/
│       ├── home/         articles/       gallery/       practices/
│       ├── forum/       resources/      dashboard/     teams/
│       ├── profile/    ai/
├── supabase/
│   ├── schema.sql                          # 19 张表 + RLS + 触发器
│   └── backup/pg_dump.sh                   # 本地备份脚本
├── functions/api/                          # Cloudflare Pages Functions
│   ├── submit-post.js                      # 发帖提交入口
│   └── submit-practice.js                  # 实践档案提交入口
├── ai-proxy/                               # AI 代理（Worker / Vercel 双部署）
│   ├── worker.js
│   └── vercel/api/ai.js
├── docs/backup-workflow.example.yml       # 每周自动 pg_dump 示例（按需在 GitHub 网页新建）
└── materials/                             # 实践材料 / 稿件（59 文件）
```

> **素材说明**：`materials/10-图片素材/`（49 个文件 / 约 536MB 原始图）不入版本库——单张最大 25MB，会拖慢克隆。
> 原图仅本地保留，用于生成 400/800/1600w webp 分档图；项目外备份在 `../_sanxiaxiang-原图备份/`。

---

## 快速开始

### 1. 首次开通云资源（必须本人操作）

按 [`docs/LAUNCH_CHECKLIST.md`](./docs/LAUNCH_CHECKLIST.md) 走 6 组打勾项，预计 1–1.5 小时。

### 2. 本地开发

```powershell
cd web
npm install
npm run dev          # http://localhost:5173
```

`.env` 模板见 `web/.env.example`。

### 3. 构建与测试

```powershell
cd web
npm run build         # 产物输出 dist/
npx playwright test   # 全量端到端测试
```

> **发版前必跑一次** `npm run sitemap`：它会从线上库拉已发布的档案 / 队伍 / 需求 / 文章，
> 重写 `web/public/sitemap.xml` 与 `robots.txt`（22 条起，随内容增长）。
> 不跑的话，新档案不会进搜索引擎，而 sitemap 会一直是上次的旧快照。
> 换域名时用 `node ../scripts/gen-sitemap.mjs --base https://新域名`，一次把两个文件改对。
>
> `npm run build` 已自动执行 `scripts/prerender.mjs`：为每条已发布内容生成
> `dist/<栏目>/<id>/index.html`（真实标题 / 描述 / OG 卡 / 正文 / JSON-LD），
> 爬虫和微信分享卡拿到的不再是空壳。拉取失败只会告警跳过，不会阻塞发版。

### 4. 上线

```powershell
git push origin main
# Cloudflare Pages 自动构建并发布到 https://<project>.pages.dev
```

---

## 文档索引

| 文档 | 用途 |
| --- | --- |
| [docs/LAUNCH_CHECKLIST.md](./docs/LAUNCH_CHECKLIST.md) | ⭐ 上线打勾清单（一站式） |
| [docs/SUPABASE_SETUP.md](./docs/SUPABASE_SETUP.md) | Supabase / R2 / Pages 云账号开通 |
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) | 分层架构、模块约定、零成本额度表 |
| [docs/SECURITY.md](./docs/SECURITY.md) | CSP、RLS、限流、UGC 审核、举报闭环、合规 |
| [docs/DEPLOY.md](./docs/DEPLOY.md) | 托管对比、R2 扩容、Functions、备份自动化 |
| [docs/FUNCTIONAL_DESIGN.md](./docs/FUNCTIONAL_DESIGN.md) | 功能清单与优先级 |
| [docs/OPERATIONS.md](./docs/OPERATIONS.md) | 日常运营、审核值班、内容更新 |
| [docs/ai-integration.md](./docs/ai-integration.md) | AI 代理接入与多厂商切换 |
| [docs/architecture-diagram.html](./docs/architecture-diagram.html) | 可视化架构图（双击浏览器打开） |

---

## 当前产品原则

- **不做管理系统**：官方"创青春"承担报备/审核/立项，本平台只做"经验记录、连接、复用"。
- **登录制**：邮箱 + 密码账号（Supabase Auth），浏览公开内容免登录；自助注册默认关闭，账号由管理员开通。
- **混合审核**：社区动态与回帖「先发后审」——发布后立即公开，敏感词前置、人工抽检、举报下架与每日额度兜底；实践档案「先审后发」——审核通过后展示；队伍资料与乡约需求发布后展示，单独标注真实性核验状态。
- **校内试点**：当前使用 `*.pages.dev` 免费子域，尚未完成 ICP/公安备案，不对外宣称为已上线正式服务。
- **移动优先、弱网可用**：列表浏览、提交、审核台三端可用，其余模块按真实使用数据再投入。

---

## 红线

- 不硬编码任何真实密钥；service_role 只放 Cloudflare Pages 加密环境变量。
- `.env` 不入库；`.env.example` 才入库。
- 试点期不接付费服务；任何额度触顶先切免费备选厂商。
