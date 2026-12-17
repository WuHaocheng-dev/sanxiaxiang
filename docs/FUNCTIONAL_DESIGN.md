# 三下乡全国大学生实践交流平台 · 功能设计文档

> 版本 v2.0（按"不做管理系统"专业框架重构）｜ 编写日期 2026-10-28 ｜ 用途：大创申报 / 项目答辩直接引用
> 技术底座：Vue3 + Vite（移动优先 PWA）＋ Supabase（PostgreSQL 免费层）＋ 免费 AI API ＋ Cloudflare Pages/R2，**全程零成本**。
> 本文只定义"做什么、为什么做、做到什么程度（优先级）、数据长什么样"；架构、安全、部署、Supabase 建表 SQL 见同目录 ARCHITECTURE.md / SECURITY.md / DEPLOY.md / SUPABASE_SETUP.md。
> 命名约定：凡依赖云端的能力（Realtime / Web Push / 邮件验证 / 对象存储直传）一律标注 **【云端能力＋待用户操作】**，本地以 mock 数据层可完整演示与测试。

---

## 目录

0. 产品定位与边界声明（先读这一页）
1. 借鉴研究：国内外平台功能取舍表（附来源 URL）
2. 三层功能架构（P0/P1/P2 总纲）
3. 七大问题域方案
4. 功能模块总表
5. 路线图：起步三阶段
6. 数据模型（与 SUPABASE_SETUP.md SQL 一一对应）
7. 种子数据 Schema 附录（供内容 agent 填充）
8. 免费额度测算表
9. 答辩口径段落

---

## 0. 产品定位与边界声明

### 0.1 一句话定位

**官方系统无法覆盖的那一层**：团中央"创青春"三下乡小程序/官网已经承担了团队报备、审核、立项审批、时长认定等管理职能，本网站**刻意不做管理系统**，专注做官方系统做完之后没人做的事——**经验的记录、连接与复用**。

### 0.2 三大结构性痛点（本平台要解决的问题）

| 痛点 | 现实描述 | 官方系统为什么没解决 |
|---|---|---|
| 供需错配 | 每支新队伍重新找实践地、找伙伴、找教案，信息全靠口口相传 | 官方系统管"报备"，不管"经验对接" |
| **经验断层** | 一支队伍踩过的坑（怎么对接村支书、教案怎么写、物资怎么带），随队伍毕业直接消失，下一届从零再来 | 官方系统没有"可复用经验"的沉淀结构 |
| 成果流失 | 调研报告、宣传物料躺在各队电脑里，没有展示与互评的地方 | 官网只发通稿，不做过程性沉淀 |

**Slogan：让每一次实践的经验，成为下一次实践的起点。**

### 0.3 明确边界：做什么 / 不做什么

| 不做（官方系统已覆盖，我们不碰） | 做（我们的三层功能） |
|---|---|
| 团队报备登记 | 实践档案：结构化沉淀"这一次实践到底做了什么、留下什么" |
| 校团委审核、立项审批 | 经验图谱：按主题/地域聚合，让过来人被找到、可被咨询 |
| 审批流程、学时认定 | 轻量交流：按实践阶段话题讨论、成果展示互评、公告聚合 |
| 打卡签到定位 | 移动优先 PWA 体验＋弱网离线发帖 |

### 0.4 设计原则

1. **零成本优先**：每选一个功能先问"免费层够不够"，不够就降级为本地/mock 实现。
2. **移动优先**：学生下乡期间主要用手机——移动优先响应式＋PWA 离线缓存，桌面端只是顺便兼容。
3. **免登录可读**：实践档案页免登录可浏览，把内容放到围墙外面，才有传播与收录。
4. **先内容后社区**：先用 3–5 支队伍的真实档案验证需求，再开放注册与讨论，不做空壳社区。

---

## 1. 借鉴研究：国内外平台功能取舍表

> 方法：先检索再取舍。来源 URL 见表后清单。每个结论一句话理由。借鉴设计而非照搬。

### 1.1 同类实践/志愿类平台

| 平台 | 值得借鉴的功能点 | 为什么适用本平台 | 取舍结论 | 理由（一句话） |
|---|---|---|---|---|
| 智联乡途（同类三下乡经验平台） | 以"经验"为中心组织内容，而非以"审批流程"为中心 | 直接印证我们的定位：经验沉淀层有真实需求 | **借鉴定位（P0）**：全站围绕"实践档案"组织 | 它证明"经验断层"是真痛点，我们把档案结构做得更产品化 |
| 志愿汇 | 活动编码签到签退→信用时长；时长海报分享 | 时长记录是评优硬通货 | **不做**：打卡签到属官方/管理侧职能，从路线图彻底剔除 | 边界声明第一原则，不与官方系统争功能 |
| 到梦空间（第二课堂） | 活动报名→签到→学分→"成绩单"可视化；活动两级审核 | "成绩单思维"可迁移为个人主页实践档案聚合 | **简化做（P1）**：个人主页聚合本人档案与产出；**不做**审核/学分 | 我们不做教务管理，只做个人经验的展示面 |
| 创青春 / 三下乡官网 | 团队报备后投稿；栏目＝实践纪实/感悟/图片/报告；月度限量 | 官媒已教育用户内容分四类 | **借鉴栏目分类（P0）**：实践档案内容结构对齐纪实/产出/踩坑；**不做**报备与限量 | 分类沿用，流程不碰 |

### 1.2 内容社区与轻量论坛

| 平台 | 值得借鉴的功能点 | 为什么适用本平台 | 取舍结论 | 理由（一句话） |
|---|---|---|---|---|
| 小红书 | 图文笔记＋话题标签＋点赞收藏＋社区公约；AI 内容标识 | 学生对图文笔记交互零学习成本 | **做（P1 本轮提前落地）**：话题区＝图文帖；AI 辅助生成需标识 | 轻量交流层的骨架 |
| 知乎 | 盐值信誉分：加分/扣分，高分解锁权限；评论阈值折叠 | 学生自治需要信誉驱动权限 | **做（P1）**：信誉分驱动"先审后发↔先发后审↔禁言" | 版主人力有限，规则先行 |
| 智联乡途之外的国内同类（校园万事屋：WordPress＋AI审核＋知识库问答） | 低成本建站＋AI 初审＋知识库 FAQ 问答 | 正是我们"零成本＋AI 材料助手"的先验 | **借鉴（P0/P1）**：知识库 FAQ 先行；AI 审核走规则词库起步 | WordPress 能跑通的模式，Vue3＋Supabase 只会更稳 |
| Discourse | 信任等级（TL0–TL4 逐级解锁权限）、徽章、Flag 举报→审核工具链 | 这是"学生自治社区"最成熟的治理蓝本 | **借鉴设计（P1）**：五级角色＋徽章＋举报闭环；**简化做**信任等级为三档 | 完整等级系统太重，三档够用 |
| Flarum / NodeBB | 轻量论坛：主题帖/回复/点赞/标签，安装轻、运营成本低 | 我们要的不是重社区，是"轻量交流层" | **做（P1）**：按实践阶段分三个话题区，不做板块大海 | 轻社区才能配得上我们极轻的运营投入 |
| GitHub | Issues 标签分类、筛选、个人 Profile 徽章 | "标签＋筛选"组织成熟 | **简化做（P0）**：实践档案按主题/地域标签筛选 | 借骨架不借流程 |
| Reddit | 子版块版主置顶/加精、举报→处置闭环 | 小社区自治模型 | **做（P1）**：版主对成果帖置顶/精选；举报闭环 | 与 Discourse 治理合并实现 |
| 微信公众号 | 订阅消息：用户订阅一次→事件提醒 | "有人回复我了"是回访钩子 | **P1（云端能力＋待用户操作）**：邮件/Web Push；站内通知先行 | 需域名与推送密钥配置 |

### 1.2 借鉴来源 URL 清单

1. 志愿汇百科（志愿服务综合应用平台，含签到签退/信用时长机制）：https://m.baike.com/wiki/%E5%BF%97%E6%84%BF%E6%B1%87/7418796195285975091
2. "一文读懂志愿汇"（签到/时长海报流程）：http://m.toutiao.com/group/7276516281262768701/
3. 到梦空间百科（报名/签到/学分/第二课堂成绩单）：https://m.baike.com/wiki/%E5%88%B0%E6%A2%A6%E7%A9%BA%E9%97%B4/20020725
4. 哈尔滨医科大学《第二课堂成绩单网络管理系统使用办法》（活动两级审核流程）：https://www.hrbmu.edu.cn/xtgz/info/1170/2591.htm
5. 中青校园《三下乡返家乡官网投稿指南》（投稿栏目/限量规则）：https://t.m.youth.cn/transfer/index/url/sxx.youth.cn/zytz/sxxtz/202007/t20200714_12409031.htm
6. 澎湃新闻《2026 全省三下乡实践招募》（创青春小程序流程）：https://m.thepaper.cn/newsDetail_forward_33464597
7. 中国日报《小红书上线社区公约 2.0》：https://cn.chinadaily.com.cn/a/202601/20/WS696eef27a310942cc499bf9f.html
8. 经济参考网《小红书首次公布 AI 治理主张》（AI 内容标识）：http://www.jjckb.cn/20260427/a1a0a208bc244043bbfe3b2d2b5f9dec/c.html
9. 中国日报网《知乎如何让作者知无不"盐"》（盐值/创作者中心）：https://tech.chinadaily.com.cn/a/201905/14/WS5cda1c5ca310e7f8b157c709.html
10. 环球网《知乎上线"评论折叠"》（踩→阈值折叠）：https://world.huanqiu.com/article/9CaKrnK18Xf
11. B站《社区公约修订》（风纪委/众裁治理先验）：http://m.toutiao.com/group/7226331829933802045/
12. 重庆卫视《微信小程序"模板消息"优化为订阅消息》：http://m.toutiao.com/group/6747856711261880836/
13. 东南大学《"善问"制度查询助手》（知识库问答先验）：http://m.toutiao.com/group/7644920165964038698/
14. 钉钉《AI 迎新百事通》（知识库＋AI 问答产品形态）：http://m.toutiao.com/group/7399896553537700352/
15. Discourse 官方（信任等级/徽章/Flag 审核工具链，据公开资料整理，以官网为准）：https://www.discourse.org/ ｜ https://meta.discourse.org/
16. Flarum 官方（轻量论坛，据公开资料整理，以官网为准）：https://flarum.org/
17. NodeBB 官方（轻量论坛，据公开资料整理，以官网为准）：https://nodebb.org/
18. "智联乡途"（同类三下乡经验平台；检索未见独立公开官网，据公开资料整理，以实际产品为准）
19. Supabase 官方定价页（免费层额度，据公开资料整理，以官网为准）：https://supabase.com/pricing
20. Cloudflare R2 官方定价页（10GB 免费存储、零出站费，据公开资料整理，以官网为准）：https://developers.cloudflare.com/r2/pricing/

---

## 2. 三层功能架构（P0/P1/P2 总纲）

```
第三层（P1/P2）轻量交流与展示：阶段话题区 · 成果展示互评(置顶/精选) · 高校团委公告聚合入口
                 ↑ 建立在数据之上的连接
第二层（P1）经验图谱：主题聚合页("乡村支教类") · 地域聚合页("某省某县方向") · "过来人"咨询状态+定向轻提问
                 ↑ 建立在档案之上的复用
第一层（P0）数据底座 · 实践档案：实践画像 + 可复用产出 + 踩坑记录（免登录可浏览）
```

### 第一层 P0：实践档案（全站核心数据模型）

每一支完成实践的队伍，留下一个**结构化档案页**（免登录可浏览、可被搜索引擎收录），由三块拼成：

1. **实践画像**：地点（省/市/实践地）、主题（支教/调研/助农/红色寻访/其他）、服务对象、起止时间与服务时长、队伍规模——一眼看清"这是一次什么实践"。
2. **可复用产出**：教案、调研问卷、访谈提纲、宣传物料模板、安全预案——文件或条目挂载，**下一支队伍可以直接下载改改用**。
3. **踩坑记录**：有效做法 / 无效做法 / 当地对接注意事项 / 物资经验——这是"经验断层"的直接补位，也是全站最有差异化的内容。

### 第二层 P1：经验图谱

- **主题聚合页**："乡村支教类""产业调研类"等，把同主题档案串成可逛的长廊。
- **地域聚合页**："甘肃·平凉方向""某省某县"，想去某地的队伍先看前人在那儿的经验。
- **"过来人"咨询**：档案页作者可开启"可咨询"状态，后来者发起定向轻量提问（站内消息，P1 mock）。

### 第三层 P1/P2：轻量交流与展示

- **按实践阶段的话题区**：筹备期 / 进行中 / 复盘期三个轻话题区（Flarum 式轻论坛，不做大板块）。
- **成果展示互评**：优秀成果帖可被版主**置顶/精选**，形成展示窗。
- **高校团委通知公告聚合入口**：只做外链聚合入口（不代发、不审批），解决"信息分散"问题。

### 产品克制原则（v2.2 最高约束）

1. **不做激励系统**：积分/等级/勋章评判的是行为数量而非动机。`badges` 表 schema 预留但**早期不激活、不做积分墙、不向用户展示分数**；早期激励只靠手动一对一——亲自回复第一条经验卡、把连续提交者拉进核心反馈群。
2. **不做万能社区**：实践档案没打透之前，讨论区/私信/成果展示/排行榜全部后置 P2。本轮仍保留 forum/gallery 等页面仅为**演示与答辩**，文档统一标注"提前落地便于演示，运营重心仍以实践档案为核心"，上线后运营资源 80% 投在档案填充。
3. **先验证再扩张**：账号体系、私信、主题聚合、积分，一律等第一版有人真实用过再谈（见第 5 节 MVP 范围）。

### 提前落地清单（P1 中本轮就做，仅为演示）

> 以下模块属第二层/第三层内容，**提前落地便于演示，运营重心仍以实践档案为核心**：
> 模板库、知识库 FAQ、组队需求对接（点对点信息匹配，非审批）、全国数据大屏、SVG 实践地图、forum/gallery 静态页。
> 成就徽章：**schema 预留，不激活规则引擎、不对外展示**。

### 明确剔除

打卡签到、团队报备、校团委审核、立项审批——属官方系统职能，**从路线图与数据模型中彻底剔除**（`checkins` 表不建）。

---

## 3. 七大问题域方案

### 3.1 数据存储分层与免费额度

| 层 | 内容 | 选型 | 理由 |
|---|---|---|---|
| L1 结构化数据 | 实践档案、产出、踩坑、话题、用户等全部业务表 | Supabase PostgreSQL（免费层 500MB） | 关系型＋RLS，档案与产出强关系 |
| L2 图片/文件 | 档案封面、教案/问卷等附件 | 前端 canvas 压缩（图片长边 ≤1280px、JPEG q0.8、单图 ≤300KB）→ **Cloudflare R2** | R2 免费 10GB 且**零出站流量费**；附件多了正是复用的载体 |
| 备份与迁移 | pg_dump 月度导出；R2 `rclone` 全量导出存档 | 本地/Git 私有仓 | 免费快照保留期以官网为准 |
| 降级链 | 用量预警→前端节流限流→只读模式＋本地队列 | CONFIG.readonly | 额度耗尽零感知，数据不丢 |

**平台限制翻译到本栈（架构约束，功能设计必须遵守）**：

| 限制 | 数值 | 对功能设计的约束 |
|---|---|---|
| Cloudflare Pages Functions（=Workers 免费额度） | 每次请求 **10ms CPU** | **不做重计算/图片处理/复杂文本分析**；图片压缩放前端 canvas；热点统计、聚合分析一律走 SQL/RPC 或前端预计算；Functions 只做转发与轻量校验 |
| Supabase 免费库 | **500MB** | 多步合并操作尽量封装 RPC；适度反范式（档案冗余 province_code/theme 文本）换查询次数；**文件不进数据库**（走 R2）；`audit_logs` 按月归档裁剪，控制增长 |
| R2 | 10GB / 零出站费 | 附件全走 R2，封面图前端压缩后上传 |

**测算详见第 8 节：免费层可覆盖 2000 MAU 试点期。**

### 3.2 动态交流：轻量社区（不做重社区）

| 功能点 | 优先级 | 云端依赖 | 落地方式 |
|---|---|---|---|
| 实践档案页（免登录浏览） | **P0** | 无 | practices 主页＋outputs/pitfalls 列表 |
| 阶段话题区（筹备/进行/复盘） | P1（本轮提前落地） | 无 | posts 表 stage 字段 |
| 评论/楼中楼、点赞、收藏、关注、@提及、通知中心 | P1（本轮提前落地） | 无 | post_replies/likes/favorites/follows/notifications；本地事件总线 mock |
| **弱网发帖队列** | **P0（本地真实实现）** | 无 | localStorage 队列＋监听 `online` 事件自动重发——下乡信号差硬需求 |
| 成果置顶/精选 | P1（本轮提前落地） | 无 | posts.is_pinned / is_essence |
| 私信 / 过来人轻提问 | P1 | 部分 | notifications 扩展会话；云端实时读取 P1 |
| Realtime / PWA Web Push | P1 | **强（云端能力＋待用户操作）** | Supabase Realtime、VAPID 待配置；站内通知替代 |

**iOS 二等公民说明（不假装两端体验一致）**：

- Safari **不支持 Background Sync**：弱网队列只靠页面 `online` 事件兜底重发（页面存活期间），不做"后台自动同步"承诺；页面被杀即停，重开时提示用户"有 N 条草稿待发送"。
- iOS Web Push 不稳定、缓存策略激进易显旧版本：PWA 配置 `skipWaiting / clientsClaim` 与 `index.html` no-cache 已由核心框架 agent 落实，本设计在"添加到主屏幕"引导页对 iOS 用户**多一句说明**（"添加后桌面图标体验更佳，偶尔下拉刷新获取最新版"），不宣称与原生 App 一致。

### 3.3 时效性：年度运营周期

| 季节 | 月份 | 平台运营动作 |
|---|---|---|
| 申报季 | 2–4 月 | 筹备期话题区主推；模板库置顶申报表/安全预案；组队大厅开放 |
| 实践季 | 5–8 月 | 进行中话题区；弱网队列保障；"今日实践"档案征集 |
| 成果季 | 9–10 月 | 复盘期话题区；档案补全引导（产出＋踩坑）；成果展厅投稿 |
| 展示季 | 11–12 月 | 年度数据大屏；精选成果盘点；下届预热 |

信息流三档：最新（`created_at`）/ 最热（`(views×1+评论×2+赞×3+收藏×4)×0.85^天数`）/ 精选（`is_essence`）。
季节切换以顶部横幅一句运营语呈现，纯前端配置驱动。

### 3.4 后台监督："两车道＋人工"风险分级治理

**五级角色**（游客不落库）：游客（只看档案）/ 注册学生（发帖、完善档案、提问）/ 队长（创建队伍、维护本队档案）/ 版主（精选、置顶、举报处置）/ 管理员（认证、封禁、审计）。

**内容流转——两车道风险分级**：

```
帖子/档案提交
   │
   ├─ 车道一（AI/规则结构化判定）
   │     ├─ 低风险 → 直接放行（auto_published）
   │     ├─ 中风险 → 进人工复核队列（pending_review）
   │     └─ 高风险 → 拦截（blocked，反馈理由）
   │
   └─ 车道二（人工）
         版主复核 → 通过/驳回；举报 → 处置（下架/警告/禁言/封禁）
```

- 起步阶段策略：**先审后发＋举报入口**；规则词库跑稳后逐步对老用户开放"先发后审＋抽检"。
- 数据库预留 `review_status` 字段（auto_published / pending_review / blocked）。
- 信誉分（初始 100）**仅作内部审核风控字段，不对用户展示、不与任何激励挂钩**：举报成立扣分触发人工复核即可，不做可见的积分等级（见克制原则第 1 条）。
- `audit_logs` 记录全部审核/处罚动作；合规页写明内容安全义务、举报渠道与配合监管条款。
- MVP 阶段无账号体系：管理后台**单密码登录**（环境变量，待用户配置），不做用户角色系统。

### 3.5 普适性：让全国任何队伍都能用

| 模块 | 内容 | 优先级 |
|---|---|---|
| 主题标签体系 | 支教 / 调研 / 助农 / 红色寻访 / 其他（可扩展） | P0 |
| 高校空间 | 按 school 聚合该校档案、队伍、话题 | P1（本轮提前落地） |
| 实践档案三件套 | 画像/产出/踩坑 | P0 |
| 模板库 | 申报表/推文/新闻稿/调研报告/安全方案——萤火团队 30+ 份素材做种子 | P1（本轮提前落地） |
| 知识库 FAQ | "三下乡怎么立项？""安全方案怎么写？" | P1（本轮提前落地） |
| 组队需求对接 | 点对点信息匹配（非审批）：主题/地域/时间筛选 | P1（本轮提前落地） |
| 成果展厅 | 优秀档案陈列，全国可逛 | P1（本轮提前落地） |

### 3.6 冷启动与推广：先内容后社区

| 阶段 | 动作 | 目标 |
|---|---|---|
| 阶段一 | 实践档案展示浏览（免登录），**手动邀请 3–5 支队伍填充**真实档案（萤火团队打头） | 用内容验证需求 |
| 阶段二 | 开放注册＋提问＋轻讨论 | 有档案后社区才有东西可聊 |
| 阶段三 | 主题/地域聚合＋推荐匹配 | 内容密度够了再做图谱 |

配套：种子四路铺量（档案/模板/知识库/展厅）；Web Share＋复制链接＋分享卡；SEO（sitemap、robots、og meta、路由预渲染；百度/Google 收录提交说明随部署文档）；推广路径：本校→省内学联→全国团中央专题外链。

### 3.7 创新功能（择优落地）

| 创新点 | 优先级 | 落地方式 | 取舍理由 |
|---|---|---|---|
| 实践档案页（结构化三件套） | **P0** | practices＋outputs＋pitfalls | 全站核心，差异化就在这 |
| SVG 实践地图热力图 | P0（本轮提前落地） | 纯 SVG 中国地图＋省数据点（map.json） | 离线零成本、答辩视觉爆点 |
| 全国数据大屏 | P0（本轮提前落地） | 档案数/覆盖省份/主题分布四卡片 | 种子数据即可演示 |
| 成就徽章（规则引擎） | P1（本轮提前落地） | 发布档案/产出被收藏/被咨询触发 | 低成本裂变素材 |
| AI 材料助手（mock 模式） | P0（本轮提前落地） | ai_messages；知识库 FAQ 关键词匹配 | 最后集成可测；接真实 API 为 P1 |
| 一键实践档案导出（可打印 A4） | P1 | 聚合档案页→window.print | 呼应"成果带走"诉求 |
| 过来人咨询状态 | P1 | profiles.consultable + 定向提问 | 经验图谱连接层 |
| 组队匹配推荐深化 | P2 | 主题/地域余弦推荐 | 冷启动数据不足，先筛选后推荐 |
| 微信小程序（uni-app 复用 Vue 代码） | P2 | 未来路线，现在不投入 | 移动 PWA 已覆盖体验 |
| Capacitor APK 打包 | P2（后续） | Vue 代码直出 APK | 待 PWA 验证留存后再做 |

---

## 4. 功能模块总表

> 优先级定义：**P0**=MVP 硬上线必须有；**P1**=有用户真实使用后第二批做；**P2**=验证需求后才谈。标"演示"者表示本轮提前落地仅为答辩演示，运营重心不在此。

| 模块 | 功能点 | 优先级 | 云端依赖 | 数据表 | 取舍理由 |
|---|---|---|---|---|---|
| 数据底座 | 实践档案页：画像/产出/踩坑（免登录浏览） | **P0** | 部分（R2 附件待配置） | practices / practice_outputs / practice_pitfalls | 全站核心与差异化 |
| 数据底座 | 提交表单：团队名称＋可选联系方式，免账号 | **P0** | 无（Functions 转发或匿名写） | practices.submitter_name/contact | MVP 无账号体系 |
| 数据底座 | 弱网提交队列（localStorage＋online 重发） | **P0** | 无 | localStorage | 下乡硬需求；iOS 仅 online 兜底 |
| 平台壳 | 移动优先响应式＋PWA 离线＋iOS 添加主屏幕说明 | **P0** | 无 | — | 学生主用手机 |
| 平台壳 | SEO（sitemap/robots/og/预渲染） | **P0** | 无 | 构建产物 | 免登录内容要能被收录 |
| 治理 | 审核流：先审后发＋举报入口（管理后台单密码） | **P0** | 无 | practices.review_status / reports | 上线即合规底线 |
| 运维 | 备份：pg_dump 月度导出＋R2 导出存档 | **P0** | 无 | — | 数据不丢的底线 |
| 内容 | 模板库 / 知识库 FAQ（萤火 30+ 份素材种子） | P1 | 无 | resources(type) | 复用价值高，第二批做 |
| 内容 | 组队需求对接（点对点信息匹配） | P1 | 无 | teams | 供需错配痛点 |
| 数据 | SVG 地图热力图＋全国数据大屏 | P1（演示静态页本轮做） | 无 | map.json / stats.json | 答辩视觉爆点，静态 mock |
| 内容 | 徽章展示（**schema 预留，不激活积分规则**） | P1（不激活） | 无 | badges / user_badges | 激励系统不做，仅展示 |
| 图谱 | 主题/地域聚合页（经验图谱） | P1 | 无 | practices by theme/province_code | 档案密度够了再做 |
| 交流 | 阶段话题区 / 评论 / 置顶精选 | **P2**（演示静态页本轮做） | 无 | posts | 万能社区后置，档案打透前不投入运营 |
| 交流 | 私信 / 过来人咨询 | **P2** | 部分 | notifications | 等有人用过再谈 |
| 推荐 | 组队匹配推荐深化 | **P2** | 无 | teams | 数据不足，先筛选 |
| 激励 | 积分墙 / 等级 / 可见信誉分 | **P2 不做** | — | — | 评判数量而非动机，违背克制原则 |
| AI | AI 材料助手 | P1 | 部分 | ai_messages | 第二批接免费 API |
| 云端 | Realtime / Web Push / 邮件验证 | P1 | **强·待配置** | — | 待用户操作项 |
| 终端 | 微信小程序（uni-app）/ Capacitor APK | P2 | — | — | PWA 验证留存后再投入 |

---

## 5. MVP 范围与节奏（v2.2 最高约束）

### 5.1 P0 / P1 / P2 最终收敛

- **P0 = 实践档案三件套（画像/产出/踩坑）＋弱网队列＋移动优先 PWA＋审核流（先审后发＋举报）＋备份。**
- **P1 = 经验图谱（主题/地域聚合）＋模板库＋知识库＋组队对接＋数据大屏＋徽章展示（不激活积分）。**
- **P2 = 轻讨论深化＋私信＋推荐匹配＋积分激励＋微信小程序（uni-app）＋Capacitor APK。**

### 5.2 MVP 硬约束

1. **数据模型定死**：主题五类枚举（支教/调研/助农/红色寻访/其他）落 DB `CHECK` 约束；地域存 GB/T 2260 行政区划代码（province_code/city_code，冗余文本名仅供展示）；提交表单带**幂等键唯一约束**（防弱网重发产生重复档案）；审核状态 `review_status` 默认 `pending`。
2. **MVP 无账号体系**：浏览全程免登录；提交只填"团队名称＋可选联系方式"；提交走 Cloudflare Functions 转发或 Supabase 匿名写策略；管理后台**单密码登录**（环境变量 `ADMIN_PASSWORD`，待用户配置）。
3. **硬上线日期：2026-11-04**——哪怕只有"列表浏览＋提交表单＋后台审核"三页，到点发出，哪怕只发 3 个人。
4. **7 天上线顺序**（10/29–11/04）：

| 日 | 任务 |
|---|---|
| D1（10/29） | practices 三表建表＋CHECK/GB/T2260/幂等键 migration 定稿 |
| D2（10/30） | 档案列表页＋详情页（免登录），萤火 3 份种子档案灌入 |
| D3（10/31） | 提交表单（团队名＋联系方式＋画像＋产出＋踩坑）＋幂等键 |
| D4（11/01） | 管理后台单密码审核队列（通过/驳回）＋举报入口 |
| D5（11/02） | PWA：移动优先布局、离线壳、弱网队列、iOS 添加桌面说明页 |
| D6（11/03） | SEO：sitemap/robots/og、Pages 部署、域名/环境变量配置 |
| D7（11/04） | **硬上线**：发给 3 位队长，开始一对一访谈 |

5. 账号/私信/主题聚合/积分等一律等第一版有人用过再谈，不追求第一版完整。

---

## 6. 数据模型

> 命名与 `supabase/schema.sql`（SUPABASE_SETUP.md）严格一致。id 默认 uuid，时间列默认 now()。
> **注意：`checkins` 表已按边界声明剔除，不建。**

### ★ practices（实践档案 · 全站核心）
| 字段 | 类型 | 说明 |
|---|---|---|
| id | uuid PK | |
| title | text | 档案标题（如"萤火·静宁苹果产业调研实践"） |
| school | text | 所属高校 |
| team_name | text | 实践队伍名 |
| theme | text | 支教/调研/助农/红色寻访/其他 |
| province | text | 实践省 |
| city | text | 实践市/县 |
| location | text | 具体实践地描述 |
| service_target | text | 服务对象（如"静宁县果农/留守儿童"） |
| start_date | date | |
| end_date | date | |
| duration_hours | int | 服务时长（小时） |
| member_count | int | 队伍规模 |
| status | text default 'draft' | draft / published（published 免登录可见） |
| review_status | text default 'pending' | MVP 审核状态：pending / approved / rejected（先审后发） |
| submitter_name | text | MVP 无账号体系下的提交者（团队名称） |
| contact | text nullable | 可选联系方式（手机/微信） |
| province_code / city_code | text | GB/T 2260 行政区划代码；theme 落 `CHECK (theme IN ('支教','调研','助农','红色寻访','其他'))` |
| idempotency_key | text unique | 弱网重发幂等键，唯一约束防重复档案 |
| cover | text | 封面图（R2） |
| created_by | uuid FK→profiles nullable | MVP 阶段可空（匿名提交） |
| created_at / updated_at | timestamptz | |

### ★ practice_outputs（可复用产出）
| 字段 | 类型 | 说明 |
|---|---|---|
| id | uuid PK | |
| practice_id | uuid FK→practices | 所属档案 |
| title | text | 产出名（如"乡村支教数学课教案 v1"） |
| type | text | 教案/问卷/访谈提纲/宣传物料/安全预案/其他 |
| file_url | text nullable | R2 文件地址 |
| desc | text | 条目说明（无文件时的文字条目） |
| created_at | timestamptz | |

### ★ practice_pitfalls（踩坑记录）
| 字段 | 类型 | 说明 |
|---|---|---|
| id | uuid PK | |
| practice_id | uuid FK→practices | 所属档案 |
| content | text | 具体经验条目 |
| type | text | 有效做法/无效做法/对接注意/物资经验 |
| created_at | timestamptz | |

### profiles（用户档案）
id / username unique / nickname / avatar_url / school / college / email / email_verified bool / role text default 'student'（student/leader/moderator/admin）/ consultable bool default false（过来人咨询开关）/ credit_score int default 100 / status text default 'active'（active/muted/banned）/ created_at。

### posts（阶段话题帖）
id / author_id FK→profiles / stage text（preparing筹备/ongoing进行中/retrospect复盘）/ title / content / cover_url / theme nullable（同主题枚举）/ school / status text default 'pending' / review_status text default 'pending'（auto_published/pending_review/blocked）/ is_pinned bool / is_essence bool / views int / heat_score numeric / created_at。

### post_replies（评论）
id / post_id / author_id / parent_id self-FK nullable / content / status / created_at。

### likes / favorites / follows
likes(id / user_id / target_type[post/reply] / target_id / created_at，唯一约束)；favorites(id / user_id / post_id，唯一约束)；follows(id / follower_id / target_type[user/practice/team] / target_id / created_at，唯一约束)。

### notifications（通知＋轻提问会话）
id / user_id（接收者）/ actor_id / type（like/reply/follow/mention/question/report_result/system）/ target_type / target_id / content / is_read / created_at。

### reports（举报）
id / reporter_id / target_type / target_id / reason / status default 'pending'（pending/resolved/dismissed）/ handler_id / result（removed/warned/muted/banned）/ created_at / resolved_at。

### teams / team_members（组队需求对接）
teams(id / name / school / theme / region / start_date / end_date / needs / status default 'recruiting'[recruiting/full/completed] / leader_id / member_count / created_at)；team_members(id / team_id / user_id / role default 'member' / joined_at，唯一约束)。

### resources（模板库/知识库/展厅三合一）
id / type（template/knowledge/exhibition）/ title / category（申报表/推文/新闻稿/调研报告/安全方案/FAQ…）/ content / cover_url nullable / file_url nullable / source（素材来源）/ author_id / created_at。

### badges / user_badges（徽章）
badges(id / code unique / name / icon emoji / rule jsonb)；user_badges(id / user_id / badge_id / awarded_at，唯一约束)。

### audit_logs（审计）
id / actor_id / action / target_type / target_id / detail jsonb / created_at。

### ai_messages（AI 材料助手）
id / user_id / role(user/assistant) / content / context jsonb nullable / created_at。

---

## 7. 种子数据 Schema 附录（供内容 agent 填充）

> 全部放 `web/src/data/` 下，字段少、可直接渲染。

> ⚠️ **本节为冻结 Schema（v2.1 定稿）**：字段名逐字锁定，专职内容 agent 按此填充，前端模块按此开发，不得增删改字段名。

### practices.json（核心种子：每份档案含 outputs 与 pitfalls 数组）

字段：`id, title, school, teamName, theme[支教/调研/助农/红色寻访/其他], province, city, location, serviceTarget, startDate, endDate, durationHours, memberCount, cover, summary, status[published], author, date, outputs[], pitfalls[]`
`outputs[]` 子字段：`id, title, type[教案/问卷/访谈提纲/宣传物料/安全预案/其他], file, desc`
`pitfalls[]` 子字段：`id, content, type[有效做法/无效做法/对接注意/物资经验]`

```json
[
  {
    "id": "p001",
    "title": "萤火·静宁苹果产业调研实践",
    "school": "内蒙古科技大学",
    "teamName": "萤火实践队",
    "theme": "调研",
    "province": "甘肃",
    "city": "平凉·静宁县",
    "location": "静宁县苹果种植基地与县域果品公司",
    "serviceTarget": "果农与县域苹果产业",
    "startDate": "2026-07-21",
    "endDate": "2026-07-27",
    "durationHours": 56,
    "memberCount": 8,
    "cover": "covers/p001.jpg",
    "summary": "围绕静宁苹果灾害风险与价格调控开展的 7 天产业调研",
    "status": "published",
    "author": "武皓程",
    "date": "2026-10-01",
    "outputs": [
      { "id": "o001", "title": "静宁苹果灾害风险调研问卷", "type": "问卷",
        "file": null, "desc": "含产量/价格/防灾措施三类 18 题，可直接套用" }
    ],
    "pitfalls": [
      { "id": "f001", "content": "果农下午才在地里，上午访谈效率极低，约访要约傍晚", "type": "对接注意" },
      { "id": "f002", "content": "带便携充电宝×4＋遮阳帽，山地日晒远超预期", "type": "物资经验" }
    ]
  }
]
```

### teams.json

字段：`id, name, school, themes[], province, city, season, intro, leader, members[], status, pinned, createdAt`
`members[]` 子字段：`name, role`

```json
[
  {
    "id": "t001", "name": "萤火·静宁苹果产业调研队", "school": "内蒙古科技大学",
    "themes": ["调研", "助农"], "province": "甘肃", "city": "平凉·静宁县",
    "season": "practice", "intro": "招文案 1 人、摄影 1 人", "leader": "武皓程",
    "members": [ { "name": "武皓程", "role": "队长" } ],
    "status": "recruiting", "pinned": true, "createdAt": "2026-10-01"
  }
]
```

### events.json

字段：`id, title, type, date, location, host, desc, season`

```json
[
  { "id": "e001", "title": "校级三下乡申报截止", "type": "deadline",
    "date": "2027-04-15", "location": "校团委", "host": "校团委",
    "desc": "申报书纸质版交团委", "season": "application" }
]
```

### badges.json

字段：`id, name, icon, desc, rule`（rule 为规则对象，如 `{"type":"practicePublished","count":1}`）

```json
[
  { "id": "b001", "name": "第一张档案", "icon": "📒",
    "desc": "发布第一份实践档案", "rule": { "type": "practicePublished", "count": 1 } }
]
```

### map.json（SVG 地图热力数据）

结构为对象：`year, totalTeams, totalVolunteers, totalHours, provinces[]`
`provinces[]` 子字段：`name, teams, volunteers, hours`

```json
{
  "year": 2026,
  "totalTeams": 128,
  "totalVolunteers": 1024,
  "totalHours": 51200,
  "provinces": [
    { "name": "甘肃", "teams": 12, "volunteers": 96, "hours": 4800 },
    { "name": "内蒙古", "teams": 9, "volunteers": 72, "hours": 3600 }
  ]
}
```
（provinces 需覆盖 34 省级行政区。）

### forum.json（话题区帖子；既有字段保留，新增下列字段）

在既有帖子字段基础上，每条**新增**：`topic[筹备期/进行中/复盘期/其他], pinned, featured`

```json
[
  {
    "id": "fm001", "author": "武皓程", "title": "第一次筹备会怎么开？",
    "content": "……", "topic": "筹备期", "pinned": false, "featured": false,
    "createdAt": "2026-10-02"
  }
]
```

### stats.json（数据大屏 KPI）

键保持：`volunteerHours, teams, provinces, articlesCount, mediaCount, galleryCount`

```json
{ "volunteerHours": 51200, "teams": 128, "provinces": 31,
  "articlesCount": 860, "mediaCount": 142, "galleryCount": 56 }
```

### kb.json（知识库 FAQ）

字段：`id, question, answer, tags[]`

```json
[
  { "id": "k001", "question": "三下乡申报书怎么写？", "answer": "……",
    "tags": ["申报", "筹备期"] }
]
```

---

## 8. 免费额度测算表

**假设**：图片 canvas 压缩后单图 300KB；每档案含产出/踩坑索引约 30KB；MAU→DAU 按 20% 折算。

| 指标 | 免费层上限（据公开资料整理，以官网为准） | 100 MAU | 500 MAU | 2000 MAU |
|---|---|---|---|---|
| 注册用户（Auth） | Supabase 5 万/月 | ~100 ✅ | ~500 ✅ | ~2000 ✅ |
| 数据库存储 | Supabase 500MB | ~3MB ✅ | ~15MB ✅ | ~60MB ✅ |
| 文件/图片存储 | R2 10GB 免费 | ~40MB ✅ | ~200MB ✅ | ~800MB ✅ |
| 月出站流量 | Supabase 2GB/月；R2 出站 0 元不限量 | DB ~0.6GB ✅，文件走 R2 免费 | DB ~1.5GB ✅，文件走 R2 免费 | DB ~0.5GB ✅，文件全走 R2 |
| R2 操作次数 | 100 万 Class A＋1000 万 Class B/月 | 远低于上限 ✅ | 远低于上限 ✅ | 远低于上限 ✅ |
| 托管带宽 | Cloudflare Pages 不限 | ✅ | ✅ | ✅ |

**结论**：附件与图片全部走 R2（零出站费），免费层可支撑 **2000 MAU 试点规模，全程 0 元**；超限后再升级 Supabase Pro（$25/月起，可申请高校开源计划）。

---

## 9. 答辩口径段落（可直接照读）

> "我们先想清楚一件事：团中央的创青春平台已经把报备、审核、立项都做完了，我们再做一个管理系统就是重复建设。三下乡真正缺的是什么？是经验——上一支队伍在静宁县踩过的坑、写好的教案，随他们毕业就消失了，下一届从零再来。这就是'经验断层'。
> 所以我们的定位是官方系统覆盖不到的那一层：让每一次实践的经验，成为下一次实践的起点。核心产品是'实践档案'——每支队伍完成实践后，留下一个免登录可看的结构化档案：实践画像、可复用产出（教案、问卷、安全预案）、踩坑记录。这个档案本身就是最好的 SEO 入口，也是最好的分享素材。
> 架构上三层：底座是实践档案，中间是按主题和地域聚合的经验图谱，上层是按筹备/进行/复盘阶段划分的轻量交流。治理上走'规则初审＋人工复核'的两车道，先审后发起步。
> 成本上我们测算了 100、500、2000 月活三档：Cloudflare Pages 不限带宽、R2 十 GB 存储零出站费、Supabase 免费层扛数据库，全程零元。落地节奏也克制：先手动邀请三五支队伍把档案填满、验证需求，再开放注册，最后做推荐匹配。我们做的不是一个空社区，而是一个今天就有真实内容、下个申报季就能被下一支队伍用起来的平台。"

---

*文档结束。配套：ARCHITECTURE.md（架构）/ SECURITY.md（安全合规）/ DEPLOY.md（部署）/ SUPABASE_SETUP.md（建表 SQL，表名与本文第 6 节严格一致）。*
