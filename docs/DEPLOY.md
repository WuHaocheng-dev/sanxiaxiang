# 三下乡平台 · 部署方案（DEPLOY）

> 版本：v0.2　最后更新：2026-10-28
> 推荐路径：Cloudflare Pages（前端）+ Supabase（后端）+ Cloudflare R2（媒体扩容）+ 免费 AI API。

---

## 1. 静态托管方案对比

| 维度 | Cloudflare Pages（推荐） | Vercel | GitHub Pages |
| --- | --- | --- | --- |
| 免费额度 | **无限站点 / 无限请求 / 无限带宽**；500 次构建/月；Functions 10 万次/日 | 100GB 带宽/月；商用需付费 | 100GB 带宽/月；仅静态 |
| 构建命令 | `npm run build` | `npm run build` | 需 `gh-pages` 或 GitHub Actions |
| 输出目录 | `dist` | `dist` | `docs/` 或 `dist` |
| 自定义头文件 | 仓库根 `public/_headers` | `vercel.json` headers | 不支持（需 hack 404.html） |
| 自定义域名 | 免费，自动 HTTPS，最多 100 个 | 免费，自动 HTTPS | 免费，HTTPS |
| Serverless 函数 | Pages Functions（同仓库） | API Routes | 不支持 |
| 备案要求 | pages.dev 子域名 + 海外节点无需备案；绑定国内域名按工信部要求执行 | 同左 | 同左 |

**学生试点合规说明**：试点期默认使用 `*.pages.dev` 海外子域名，面向全国高校学生访问，不涉及经营性域名，**无需 ICP 备案**；正式上线或绑定 `.cn` 域名时，由校团委统一走高校备案流程。

---

## 2. Cloudflare Pages 部署步骤

1. 把代码推到 GitHub（或 Gitee）私有 / 公开仓库。
2. 登录 https://dash.cloudflare.com → Workers & Pages → Create → Pages → Connect to Git。
3. 选仓库，填写构建配置：
   - **Project name**：`sanxiaxiang`
   - **Framework preset**：Vue
   - **Build command**：`npm run build`
   - **Build output directory**：`dist`
   - **Root directory**：`web`（如果前端在 `web/` 子目录）
4. Environment variables：在 Settings → Environment variables 添加
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_SITE_URL`（填分配到的 `https://sanxiaxiang.pages.dev`）
   - 切到 Production 分支，点 Save and Deploy。
5. 等 1–3 分钟构建完成，访问 `https://sanxiaxiang.pages.dev`。

后续每次 `git push` 到 main 自动触发构建；PR 会生成预览链接。

---

## 3. Supabase 免费层注册与建项目

详细"点哪里"步骤见 [`SUPABASE_SETUP.md`](./SUPABASE_SETUP.md)。此处只列限额表：

| 项目 | 免费层 | 说明 |
| --- | --- | --- |
| 数据库大小 | 500 MB / 项目 | 含所有表 + 索引 |
| 文件存储 | 1 GB | 见 §7 扩容方案 |
| 月活用户 | 50,000 MAU | 按月重置 |
| 出网流量 | 5 GB + 5 GB cached | — |
| 活跃项目数 | 最多 2 个 | 1 周不活动自动暂停 |
| API 请求 | 无限 | — |

> 来源：https://supabase.com/pricing 与 https://supabase.com/docs/guides/platform/billing-on-supabase ，**以官网为准**。

---

## 4. 免费 AI API 对比

| 厂商 | 免费额度 | API Base URL | 模型名示例 | 申请地址 |
| --- | --- | --- | --- | --- |
| **Groq**（首选，速度快） | 30 请求/分；`llama-3.1-8b-instant` 约 1.44 万次/日；更大模型约 1000 次/日；无需信用卡 | `https://api.groq.com/openai/v1` | `llama-3.1-8b-instant`、`llama-3.3-70b-versatile` | https://console.groq.com |
| **阿里云百炼**（国内访问稳） | 新用户开通后 90 天内千万级 Token 免费额度（覆盖 qwen 全系列） | `https://dashscope.aliyuncs.com/compatible-mode/v1`（OpenAI 兼容） | `qwen-plus`、`qwen-turbo`、`qwen-max` | https://bailian.console.aliyun.com |
| **DeepSeek**（兜底） | API 按量计费，新账户通常赠少量体验金；无长期免费层 | `https://api.deepseek.com` | `deepseek-chat`、`deepseek-v4-flash` | https://platform.deepseek.com |

> 所有额度与模型名会调整，**以官网为准**：
> - Groq：https://groq.com/pricing
> - 百炼：https://help.aliyun.com/zh/model-studio/model-pricing
> - DeepSeek：https://api-docs.deepseek.com/quick_start/pricing

**推荐策略**：Worker 层配置一个 `AI_PROVIDER` 环境变量，随时切厂商，前端代码零改动。

---

## 5. 构建与环境变量清单

`.env`（前端根，不入库）：

```bash
VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGciOi...
VITE_SITE_URL=https://sanxiaxiang.pages.dev
VITE_AI_ENDPOINT=/api/ai        # 指向自己的 Pages Function
```

Worker / Pages Functions 环境变量（Cloudflare Dashboard 加密存）：

```bash
GROQ_API_KEY=gsk_xxx
AI_MODEL=llama-3.1-8b-instant
AI_FALLBACK_BASE=https://dashscope.aliyuncs.com/compatible-mode/v1
AI_FALLBACK_KEY=sk-xxx
AI_FALLBACK_MODEL=qwen-plus
R2_ACCOUNT_ID=xxx
R2_ACCESS_KEY_ID=xxx
R2_SECRET_ACCESS_KEY=xxx
R2_BUCKET=sanxia-media
```

---

## 6. 自定义域名与 HTTPS

1. Cloudflare Pages 项目 → Custom domains → Add domain。
2. 按提示在域名 DNS 加 CNAME 指向 `<project>.pages.dev`。
3. Cloudflare 自动签发 Let's Encrypt 证书，无需手动操作。
4. Supabase Dashboard → Authentication → URL Configuration 把 Site URL 改成自己的域名，否则 magic link 邮件会跳错地址。

---

## 7. 数据分层存储与扩容

### 7.1 为什么要分层

Supabase Storage 免费层只有 **1GB**，三下乡活动大量现场照片 + 视频很快会撑爆。需要把热数据（数据库 + Auth）留在 Supabase，把冷媒体（图片、视频、文档）下沉到 **Cloudflare R2**。

| 维度 | Supabase Storage | Cloudflare R2 |
| --- | --- | --- |
| 免费额度 | 1 GB | **10 GB**，且**无出站流量费** |
| 接口 | Supabase SDK | S3 兼容 SDK / AWS SDK |
| 适合 | 小头像、临时待审图 | 长期图集、资料库文件 |
| 公开访问 | 原生 public bucket | 需配自定义域或公开 bucket |
| 迁移成本 | — | S3 兼容，可 `rclone` 批量搬 |
| 来源 | https://supabase.com/pricing | https://developers.cloudflare.com/r2/ |

> **以官网为准**：R2 免费额度当前为 10GB 存储 + 每月 100 万 A 类请求 + 1000 万 B 类请求，且**永久免出站费**（这是 R2 最大优势）。

### 7.2 分层策略

| 内容 | 存放位置 | 说明 |
| --- | --- | --- |
| 用户头像（小，< 200KB） | Supabase Storage `avatars/` | 频繁读取，走 Supabase CDN |
| 待审核图片（私有） | Supabase Storage `pending/` | 审核通过后搬到 R2 |
| 已发布图集（大图） | **R2** `media/posts/` | 通过自定义域 `cdn.你的域名.com` 分发 |
| 资料库文档 / 视频 | **R2** `media/resources/` | 走 signed URL 限时下载 |
| 数据库记录（文本） | Supabase Postgres | 永久 |

### 7.3 前端图片压缩策略

上传前在浏览器内压缩，**可省 70%+ 存储**：

```js
// web/src/utils/compressImage.js
export async function compressImage(file, { maxWidth = 1600, quality = 0.8 } = {}) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxWidth / bitmap.width);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width * scale;
  canvas.height = bitmap.height * scale;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', quality));
  return new File([blob], file.name.replace(/\.\w+$/, '.jpg'), { type: 'image/jpeg' });
}

// 缩略图：宽 400px，质量 0.6，用于列表页
export async function makeThumbnail(file) {
  return compressImage(file, { maxWidth: 400, quality: 0.6 });
}
```

### 7.4 免费额度耗尽降级方案

| 触发条件 | 降级动作 |
| --- | --- |
| Supabase 数据库 > 450MB | 前端进入**只读模式**：只读 published 内容，禁用发帖；清理 1 年前的已驳回帖 |
| Supabase Storage > 900MB | 新图片全部走 R2；旧待审图 7 天未审自动删 |
| MAU > 4.5 万 | 弹窗提示"试点期已满"，引导扫码加候补群；新注册暂停 24 小时 |
| Groq 日额度用完 | Worker 自动切到百炼；仍失败则前端提示"AI 助手夜间维护" |
| R2 接近 10GB | 启用生命周期规则：365 天前的 `resources/` 文件自动转低频存储 |

**只读模式实现**：Supabase 建一个 `app_config` 单行表，前端启动时读 `maintenance_mode` 布尔值；true 时路由守卫把所有写操作拦截。

### 7.5 数据备份与迁移清单

**日常备份**：
1. 每周：Supabase Dashboard → Database → Backups → Download。
2. 每月：本地 `pg_dump`（命令见 SECURITY.md §8）。
3. R2：每月 `rclone copy r2:bucket ./backup/r2-yyyyMM/`。

**跨平台迁移 .env 清单**（从 Supabase → 校内 PostgreSQL）：

```bash
# 需要改的环境变量
VITE_SUPABASE_URL           → 校内后端地址
VITE_SUPABASE_ANON_KEY      → 校内后端签发的公开 token
R2_*                        → 校内 OSS 的 AK/SK
AI_*                        → 校内 GPU 网关地址
VITE_SITE_URL               → 校内域名
```

迁移顺序：先 `pg_dump` 导出 → 在新库执行 `schema.sql` + 数据导入 → 切 .env → 灰度切流量 → 旧库保留 30 天。

---

## 8. R2 接入步骤（待用户操作）

> 详细点击路径同步写入 [`SUPABASE_SETUP.md`](./SUPABASE_SETUP.md)。

1. 注册 Cloudflare 账号（若已有 Pages 账号则直接用）。
2. 左侧菜单 → R2 → Create bucket → 名称 `sanxia-media`，区域选 `Asia`。
3. Bucket → Settings → CORS Policy 添加：

```json
[
  {
    "AllowedOrigins": ["https://sanxiaxiang.pages.dev"],
    "AllowedMethods": ["GET", "PUT"],
    "AllowedHeaders": ["*"]
  }
]
```

4. Bucket → Settings → API → Manage API Tokens → Create API Token，权限 Object Read & Write，**复制 Access Key ID / Secret**（只显示一次）。
5. 在 Pages 项目环境变量里填入 `R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_BUCKET`。
6. （可选）绑定自定义域 `cdn.你的域名.com`，让图片走 CDN。

---

## 9. CI/CD 与回滚

- 主分支 `main` 推送 → 自动生产构建。
- 任何分支推送 → Cloudflare 生成 `*.pages.dev` 预览链接。
- 回滚：Pages 项目 → Deployments → 选历史版本 → Rollback。
- 数据库 schema 变更：本地改 `supabase/schema.sql` → 在 Supabase SQL Editor 跑增量段 → 用 Git tag 标记版本。

---

## 10. MVP 提交路径：Cloudflare Pages Functions

**MVP 不走 anon key 直写**。浏览（列表 / 详情）仍走 anon key + RLS 免登录只读；所有**写操作**（发帖、提交实践档案）走 `functions/api/submit-*.js`，用 service_role 在服务端写库。

### 10.1 为什么这样做

| 方案 | 问题 |
| --- | --- |
| 前端 anon key 直写 | anon key 暴露在 bundle；任何人改 DevTools 就能绕过敏感词 / 限流 |
| 自建 Node 后端 | 试点期无服务器、无预算 |
| **Pages Functions（采用）** | 与前端同仓库、同部署、零运维；service_role 只在 Worker 环境变量里 |

### 10.2 目录结构

```
sanxiaxiang-platform/
├── functions/
│   └── api/
│       ├── submit-post.js        # POST /api/submit-post        发帖提交
│       ├── submit-practice.js    # POST /api/submit-practice    实践档案提交
│       ├── admin-login.js        # POST /api/admin-login        管理员登录（自签 JWT）
│       ├── admin-me.js          # GET  /api/admin-me           校验 session
│       └── admin-logout.js      # POST /api/admin-logout       退出登录
├── web/                          # Vue 前端
└── supabase/
```

Cloudflare Pages 自动识别 `functions/` 目录，文件路径即路由：`functions/api/submit-post.js` → `https://<project>.pages.dev/api/submit-post`。

### 10.3 环境变量（Pages 项目 → Settings → Environment variables）

| 变量 | 说明 |
| --- | --- |
| `SITE_URL` | 本站地址，如 `https://sanxiaxiang.pages.dev`，用于 Origin 精确 host 校验 |
| `SUPABASE_URL` | Supabase Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | **加密存储（Encrypt）**，Dashboard → Settings → API → service_role |
| `RL_KV` | KV namespace 绑定，用于 IP 限流计数 |
| `SENSITIVE_WORDS_KV` | KV namespace 绑定，key=`block`/`warn`，value=JSON 数组，热更新敏感词 |
| `ADMIN_PANEL_TOKEN` | **加密存储**，管理员面板登录口令（自己生成一串随机串；只用于打开后台页面，不授予审核队列读取/裁决权限） |
| `ADMIN_JWT_SECRET` | **加密存储**，HMAC-SHA256 自签 JWT 的密钥（自己生成 ≥32 字节随机串） |

绑定 KV：Pages 项目 → Settings → Functions → KV namespace bindings → 分别绑定 `RL_KV` 与 `SENSITIVE_WORDS_KV`。

> 本机运行部署/备份脚本所需的密钥（`CF_API_TOKEN`、`SUPABASE_ACCESS_TOKEN`、`ADMIN_PANEL_TOKEN` 等）不放进仓库 `.env.cf`，统一存于 DPAPI 加密仓；初始化、换机迁移与轮换见 [SECRETS.md](./SECRETS.md)。

**生成随机串**（PowerShell）：

```powershell
# ADMIN_PANEL_TOKEN
-join ((1..24) | ForEach-Object { '{0:x}' -f (Get-Random -Max 16) })
# ADMIN_JWT_SECRET
-join ((1..64) | ForEach-Object { '{0:x}' -f (Get-Random -Max 16) })
```

**管理员登录流程**：
1. 前端 `/admin` 页输入口令 → POST `/api/admin-login`。这一步只解决「能不能打开后台页面」，不代表审核身份。
2. Function 常量时间比对 `ADMIN_PANEL_TOKEN`，匹配后用 `ADMIN_JWT_SECRET` 自签 HS256 JWT（12h 有效），写 `HttpOnly; Secure; SameSite=Strict` Cookie。
3. 进入 `/admin` 时先 GET `/api/admin-me` 验签；无效回登录页。
4. 退出：POST `/api/admin-logout`，Cookie Max-Age=0 清除。
5. `ADMIN_PANEL_TOKEN` 或 `ADMIN_JWT_SECRET` 未配置时，`/api/admin-login` 返回 503 `{reason:'not-configured'}`，前端据此自动切演示模式（不连真实审核接口）。
6. **共享口令不能审核**：`/api/moderation` 的共享口令读队列分支已移除。审核队列只对登录审核员开放（Supabase access token + `is_reviewer` RPC），裁决必须用具体账号身份落审计；审核请用管理员/版主账号登录，而不是共享口令。

### 10.4 前端调用示例

```js
// web/src/services/api.js（MVP 提交走此函数）
export async function submitPost(payload) {
  const res = await fetch('/api/submit-post', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...payload,
      idempotency_key: crypto.randomUUID()   // 离线队列每条自带 UUID，重放去重
    })
  });
  return res.json();
}
```

### 10.5 部署步骤

1. 把 `functions/` 目录推到 GitHub。
2. Pages 项目自动识别 Functions，无需额外配置。
3. 在 Pages 项目环境变量里加 `SUPABASE_SERVICE_ROLE_KEY`（加密）。
4. 绑定 KV namespace 为 `RL_KV`。
5. 部署后用 curl 冒烟：

```powershell
curl -X POST https://sanxiaxiang.pages.dev/api/submit-post `
  -H "Content-Type: application/json" `
  -H "Origin: https://sanxiaxiang.pages.dev" `
  -d '{"title":"测试","content":"hi","category":"article","theme":"支教"}'
```

---

## 11. 自动备份（第一天就做）

Supabase 免费层**没有自动每日备份**。首批手动录入的实践档案是最值钱资产，必须第一天就配备份。

### 11.1 GitHub Actions 每周备份

仓库已附 `.github/workflows/backup.yml`：每周日 19:00 UTC（北京时间周一凌晨 3:00）通过 PostgREST + service_role 导出全表 JSON，跑完先用 `scripts/verify-backup.mjs` 校验，再把最新一份上传为 GitHub artifact，保留 30 天。导出含用户邮箱与投稿正文，只上传为 artifact，不要推到公开 Release。

**配置步骤**：

1. GitHub 仓库 → Settings → Secrets and variables → Actions → New repository secret。
2. 添加 `SUPABASE_URL`（`https://<ref>.supabase.co`）和 `SUPABASE_SERVICE_ROLE_KEY`（service_role key，只放 Actions Secret）。
3. 首次手动跑一次：Actions 页 → Supabase 备份 → Run workflow。
4. 跑完后在 Artifacts 下载 `supabase-backup-<run_id>.zip`；本地也可用 `node scripts/verify-backup.mjs backups/db-...` 复查 manifest 行数。

本机等价命令：

```bash
node scripts/backup-db-rest.mjs --keep 8
```

旧版 `scripts/backup-db.mjs` 仍保留，供有 `sbp_` 管理令牌时走 Management API。

### 11.2 本地手动备份脚本

`supabase/backup/pg_dump.sh`（macOS/Linux/WSL）：

```bash
export SUPABASE_DB_URL="postgresql://..."
bash supabase/backup/pg_dump.sh
# 产物：backup/sanxia_YYYYMMDD.sql
```

Windows PowerShell 等价：

```powershell
pg_dump "postgresql://postgres.xxxx:密码@aws-0-xxx.pooler.supabase.com:5432/postgres" `
  --schema=public --no-owner --no-privileges -F p `
  -File "backup\sanxia_$(Get-Date -Format yyyyMMdd).sql"
```

### 11.3 备份保留策略

| 频次 | 位置 | 保留 |
| --- | --- | --- |
| 每周自动 | GitHub Artifact | 30 天 |
| 每月手动 | 自己电脑 / 网盘 | 永久 |
| 每季度 | R2 冷存 | 1 年 |

R2 媒体文件备份：每月 `rclone copy rclone:bucket ./backup/r2-yyyyMM/` 或 Dashboard 手动批量下载。
