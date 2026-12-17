# 数据库说明（Supabase / PostgreSQL）

本项目的后端数据全部基于 **Supabase**（托管 PostgreSQL + Auth + Storage + 行级安全 RLS）。本文介绍库结构、初始化方式、权限模型与备份。

> 仓库只包含**结构（DDL）与迁移脚本**，不包含任何真实用户数据、密码或服务端密钥。

---

## 1. 技术组成

| 能力 | 实现 |
| --- | --- |
| 关系数据库 | PostgreSQL（Supabase 托管） |
| 身份认证 | Supabase Auth（邮箱+密码、可选微信登录） |
| 图片/文件 | Supabase Storage（用户上传的图片、视频等） |
| 权限控制 | 表级 RLS 策略 + 数据库函数（配额、写权限、审核状态等） |
| 自动化 | 触发器（`updated_at`、审核流转、计数维护等）、定时任务（清理/保留策略） |
| 边缘接口 | Cloudflare Pages Functions（限流、Origin 校验、邮件、代理等），使用用户 JWT 或服务端密钥 |

规模（以当前迁移为准）：约 **46 张业务表**、**160+ 条 RLS 策略**、**80+ 个函数**、**29 个触发器**，以及若干 Storage 存储桶。

---

## 2. 初始化方式

数据库脚本位于 `supabase/`：

- `schema.sql`：较早的完整基线（约 20 张核心表、RLS、触发器）。
- `migrate_YYYYMMDD_*.sql`：按日期递增的增量迁移（建表、加列、索引、RLS、函数、触发器、定时任务等）。
- `apply_all_20261029.sql`：2026-10-29 当天全部变更的**合并快照**。
- `init_clean.sql`：2026-10-30 生成的早期“一次跑通”干净脚本（仅含当时的少量表，**已过时**，不建议作为当前完整库）。
- `backup/pg_dump.sh`：逻辑备份脚本。

### 推荐：在空库上按顺序执行

1. 在 Supabase 控制台新建项目，进入 **SQL Editor**。
2. 先执行基线 `supabase/schema.sql`。
3. 再按文件名日期顺序执行所有 `supabase/migrate_*.sql`：

   ```bash
   # 仅示意顺序；也可在 SQL Editor 中逐个运行
   ls supabase/migrate_*.sql | sort
   ```

4. 若某条语句报“已存在 / duplicate column / relation already exists”，通常表示该变更已包含在基线或更早迁移中，**跳过该条即可**；建议在全新空库上执行以获得最干净的结果。

### 备选：使用首批合并快照

如果你希望跳过 2026-10-29 当天的零散迁移：

1. 执行 `supabase/apply_all_20261029.sql`（它已合并当天的 `migrate_20261029_*.sql`）。
2. 再从 `migrate_20261030_*.sql` 开始，按日期顺序执行后续迁移。

> **不要**同时执行 `apply_all_20261029.sql` 和 `migrate_20261029_*.sql`，除非你确认脚本具备完整的幂等保护。

### 可选：种子内容

`scripts/seed-content.mjs` 可写入示例文章/资源等内容。它通常需要服务端访问令牌（`SUPABASE_ACCESS_TOKEN` 或 `service_role`），属于可选步骤；不执行也不影响前端以 mock 模式运行。

---

## 3. 表结构分组

以下为主要业务域（实际以迁移脚本为准）：

### 用户、认证与实名
- `profiles`：用户资料（昵称、头像、角色、审核状态等），与 `auth.users` 一对一。
- `user_real_names` / `verification_requests`：实名认证申请与状态。
- `user_school_emails` / `school_email_codes` / `school_email_domains`：学校邮箱认证、验证码与允许的邮箱域名。
- `wx_login_tickets`：微信扫码登录的一次性票据。
- `team_intake_tokens`：建队/招募邀请令牌。

### 团队、组队与地区
- `teams` / `team_members`：团队与成员关系、角色。
- `regions`：地区/城市字典。

### 实践档案与成果
- `practices`：实践项目/档案主表。
- `practice_outputs`：实践产出（图文、文件等）。
- `practice_pitfalls`：踩坑/经验沉淀。
- `articles` / `gallery` / `resources` / `kb`：文章、展厅图片、资料库、知识库。
- `stats` / `subject_dist`：统计与学科分布（物化/汇总数据）。

### 需求对接（乡约）
- `demands`：实践需求/招募。
- `demand_claims`：认领/报名记录。
- `demand_contacts`：受控展示的联系方式。

### 社区互动
- `posts` / `post_replies` / `comments`：帖子、回复、评论。
- `likes` / `favorites` / `follows`：点赞、收藏、关注。
- `notifications`：通知。
- `reports`：举报。
- `bad_words` / `badges` / `user_badges`：敏感词、徽章体系。
- `events` / `app_events` / `audit_logs` / `error_logs`：事件埋点、审计与错误日志。
- `posts_rejected_archive`：被驳回帖子的归档。

### 私信与导师
- `dm_threads` / `dm_messages`：私信会话与消息。
- `mentor_applications`：导师申请。

### 其他
- `map`：地图相关数据。

---

## 4. 权限模型（RLS）

- 所有业务表默认开启 **Row Level Security**，策略集中在 `schema.sql` 与各迁移中。
- 前端使用 `anon key` 直连时，只能访问策略允许的行；写操作通常要求登录、昵称完整、通过学校邮箱/实名等条件。
- 关键业务规则由数据库函数兜底，例如：
  - `can_write(...)`：判断当前用户是否具备发帖/建队/发需求权限；
  - `post_quota_left()`：计算 24 小时发帖额度（未认证与已认证不同）；
  - 审核状态、团队角色、联系方式可见性等均有对应函数与触发器。
- 边缘函数（`functions/api/*`）会再次校验 Origin、JWT 与限流，并以“用户自己的 JWT”写库，让 RLS 做最终裁决；只有极少数管理/备份任务使用 `service_role`。

> 安全边界：`service_role` 密钥拥有绕过 RLS 的最高权限，**只能放在服务端环境变量中，绝不能进入前端代码、`VITE_` 变量或 Git 历史**。

---

## 5. 存储桶

用户上传的图片/视频等存放在 Supabase Storage（迁移中通过 `storage.buckets` 初始化，常见为媒体/头像类桶）。

- 桶的访问策略、单文件大小限制与上传 RLS 见对应迁移（如 `migrate_20261103_media_upload_rls.sql`）。
- 前端图片可通过 CDN 镜像加速；原始素材不入库，避免仓库体积过大。

---

## 6. 认证与第三方登录

- 邮箱+密码：Supabase Auth 内置。
- 学校邮箱认证：验证码流程见 `docs/SCHOOL_EMAIL_SETUP.md`。
- 微信扫码/小程序登录：见 `docs/WECHAT-LOGIN.md` 与 `miniprogram/`。

---

## 7. 备份与维护

- 逻辑备份：`supabase/backup/pg_dump.sh`（需数据库连接串/服务端凭据）。
- 定时清理与保留策略：见 `migrate_20261207_retention_cron.sql` 等。
- 建议在 Supabase 控制台开启自动备份，并定期导出关键表。

---

## 8. 环境变量（数据库相关）

| 变量 | 位置 | 说明 |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | 前端 `.env` | Supabase 项目 URL（公开） |
| `VITE_SUPABASE_ANON_KEY` | 前端 `.env` | 匿名公钥（公开，受 RLS 约束） |
| `SUPABASE_SERVICE_ROLE_KEY` | 仅服务端（Cloudflare/CI） | 管理密钥，**禁止前端与入库** |
| `SUPABASE_ACCESS_TOKEN` | 仅服务端 | Supabase 管理 API 令牌（备份/自动配置） |
| `SUPABASE_PROJECT_REF` | 仅服务端 | 项目引用 ID，用于管理 API |

完整前端变量见 `web/.env.example`，部署变量见根目录 `.env.cf.example`。
