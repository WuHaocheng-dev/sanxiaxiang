# 安全审计记录（SECURITY_AUDIT）

> 审计日期：2026-10-29（第二轮补强）
> 范围：schema.sql（19 表 55+ RLS）、functions/api（6 个 Function）、ai-proxy/worker.js、Storage 策略
> 分级：🔴 高 / 🟡 中 / 🟢 低。红/中已直接修复；🟢 留作后续待办。

---

## 一、已修复（红/中）

| # | 位置 | 问题 | 风险 | 处置 |
|---|---|---|---|---|
| 1 | `profiles_update_self` 缺列级权限 | 登录用户可 UPDATE 自己的 `role` 字段，提权为 admin | 🔴 提权 | 加 `revoke update on public.profiles from anon, authenticated; grant update (username, avatar_url, bio, school) to authenticated;` 列级锁死 role/reputation |
| 2 | `posts_update_self` 缺 WITH CHECK | 作者可把自己 pending 帖改成 published，绕审核 | 🔴 绕审 | policy 加 `with check (auth.uid()=author_id and status in ('draft','pending'))` |
| 3 | `practices_update_self` 缺 WITH CHECK | 作者可把自己 pending 档案改成 approved | 🔴 绕审 | policy 加 `with check (auth.uid()=created_by and status='pending')` |
| 4 | `practices_insert_auth` 允许 status='approved' | 用户插入时直接带 approved 状态，跳过审核 | 🔴 绕审 | 改为 `with check (auth.uid()=created_by and status='pending')` |
| 5 | Storage `media` 桶无 Content-Type 限制 | 公共桶可上传 `.html/.svg` 带脚本，存储型 XSS | 🔴 XSS | insert policy 加 `and (metadata->>'content-type') in ('image/jpeg','image/png','image/webp','image/gif','application/pdf')` |
| 6 | `admin-login.js` 无 IP 限流 | 口令可被无限爆破 | 🟡 爆破 | 加 RL_KV 计数：每 IP 每小时 10 次，超限 429 |
| 7 | `submit-post.js` images 数组未校验 URL scheme | 可传 `javascript:` / `data:text/html` 外链 | 🟡 反射 XSS | 加 `isSafeUrl()`：仅放行本站相对路径或 http(s) URL |
| 8 | Storage media 注释与策略不一致 | 注释写 `posts/<uid>/`，策略实际是 `<uid>/` | 🟢 文档 | 注释更正为 `<uid>/xxx.jpg` |

---

## 二、已知低危 / 待办（🟢）

| # | 位置 | 问题 | 建议处置 | 优先级 |
|---|---|---|---|---|
| L1 | `profiles_select_public using(true)` | 全列可读；当前无敏感列，但未来加手机号/微信号需改列级授权（参照 posts 20.5 的 revoke/grant 写法） | 加联系字段时同步收紧 | P2 |
| L2 | `events_moderator_write for all` | 包含 SELECT 权限冗余（events 本就公开读） | 无害，保留 | — |
| L3 | `follows/favorites` select all | 关系图谱可被枚举 | MVP 数据量小可接受；扩校后改本人可见 | P2 |
| L4 | `audit_logs` 无自动清理 | 表会无限增长 | 加定时任务删 6 个月前记录（pg_cron 或 GitHub Action） | P1 |
| L5 | JWT 未设 nbf | payload 未声明 not-before | N/A（登录即发，无需 nbf） | — |
| L6 | `service_role` env 未配时 submit-post 返回 500 而非优雅降级 | 前端看到栈 | 加 env 存在性预检，返回 503 `not-configured`（与 admin-login 同模式） | P1 |
| L7 | 无 Web 应用防火墙（WAF）规则 | Cloudflare 免费层自带基础 WAF | 正式域名单独加 WAF 规则 | P2 |
| L8 | 无 Sentry / 错误监控 | 生产报错只能靠用户反馈 | 接 Sentry 免费档（评审报告 P1 已列） | P1 |
| L9 | Storage media 桶 public 读无 Referer/防盗链 | 图床可能被外站盗链 | Cloudflare 开启 Hotlink Protection | P2 |
| L10 | 敏感词库默认值仅 4 个 block 词 | 依赖 KV 热更新；KV 未配时形同虚设 | 首版上线前由校团委提供 ≥50 词初始库写入 KV | P0（上线前） |

---

## 三、已确认无问题的点

- `ai-proxy/worker.js`：CORS 白名单写死 `ALLOWED_ORIGIN`，不回显任意 Origin；限流走 KV（未绑定降级内存并标注 X-RateLimit-Mode）；`PROVIDER_API_KEY` 仅 env 注入，前端 bundle 无；提示词注入 BLOCK_PATTERNS 已拦。
- `admin-me.js`：JWT 验签用 `crypto.subtle.verify('HMAC', SHA-256)`，校验 exp；cookie HttpOnly/Secure/SameSite=Strict 齐全。
- `posts.contact` 列：已在 schema §20.5 通过 `revoke select + grant 显式列清单` 从 anon/authenticated 读中剔除。
- IDOR：普通用户改 post_id 无法编辑他人内容——RLS 用 `auth.uid()=author_id` 兜底，moderator 操作需 `exists(select role in moderator/admin)`。
- `idempotency_key` UNIQUE 约束在 posts 与 practices 均已就位，Function 层 `resolution=merge-duplicates` 兜底双发。

---

## 四、上线前必过清单（P0）

- [ ] KV `SENSITIVE_WORDS_KV` 写入 ≥50 词 block 初始库
- [ ] `ADMIN_PANEL_TOKEN` 与 `ADMIN_JWT_SECRET` 用 64 位 hex 随机串
- [ ] Cloudflare Pages 环境变量全部 Encrypt
- [ ] 用无痕窗口测：未登录访问 `/admin` 应 401；错口令 5 次后应 429
- [ ] 上传 `.html` 文件到 media 桶应被 Storage policy 拒绝

---

## 五、第二轮补强（2026-10-29 下午，发帖 v1 之后复审）

> 背景：发帖主路径已改为登录后客户端直写，Function 仅作兼容通道。复审发现下述新洞并已修复。

| # | 位置 | 问题 | 风险 | 处置 |
|---|---|---|---|---|
| R1 | `submit-post.js` / `submit-practice.js` | `author_id`/`created_by` 直接取 body——任何人传他人 uid 即可**冒名发帖/冒名交档案**（service_role 绕过 RLS） | 🔴 身份伪造 | Function 改从 `Authorization: Bearer` 的 Supabase JWT 经 `/auth/v1/user` 解析真实 uid；posts 未登录 401（author_id NOT NULL），practices 未登录回退 null 保留匿名档案 |
| R2 | `submit-post.js` / `submit-practice.js` | `resolution=merge-duplicates` 按幂等键**整行覆写**：已知他人 idempotency_key 可篡改其已发布内容、把 published 改回 pending | 🔠 篡改 | 改 `ignore-duplicates`；冲突时空数组则回查已有行返回（幂等语义不变，不覆写） |
| R3 | `post_replies` 全链路 | 回帖客户端直插即全网可见：**无敏感词、无过滤、无限流** | 🟠 UGC 裸奔 | schema §21.1 建 `bad_words` 表（SECURITY.md §7.2 设计）+ block 级触发器拦 posts 与 post_replies（客户端直写路径此前绕过 Function 过滤，触发器为最后防线） |
| R4 | `notifications` 表 | 表与 RLS 建了但**无任何触发器**，永远不产生数据 | 🟠 功能缺失 | schema §21.2：reply/like/follow 三触发器（security definer），不自我通知 |
| R5 | `reports.target_id bigint` | target_type 含 `'user'`（uuid），bigint 装不下，用户举报功能在 DB 层不可实现 | 🟠 类型缺陷 | 基定义改 text + §21.3 幂等迁移（bigint→text USING cast） |
| R6 | `view-post.js` | 注释自认"无鉴权、无限流"，循环 POST 可无限刷 views | 🟡 刷量 | 补 RL_KV 每 IP 每小时 60 次，未绑 KV 降级放行 |
| R7 | `submit-practice.js` | school/team_name/location 无长度上限（DB 亦无 check），可塞超长串；start/end 日期不校验先后 | 🟡 输入校验 | 补长度截断（60/60/200）与 end≥start 校验；敏感词覆盖扩到 school+team_name |

### 待团队讨论（未动手，涉及前端契约）

- **P1** `practices` 双轨字段：`province_code/duration_hours/member_count` 与 `region_code/duration/headcount` 并存，两套列写入展示迟早打架，建议二选一并出迁移。
- **P2** `posts` 列授权含 `review_note`（§20.5），游客可读审核备注；因"我的投稿"需展示驳回理由，作者可见是需求，做到"仅作者可见"需按行判断列权限（security definer 读通道），MVP 可接受。

---

## 六、SECURITY DEFINER 审计（2026-12-07）

> 范围：`supabase/*.sql` 中所有 `security definer` 函数，以及 `web/src`、`functions/api`、`.github/workflows` 的实际调用方。
> 结论：**未发现低权限用户可借 SECURITY DEFINER 越权改数据的新路径**；本轮只收紧了两个卫生问题。

| 函数 | 调用方 | 权限边界 | 审计结论 |
|---|---|---|---|
| `is_verified(uid)` / `is_reviewer(uid)` / `is_moderator(uid)` | RLS 策略、`verify_*`、`review_decide`、`profiles_guard_verify` | anon/authenticated 可执行；函数内只看 `auth.uid()` | 🟡 原实现接受任意 uid，可探测他人认证/角色。本轮改为**只认当前用户**，传他人 uid 返回 false |
| `can_write(kind)` / `post_quota_left()` | posts/teams/demands 的 INSERT RLS | 只给 authenticated；`auth.uid()` 为空即 false | ✅ 只读判定，写库仍由 RLS 兜底 |
| `get_review_queue()` / `review_decide(...)` | `profile.js` 审核台 | 只给 authenticated；函数内自查 moderator/admin；`review_decide` 是唯一发布入口 | ✅ 越权调用会抛 `forbidden` |
| `demand_verify(...)` / `verify_review(...)` / `verify_queue(...)` / `verify_revoke(...)` | 审核台、认证审核页 | 只给 authenticated；函数内自查 reviewer/admin；撤销仅 admin | ✅ 未发现绕过路径；本轮显式收回 anon |
| `verify_submit(...)` / `verify_my_status()` / `verify_set_real_name(...)` | `verify.js` | 只给 authenticated；写自己，材料路径必须在自己 uid 下 | ✅ 无目标用户参数，不能代他人提交 |
| `get_user_public_card(uid)` | `contact.js` 用户卡片 | anon + authenticated；只返回打码真名，微信/QQ 仅在 `contact_public` 或本人时返回 | ✅ 公开信息范围可控 |
| `get_my_contacts()` / `export_my_data()` / `delete_my_account()` | `auth.js`、`profile.js` | 只给 authenticated；全部以 `auth.uid()` 为唯一目标 | ✅ 不接受他人 uid |
| `send_dm(peer, body)` | 私信页 | 只给 authenticated；发送者固定为 `auth.uid()` | ✅ 不能冒名发私信；本轮显式收回 anon |
| `team_join` / `team_review_join` / `team_set_member_role` / `team_transfer_leader` / `team_remove_member` / `team_leave` / `team_disband` / `team_update_info` | `teams.js` | 只给 authenticated；内部校验队长/副队长/成员身份 | ✅ 普通成员不能改他人角色或解散队伍 |
| `create_school_email_code(user_id, email)` | `functions/api/school-email.js`（service_role） | 仅 service_role；明文验证码只回服务端 | ✅ 前端无法调用 |
| `confirm_school_email_code(email, code)` / `my_school_email()` | `schoolEmail.js` | 只给 authenticated；验证码按 `auth.uid()+code` 哈希校验 | ✅ 不能替他人认证 |
| `search_published(q, lim)` | `search.js` | anon + authenticated；只查 `status='published'`，limit ≤ 50 | ✅ 不泄露待审内容 |
| `bump_views` / `archive_stale_rejected` / `purge_old_notifications` / `purge_rejected_archive` / `record_ai_screen` | `view-post.js`、`.github/workflows/retention.yml`、AI Worker | 仅 service_role（2026-11-05 与 2026-12-07 迁移） | ✅ anon/authenticated 不可执行 |
| 触发器函数（`handle_new_user`、`profiles_guard_*`、`teams_add_creator_as_leader`、`create_team_intake_token`、`filter_bad_words`、`audit_append_only`、通知/计数触发器） | 数据库触发器 | 返回 `trigger`，不能作为 RPC 直接调用 | ✅ 无公开调用面 |

**本轮处置**：新增 [`migrate_20261207_security_definer_acl.sql`](../supabase/migrate_20261207_security_definer_acl.sql)，把三个判定函数改为只认当前用户，并显式收回 `can_write` / `post_quota_left` / `demand_verify` / `send_dm` / `export_my_data` / `verify_my_status` / `verify_set_real_name` / `mask_real_name` 的 anon 执行权。

**仍需人工确认**：迁移需要在 Supabase SQL Editor 执行后才在线上生效；执行后可用文末自检查询核对 ACL。

- **P2** admin JWT 12h 内无法吊销（admin-logout 不失效令牌），正式运营前考虑 KV 黑名单或缩短有效期。
- **P1** 通知触发器已能产生数据，但**前端尚无通知中心 UI**（profile 模块），下一批排期。

---

## 六、第三轮：前端数据一致性与交互缺陷（2026-10-29 晚，联调实测）

> 方法：本地 playwright 集成套件实跑（29 用例）+ 两处用户报障的复现/回归用例。所有修复均已通过 `vite build` 与套件回归。

### 6.1 已修（数据可见性 / 状态机）

| # | 位置 | 问题 | 影响 | 处置 |
|---|---|---|---|---|
| F1 | `services/domains/practices.js` `getPractice` | 本地模式只查种子 json，不查 `practices:pending-submissions` | 审批通过的档案在列表里能看到，**点进去「未找到该档案」**；作者自己的 pending 档案也无法回看 | 改为先查运行时暂存区再查种子；pending/rejected 记录仅详情页可见，列表仍只出 published |
| F2 | 同上 `filterLocal` | ① 合并后二次 `fromRow` 映射；② 省份筛选是**字符串全等**：记录存 6 位代码、URL 传「甘肃」即筛空 | 经验图谱跳转 `?province=甘肃` 常驻空列表 | 直接对原始行归一后筛选；新增省名↔省级码归一表（含「甘肃/甘肃省」「内蒙古/内蒙古自治区」），两侧统一比对 2 位前缀 |
| F3 | `domains/profile.js` `reviewItem`（forum 种子分支） | 通过/驳回直接改内存里的种子对象 | 审核通过的演示帖**刷新后又变回待审核**，审核流程演示不闭环 | 种子帖只读，审核结果落 `forum:seed:status` 覆盖层；`forum.js mergePosts` 读取该覆盖层 |
| F4 | `modules/profile/AdminView.vue` | `confirmReject` 先清空 `reason` 再拼提示；`approve` 失败静默 | 审核员永远看到「已驳回：」后面空白；通过失败也会以为成功 | 先取局部变量再提示；失败走 toast 且不解锁 doneMap |
| F5 | `modules/practices/PracticesListView.vue` | `onMounted` 只读 `theme/province`，**URL 里的 `keyword` 被丢弃** | 带关键词跳转后列表根本没过滤，用户以为"搜索坏了" | 一并读取并回填搜索框 |

### 6.2 已修（发帖图片链路，用户报障 ⑥a 同类）

| # | 位置 | 问题 | 影响 | 处置 |
|---|---|---|---|---|
| I1 | `ForumComposeView.vue` `onFiles` | 持 push 前的原始字面量改 `status`，绕过 proxy set trap | 图已压好但 `picsBusy` 缓存不失效 → **提交按钮永久禁用、格子停在「处理中…」** | 入列即 `reactive()`，统一走 `processPic/uploadPic` 改代理属性 |
| I2 | 同上 `flushLocalPics` | 单张上传失败时无 try/catch，状态永久停在 `uploading` | `picsBusy` 恒 true → 按钮再也点不了，只能刷新页面重写内容 | 逐张 catch 落 `error` + 可点击重试；汇总失败抛出可读文案 |
| I3 | 同上 `onFiles` | 9 张图**串行**压缩，逐张才出缩略图 | 移动端 3~5 秒无反馈，主观"卡死" | 先整批占位（一次铺满九宫格）再 3 并发压缩池 |
| I4 | `utils/media.js` `compressImage` | 远端模式也用 `toDataURL()` 当预览 | 9 张 1600px 图的 base64 常驻内存（每张 1~3MB），移动端易白屏 | 预览改 `blob:` objectURL（零拷贝），仅在本地演示模式生成 dataURL；删除/重置/离开页面统一 revoke |
| I5 | 同上 | 画布未铺底即 `toBlob('image/jpeg')` | 透明 PNG 转 JPEG 后**透出黑色块** | 先 `fillRect` 白底再绘制；开 `imageSmoothingQuality='high'` |

### 6.3 已修（输入注入与静默失败）

| # | 位置 | 问题 | 影响 | 处置 |
|---|---|---|---|---|
| S1 | `practices.js` / `articles.js` 的 `.or('title.ilike.%kw%'…)` | 关键词**原样拼进 PostgREST 过滤器**；`,` `(` `)` 是语法字符，`%` `_` 是通配符 | 输入「支教,调研」→ 接口 400 → 列表整片空白；输入 `%` → 变成"匹配全部"；可被拼进额外条件 | `internal.js` 新增 `sanitizeKeyword()`：去语法字符、转义通配符、限长 50，两处统一调用 |
| S2 | `ForumDetailView.vue` `sendReply` | 无 `catch`，失败只留控制台未处理拒绝 | 未登录/命中敏感词/断网时点「发送」**毫无反应** | catch 后 toast 出具体原因；并发防抖（sending 中不重复提交） |

### 6.4 本轮新发现、未改（需产品/后端决策）

- **🟠 报名加入是"假成功"**：`teams.joinTeam` 只有 localStorage 分支，远端模式同样不落库 → 队长永远收不到申请，用户却看到"申请已发送"。要真做需补 `team_members.status`（pending/approved）+ 队长审批入口 + RLS（当前策略允许任何人把自己插进任何队伍）。
- **🟠 演示模式的管理员门禁是纯前端**：`sessionStorage['profile:admin-gate']='1'` 即可解锁审核台；`VITE_SITE_ADMIN_TOKEN` 会被打进 bundle，任何人可提取。仅影响本地演示数据，但**正式环境必须确保 `/api/admin-login` 可用**（Functions 缺失时会静默降级到 demo 门禁）。建议：`import.meta.env.PROD && !backend` 时直接禁用演示登录。
- **🟡 本地演示态社区列表会展示 `pending` 帖**（带「待审核」角标）。作为审核闭环演示可接受，但和"先审后发"的对外承诺冲突，正式运营前应只出 published。
- **🟡 通知中心数据源是 localStorage**（`forum:notifications`），远端模式不读 `notifications` 表，跨设备不同步。
- **🟡 稳定性**：`smoke.spec.js` 的「动态详情」用例偶发超时（`page.screenshot({fullPage:true})` 在长页面+并发下等待字体/图片超 30s），单独重跑必过，属用例稳定性问题，建议加 `animations:'disabled'` + 缩短 fullPage 截图范围。

### 6.5 本轮新增回归用例

- `tests/practices.spec.js`：运行时档案列表可见+详情可打开；省份中文名/代码等价命中；待审档案列表不出现但详情提示审核中。
- `tests/forum.spec.js`：3 张图选完遮罩消失且按钮解禁（⑥a 回归）；带图提交进入成功态。

---

## 七、第四轮：审核流水线与多管理员体系（2026-10-29 晚）

### 7.1 先审后发的唯一通道

- `supabase/migrate_20261029_review_pipeline.sql`：`review_decide()` 是**唯一**能把 status 改为 published 的入口（security definer + `is_moderator()` 二次校验）。RLS 层无任何其他写入 published 的路径。
- 多管理员不再是共享口令：审核 API 的写操作强制使用**管理员个人 Supabase JWT**（`Bearer` 转发给 PostgREST，RPC 内 `auth.uid()` 即操作人）。历史 `admin_session` Cookie 只允许读队列、不能裁决——共享口令下无法追责的操作被直接封堵。
- 并发防撞车：`claimed_by` 30 分钟软锁，他人锁定期间裁决直接报错；超时自动释放。

### 7.2 AI 预审：只标记、不放行

- `record_ai_screen()` 只写 `ai_score/ai_label/ai_reasons/ai_model/ai_checked_at`，函数 grant 限定 service_role，普通账号连调用权限都没有。
- `functions/api/moderation.js` 的 `screen` action：AI（经 ai-proxy）优先，**不可用自动降级为本地启发式**（敏感词/手机号/诱导加微/QQ号/外链/水帖），永远有据可查。
- AI 判定全部落审计（`ai.screen`），无一条不留痕。

### 7.3 审计只追加

- `audit_logs` 加 `BEFORE UPDATE OR DELETE` 触发器直接 raise——包括用 service_role 也改不了历史记录；失败决策同样写 `result='fail'`，谁在什么时候试图干什么全部可查。

### 7.4 登录 / 注册真流程

- `/login` 独立登录页（免密码魔法链接、域名一键补全、协议必勾、60s 重发冷却、防开放重定向）。
- `/onboarding` 三步资料补全（昵称/学校/身份/关注方向），写 profiles + localStorage 双轨；未登录访问由路由守卫拦回 `/login?redirect=…`，登录后原路返回。
- `auth store` 镜像 profiles（nickname/school/role），新增 `canReview / isAdmin / needsOnboarding` getter。

### 7.5 实时与体验基座

- `useRealtime.js`：内容通道（published 变更 → 全站"有新内容"气泡）+ Presence 在线人数；全部静默降级，不阻塞主流程。
- `GlobalOverlays.vue`：进度条/新内容气泡/在线徽标以独立 app 实例挂载，不侵入 App.vue（并行开发冲突最小化）。
- `motion.css`：四档时长/三档缓动/弹性曲线、方向感知转场类、骨架微光、`prefers-reduced-motion` 全局降级、按钮禁用可视态。

---

## 八、第五轮：规模化与数据治理（2026-10-29 深夜）

详见《第五轮报告-双形态与规模化治理.md》。要点：

- 游标分页替代 OFFSET；已发布内容部分索引；中文搜索走 pg_trgm（不用 tsvector 分词）
- 回帖计数去规范化（触发器维护 replies_count，含存量回填）
- 驳回内容 90 天归档、已读通知 90 天清理（pg_cron 调度）
- PIPL 合规：`export_my_data()` 导出、`delete_my_account()` 脱敏注销（PII 全部不可识别）
- 定位隐私：经纬度永不出设备，省级粒度够用即不过度收集；推荐画像本地可清除可导出
- 发现并已修：profiles 缺 nickname/identity/tags 列导致资料补全远端静默失败（迁移已补列）
