# 萤火·乡土青行 · 大学生三下乡实践交流平台

> 面向全国大学生暑期“三下乡”社会实践团队的**公益交流与协作平台**。
> 提供实践档案、组队、需求对接、实践动态、交流社区、成果展厅、资料库、导师对接、实名认证、内容审核与**大学生考证/升学/就业导航**等功能。
>
> 技术栈：Vue 3 + Vite + Pinia + Vue Router + PWA · Supabase（PostgreSQL / Auth / Storage / RLS）· Cloudflare Pages Functions。
> 全部可基于免费额度运行，无需自建服务器。

> 本项目是学生自发的学习与实践作品，**与任何政府部门、高校或“三下乡”官方组织无隶属关系**；线上数据均为演示/试点数据。

---

## 功能一览

- **实践档案**：团队实践成果、图文记录、经验沉淀与踩坑库。
- **组队与需求（乡约）**：发布/认领实践需求、团队招募、联系方式受控展示。
- **交流社区**：发帖、评论、点赞、收藏、关注、举报；敏感词过滤、发帖额度与人工审核。
- **成果展厅 / 资料库 / 数据看板**：作品展示、资料下载、公开统计。
- **导师与私信**：导师申请、站内私信、学校邮箱认证与实名认证。
- **考证导航**：四六级、计算机等级、教资、考研、考公、财会、法律、医学、金融等官方报名/查询入口的可搜索数据库（纯静态，可自行增删）。
- **多端**：响应式 Web（含 PWA 离线缓存）、可选 Electron 桌面壳、可选微信小程序。

---

## 技术架构

```
浏览器 / PWA / 桌面壳 / 小程序
        │  HTTPS
        ▼
Cloudflare Pages（静态资源 + Pages Functions 边缘接口）
        │  服务端 JWT 校验、限流、Origin 校验、邮件/代理等
        ▼
Supabase（PostgreSQL + Auth + Storage + 行级安全 RLS + 数据库函数/触发器）
```

前端在未配置 Supabase 时会回退到内置本地模拟数据，便于直接体验界面；配置后切换为真实数据模式。

详细架构见 [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md)，数据库设计与初始化见 [`docs/DATABASE.md`](./docs/DATABASE.md)。

---

## 快速开始

### 环境要求

- Node.js **20+**（推荐 22 LTS 或更高）
- npm 10+（或 pnpm/yarn 均可）
- 可选：一个 Supabase 项目（不配置也能以 mock 模式运行）

### 1. 克隆并安装依赖

```bash
git clone https://github.com/<your-name>/sanxiaxiang.git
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

> `VITE_SUPABASE_ANON_KEY` 是前端公开密钥，本身设计为可暴露在浏览器中；真正的数据安全由数据库 RLS 与服务端校验保证。**切勿**把 `service_role` 密钥、数据库密码、Cloudflare Token、邮件密钥等服务端密钥放进 `VITE_` 变量或提交到仓库。

其余变量（AI 代理、管理令牌、Supabase 代理等）均为可选项，见 [`web/.env.example`](./web/.env.example)。

### 3. 启动开发服务器

```bash
npm run dev
```

默认访问 Vite 输出的本地地址（通常为 `http://localhost:5173`）。

### 4. 构建与测试

```bash
npm run build      # 类型/构建 + 预渲染，产物在 web/dist
npm run preview    # 本地预览生产构建
npm test           # Playwright 端到端测试（需先安装浏览器：npx playwright install）
```

---

## 数据库初始化

数据库使用 Supabase PostgreSQL，包含约 46 张业务表、160+ 条 RLS 策略、80+ 个数据库函数与若干触发器。

完整步骤（建库、迁移顺序、存储桶、认证配置、种子数据、备份）见 **[`docs/DATABASE.md`](./docs/DATABASE.md)**。

---

## 部署

项目可部署到 Cloudflare Pages：

1. 构建目录设为 `web/dist`，构建命令 `npm run build`（在 `web/` 下）。
2. `functions/` 目录会作为 Pages Functions 自动部署。
3. 在 Pages 项目设置中配置所需环境变量（参考根目录 `.env.cf.example`）。
4. 前端所需的 Supabase 变量使用 `VITE_` 前缀；服务端密钥（如 `SUPABASE_SERVICE_ROLE_KEY`、邮件密钥等）只配置在 Cloudflare 环境变量中，不要写入前端。

更详细的部署与自定义域名说明见 [`docs/DEPLOY.md`](./docs/DEPLOY.md) 与 [`docs/CLOUDFLARE_DEPLOY.md`](./docs/CLOUDFLARE_DEPLOY.md)。

> 仓库中的 `scripts/deploy-cf.mjs` 等脚本是原作者的一键发布工具，依赖其本地密钥管理方式；二次开发者可直接使用 Cloudflare 控制台或 Wrangler，不必使用这些脚本。

---

## 目录结构

```
sanxiaxiang/
├── web/                     # Vue 3 前端（主要开发目录）
│   ├── src/
│   │   ├── modules/         # 各业务模块（home/forum/teams/cert ...）
│   │   ├── components/      # 通用组件
│   │   ├── data/            # 静态数据（如考证导航 certLinks.js）
│   │   ├── utils/           # 工具（图片 CDN、隐私脱敏、API 封装等）
│   │   └── sw.js            # PWA Service Worker
│   ├── public/              # 静态资源、_headers、_redirects
│   └── tests/                # Playwright E2E
├── functions/               # Cloudflare Pages Functions（边缘接口）
│   └── api/                 # 发帖、认证、限流、邮件、代理等
├── supabase/                # 数据库基线、增量迁移、备份脚本
├── scripts/                 # 构建/部署/校验/种子等脚本
├── desktop/                # 可选 Electron 桌面壳
├── miniprogram/            # 可选微信小程序
├── ai-proxy/                # 可选 AI 代理（Cloudflare Worker / Vercel）
├── docs/                    # 架构、部署、安全、数据库等文档
└── package.json             # 根级脚本（转发到 web/）
```

---

## 安全说明

- 仓库**不包含**任何真实密钥、用户数据或个人隐私信息；`.env`、`.env.cf`、本地密钥仓等均被 `.gitignore` 忽略。
- 前端只使用可公开的 `anon key`；`service_role`、数据库密码、第三方邮件/AI/云厂商密钥只能存在于服务端环境。
- 所有写操作在数据库层通过 RLS、配额函数与触发器兜底；边缘函数额外做 Origin 校验、限流与 JWT 身份解析。
- 若你发现任何密钥被误提交，请**立即轮换该密钥**，并从历史中清除（参见 GitHub 文档）。

---

## 参与贡献

欢迎 Issue 与 Pull Request。提交前请阅读 [`CONTRIBUTING.md`](./CONTRIBUTING.md)。

---

## 许可

本项目以 [MIT License](./LICENSE) 开源。你可以自由使用、修改与分发，但需保留原始版权与许可声明。

> 项目中引用的第三方网站、商标与数据归各自权利人所有；考证入口仅为公开网址导航，不代表对应考试机构。
