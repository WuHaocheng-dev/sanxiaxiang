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

## 三、服务端已实现，但前端没有入口（未启用的半成品）

这两个是**功能完整、只是没接上**，不是没做完。将来要做，直接接前端即可，后端不用动。

| 能力 | 已就绪的东西 | 缺什么 |
|---|---|---|
| 学校邮箱认证 | `create_school_email_code` / `confirm_school_email_code` / `my_school_email` / `is_school_email` 四个 RPC + `functions/api/school-email.js` | 前端零入口（`src/` 里搜不到 `school_email`） |
| 微信登录 | `functions/api/wxlogin.js` + `wx_login_tickets` 表 | 前端零入口；还需要 AppID/Secret 与开放平台资质 |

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
