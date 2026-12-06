# 项目长期笔记

## 接入通道（2026-11-06 定稿）
- 生产网页默认走同源反代 `/sb`（Cloudflare Pages Functions），**不直连** `*.supabase.co`：国内 SNI 阻断会让直连 TLS RST，登录/列表时好时坏。
- 直连优先（11-03 v1.11.0 引入的加速，中位 741ms vs 反代 1753ms）保留为显式开关 `VITE_NET_PREFER_DIRECT=1`，仅适合海外/稳定线路；`reachable()` 只认带 apikey 的 2xx，401 不算通。
- `scripts/smoke.mjs` 是线上验收标准：**零 supabase.co 直连 + 零控制台错误**。改通道策略时不要放宽这两条断言。
- 站点自 2026-11-05 起邀请制（commit 974de98，`disable_signup=true` + 前端隐藏注册入口）；冒烟用 Admin API 准备的固定账号 `smoke-bot@sx-test.local` 做真实登录，不再注册新号。

## 部署
- 前端发布：`node scripts/deploy-cf.mjs --pages-only`（vite build → 装配 .cf-dist → wrangler pages deploy → 合并写 Functions 环境变量）；凭据在 `.env.cf`。
- 发布前先 `--dry-run` 自检装配（315 文件 / 19.1 MB / SW 就位 / 清单生成）。

## 仓库与远程（2026-11-07 核实）
- 代码仓库：`git@github.com:WuHaocheng-dev/sanxiaxiang.git`（私有）。**`sanxiaxiang-platform` 已不存在**，别再对外发那个地址。
- 安装包分发：`WuHaocheng-dev/sanxiaxiang-releases`（有 main / packages 两分支），站点 `/dl/<文件名>` 反代到 Releases。
- remote 已从 HTTPS+PAT 换成 SSH。**好处：推 `.github/workflows/*` 不再受 PAT 的 workflow scope 限制**（之前 575MB 推送即因缺 scope 被拒）。

## SEO / 预渲染（2026-11-07）
- `scripts/gen-sitemap.mjs` 生成 sitemap（域名取 SITE_URL）；`web/scripts/prerender.mjs` 在 build 后预渲染 practices/teams/articles 详情页，实测 14 页。
- **首页也预渲染了**（同日加）：Hero/数据带/最新 4 条写成静态 HTML 塞进 `#app`，样式自带 `.ph-*`（scoped CSS 带 data-v hash，静态 HTML 命中不了组件样式）。
- **首屏数据预注入**：快照写在 `<script type="application/json" id="sx-boot">`，不是 `type="text/javascript"` 所以不被 CSP `script-src 'self'` 拦、也不执行；`HomeView` 挂载时先 `JSON.parse` 立渲染，后台再拉一次覆盖。
- **构建脚本读库必须走 `sbFetch`**：直连 `*.supabase.co` 会被 SNI 阻断（同一天 13:03 能连、13:16 就 `fetch failed`），失败自动回退到站点同源反代 `/sb`。别在构建里赌网络。
- 验收：`curl https://sanxiaxiang-team.pages.dev/practices/1/` 应直接返回带具体标题的 HTML；首页应含 `ph-hero` 与 `sx-boot` 且 HTML ≈ 33KB。
- **首页静态块对真实用户不可见**：开屏动画（splash）遮罩在 JS 执行前一直盖着，静态首屏只在爬虫/分享卡/JS 失败时才露出——这是既有设计，不是 bug。
- 拆首屏 JS 未做：`@supabase/supabase-js` 是 `internal.js` 顶层静态 import，改懒加载会牵动全部 domain 的调用方式，风险不划算（gzip 也就 57 KB）。

## 验收与通道补充（2026-11-25）
- `web/scripts/audit-*.mjs` 已全部适配邀请制：统一用 `web/scripts/_audit-account.mjs` 经 Admin API 建号 / 随机密码 + 真实登录；不要再往这些脚本里加「注册」tab 操作。首次私信要先签《文明交流公约》，建队实践城市是联动下拉（不是旧的「平凉」文本框）。
- 生产网页默认通道失败只重试同源 `/sb` 的幂等请求，**不回退直连 supabase.co**（11-22 链路抖动暴露的问题）；只有显式 `VITE_NET_PREFER_DIRECT=1` 或原生壳才保留直连互备。零直连断言不能放宽。
- 全量验收：`cd web && npm run audit`（需先在 5188 起 vite），8 项约 9 分钟，当前 8/8 通过。

## 行尾符坑（2026-11-07）
- 仓库内文件是 **LF**，某些编辑器会把整文件转成 CRLF，导致 `git diff` 显示上千行假改动（真实改动可能只有 15 行）。
- 提交前用 `git diff -w --stat` 对比；若差异数量级异常，先检查 CRLF 再 `replace(b'\r\n', b'\n')` 还原。

