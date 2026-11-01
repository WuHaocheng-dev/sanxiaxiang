# 小队资料录入通道（/intake）

> 一句话：把「收材料」变成一条可转发的链接 —— 管理员复制链接发到微信群，
> 各小队打开就能填，免注册、手机友好、必填只有 3 项，交上来全部进审核队列。

## 给管理员（你）的操作

1. 登录有审核权限的账号（moderator / admin），进入 **我的 → 审核台**。
2. 展开 **「小队资料录入链接」** 面板：
   - 每支队伍一条专属链接，形如 `https://<站点>/intake/<32位令牌>`
   - 点 **复制链接** → 发到对应小队的微信群
   - 点 **重置** 可以让旧链接立刻失效（比如链接被转发给了无关的人）
3. 新建的队伍会自动生成链接（数据库触发器保证），不用手动补。

## 给小队的体验（设计原则）

| 设计点 | 原因 |
|---|---|
| 免注册、打开就能填 | 让 8 个队员都注册账号再录材料，转化率极低 |
| 必填只有 标题/简介/正文 3 项 | 先有材料再谈完整度；12 个红框没人填 |
| 照片直接手机上传（≤6 张，自动压缩） | 三下乡材料 90% 是手机照片 |
| 800ms 自动存草稿（localStorage） | 误关页面不白写 |
| 提交后显示本队最近提交与状态 | 队长不用反复问「审了没」 |
| 顶部固定显示「你在给哪支队伍填」 | 防止把 A 队材料填进 B 队链接 |

另外，打开页面时若队伍**缺学校/省市**，会先弹出「补全队伍信息」卡片 ——
这是数据准确性的第一道闸：所有档案都要有明确的 学校·队伍·地区 归属。

## 安全与限流

- 令牌存在 `team_intake_tokens` 表（**无 RLS 策略**），只有后端 Functions 能读，公开接口拿不到。
- 链接即权限：泄露就点「重置」。
- 同源校验：POST 必须带本站 Origin（防 CSRF）；GET 带了 Origin 也必须匹配。
- 限流（KV 计数）：单 IP 每天 15 份投稿 / 20 张照片；单队每天 30 份 / 60 张。
- 内容过敏感词表（KV `SENSITIVE_WORDS_KV`，缺失时用内置默认表）。
- 入库固定 `status=pending`、`source='intake'`，先审后发。

## 自检（改完代码必跑）

```bash
node scripts/test-intake.mjs --team 1     # 通道自检：链接/提交/照片/清理
node scripts/check-intake-page.mjs --team 1   # 真浏览器打开录入页截图 + 关键元素检查
```

## 相关文件

- `functions/api/intake.js` —— GET 预填 / POST 提交 / POST meta 补队伍信息 / multipart 传照片
- `web/src/modules/intake/IntakeView.vue` —— 表单页（bare 路由：无站内导航干扰）
- `functions/api/moderation.js` —— `intake_list` / `intake_rotate`（审核台取链接与重置）
- `supabase/migrate_20261101_intake*.sql` —— 令牌表、约束放宽、建队触发器
- `supabase/migrate_20261101_review_queue_media.sql` —— 审核队列带出 photos/source
