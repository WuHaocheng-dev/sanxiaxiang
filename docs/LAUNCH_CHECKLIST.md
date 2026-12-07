# 上线打勾清单 · LAUNCH_CHECKLIST

> 一站式待用户操作清单。预计总耗时 1–1.5 小时。
> 死线：**2026-11-04** 必须有可公开访问的链接。
> 每一项打勾后再进入下一组；带 ⚠️ 的步骤必须本人操作（需登录云账号）。

---

## A. Supabase（数据库 + Auth + Storage）　预估 25 分钟

- [ ] **A1. 注册账号** ⚠️　打开 https://supabase.com → Continue with GitHub → 授权。
  - 预期：进入 Dashboard，看到空项目列表。
- [ ] **A2. 创建项目** ⚠️　New project → 名称 `sanxia-platform` → Generate DB 密码并保存 → Region 按现有项目实际选择 **France (Paris) / eu-west-3**。
  - 预期：2 分钟后状态变 Active（绿色）。
- [ ] **A3. 跑 schema.sql** ⚠️　SQL Editor → New query → 复制 `supabase/schema.sql` 全文 → Run。
  - 预期：底部 Success；Table Editor 看到 19 张表。
- [ ] **A4. 拿 URL 与 anon key** ⚠️　Project Settings → API → 复制 Project URL 与 `anon public` key。
  - 预期：手里两个字符串，填入 `web/.env` 的 `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`。
- [ ] **A5. 配 Storage bucket** ⚠️　Storage → Create bucket：`post-images`（Public 打开）、`resource-files`（Public 关闭）。
  - 预期：Storage 列表两个 bucket。
- [ ] **A6. 提自己为 admin** ⚠️　Authentication → Users → Add user（自己邮箱）→ 复制自己 UID → SQL Editor 跑：
  ```sql
  update public.profiles set role='admin' where id='你的UID';
  ```
  - 预期：1 行更新成功。

---

## B. Cloudflare Pages（前端托管）　预估 20 分钟

- [ ] **B1. 推代码到 GitHub** ⚠️　`git push origin main`。
  - 预期：GitHub 仓库看到全部文件。
- [ ] **B2. 关联 Pages 项目** ⚠️　dash.cloudflare.com → Workers & Pages → Create → Pages → Connect to Git → 选仓库。
  - 预期：进入构建配置页。
- [ ] **B3. 填构建配置**　Project name `sanxiaxiang`；Framework preset Vue；Build command `npm run build`；Output dir `dist`；Root directory `web`。
  - 预期：配置保存。
- [ ] **B4. 加环境变量** ⚠️　Settings → Environment variables：
  - `VITE_SUPABASE_URL`、`VITE_SUPABASE_ANON_KEY`、`VITE_SITE_URL=https://sanxiaxiang.pages.dev`
  - `SUPABASE_SERVICE_ROLE_KEY`（Encrypt 勾选）
  - 绑定 KV namespace `RL_KV`（Functions → KV bindings）。
  - 预期：变量列表保存。
- [ ] **B5. 等待首次部署**　点 Save and Deploy，等 2–3 分钟。
  - 预期：绿色成功页，分配到 `https://sanxiaxiang.pages.dev`。
- [ ] **B6. 验证安全头** ⚠️　浏览器打开站点 → DevTools → Network → 任选一个文档请求 → Response Headers 应看到 `Content-Security-Policy`、`X-Frame-Options: DENY`。
  - 预期：头文件生效。

---

## C. AI 代理（可选，MVP 可延后）　预估 15 分钟

> MVP 三页（列表/提交/审核）不依赖 AI；本步可在 D8 上线后再做。

- [ ] **C1. 拿大模型 Key** ⚠️　打开 https://console.groq.com → API Keys → Create → 复制 `gsk_xxx`。
  - 预期：Key 字符串。
- [ ] **C2. 部署 ai-proxy** ⚠️　按 `ai-proxy/README.md` 部署 `worker.js`（Cloudflare Worker）或 `vercel/api/ai.js`（Vercel）。
  - 预期：拿到代理地址 `https://xxx.workers.dev/api/ai`。
- [ ] **C3. 填前端环境变量** ⚠️　在 Pages 环境变量加 `VITE_AI_PROXY_URL=https://xxx.workers.dev/api/ai`。
  - 预期：变量保存。
- [ ] **C4. 重新触发部署** ⚠️　Pages → Deployments → Retry 最新部署。
  - 预期：AI 助手模块可用。

---

## D. Cloudflare R2（媒体扩容，MVP 可延后）　预估 15 分钟

> MVP 无上传，本步可在阶段二再做。

- [ ] **D1. 建 R2 bucket** ⚠️　Cloudflare → R2 → Create bucket → 名称 `sanxia-media`，区域 Asia。
- [ ] **D2. 配 CORS** ⚠️　Bucket → Settings → CORS Policy 粘贴（见 `docs/DEPLOY.md` §8）。
- [ ] **D3. 创建 API Token** ⚠️　R2 → Manage API Tokens → Object Read & Write → 复制 Access Key ID / Secret。
- [ ] **D4. 填 Pages 环境变量** ⚠️　`R2_ACCOUNT_ID` / `R2_ACCESS_KEY_ID`（Encrypt）/ `R2_SECRET_ACCESS_KEY`（Encrypt）/ `R2_BUCKET=sanxia-media`。
  - 预期：变量保存。

---

## E. 自动备份　预估 10 分钟

- [ ] **E1. 配 GitHub Secret** ⚠️　GitHub 仓库 → Settings → Secrets and variables → Actions → New secret：`SUPABASE_DB_URL`（值在 Supabase → Settings → Database → Connection string 复制）。
- [ ] **E2. 手动跑一次 workflow** ⚠️　GitHub → Actions → Weekly Supabase Backup → Run workflow。
  - 预期：绿色勾；Artifacts 里能下载 `supabase-backup-<run_id>.zip`。
- [ ] **E3. 下载并解压验证** ⚠️　打开 zip 里的 `.sql` 文件，头部应看到 `-- PostgreSQL database dump`。
  - 预期：备份可用。

---

## F. 上线检查（2026-11-04 当天）　预估 30 分钟

- [ ] **F1. 三页可开** ⚠️　无痕窗口打开 `https://sanxiaxiang.pages.dev`：
  - [ ] 列表页（实践档案）能加载
  - [ ] 提交表单能提交（提交后状态 pending）
  - [ ] 后台审核页（`/dashboard`）能 approve/reject
- [ ] **F2. 灌 3–5 条真实档案** ⚠️　手动邀请 3–5 支队伍，由 admin 后台录入实践档案并 approved。
  - 预期：首页看到 3–5 条真实数据，不是空状态。
- [ ] **F3. 找 3 人内测** ⚠️　发给 3–5 个同学，收集反馈，修关键 bug。
- [ ] **F4. 对外发链接**　发到朋友圈 / 年级群 / 校团委公众号。
- [ ] **F5. 记录首日数据**　记下 PV / 提交数 / 审核队列长度，作为后续优化基线。

---

## 全部完成的标志

- [ ] A 组 6 项全勾
- [ ] B 组 6 项全勾
- [ ] C 组（可选）或标注"延后"
- [ ] D 组（可选）或标注"延后"
- [ ] E 组 3 项全勾
- [ ] F 组 5 项全勾

**然后你就可以发朋友圈了。**
