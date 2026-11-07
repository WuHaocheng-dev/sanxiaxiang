# Automation 49b47002 — 线上冒烟测试

定时任务：在项目目录执行 `node scripts/smoke.mjs`，对 https://sanxiaxiang-team.pages.dev 做冒烟测试。

## 执行记录

- 2026-11-02 12:59 — 全部通过 6/6。首页 200（2596ms，首屏"萤火·乡土青行"）、/sb 反代健康（GoTrue v2.197.0）、注册登录成功（sb-sanxiaxiang-team-auth-token）、无 supabase.co 直连（同源 /sb 18 次）、无控制台错误。
- 2026-11-02 18:37 — 复跑（用户要求继续），同样 6/6 通过。首页 200（1815ms），其余项一致；线上状态稳定，无劣化。
- 2026-11-03 08:45 — 6/6 通过，但**首次运行** page.goto 报 net::ERR_TIMED_OUT 中断；curl 直连同一时刻返回 200（IPv4 172.66.45.16，1.0s），本机 IPv6 不可用（curl -6 无法解析）。判定为 Chromium 首次导航的瞬时网络/解析抖动，非站点故障；重跑即通过，首屏 10346ms（偏慢）。
  - 遗留待办（未修复）：scripts/smoke.mjs 的 page.goto 无 try/catch，网络层异常会直接抛栈退出，而不是记为失败用例，导致报告不友好。需要用户确认后才可改。
- 2026-11-04 08:45 — **首次未通过 4/6**（连跑两次结果一致，确定性失败，非抖动）。首页 200（2078~2545ms）、首屏渲染、/sb 反代 200（GoTrue v2.197.0）、注册登录均正常。
  - 失败①「出现 23~24 次 supabase.co 直连」：根因是 v1.11.0（commit 1e7c2ec，11-03）新增「直连优先」逻辑，`web/src/services/internal.js` 的 reachable() 把任何 HTTP 响应视为连通，而 `{project}.supabase.co/auth/v1/health` 现在返回 401（缺 apikey），于是探测误判为「直连可用」→ 全站走直连。控制台可见 `[net] 直连 Supabase 可用（探测 221ms），走直连`。属设计变更 + 探测判据过松，不是站点故障。
  - 失败②「6 条控制台错误」：`web/index.html` 内联的四季首屏图 preload 脚本（v1.17.0 引入）被 CSP `script-src 'self'` 拦截（sha256-T1nbTkvQ45u9JDEiyMrVYYOf4ObxE+lP0Le4CXwrp80=），另含 health 401 资源错误。影响仅首屏图不预加载，功能无损。
  - 已按要求不自动修复，仅上报。
- 2026-11-05 15:28 — **未通过 4/6**，与 11-04 同两项失败，且为间歇性：首页 200（7058ms）、首屏渲染、/sb 反代 200（GoTrue v2.197.0）、注册登录成功；直连 19 次（health + rest 各表），控制台 2 条错误（ERR_CONNECTION_RESET、health 401）。
  - 复跑采集明细（另跑一次）：直连 9 次、0 次同源、0 条 requestfailed、仅 1 条 health 401 错误 → 直连通道时通时断，非确定性。
  - 本机 curl 佐证：直连 `{ref}.supabase.co/auth/v1/health` 现为 TLS 失败（exit 35 / code 000 / 0.33s），同源 /sb 200（1.26s）；站点证书正常（tls 握手 0.49s）。根因仍是 `web/src/services/internal.js` reachable() 把 401 当「通」→ 走直连。
  - 已排除：Supabase 项目暂停（/sb health 200、注册成功）、Pages 回滚（首页 200 且已含 v1.11+ 直连逻辑）、站点证书问题。
  - 副作用：每次冒烟会在生产库注册一个 smoke-<ts>@example.com 测试账号。
  - 待用户决策的修复项（未执行）：① reachable() 判据改为「2xx 或带 apikey 的 200」；② smoke 的「零直连」断言是否仍适用；③ page.goto 无 try/catch 的遗留问题。
- 2026-11-06 16:27 — **未通过 3/6**（连跑两次一致，另加探针核实）。通过：首页 200（3855/4585ms）、首屏渲染、/sb 反代 200（GoTrue v2.197.0）。
  - 失败①「未找到注册标签页」（**新增，非故障**）：线上 /login 现只有「登录/找回密码」两个 tab，页面文案为「本站不开放自助注册，账号由管理员开通」——对应本地 commit 974de98「隐私加固：关闭自助注册」。冒烟脚本的注册用例（getByRole('tab', {name:'注册'})）已过时；连带注册登录用例自然无法执行。
  - 失败②③沿用 11-04/11-05 已知项：supabase.co 直连 2~6 次（health + rest），控制台 2 条错误（ERR_CONNECTION_RESET / health 401）。根因仍是 internal.js reachable() 把 401 当「通」→ 走直连 → 国内 SNI 阻断导致 RESET。
  - 已排除：站点宕机、/sb 反代故障、Pages 回滚（注册关闭正是最新部署生效的证据）。
  - 待用户决策（更新）：① 关闭注册后 smoke 用例③应改为「已有账号登录」还是删除；②③ 同前（reachable() 判据、page.goto try/catch）。注：注册关闭后不再产生 smoke 测试账号副作用。
- 2026-11-06 16:29 — 再次触发复跑，仍 **3/6**（与 16:27 完全一致，第 3 次连跑同结果）：首页 200（3377ms）、首屏、/sb 反代通过；失败项同上（无注册 tab、直连 2 次、控制台 2 条 ERR_CONNECTION_RESET）。结论与根因不变，见 16:27 条目。
- 2026-11-06 16:45 — 用户要求「修一下」，三项历史失败已全部修复并部署：internal.js 默认同源反代（直连优先改显式开关、探测只认 2xx）、smoke.mjs 改为邀请制真实登录 + 导航重试 + 新增邀请制提示断言（用例数 6 → 7）、`deploy-cf.mjs --pages-only` 发布。连跑两次 **7/7 通过**，零直连、零控制台错误。生产库留固定测试账号 smoke-bot@sx-test.local。代码改动未 commit。
- 2026-11-07 12:11 — **7/7 通过**：首页 200（5112ms）、首屏渲染、/sb 反代健康（GoTrue v2.197.0）、邀请制提示可见、登录成功（smoke-bot）、零直连（同源 /sb 25 次）、零控制台错误。状态持续稳定。
- 2026-11-07 12:12 — 复跑 **7/7 通过**：首页 200（2579ms），其余项一致。状态稳定。
