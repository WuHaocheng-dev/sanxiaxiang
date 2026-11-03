# 功能状态表（2026-11-03 实测）

> 为什么要这份文档：库里有一批表长期 0 行。以前没人说得清「是没做完，还是没人用」，
> 于是每次改代码都要挨个表猜一遍 —— 这才是真正的维护成本。
>
> **结论先行：前端代码里没有死代码**（domain 模块走 `import.meta.glob` 动态加载，
> 用 grep 找引用会误报）。0 行的表全部属于下面三类，是「预留」而不是「垃圾」。
> 所以本轮**没有删表** —— 空表几乎不占空间，而删了将来要重建，属于不可逆操作。

## 一、已上线且实测可用（有数据）

| 表 | 行数 | 状态 |
|---|---|---|
| `regions` | 40 | 区划基础数据，种子数据 |
| `gallery` | 18 | 成果展厅（静态素材） |
| `subject_dist` | 12 | 学科分布统计 |
| `resources` | 9 | 资料库条目 |
| `events` | 8 | 活动/日历 |
| `articles` | 7 | 实践投稿 |
| `notifications` | 7 | 站内通知 |
| `posts` | 6 | 论坛帖子 |
| `bad_words` | 5 | 敏感词 |
| `team_intake_tokens` | 3 | 队伍录入链接令牌 |
| `teams` / `team_members` | 3 / 3 | 队伍与成员 |
| `practices` | 3 | 实践档案 |
| `profiles` | 3 | 用户资料 |
| `audit_logs` | 1 | 审计日志（只追加） |
| `mentor_applications` | 1 | 导师入驻申请 |

## 二、代码正确，只是还没有人用

这一类是**健康**的：链路已修通并有验收脚本守着，0 行只说明还没有真实用户走这一步。

| 表 | 说明 | 验收脚本 |
|---|---|---|
| `likes` / `favorites` / `follows` | 互动三件事 | `audit-interactions.mjs`（12/12） |
| `dm_threads` / `dm_messages` | 私信 | `audit-dm.mjs`（7/7，双账号收发） |
| `demands` | 需求广场 | `audit-demand-flow.mjs`（全链路） |
| `verification_requests` | 人工认证 | 走 `verify_submit()` RPC，实测落库 |
| `reports` | 举报 | `audit-*.mjs` |
| `demand_claims` / `demand_contacts` | 需求认领与联系 | 同上 |

## 三、服务端已实现，前端也已接上（默认隐藏，配好即启用）

这两个能力**后端 + 前端都已就绪**，但入口是「配置驱动」的：对应服务没配时前端自动隐藏，
用户仍走人工认证 / 邮箱密码，不会报错。配好后零改代码即启用。

| 能力 | 已就绪的东西 | 激活需要（都不要改代码） |
|---|---|---|
| 学校邮箱认证 | 4 个 RPC + `functions/api/school-email.js` + 个人中心内嵌表单（`schoolEmail.js` + `ProfileView`） | ① 邮件服务环境变量（Resend / SendGrid / `MAIL_WEBHOOK_URL` 其一）<br>② 可选：`school_email_domains` 填学校域名→校名映射（不填也不影响放行，只影响展示） |
| 微信扫码登录 | `functions/api/wxlogin.js` + `wx_login_tickets` 表 + `AuthPanel` 扫码 UI + `signInWithTokenHash` | ① CF 环境变量 `WX_APPID` / `WX_SECRET` / `WX_BRIDGE_SECRET`<br>② 一个**已发布**的个人主体小程序（免企业执照、免 300 元认证），其 `cloudfunctions/wxlogin` 调本函数 `action=confirm` |

> 注意：个人主体小程序走的是「扫码确认器」路线（网页生成 ticket+小程序码，小程序点确认），
> **不需要**微信开放平台的网站应用资质，合规且零成本。校园邮箱验证同理是自动通道，
> 与人工审核并存，用户二选一即可。

## 四、纯预留表（前后端都无引用）

空表，成本极低，删了不可逆，**保留**。

| 表 | 预留给什么 |
|---|---|
| `kb` | 资料库富文本条目（现在资料库用的是 `resources`） |
| `ai_messages` | AI 助手的对话留档（现在 AI 走 `functions/api/ai`） |
| `badges` / `user_badges` | 徽章体系 |
| `practice_outputs` / `practice_pitfalls` | 实践成果与踩坑（现在合并在 `practices` 表里） |
| `posts_rejected_archive` | 被拒稿件的归档（属审计数据，**不建议删**） |
| `school_email_codes` / `school_email_domains` / `user_school_emails` | 学校邮箱认证的落地表，配合上面的 RPC 使用 |

## 五、怎么让这些表不再空着

这张表本身就是推广的路线图 —— 每张 0 行表对应一个「还没人走过的路径」。

**最小验证闭环**（建议只做这一条）：

```
需求发布 → 需求认领 → 双方私信对接 → 事后发实践档案
```

对应 `demands` → `demand_claims` → `dm_threads` → `practices` 四张表。
一条路径跑通，这四张表就有数据了，其余功能也就有了真实样本可参照。
