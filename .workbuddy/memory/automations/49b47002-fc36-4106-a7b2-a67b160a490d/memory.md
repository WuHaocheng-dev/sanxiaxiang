# Automation 49b47002 — 线上冒烟测试

定时任务：在项目目录执行 `node scripts/smoke.mjs`，对 https://sanxiaxiang-team.pages.dev 做冒烟测试。

## 执行记录

- 2026-11-02 12:59 — 全部通过 6/6。首页 200（2596ms，首屏"萤火·乡土青行"）、/sb 反代健康（GoTrue v2.197.0）、注册登录成功（sb-sanxiaxiang-team-auth-token）、无 supabase.co 直连（同源 /sb 18 次）、无控制台错误。
- 2026-11-02 18:37 — 复跑（用户要求继续），同样 6/6 通过。首页 200（1815ms），其余项一致；线上状态稳定，无劣化。
- 2026-11-03 08:45 — 6/6 通过，但**首次运行** page.goto 报 net::ERR_TIMED_OUT 中断；curl 直连同一时刻返回 200（IPv4 172.66.45.16，1.0s），本机 IPv6 不可用（curl -6 无法解析）。判定为 Chromium 首次导航的瞬时网络/解析抖动，非站点故障；重跑即通过，首屏 10346ms（偏慢）。
  - 遗留待办（未修复）：scripts/smoke.mjs 的 page.goto 无 try/catch，网络层异常会直接抛栈退出，而不是记为失败用例，导致报告不友好。需要用户确认后才可改。
