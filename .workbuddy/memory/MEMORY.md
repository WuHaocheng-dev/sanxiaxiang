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
- `web/public/robots.txt` 与 `sitemap.xml` 必须写真实域名，曾是 `example.com` 占位符。
- 验收：`curl https://sanxiaxiang-team.pages.dev/practices/1/` 应直接返回带具体标题的 HTML（非空壳 SPA）。

## 行尾符坑（2026-11-07）
- 仓库内文件是 **LF**，某些编辑器会把整文件转成 CRLF，导致 `git diff` 显示上千行假改动（真实改动可能只有 15 行）。
- 提交前用 `git diff -w --stat` 对比；若差异数量级异常，先检查 CRLF 再 `replace(b'\r\n', b'\n')` 还原。

