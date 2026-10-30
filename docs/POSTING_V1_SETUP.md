# 发帖体验 v1 · 上线配置指引（POSTING_V1_SETUP）

> 本次改造（2026-10-29）上线了：魔法链接登录、发帖图片（≤9 张自动压缩上传 Storage）、
> 草稿自动保存、团队名记忆、提交成功页、我的投稿（含审核状态与驳回理由）、审核队列远端化。
> 代码已完成并通过 `npm run build`；**以下云端配置需要你在 Supabase 控制台操作一次**。

## 1. 执行数据库增量（必须）

打开 Supabase Dashboard → SQL Editor，把 `supabase/schema.sql` 的
**第 20 节「发帖体验 v1 增量」**整段复制执行（全部幂等，重复执行无副作用）。

内容包括：
- `posts` 表新列：`images` / `team_name` / `contact` / `topic` / `review_note`
- `practices` 表补 `created_by` 列
- Storage 公共读桶 `media` + 按 uid 路径隔离的上传/改/删策略
- 版主读 pending 帖、写审计日志，作者读自己待审档案等 RLS 策略

## 2. 开启邮箱魔法链接（Email OTP）

Dashboard → Authentication → Sign In / Up：
- Provider **Email** 保持 Enabled（默认开启）；
- 「Confirm email」建议关闭（魔法链接本身就是验证），或按需保留；
- 免费版共享 SMTP 限流较严（约 2 封/分钟），上线推广前建议在
  Authentication → Settings 配置自定义 SMTP（可用免费额度的 Resend / 阿里云邮件推送）。

## 3. 配置站点地址与回跳白名单（必须，否则邮件链接打不开）

Dashboard → Authentication → URL Configuration：
- **Site URL**：填你的正式访问地址（试点期形如 `https://<project>.pages.dev`）；
- **Redirect URLs**：追加 `https://<project>.pages.dev/auth/callback`
  （本地调试再加 `http://127.0.0.1:5173/auth/callback`）。

## 4. 云函数侧（可选）

发帖主路径已改为登录后客户端直写（RLS 兜底：只能写自己 `pending` 帖）。
`functions/api/submit-post.js` 作为兼容入口保留，已支持 `images/team_name/contact/topic` 字段，
无需新增环境变量。

## 5. 本地/演示模式行为（无 .env 时）

- 「登录」为一键演示身份（mock），发帖/图片走 localStorage/dataURL，全流程可演示；
- `npm run dev` 后访问 `/forum/new` 即可验证：选图压缩预览 → 草稿刷新恢复 →
  提交成功页 → 「我的投稿」看待审状态 → `/profile/admin` 审核队列处理。

## 6. 交互链路一图流

```
发帖页 /forum/new
  ├─ 未登录 → AuthPanel 邮箱魔法链接 → /auth/callback → 自动回跳继续发布
  ├─ 选图 → canvas 压缩(1600/q0.82) → 登录且在线：即刻传 Storage(media/posts/<uid>/)
  ├─ 文本草稿 800ms 防抖入 IndexedDB → 刷新/断网恢复
  └─ 提交 → posts(category=forum, status=pending, author_id=me)
              → 成功页 → 我的投稿 /profile/my-posts（待审核/已发布/未通过+理由）
审核员 /profile/admin（role ∈ moderator/admin）
  └─ 队列含图片预览 → 通过/驳回(必填理由→review_note) → 审计落 audit_logs
```

## 7. 遗留事项（下一批）

- 档案表单（PracticeNewView）接图片上传与三步向导（二期）；
- 视频上传（建议接 Cloudflare R2，免费 10GB，限 50MB/60s）；
- 审核通过 Web Push 通知（VAPID）；
- 回帖人昵称展示（post_replies 联 profiles）。
