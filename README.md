<div align="center">

# 萤火·乡土青行

### 面向大学生“三下乡”社会实践的开源协作与交流平台

[![License: MIT + Attribution](https://img.shields.io/badge/license-MIT%2BAttribution-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](https://nodejs.org/)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](./CONTRIBUTING.md)
[![GitHub stars](https://img.shields.io/github/stars/WuHaocheng-dev/sanxiaxiang?style=social)](https://github.com/WuHaocheng-dev/sanxiaxiang/stargazers)

[在线演示](https://sanxiaxiang-team.pages.dev) · [功能与数据库文档](./docs/DATABASE.md) · [部署指南](./docs/DEPLOY.md) · [贡献指南](./CONTRIBUTING.md)

</div>

---

## 项目简介

**萤火·乡土青行**是一个面向全国大学生暑期“三下乡”社会实践团队的**公益交流与协作平台**。它把实践档案、组队招募、需求对接、社区讨论、成果展示、资料库、导师对接、实名认证与内容审核整合到一起，并内置了覆盖四六级、计算机等级、教资、考研、考公、财会、法律、医学、金融等方向的**考证/升学/就业官方网址导航**。

项目采用「前端静态站 + 边缘函数 + 托管数据库」的轻量架构，可基于免费额度运行，无需自建服务器；未配置后端时会自动使用内置模拟数据，方便直接体验与二次开发。

> 本项目是学生自发的学习与实践作品，**与任何政府部门、高校或“三下乡”官方组织无隶属关系**；线上数据均为演示或试点数据。

---

## 功能特性

- **实践档案**：团队实践项目、图文记录、产出物与“踩坑经验”沉淀。
- **组队与需求（乡约）**：发布/认领实践需求、团队招募，联系方式按权限受控展示。
- **交流社区**：发帖、评论、点赞、收藏、关注、举报；敏感词过滤、发帖额度与人工审核。
- **成果展厅 / 资料库 / 数据看板**：作品展示、资料下载与公开统计。
- **导师与私信**：导师申请、站内私信、学校邮箱认证与实名认证。
- **考证导航**：9 大分类、26+ 个官方报名/查询入口，支持关键词搜索与分类筛选，数据为纯静态文件，可自行增删。
- **校园查询**：内置内蒙古科技大学 52 条教务、评奖、选课、入党、办事、考研等官方流程与经验词条，支持全文搜索、分类筛选与原文出处跳转（数据见 `src/data/campusGuide.json`，可替换为其他学校）。
- **多端适配**：响应式 Web、PWA 离线缓存；可选 Electron 桌面壳与微信小程序。
- **安全与治理**：数据库行级安全（RLS）、服务端 JWT 校验、IP 限流、Origin 校验、操作审计与内容审核流。

---

## 技术栈

| 层 | 技术 |
| --- | --- |
| 前端框架 | Vue 3、Vite、Vue Router、Pinia |
| 样式与 PWA | 原生 CSS、vite-plugin-pwa（Workbox 离线缓存） |
| 后端 / 数据库 | Supabase（PostgreSQL、Auth、Storage、RLS、RPC/触发器） |
| 边缘接口 | Cloudflare Pages Functions（限流、邮件、代理、认证等） |
| 可选端 | Electron 桌面壳、Capacitor Android、微信小程序 |
| 测试 | Playwright E2E、Node 脚本校验 |
| 部署 | Cloudflare Pages、GitHub Actions（备份/定时任务） |

数据库约 **46 张业务表、160+ 条 RLS 策略、80+ 个函数、29 个触发器**，完整结构与迁移顺序见 [**docs/DATABASE.md**](./docs/DATABASE.md)。

---

## 系统架构

```
浏览器 / PWA / 桌面壳 / 小程序
          │  HTTPS
          ▼
Cloudflare Pages（静态资源 + Pages Functions 边缘接口）
          │  JWT 校验 · Origin 校验 · IP 限流 · 邮件/代理
          ▼
Supabase（PostgreSQL + Auth + Storage + RLS + 数据库函数/触发器）
```

前端在缺少 Supabase 环境变量时回退到本地模拟数据源；配置后切换为真实数据模式。

---

## 快速开始

### 环境要求

- Node.js **20+**（推荐 22 LTS 或更高）
- npm 10+（也可使用 pnpm / yarn）
- 可选：一个 Supabase 项目（不配置也能以 mock 模式运行）

### 1. 克隆与安装

```bash
git clone https://github.com/WuHaocheng-dev/sanxiaxiang.git
cd sanxiaxiang/web
npm install
```

### 2. 配置环境变量

```bash
cp .env.example .env
```

至少填写：

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-public-key
```

> `VITE_SUPABASE_ANON_KEY` 是可公开的前端密钥，数据安全由 RLS 与服务端校验保证。**切勿**把 `service_role`、数据库密码、Cloudflare Token、邮件密钥等服务端密钥放进 `VITE_` 变量或提交到仓库。

完整变量见 [`web/.env.example`](./web/.env.example) 与根目录 [`.env.cf.example`](./.env.cf.example)。

### 3. 启动开发服务器

```bash
npm run dev
```

默认访问 Vite 输出的本地地址（通常为 `http://localhost:5173`）。

### 4. 构建与测试

```bash
npm run build     # 构建 + 预渲染，产物在 web/dist
npm run preview    # 本地预览生产构建
npm test          # Playwright 端到端测试（首次需 npx playwright install）
```

---

## 数据库初始化

数据库使用 Supabase PostgreSQL，脚本位于 `supabase/`：

- `schema.sql`：核心基线（表、RLS、触发器）。
- `migrate_YYYYMMDD_*.sql`：按日期递增的增量迁移。
- `apply_all_20261029.sql`：2026-10-29 当天变更的合并快照。

推荐在空库上先执行 `schema.sql`，再按文件名顺序执行 `migrate_*.sql`；若某条语句提示“已存在”，说明该变更已包含在基线或更早迁移中，跳过即可。

详细的建库顺序、表分组、RLS 模型、存储桶、认证配置、种子数据与备份方法见 [**docs/DATABASE.md**](./docs/DATABASE.md)。

---

## 部署

1. 构建目录设为 `web/dist`，构建命令在 `web/` 下执行 `npm run build`。
2. `functions/` 会作为 Cloudflare Pages Functions 自动部署。
3. 在 Pages 环境变量中配置 `SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY` 等（服务端密钥仅放云端，不要进前端）。
4. 可选绑定 KV 命名空间用于限流与敏感词热更新。

完整步骤、自定义域名、管理员登录与自动备份见 [**docs/DEPLOY.md**](./docs/DEPLOY.md)。

---

## 目录结构

```
sanxiaxiang/
├── web/                  # Vue 3 前端（主要开发目录）
│   ├── src/modules/      # 各业务模块（home/forum/teams/cert ...）
│   ├── src/data/         # 静态数据（如考证导航 certLinks.js）
│   ├── src/utils/        # 图片 CDN、隐私脱敏、API 封装等
│   ├── public/           # 静态资源、_headers、_redirects
│   └── tests/            # Playwright E2E
├── functions/            # Cloudflare Pages Functions
├── supabase/             # 数据库基线、增量迁移、备份脚本
├── scripts/              # 构建/部署/校验/种子等脚本
├── desktop/              # 可选 Electron 桌面壳
├── miniprogram/          # 可选微信小程序
├── ai-proxy/             # 可选 AI 代理（Worker / Vercel）
└── docs/                 # 架构、部署、数据库、安全等文档
```

---

## 路线图（可选贡献方向）

- 考证库按专业/年级细分，并支持后台可编辑的检索表。
- 实践档案与成果的多端同步、图片懒加载与 CDN 兜底继续优化。
- 更完善的消息通知、审核工作台与数据看板。
- 补充单元测试、国际化与无障碍支持。

欢迎在 [Issues](https://github.com/WuHaocheng-dev/sanxiaxiang/issues) 讨论或提交 PR。

---

## 参与贡献

提交前请阅读 [**CONTRIBUTING.md**](./CONTRIBUTING.md)。本项目采用约定式提交信息（`feat:` / `fix:` / `docs:` / `refactor:` / `chore:`），数据库变更请新增带日期的增量迁移。

---

## 许可与署名

本项目采用 **MIT 许可 + 额外署名要求**，完整文本见 [**LICENSE**](./LICENSE)，引用格式见 [**CITATION.cff**](./CITATION.cff)。

- 个人学习、研究与非商业用途可自由使用、修改与分发，但需保留版权与许可声明。
- **任何商业用途**（付费产品、SaaS、外包交付、商业化运营、盈利性服务等），或用于**竞赛、评奖、申报、路演、公开评比**时，必须在作品显著位置（关于页、文档、官网、答辩/申报材料等）注明本项目名称、仓库地址，以及你的作品是“基于本项目构建”还是“受其启发”。
- 第三方网站、商标、考试入口与素材归各自权利人所有；考证导航仅为公开网址整理，不代表对应考试机构。

具体署名位置与可直接复制的模板见 [**ATTRIBUTION.md**](./ATTRIBUTION.md)。

---

## 致谢

感谢所有参与三下乡实践、开源社区与 Supabase / Vue / Cloudflare 生态的贡献者。本项目的功能设计参考了志愿服务、社区治理与高校实践类产品的公开实践，在此一并致谢。
