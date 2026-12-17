# 待用户操作清单 · Supabase 与 R2 开通步骤（SUPABASE_SETUP）

> 本清单列出**必须由你本人完成**的操作（需要登录云账号、接收验证码、点击邮箱链接）。
> 每一步都标注了精确点击路径与预期结果；带 ⚠️ 的步骤**无法由助手代做**。
> 预计总耗时：30–45 分钟。

---

## 0. 起步阶段路线（先做什么，后做什么）

平台按三阶段滚动开放，**不要一上来就全量开放注册**：

| 阶段 | 时间 | 开放范围 | 你要做的事 |
| --- | --- | --- | --- |
| **阶段一：实践档案免登录浏览** | 第 1–4 周 | 任何人都能看 `practices` 已发布档案；不开放注册、不开放发帖 | 手动邀请 3–5 支认识的队伍（本校 / 兄弟院校），由他们登录后台填写自己的实践档案，攒出冷启动内容池 |
| **阶段二：开放注册 + 提问 + 轻讨论** | 第 2 个月 | 开放注册；开放 forum / articles / 点赞收藏；仍不开放资源上传 | 观察一周审核队列；根据举报量调整敏感词库；把信誉分阈值跑顺 |
| **阶段三：主题聚合 + 推荐匹配** | 第 3 个月起 | 开放 resources / teams / events / AI 助手；按地区 / 主题做"相似实践推荐" | 接 R2 扩容媒体；准备扩校宣传材料 |

**Supabase / Cloudflare 开通步骤（Step 1–12）一次性做完即可**，不需要按阶段拆。

---

## 0.5 MVP 硬上线节奏（2026-11-04 必须可打开）

**死线：2026-11-04（下周三）必须有一个可公开访问的链接**。哪怕只有三页：列表浏览 + 提交表单 + 后台审核。账号 / 私信 / 主题聚合 / 积分 / 徽章 / AI 助手一律**等第一版有人用过再谈**。

7 天顺序（从今天 10-28 起算）：

| 天 | 日期 | 目标 |
| --- | --- | --- |
| D1 | 10-28（今天） | 建表（跑 `schema.sql`）+ 写 `/api/submit-post` 与 `/api/submit-practice` 两个接口 + 确认 `idempotency_key` 幂等去重生效 |
| D2 | 10-29 | 前端列表页 + 提交表单 + 按 theme/province 筛选；写 PWA manifest 与 app shell 预缓存（vite-plugin-pwa） |
| D3 | 10-30 | IndexedDB 离线队列（弱网提交先入队，联网自动重放）+ online/offline 状态兜底 |
| D4 | 10-31 | 后台审核页（pending 队列 → approved/rejected）+ 敏感词 KV + IP 限流 |
| D5 | 11-01 | 跑通 GitHub Actions 每周备份；冒烟测试备份恢复 |
| D6 | 11-02 | 手动灌 3–5 条真实实践档案（邀请队伍填）+ 上线 `https://sanxiaxiang.pages.dev` |
| D7 | 11-03 | 找 3–5 个同学用一天，收集反馈，修关键 bug |
| **D8** | **11-04** | **正式对外发链接（哪怕只发朋友圈/年级群）** |

**MVP 不做清单（明确砍掉）**：登录注册、个人中心、私信、点赞收藏、队伍、活动日历、徽章、积分、AI 助手、资源下载、R2 媒体扩容。

---

## 准备

- 一个常用邮箱（用于注册 Supabase、Cloudflare、Groq / 百炼）。
- 一个 GitHub 账号（Cloudflare Pages 关联仓库用）。
- 本项目根目录下 `web/.env` 文件（如不存在，创建一个）。

---

## Step 1 · 注册 Supabase 账号 ⚠️

1. 浏览器打开 https://supabase.com
2. 点右上角 **Start your project** → 选 **Continue with GitHub**（推荐，免去再记密码）。
3. 授权 GitHub 给 Supabase。
4. 首次进入会让你填 Organization 名称，随便起一个，如 `sanxia-team`。

**预期结果**：进入 Supabase Dashboard，左侧看到「Project 0」空列表。

---

## Step 2 · 创建新项目 ⚠️

1. 点 **New project**。
2. **Name**：`sanxia-platform`
3. **Database Password**：点 Generate a password，**把生成的密码复制保存到密码管理器**（后面连本地 pg_dump 要用）。
4. **Region**：本项目实际使用 **France (Paris) / eu-west-3**；新建项目按实际选择，不要照抄旧文档的新加坡。
5. 点 **Create new project**。
6. 等待 2 分钟，左下角状态从 `Building` 变成 `Active`。

**预期结果**：项目卡片显示绿色 Active 标签。

---

## Step 3 · 执行数据库 Schema ⚠️

1. 左侧菜单点 **SQL Editor** → 点 **New query**。
2. 用记事本打开本项目 `supabase/schema.sql`，**全选复制**。
3. 粘贴到 SQL Editor，点右下角 **Run**（或 Ctrl+Enter）。
4. 底部提示 **Success. No rows returned** 即成功。

**这一步会创建 19 张业务表**：

`profiles / posts / post_replies / likes / resources / ai_messages / follows / favorites / notifications / reports / teams / team_members / events / badges / user_badges / audit_logs / practices / practice_outputs / practice_pitfalls`

其中 `practices / practice_outputs / practice_pitfalls` 是 P0 核心数据模型——**实践档案**（实践画像 / 可复用产出 / 踩坑记录），免登录可浏览已发布档案。

并自动开启 RLS、建好索引、写好触发器（注册自动建行、点赞计数、updated_at 维护）。

**验证**：左侧 **Table Editor**，应能看到上述 17 张表。

> 如果你之前已经跑过 v0.1 旧版 schema，只需在 SQL Editor 单独执行 `schema.sql` 文件末尾"增量迁移"那段（已注释掉，取消注释后 Run）。

---

## Step 3.5 · 执行 10-29 的四个迁移 ⚠️（别跳过）

建完基础表还必须跑迁移，否则会出现两类问题：接上库的瞬间部分页面白屏（表不存在），
以及审核动作能点但「放行」不生效（缺少唯一放行入口 `review_decide`）。

**只跑一个文件**：`supabase/apply_all_20261029.sql`（已按依赖顺序合并好七份迁移）。

1. SQL Editor → **New query** → 全选粘贴该文件 → **Run**。
2. 它会依次补齐 7 张内容表、收紧列级权限、装上审核流水线与审计、回帖楼层化（楼中楼）、
   实践档案的过程时间线列（`practices.timeline`）、**实践地需求对接三张表**
   （`demands` / `demand_claims` / `demand_contacts`，含联系方式 RLS 隔离），
   最后加索引与中文搜索扩展。
3. 最后一次 Run 的返回结果就是**自检表**，`ok = false` 的行排在前面：

| 结果列 | 含义 |
|---|---|
| `ok = true` | 该项已就位 |
| `ok = false` + `FAIL` | 必须修，通常是某一步没跑完 |
| `REVIEW` | 需要人工确认（例如角色是否为 admin），不阻塞上线 |

期望：**没有一行 `ok = false`**。若想单独复查，可随时只跑 `supabase/verify_migrations.sql`（纯只读）。

> 这一步之后，「先审后发」才真正成立：`status` 变成 `published` 只能由 `review_decide()`
> 在服务端完成，会校验审核员身份、写 `reviewed_by`、并落一条不可修改的审计记录。

---

## Step 4 · 复制 Project URL 与 anon key ⚠️

1. 左侧菜单点 **Project Settings**（齿轮图标）→ **API**。
2. 找到 **Project URL**，复制（形如 `https://abcdxyz.supabase.co`）。
3. 找到 **Project API keys** → 复制 **anon public**（形如 `eyJhbGciOi...`，**这是公开密钥，放前端没问题**）。
4. **不要复制 `service_role` key**，那个是后端专用，泄露=数据库被人删库。

**预期结果**：手里有两个字符串：
- `VITE_SUPABASE_URL=...`
- `VITE_SUPABASE_ANON_KEY=...`

---

## Step 5 · 配置 Storage Bucket ⚠️

1. 左侧菜单点 **Storage** → **Create bucket**。
2. 第一个 bucket：
   - Name：`post-images`
   - 把 **Public bucket** 开关打开（公开图集）。
   - 点 Create。
3. 第二个 bucket：
   - Name：`resource-files`
   - **Public bucket 保持关闭**（私有，走 signed URL 下载）。
   - 点 Create。

**预期结果**：Storage 列表看到两个 bucket。

---

## Step 6 · 写入 web/.env ⚠️

在项目 `web/` 目录下新建 `.env`（如已有则覆盖）：

```bash
# web/.env
VITE_SUPABASE_URL=https://你的project.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGciOi你的anon_public_key
VITE_SITE_URL=http://localhost:5173
VITE_AI_ENDPOINT=/api/ai
```

> 等 Cloudflare Pages 部署后，把 `VITE_SITE_URL` 改成 `https://sanxiaxiang.pages.dev`。

同时在 `web/` 目录提交一份 `.env.example`（**这个才入库**）：

```bash
VITE_SUPABASE_URL=your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-public-key
VITE_SITE_URL=https://your-project.pages.dev
VITE_AI_ENDPOINT=/api/ai
```

---

## Step 7 · 把自己提为管理员 ⚠️

1. 左侧菜单 **Authentication** → **Users** → **Add user** → **Create new user**。
2. 填自己的邮箱 + 密码，勾上 **Auto Confirm User**。
3. 在 Users 列表点自己，复制 **User ID**（UUID 格式）。
4. 回到 **SQL Editor**，执行：

```sql
update public.profiles
set role = 'admin'
where id = '粘贴你的UUID';
```

**预期结果**：返回 `Success`，1 行被更新。

---

## Step 8 · 验证 Supabase 已连通 ⚠️

任选一种：

**方法 A（浏览器）**：启动前端 `npm run dev`，登录后访问首页，应显示"数据已连接"或看到空状态文案（而不是红屏报错）。

**方法 B（命令行）**：PowerShell 执行（替换 URL）：

```powershell
$r = Invoke-RestMethod `
  -Uri "https://你的project.supabase.co/rest/v1/posts?select=id&limit=1" `
  -Headers @{ "apikey" = "你的anon_key" }
$r | ConvertTo-Json
```

返回 `[]` 即连通成功（空数组=数据库里还没帖子，正常）。

---

## Step 9 · 注册免费 AI API ⚠️（三选一或多选）

**首选 Groq**（速度最快，无需信用卡）：
1. 打开 https://console.groq.com
2. 用 GitHub 登录。
3. 左侧 **API Keys** → **Create API Key** → 起名 `sanxia`。
4. **立即复制 Key**（只显示一次），形如 `gsk_xxxx`。

**备选 阿里云百炼**（国内访问稳）：
1. 打开 https://bailian.console.aliyun.com
2. 用支付宝/阿里云账号登录，完成实名认证。
3. 右上角 **API-KEY** → 创建，复制 `sk-xxxx`。
4. 新账号自动获得千万级 Token 免费额度（90 天内有效）。

**DeepSeek 兜底**：https://platform.deepseek.com → API Keys → 创建。

> 把 Key 先存到自己密码管理器；**不要写到前端 .env**，后面放到 Cloudflare Pages 的加密环境变量里。

---

## Step 10 · 开通 Cloudflare R2 ⚠️（媒体扩容）

1. 打开 https://dash.cloudflare.com （若已有 Pages 账号直接登录）。
2. 左侧菜单 **R2 Object Storage** → 首次进入会提示同意条款，点 **Enable R2**（需要绑信用卡验证身份，但免费层不会扣费）。
3. 点 **Create bucket**：
   - Bucket name：`sanxia-media`
   - Location：选 `Asia` 或自动。
   - 点 Create。
4. 进入 bucket → **Settings** → 找 **CORS Policy** → Edit，粘贴：

```json
[
  {
    "AllowedOrigins": ["https://sanxiaxiang.pages.dev", "http://localhost:5173"],
    "AllowedMethods": ["GET", "PUT"],
    "AllowedHeaders": ["*"]
  }
]
```

5. 同页找 **API** → **Manage R2 API Tokens** → **Create API Token**：
   - Permissions：**Object Read & Write**
   - Buckets：Specific → `sanxia-media`
   - TTL：永不过期
   - 点 Create。
6. 复制页面显示的：
   - **Access Key ID**
   - **Secret Access Key**（只显示一次）
   - **Endpoint**（形如 `https://xxxxxxxx.r2.cloudflarestorage.com`）

---

## Step 11 · 部署 Cloudflare Pages ⚠️

1. 把代码推到 GitHub 仓库（`web/` 子目录包含 Vue 项目）。
2. https://dash.cloudflare.com → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**。
3. 授权 GitHub，选仓库。
4. 构建配置：
   - Project name：`sanxiaxiang`
   - Framework preset：Vue
   - Build command：`npm run build`
   - Build output directory：`dist`
   - Root directory：`web`
5. 展开 **Environment variables (advanced)**，添加：
   - `VITE_SUPABASE_URL` = Step 4 的 URL
   - `VITE_SUPABASE_ANON_KEY` = Step 4 的 anon key
   - `VITE_SITE_URL` = 先填 `https://sanxiaxiang.pages.dev`（部署后确认实际域名）
   - `GROQ_API_KEY` = Step 9 的 Groq Key（**勾选 Encrypt**）
   - `AI_MODEL` = `llama-3.1-8b-instant`
   - `R2_ACCOUNT_ID` = Cloudflare 账号 ID（右侧栏能看到）
   - `R2_ACCESS_KEY_ID` = Step 10 的 Access Key
   - `R2_SECRET_ACCESS_KEY` = Step 10 的 Secret（**勾选 Encrypt**）
   - `R2_BUCKET` = `sanxia-media`
6. 点 **Save and Deploy**，等 2–3 分钟。

**预期结果**：看到绿色成功页，分配到 `https://sanxiaxiang.pages.dev`。

---

## Step 12 · 最终验证 ⚠️

1. 打开 `https://sanxiaxiang.pages.dev`，应看到首页（即使数据为空）。
2. 用 Step 7 创建的 admin 账号登录。
3. 尝试发一篇测试帖，应出现在 `/articles`。
4. 打开 DevTools → Network，确认所有请求：
   - `*.supabase.co/rest/v1/*` 200
   - `/api/ai` 200（如试过 AI 助手）
5. 故意用无痕窗口访问 `/dashboard`，应被踢回登录页（RLS + 路由守卫生效）。

---

## 常见问题

| 现象 | 排查 |
| --- | --- |
| 前端报 `Failed to fetch` | .env 里 URL 拼错；或 Supabase 项目还在 Building（等 2 分钟） |
| 登录后看不到自己发的帖 | 帖子 status='pending'，需 admin 审核通过才公开；自己登录能在"我的帖子"看到 |
| CORS 报错 | Supabase Dashboard → Authentication → URL Configuration 把 Site URL 改成 `https://sanxiaxiang.pages.dev` |
| R2 上传 403 | CORS 没配；或 API Token 权限只给了 Read，要 Read & Write |
| Groq 429 | 当天免费额度用完，Worker 自动切百炼；或换个模型 |

---

## 完成打勾清单

- [ ] Step 1–2：Supabase 项目 Active
- [ ] Step 3：17 张表都在 Table Editor 里
- [ ] Step 4：URL + anon key 已复制
- [ ] Step 5：两个 Storage bucket 建好
- [ ] Step 6：web/.env 填好，.env.example 入库
- [ ] Step 7：自己 role='admin'
- [ ] Step 8：curl 返回 `[]`
- [ ] Step 9：AI Key 已拿到
- [ ] Step 10：R2 bucket + CORS + API Token 就绪
- [ ] Step 11：Pages 部署成功
- [ ] Step 12：线上冒烟通过
