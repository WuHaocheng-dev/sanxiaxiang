# AGENTS.md — 乡土青行（sanxiaxiang-platform）

给 AI 编码助手的项目记忆。**只写「不知道就会做错」的事**，不写愿景和功能清单。
同一个错误犯第二次，就补一行到这里。

## 一句话
全国大学生三下乡实践交流平台。Vue 3 + Vite + Supabase + Cloudflare Pages，另有 Electron 桌面端、微信小程序、Capacitor 安卓包。

## 目录谁说了算
| 目录 | 定位 |
|---|---|
| `web/` | **唯一前端源码**，改界面只动这里 |
| `functions/` | Cloudflare Pages Functions（`/api/*`），不要和 `web/` 混 |
| `scripts/` | 根级运维脚本（sitemap 生成等） |
| `desktop/` | Electron 壳，`dist-win-*` 是产物，勿手改 |
| `docs/` | 47 份诊断/报告，**是历史记录，不是当前事实**。冲突时以代码为准 |
| `supabase/` | SQL 迁移，改表结构必须同步 |

## 常用命令
```bash
cd web
npm run dev        # 本地开发
npm run build      # vite build + 预渲染详情页（prebuild 自动跑 prep-dist / build-images）
npm run sitemap    # 发版前必跑：从线上库重生成 sitemap.xml + robots.txt
npm test           # Playwright 端到端
npm run audit      # 权限/安全审计

cd desktop
npm run dist       # 打包（自动只保留最新一份 dist-win）
```

## 硬约束（踩过的坑，别再踩）
1. **存储层**：`practices` 表**没有 `content` 列**，正文用 `summary`；`regions` 表**没有 `id` 列**。
2. **PostgREST**：`select=*` 会撞列级权限直接 401，**必须显式列名**。
3. **隐私**：`posts` / `practices` 的 `contact` 列已对 anon 收回，前端查询不要带它。
4. **详情页 URL 必须带尾斜杠**。预渲染产物是 `<栏目>/<id>/index.html`，访问 `/practices/1` 会 308 跳到 `/practices/1/`，写链接、写测试都按带斜杠的来。
5. **预渲染失败只告警不阻塞构建**：`npm run build` 成功 ≠ 线上有内容页，发版后要抽查一条详情页的 `<title>`。
6. **部署由 git 驱动**：不 commit + push，Cloudflare Pages 不会更新。本地改完自测通过不等于上线。
7. **不要手写 sitemap**：改内容后跑 `npm run sitemap`，换域名用 `node scripts/gen-sitemap.mjs --base https://新域名`。

## 代码约定
- 数据访问一律走 `web/src/services/domains/*.js`，组件里不直连 Supabase。
- domains 层**失败要 throw，不要 `catch { return null }`** —— 静默返回空值会变成「保存成功但没写进库」的假成功。
- 详情页标题/OG 由预渲染脚本负责；路由 `afterEach` 有 `sx-prerender` 判断，别删。
- 单文件超过 800 行的组件（如 `ProfileView.vue`）改动前先想能不能先拆。

## 不该做的
- 不要再新增 `docs/*-诊断.md`。已有 47 份，问题是没人执行，不是缺文档。
- 不要为了「功能完整」加表。19 张表里 8 张是空的，瓶颈是内容和访问速度。
- 不要在 `web/src` 里引入新的重量级依赖（国内访问是瓶颈，包越大越慢）。

## 上线检查清单
1. `npm run sitemap`（有内容更新时）
2. `npm run build` 无报错
3. 抽查 `dist/practices/<id>/index.html` 的 `<title>` 是内容标题而非通用标题
4. commit + push，等 Cloudflare 构建完成
5. 线上验证：`/robots.txt` 是真域名、详情页带真实标题
