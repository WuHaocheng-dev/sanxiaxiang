# 三下乡平台 · Web 应用安全设计（SECURITY）

> 版本：v0.3　最后更新：2026-10-28
> 原则：**纵深防御**——浏览器头、前端转义、RLS、Worker 限流、关键词过滤五道防线缺一不可。
> 所有配置片段均可直接粘贴使用；出现 `xxx_PLACEHOLDER` 的位置请替换为自己的值。

---

## 0. 平台定位与治理边界

**本平台不做管理系统**。官方"创青春"承担团队报备、校团委审核、立项审批；本平台刻意不做这些，只做"官方系统无法覆盖的那一层"——经验记录、队伍连接、产出复用。

因此治理边界如下：

- **不替代官方审核**：不发证书、不认定学时、不做校团委审批流。
- **内容治理起步**："先发后审 + 敏感词前置 + 举报下架 + 留痕"——社区动态与回帖发布后立即公开，提交前做敏感词前置检测，发布后人工抽检；任何用户都可一键举报，核实后下架、更正或删除，处置全程写审计日志。实践档案等需人工核验的内容仍先审核后展示。
- **预留"两车道 + 人工"风险分级**（字段与说明在 v0.3 已留位，规则引擎 v0.4 再实现）：

| 风险车道 | 判定依据 | 处置 |
| --- | --- | --- |
| 低风险 | 敏感词未命中 + 老用户（reputation ≥ 60）+ 无举报记录 | 规则放行，自动 published，后台 5% 随机抽检 |
| 中风险 | 命中 `warn` 级敏感词 / 新用户 / 近 30 天有举报成立 | 先发后审，published 后进入人工抽检与复核队列，moderator 48h 内处理 |
| 高风险 | 命中 `block` 级敏感词 / 涉政涉敏关键词 / 被多次举报 | 直接拦截（前端拒绝提交）+ 写 audit_logs + 通知 admin |

实现上：`posts.status` 三态（draft/pending/published/rejected）已经能承载三车道；后续加 `posts.risk_level` 字段（low/medium/high）即可，无需改表结构。

---

## 1. 安全头（Security Headers）

### 1.1 Cloudflare Pages：在仓库根目录建 `public/_headers`

```text
/*
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: geolocation=(), microphone=(), camera=(), payment=()
  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob: https://*.supabase.co; font-src 'self' https://fonts.gstatic.com; connect-src 'self' https://*.supabase.co https://*.supabase.in https://api.groq.com https://dashscope.aliyuncs.com https://api.deepseek.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'
  Strict-Transport-Security: max-age=31536000; includeSubDomains
```

**CSP 说明**：
- `default-src 'self'`：默认只允许本站源。
- `img-src` 显式放行 `data: blob:` 与 Supabase Storage 域名，避免用户头像裂图。
- `connect-src` 列出所有要跨域请求的后端（Supabase / Groq / 百炼 / DeepSeek），**新增 AI 厂商必须同步加白名单**。
- `'unsafe-inline'` 出现在 `script-src` 是因为 Vite dev 与部分 PWA 场景需要；生产构建建议改成 nonce 模式（v0.2 再做）。

### 1.2 Vercel 等价配置（`vercel.json`）

```json
{
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        { "key": "X-Frame-Options", "value": "DENY" },
        { "key": "X-Content-Type-Options", "value": "nosniff" },
        { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" },
        { "key": "Permissions-Policy", "value": "geolocation=(), microphone=(), camera=(), payment=()" },
        { "key": "Content-Security-Policy",
          "value": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://*.supabase.co https://api.groq.com https://dashscope.aliyuncs.com; frame-ancestors 'none'; base-uri 'self'" }
      ]
    }
  ]
}
```

---

## 2. XSS 防护（双保险）

### 2.1 前端渲染

Vue 3 默认对 `{{ }}` 插值做 HTML 转义，**禁止**在 UGC 内容上使用 `v-html`。如果一定要渲染富文本：

```js
// 仅在引入 DOMPurify 后使用
import DOMPurify from 'dompurify';
const safeHtml = (dirty) => DOMPurify.sanitize(dirty, {
  ALLOWED_TAGS: ['b','i','em','strong','a','p','br','ul','ol','li'],
  ALLOWED_ATTR: ['href']
});
```

### 2.2 后端兜底

Supabase 侧在 `posts.content` 写入时用触发器做基础过滤（示例，仅演示，完整词库见 §7）：

```sql
create or replace function public.filter_bad_words()
returns trigger language plpgsql as $$
begin
  if new.content ~* '(赌博|色情|违禁词示例)' then
    raise exception '内容包含违规词';
  end if;
  return new;
end $$;

create trigger trg_posts_filter before insert or update on public.posts
  for each row execute function public.filter_bad_words();
```

> 注意：正则里的违禁词列表只是占位，正式版应放到 `public.bad_words` 表里，便于管理员在 Dashboard 增删。

---

## 3. CSRF 说明

Supabase 的 anon key 是**公开可见的**（本来就设计成放前端），它本身不是密钥。真正的授权凭证是用户登录后 Supabase 签发的 JWT（存在 localStorage / Cookie），RLS 用 `auth.uid()` 识别身份。

- **跨站请求**：Supabase 默认要求 `Authorization: Bearer <user_jwt>`，浏览器不会在跨站 `<img>` / `<form>` 里自动带这个 header，因此天然免疫传统 CSRF。
- **Cookie 模式**：如果把 Supabase 切到 `persistSession: 'cookie'`，必须在 Supabase Dashboard → Authentication → URL Configuration 里把 Site URL 设成自己的域名，并开启 CSRF 保护。
- **AI Worker**：自己的 `/api/ai` 接口校验 `Origin` header，非本站域名一律 403。

---

## 4. 限流（Rate Limiting）三层

| 层 | 位置 | 规则 |
| --- | --- | --- |
| L1 前端节流 | `src/utils/throttle.js` | 发帖按钮点击后 3 秒内禁用；AI 输入框 debounce 800ms |
| L2 RLS / 业务 | Postgres 触发器 | 每个 `author_id` 每分钟最多插 5 条 post（用 `ai_messages` 式时间窗判断） |
| L3 Worker | Cloudflare KV | 同一 IP 每日最多 100 次 `/api/ai` 请求，超限返回 429 |

**Worker 限流示例**（`functions/api/ai.js`）：

```js
export async function onRequest(context) {
  const { request, env } = context;
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';

  if (request.headers.get('origin') !== 'https://你的域名.pages.dev') {
    return new Response('forbidden', { status: 403 });
  }

  const key = `rl:${ip}:${new Date().toISOString().slice(0,10)}`;
  const count = parseInt((await env.RL_KV.get(key)) || '0', 10);
  if (count >= 100) {
    return new Response(JSON.stringify({ error: '今日 AI 对话次数已用完' }),
      { status: 429, headers: { 'Content-Type': 'application/json' } });
  }
  await env.RL_KV.put(key, String(count + 1), { expirationTtl: 86400 });

  const upstream = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${env.GROQ_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: request.body
  });
  return upstream;
}
```

> Cloudflare KV 需要在 Dashboard → Storage & Databases → KV 里新建 namespace 并绑定到本 Pages 项目。

---

## 5. 输入校验

前端统一用 `zod`（或手写正则），后端 RLS 表上已经有 `check` 约束兜底：

```js
import { z } from 'zod';

export const PostSchema = z.object({
  title:   z.string().min(4).max(100),
  content: z.string().min(1).max(20000),
  category: z.enum(['article', 'gallery', 'forum', 'resource']),
  // 不允许前端传 author_id / status / likes_count，由后端/触发器填
});

export const UsernameSchema = z.string()
  .min(2).max(24)
  .regex(/^[\u4e00-\u9fa5A-Za-z0-9_]+$/, '仅允许中文、字母、数字、下划线');
```

---

## 6. 密钥管理

### 6.1 环境变量文件（前端仓库根 `.env`，**绝不提交 Git**）

```bash
# .env.example（这个才提交）
VITE_SUPABASE_URL=your-project-url.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
VITE_SITE_URL=https://你的域名.pages.dev
# 注意：不要在这里写 GROQ_API_KEY / DEEPSEEK_API_KEY！它们只放 Worker 环境变量
```

`.gitignore` 必须包含：

```text
.env
.env.*
!.env.example
node_modules/
dist/
.wrangler/
```

### 6.2 Worker 环境变量

Cloudflare Pages 项目 → Settings → Environment Variables，添加：
- `GROQ_API_KEY`（加密存，勾选 Encrypt）
- `AI_MODEL`（如 `llama-3.1-8b-instant`）
- `RL_KV`（KV namespace 绑定）

### 6.3 密钥泄露后的轮换步骤

1. **Supabase anon key 泄露**：这本来就是公开值，无需轮换；但若 `service_role` key 泄露，立刻 Dashboard → Settings → API → `Reset service_role key`。
2. **AI Key 泄露**：登录 Groq / 百炼控制台 → Revoke 旧 Key → 新建 → 替换 Worker 环境变量 → Redeploy。
3. **数据库密码泄露**：Dashboard → Settings → Database → Reset database password。
4. **Git 误提交**：立刻 `git rm --cached .env`，并 `git filter-repo` 清理历史，再强制推送；同时按上面三步轮换。

---

## 7. UGC 内容安全（发布与审核状态机）

> 社区动态与回帖默认「先发后审」：提交即 `status='published'`；实践档案等需要人工核验的内容才进入下面的 pending 审核队列。

### 7.1 状态机

```
draft ──提交──> pending ──审核通过──> published
                    │
                    └──审核驳回──> rejected ──作者修改──> pending
```

对应 `posts.status` 字段（见 schema.sql）。前端列表默认只查 `published`；`/dashboard` 后台给 admin 展示 `pending` 队列。

### 7.2 关键词过滤词库示例

建议在 Supabase 建一张 `public.bad_words` 表：

```sql
create table if not exists public.bad_words (
  id serial primary key,
  word text not null unique,
  level text not null default 'block'   -- block=直接拦截, warn=人工复审
        check (level in ('block','warn'))
);

insert into public.bad_words (word, level) values
  ('赌博', 'block'), ('色情', 'block'), ('违禁药', 'block'),
  ('法轮功', 'block'), ('诈骗', 'block'),
  ('加微信', 'warn'), ('私聊', 'warn');
```

提交帖子时前端先本地扫一遍（词库从 `/api/badwords` 拉取，每日更新一次缓存），命中 `block` 直接不让提交；命中 `warn` 不阻断发布，按「先发后审」正常公开，但纳入人工抽检与举报复核清单（当前实现不改写 `status`）。

### 7.3 人工审核流程

1. Admin 登录 `/dashboard/review`，看到待审队列。
2. 点"通过" → 后台 SQL `update posts set status='published' where id=?`。
3. 点"驳回" → 弹窗填理由，写入 `posts.reject_reason`，邮件通知作者（Supabase Auth Hook 或 Resend）。
4. 所有审核动作写日志表 `audit_log`（who / when / what / before / after）。

### 7.4 内容责任声明（用户注册时必须勾选）

> 本平台为大学生社会实践公益交流平台。用户所发帖、图、回帖仅代表个人观点，与平台及指导单位无关。用户承诺所发内容不违反《网络安全法》《个人信息保护法》及国家相关法律法规，不泄露他人隐私，不发布违法违规信息。平台有权对违规内容进行删除、对违规账号进行封禁，并保留向有关部门报告的权利。

---

## 8. 数据备份建议（Supabase 免费层）

免费层没有自动每日备份，试点期手动：

1. **每周一次**：Dashboard → Database → Backups → Download backup（免费层只保留最近一次手动快照）。
2. **每月一次**：用 `pg_dump` 导出 SQL 存到自己电脑 / GitHub 私有仓库：

```powershell
# 在本地 PowerShell 执行（替换 <PROJECT_REF> 与 <DB_PASSWORD>）
pg_dump "postgresql://postgres.<PROJECT_REF>:<DB_PASSWORD>@aws-0-<region>.pooler.supabase.com:5432/postgres" `
  --schema=public --no-owner -F p -File "sanxia_backup_$(Get-Date -Format yyyyMMdd).sql"
```

3. Storage 里的图片另存一份到自己的网盘（`rclone copy` 或手动下载）。

---

## 9. Storage Bucket 安全策略

在 Supabase Dashboard → Storage 创建两个 bucket：

| Bucket | 公开性 | 用途 | 策略 |
| --- | --- | --- | --- |
| `post-images` | Public | 图集、帖子配图 | 登录用户可上传；匿名可读 |
| `resource-files` | Private | 资料库文档/视频 | 登录用户可上传；下载走 signed URL（1 小时过期） |

SQL 策略示例（私有 bucket）：

```sql
create policy "resource_files_read" on storage.objects
  for select using (
    bucket_id = 'resource-files'
    and auth.role() = 'authenticated'
  );

create policy "resource_files_upload" on storage.objects
  for insert with check (
    bucket_id = 'resource-files'
    and auth.role() = 'authenticated'
    and (storage.size) < 50 * 1024 * 1024   -- 单文件 ≤ 50MB
  );
```

---

## 10. 上线前安全检查清单（Checklist）

- [ ] `.env` 在 `.gitignore` 中，远程仓库无历史记录。
- [ ] `_headers` 已部署，浏览器 DevTools → Network 能看到 CSP 响应头。
- [ ] Supabase Dashboard → Authentication → Providers 只开需要的（邮箱即可）。
- [ ] 关闭 Supabase 的"Allow new users to sign up"以外的多余注册方式。
- [ ] 自己的账号已通过 SQL 提为 admin。
- [ ] 用无痕窗口测试：未登录访问 `/dashboard` 应被路由守卫踢回登录页。
- [ ] 用普通账号尝试直接 `fetch('/rest/v1/posts?select=*&status=eq.pending')`，应返回空（RLS 生效）。
- [ ] 故意往 Worker 发一个非本站 Origin 的请求，应返回 403。

---

## 11. 五级角色权限矩阵（与 `profiles.role` 对齐）

| 动作 | guest 游客 | certified 认证学生 | leader 队伍负责人 | moderator 版主 | admin 管理员 |
| --- | --- | --- | --- | --- | --- |
| 浏览已发布内容 | ✅ | ✅ | ✅ | ✅ | ✅ |
| 发帖 / 回帖 / 点赞 / 收藏 | ❌（需登录） | ✅ | ✅ | ✅ | ✅ |
| 创建队伍 / 组建成员 | ❌ | ✅ | ✅ | ✅ | ✅ |
| 上传 / 编辑实践档案（P0） | ❌ | ✅ | ✅ | ✅ | ✅ |
| 审核帖子（pending→published） | ❌ | ❌ | ❌ | ✅ | ✅ |
| 置顶 / 加精帖子 | ❌ | ❌ | ❌ | ✅ | ✅ |
| 处理举报、下架内容 | ❌ | ❌ | ❌ | ✅ | ✅ |
| 授予徽章 / 修改他人信誉分 | ❌ | ❌ | ❌ | ❌ | ✅ |
| 提级他人角色 / 封禁账号 | ❌ | ❌ | ❌ | ❌ | ✅ |
| 查看 audit_logs | ❌ | ❌ | ❌ | ✅ | ✅ |

**实现方式**：前端路由守卫读 `useAuthStore.role`；后端 RLS 用 `exists (select 1 from profiles where id=auth.uid() and role in (...))` 二次校验。**前端隐藏按钮不等于安全，所有权限判断必须在 RLS 再做一次**。

**角色晋升路径**：
- `guest → certified`：学生邮箱认证 / 上传学生证，admin 后台一键通过。
- `certified → leader`：创建队伍后自动升级，或 admin 手动指定。
- `leader → moderator`：由 admin 邀请，限定校团委学生干部。
- `moderator → admin`：仅 1–2 人，由指导老师指定。

---

## 12. UGC 审核流（先发后审 + 敏感词前置 + 举报下架 + 留痕）

### 12.1 默认机制

| 场景 | 发布策略 | 说明 |
| --- | --- | --- |
| 社区动态 / 回帖 | **先发后审** | 提交即 `status='published'` 立即公开；提交前做敏感词前置检测，发布后人工抽检 |
| 新用户（注册 < 7 天 或 信誉分 < 30） | **先发后审 + 额度限制** | 不前置进 pending；未认证账号 3 条/24 小时、认证账号 20 条/24 小时，超限拒绝 |
| 实践档案等需核验内容 | 审核后展示 | 提交后 `status='pending'`，审核通过才公开 |
| 命中敏感词 `block` | 一律拦截 | 前端/服务端直接拒绝，不进队列 |
| 命中敏感词 `warn` | 正常发布（先发后审） | 当前实现不因 warn 阻断发布，纳入人工抽检与举报复核 |

任何用户都可以对已发布内容一键举报；核实后下架、更正或删除，审核、举报、下架与恢复操作全程写 `audit_logs` 留痕。

### 12.2 图片人工审核队列

- 用户上传的图片先写入 Supabase Storage 的 `post-images-pending/` 路径（私有）。
- 审核通过后由 Worker 调用 Storage API 把对象移到 `post-images/`（公开）。
- 未通过的图片 7 天后自动删除，节省 Storage 配额。
- 图片审核员在 `/dashboard/review/images` 看到水印缩略图队列。

### 12.3 敏感词过滤

- 词库存在 `public.bad_words` 表（见 §7.2），前端每日拉取一次到 localStorage。
- 命中 `block` 词：前端 toast 提示"内容包含违规词"，禁止提交。
- 命中 `warn` 词：不阻断发布，按「先发后审」正常公开，纳入人工抽检与举报复核清单。
- 词库每季度由校团委网信部更新一次；平台预留"用户举报词"入口。

---

## 13. 举报闭环（reports 表驱动）

```
用户举报 ──> reports.status=pending
              │
              ├─ moderator 复核：
              │   ├─ 成立：下架内容（post.status='rejected'）+
              │   │        给作者扣信誉分 + 通知作者
              │   └─ 不成立：reports.status='rejected'，回复举报人
              │
              └─ 所有动作写 audit_logs（action='report.resolve'）
```

**处理结果分级**：

| 情节 | 处理 |
| --- | --- |
| 首次轻微违规（广告、错别字） | 警告，内容保留 |
| 重复违规 / 一般侵权 | 下架 + 扣 10 信誉分 |
| 严重违规（涉政、色情、暴力） | 内容删除 + 扣 30 分 + 禁言 7 天 |
| 屡教不改 / 违法 | 账号封禁（`role='guest'` + 后端标记 banned）+ 移交校团委 |

每条举报处理完，系统在 `notifications` 表给举报人和被举报人生成通知（type='report_result'），并写 `audit_logs`。

---

## 14. 信誉分规则（reputation 字段）

**初始分**：新用户注册 = 0；学生邮箱认证 = +20。

| 行为 | 分值 | 说明 |
| --- | --- | --- |
| 发帖通过审核 | +2 | 每日上限 +10 |
| 帖子获 10 个赞 | +1 | 每日上限 +5 |
| 被他人收藏 | +1 | 每日上限 +5 |
| 实践档案被浏览满 100 次 | +2 | 每周上限 +4 |
| 发帖被驳回（违规） | -5 | — |
| 被举报成立 | -10 ~ -30 | 按情节 |
| 多次登录 / 完善资料 | +2 | 一次性 |

**分数触发动作**：

| 分数区间 | 状态 |
| --- | --- |
| < 0 | 禁言：禁止发帖 7 天；到期自动恢复，分数清零 |
| 0 – 29 | 先发后审 + 重点抽检 |
| 30 – 59 | 正常发帖 + 10% 抽检 |
| 60 – 99 | 正常发帖 + 5% 随机抽检 |
| ≥ 100 | 信任用户 + 0% 抽检；优先展示 |

分数调整通过 `update public.profiles set reputation = reputation + X where id=?` 完成，每次调整都写 `audit_logs`。

---

## 15. 内容安全合规与应急

### 15.1 平台内容安全义务

依据《网络安全法》《个人信息保护法》《互联网信息服务管理办法》及教育部关于高校网络社区的相关要求，平台履行：

1. **实名制**：注册即收集学号 / 学校，与学生身份绑定（存 profiles.school）。
2. **先发后审 + 敏感词前置 + 举报下架 + 留痕**：社区内容发布后立即公开，提交时做敏感词前置检测；任何用户均可举报，核实后下架；审核、举报与下架操作全程写入 `audit_logs` 留痕。
3. **投诉受理**：每条帖子底部有"举报"按钮，48 小时内响应。
4. **日志留存**：`audit_logs` 保留至少 6 个月，配合监管检查。
5. **未成年人保护**：试点期仅限在校大学生，注册页明确"18+"。

### 15.2 免责与协助监管条款（写进用户协议）

> 本平台为高校学生公益实践交流平台，所有 UGC 内容由发布者自行负责。平台不对内容真实性、合法性作担保；发现违规将依规则删除，并配合校团委、网信部门及执法机关调取日志、协助调查。用户提交内容即视为同意平台在合规范围内对内容进行审核、修改与删除。

### 15.3 应急预案

| 事件 | 响应 |
| --- | --- |
| 出现涉政 / 涉敏内容 | moderator 1 小时内下架；admin 24 小时内书面报校团委 |
| 数据库被异常刷接口 | Worker 层临时把 IP 拉黑名单；Supabase Dashboard 查看活跃会话 |
| AI 厂商额度被刷爆 | Worker 切换备用厂商（Groq → 百炼），前端提示"AI 助手繁忙" |
| Storage 满 1GB | 自动清理 90 天前未访问的临时图片；引导迁移 R2 |
| 账号泄露风险 | 强制全员重置密码；Supabase Dashboard 一键吊销所有刷新 token |

---

## 16. 文件上传校验规范

**MVP 阶段上传为 mock（前端不出文件），正式版接入按此规范执行。**

### 16.1 校验必须在服务端做（Worker / Function），不能只信前端扩展名

| 校验项 | 做法 |
| --- | --- |
| Magic bytes 验真实类型 | 读文件头 4–8 字节：`FF D8 FF` = JPEG；`89 50 4E 47` = PNG；`25 50 44 46` = PDF。扩展名与 magic bytes 不符直接拒。 |
| 大小限制 | 图片 ≤ 2MB；文档 ≤ 20MB；视频 MVP 不开放。超限 413。 |
| 图片重编码 | 服务端用 Sharp / Squoosh 把上传图片重编码一遍，剥离 EXIF、内嵌脚本、ICC profile，输出干净 JPEG/WebP。 |
| 病毒扫描 | MVP 不做；正式版接 ClamAV 或 Cloudflare Malware Scan。 |

### 16.2 桶与域名隔离

- 用户上传文件放**独立 bucket**（`user-uploads`），与主站 `*.pages.dev` **跨域**。
- 正式版走 R2 自定义域 `cdn-media.你的域名.com`，与主站 `你的域名.com` 分 cookie / 分缓存。
- 不允许用户文件嵌入主站 HTML（防 `<iframe>` / 跨站脚本）。
- 图片响应头 `Content-Disposition: inline` + `X-Content-Type-Options: nosniff`。

### 16.3 示例 magic bytes 校验（Worker 伪代码）

```js
async function sniffType(buf) {
  const head = new Uint8Array(buf.slice(0, 8));
  if (head[0]===0xFF && head[1]===0xD8 && head[2]===0xFF) return 'image/jpeg';
  if (head[0]===0x89 && head[1]===0x50 && head[2]===0x4E && head[3]===0x47) return 'image/png';
  if (head[0]===0x25 && head[1]===0x50 && head[2]===0x44 && head[3]===0x46) return 'application/pdf';
  return null;   // 未知类型拒绝
}
```

---

## 17. 敏感词过滤与审核策略

### 17.1 命中策略：违法词拦截，疑似词先发后审

**原则**：宁可放过、不可错杀。除明确违法词（`block`）直接拦截外，疑似词（`warn`）不阻断发布，按「先发后审」进入人工抽检与举报复核，**不要直接拒绝用户提交**。

| 词级 | 处置 |
| --- | --- |
| `block`（违法：涉政、色情、赌博、违禁药） | 直接 422 拒绝 + 写 audit_logs + 通知 admin |
| `warn`（疑似：加微信、私聊、外链） | 接受提交并发布（先发后审），纳入人工抽检与举报复核 |
| 未命中 | 接受提交并发布（先发后审），进入正常抽检 |

### 17.2 中文匹配算法

- **推荐 Aho-Corasick**：一次扫描同时匹配数千个词，O(n) 时间，适合 Worker CPU 时间限制。
- 轻量实现：https://github.com/Briles/aho-corasick 或自写 DFA。
- **词库热更新**：存 Cloudflare KV（`bad-words-block` / `bad-words-warn`），Worker 启动时缓存 5 分钟，管理员在 Dashboard 改 KV 即可热生效，**无需重新部署**。
- 词库不调用外部 AI API（无调用限制、无成本、无泄漏）。

### 17.3 AI 辅助审核（后续）

- 仅作辅助，**不做最终决策**：AI 给可疑内容打 0–1 分，>0.8 自动进人工队列。
- MVP 不做；等第一版有人用过、人工审核队列跑顺再上。

---

## 18. 防机器人（Cloudflare Turnstile）

- **MVP 不接入 Turnstile**：MVP 无登录表单、无公开注册，只有匿名提交表单，靠 IP 限流 + 敏感词前置 + 先发后审 + 举报下架 + 留痕已足够。
- **后续接入点**：阶段二开放注册时，在注册页与提交表单加 Turnstile widget（免费、无 reCAPTCHA 那么烦）。
- 配置位置：Cloudflare Dashboard → Turnstile → Add site → 把 site key 放前端、secret key 放 Worker 环境变量。
