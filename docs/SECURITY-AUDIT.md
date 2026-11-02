# 安全审计报告（2026-11-03）

> 方法：以匿名身份和普通登录用户身份，直接对生产库的 REST 接口做越权探测
> （等价于攻击者拿浏览器 F12 里的 anon key 直接打 API，绕过所有前端限制），
> 逐表验证「谁能读、谁能写、能不能冒充别人」。所有结论都有可复现的请求。

## 一、发现并已修复的问题

### 🔴 严重

| # | 问题 | 攻击方式 | 修复 |
|---|------|----------|------|
| 1 | **私信表全员可读可改**。`dm_threads`/`dm_messages` 的 RLS 策略是 `using(true)`，任何人（连登录都不用）可以拉走全部私信、修改任意会话、伪造消息 | `GET /rest/v1/dm_messages` 直接 200 | 收回 anon/authenticated 全部权限，仅 service_role 可访问（当前前端私信走本地存储，远端表未启用；将来做真私信必须按参与者重新设计，不许回到 `true`） |
| 2 | **导师入驻申请泄露个人信息**。表里有手机号/邮箱，SELECT 策略是 `true`，可被匿名全量拉走 | `GET /rest/v1/mentor_applications` 返回所有申请人的 phone/email | 收回 SELECT（申请提交仍开放），只有后台能读 |
| 3 | **敏感词库可读可写**。`bad_words` 根本没开 RLS，攻击者可拉走全部屏蔽词（精准绕过审核）、可删词（让违规内容过审） | `GET/DELETE /rest/v1/bad_words` 匿名直接成功 | 开 RLS + 收回权限；审核触发器改为 SECURITY DEFINER，词库对用户不可见但校验照常执行 |
| 4 | **被驳回内容归档无 RLS**。`posts_rejected_archive` 匿名可枚举（用户被拒稿的原文） | 同上 | 开 RLS + 收回权限 |

### 🟠 中危

| # | 问题 | 攻击方式 | 修复 |
|---|------|----------|------|
| 5 | **伪造关注关系**：`follows` 的 INSERT 策略不校验 follower_id，可以冒充任何人关注/取关 | 以 A 的 uid 插入 follows | 策略改为 `follower_id = auth.uid()::text`，且仅登录用户 |
| 6 | **Storage 无限制**：media / post-images 桶没有体积和类型限制，可被当免费图床/文件盘（传 1GB 文件） | `POST /storage/v1/object/media/任意路径` | 桶级限制 50MB + 白名单 MIME（jpg/png/webp/gif/mp4/mov/webm）；媒体写入策略本来就有「路径第一段=自己 uid」的约束，保持不变 |
| 7 | **个人资料列级授权缺口**：改昵称会因 `updated_at` 未授权整单失败（等于「改不了名字」的根因之一），同时 `role`/`reputation` 只靠授权保护，缺一道纵深 | 注册→编辑资料→保存 | 授权补齐用户可改列；新增 BEFORE UPDATE 触发器：非 admin 改 role/reputation 直接拒绝（即使将来有人误授表级权限也改不了） |
| 8 | **profiles.identity 约束与产品脱节**：库里只认 `student/teacher/leader/other`，UI 发的是中文枚举 → 保存身份永远失败 | — | 约束扩展为中文枚举 + 兼容旧英文值 |

### ✅ 探测后确认安全的部分

- **发帖/回帖**：匿名 insert 被拒（401）；普通用户不能把别人的帖子改成 `published`（RLS 拦截）；`status` 只能 draft/pending，发布必须走审核台。
- **提权**：把 `profiles.role` 改成 `admin` → 403（列级授权 + 触发器双保险）。
- **冒充**：不能替别人加入队伍（`team_members` 要求 user_id = auth.uid()）、不能改别人队伍的 creator_id（UPDATE 不命中，0 行生效）。
- **需求联系方式**：`demand_contacts` 只对「已认领的队伍 / 发布者本人」可见，未认领前谁都拿不到联系方式——这个设计很好，保留。
- **审核接口** `/api/moderation`：无凭证返回 401；legacy 管理口令只能读队列，写操作必须是有 moderator/admin 角色的登录用户，且转发用户 JWT 进 RPC 可审计。
- **录入通道** `/api/intake`：令牌一次性、限频、敏感词、类型/大小校验齐备。
- **CSP**：`script-src 'self'`，注入型 XSS 没有执行空间（用户图片走同源代理，a 标签外链有 rel 限制）。

## 二、遗留建议（按优先级）

1. **服务端限频**：PostgREST 直连没有速率限制。当前靠敏感词 + 审核兜底，等量上来后在 Cloudflare 上加 WAF rate limiting rule（`/sb/*` 每 IP 每分钟 60 次）。
2. **图片内容安全**：上传只校验了类型，没做内容审核；上量后接 Cloudflare Image Checks 或人工巡检。
3. **magiclink / 微信登录**的 confirm 接口已有 HMAC + 一次性票据，建议再给 `/api/wxlogin?action=confirm` 加云函数出口 IP 校验（等微信侧配置好后做）。
4. `mentor_applications` 的匿名 INSERT 目前无限制，可被脚本刷垃圾申请——后续加 Turnstile 或限频。

## 三、复现/回归

迁移文件：`supabase/migrate_20261103_core_fix.sql`（幂等，可重复执行）。
回归探测脚本（临时）：匿名读 `bad_words`/`dm_messages`/`mentor_applications` 应全部 401；
登录用户 `PATCH profiles?role=admin` 应 403；匿名 `POST posts` 应 401。
