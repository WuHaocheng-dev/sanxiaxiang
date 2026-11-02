# Automation 49b47002 — 线上冒烟测试

定时任务：在项目目录执行 `node scripts/smoke.mjs`，对 https://sanxiaxiang-team.pages.dev 做冒烟测试。

## 执行记录

- 2026-11-02 12:59 — 全部通过 6/6。首页 200（2596ms，首屏"萤火·乡土青行"）、/sb 反代健康（GoTrue v2.197.0）、注册登录成功（sb-sanxiaxiang-team-auth-token）、无 supabase.co 直连（同源 /sb 18 次）、无控制台错误。
- 2026-11-02 18:37 — 复跑（用户要求继续），同样 6/6 通过。首页 200（1815ms），其余项一致；线上状态稳定，无劣化。
