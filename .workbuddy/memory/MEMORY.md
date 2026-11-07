# 项目长期笔记

## 接入通道（2026-11-06 定稿）
- 生产网页默认走同源反代 `/sb`（Cloudflare Pages Functions），**不直连** `*.supabase.co`：国内 SNI 阻断会让直连 TLS RST，登录/列表时好时坏。
- 直连优先（11-03 v1.11.0 引入的加速，中位 741ms vs 反代 1753ms）保留为显式开关 `VITE_NET_PREFER_DIRECT=1`，仅适合海外/稳定线路；`reachable()` 只认带 apikey 的 2xx，401 不算通。
- `scripts/smoke.mjs` 是线上验收标准：**零 supabase.co 直连 + 零控制台错误**。改通道策略时不要放宽这两条断言。
- 站点自 2026-11-05 起邀请制（commit 974de98，`disable_signup=true` + 前端隐藏注册入口）；冒烟用 Admin API 准备的固定账号 `smoke-bot@sx-test.local` 做真实登录，不再注册新号。

## 部署
- 前端发布：`node scripts/deploy-cf.mjs --pages-only`（vite build → 装配 .cf-dist → wrangler pages deploy → 合并写 Functions 环境变量）；凭据在 `.env.cf`。
