# Cloudflare 部署（免费域名 + 安装包分发 + 自动更新）

> 目标：`https://sanxiaxiang.pages.dev` 一个链接，任何人直接打开就能用（无分享码门禁），
> 安装包从 R2 下载（免费、不占 Pages 体积），桌面端自动更新也指向 R2。

## 为什么这么拆

| 内容 | 放哪 | 原因 |
| --- | --- | --- |
| 网页（259 个文件 / 15 MB） | Cloudflare Pages | 无限带宽、全球 CDN、免费 HTTPS，`*.pages.dev` 域名，无需备案 |
| 安装包（Setup 90 MB / 便携版 90 MB / APK 19 MB） | Cloudflare R2 | Pages **单文件上限 25 MiB**，90 MB 的 exe 放不上去；R2 免费 10 GB、出网免费 |
| 更新清单 `latest.json` / `latest.yml` | R2（与安装包同目录） | electron-updater 只认 `<baseUrl>/<channel>/latest.json`，且下载器不会带 Cookie |

> 之前那套 WorkBuddy 托管链接的死穴：整站有分享码门禁（裸域名 403），`electron-updater`
> 拿不到 Cookie，所以自动更新永远挂不上。换到 Pages 后这两件事一起解决。

## 你需要做的（只做一次，约 3 分钟）

### ① 建 R2 桶并开公开访问

1. https://dash.cloudflare.com → 左侧 **R2** → **Create bucket**，名字填 `sanxiaxiang`
2. 进桶 → **Settings** → **Public access** → 开启 **r2.dev subdomain**
3. 复制形如 `https://pub-1a2b3c4d5e6f.r2.dev` 的地址，这就是 `R2_PUBLIC_BASE`

> r2.dev 是给测试/小流量用的，有速率限制。日后绑自己的域名（R2 → Custom domain）即可变成正式下载源，脚本不用改。

### ② 建 API 令牌

https://dash.cloudflare.com/profile/api-tokens → **Create Token** → **Custom token**，权限两项：

- `Account` · **Cloudflare Pages** · Edit
- `Account` · **Workers R2 Storage** · Edit

账号 ID 在 dash 首页右侧 **Account ID**。

### ③ 填配置（二选一）

**方式 A（推荐，我不用接触你的令牌）**：你在仓库根执行

```bash
cp .env.cf.example .env.cf
# 编辑 .env.cf，填 CF_API_TOKEN / CF_ACCOUNT_ID / R2_PUBLIC_BASE
```

**方式 B**：把令牌直接发我，我写进 `.env.cf`（该文件已被 `.gitignore` 忽略）。

## 发布（一条命令）

```bash
node scripts/deploy-cf.mjs --dry-run   # 先干跑：只装配+体检，不联网，看清单对不对
node scripts/deploy-cf.mjs             # 真发布：上传 R2 → 部署 Pages
```

常用开关：

| 参数 | 作用 |
| --- | --- |
| `--dry-run` | 只做本地装配与体检，打印将要执行的命令 |
| `--skip-build` | 复用已有 `web/dist`，不重新构建（省 60 秒） |

脚本会做这些事：

1. `npm run build`（web）
2. 装配 `.cf-dist/`：复制 `web/dist`，**剔除 exe/apk**（Pages 体积上限）
3. 把 `site/download.html` 的下载链接改写成 `R2_PUBLIC_BASE/stable/<ASCII 文件名>`
4. 体检：单文件 >25 MiB 直接报错、关键文件缺失告警
5. 上传到 R2：`stable/` 下的三端安装包 + `latest.json` / `latest.yml` / `stable.yml`
6. `wrangler pages deploy` 发布静态站
7. 若 `.env.cf` 里有 `FUNC_XXX=...`，同步为 Pages Functions 的环境变量 `XXX`

## 发布后的收尾（3 件）

```bash
# 1) 桌面端自动更新源指向 R2（改完重打包才生效；已装客户机可用 %APPDATA%\三下乡交流平台\update.config.json 覆盖）
#    desktop/update.config.json → "baseUrl": "https://pub-xxxx.r2.dev"

# 2) 自检更新源（清单可达 / 版本一致 / 安装包 HEAD 200 / Content-Type 不是 html）
cd desktop && node scripts/verify-feed.js https://pub-xxxx.r2.dev

# 3) Supabase 跳转白名单加上新域名
#    Authentication → URL Configuration → Redirect URLs 追加 https://sanxiaxiang.pages.dev/**
```

> 第 3 步也可以让我用 Management API 一条命令加（需要 Supabase PAT）。

## 已知限制

| 项 | 说明 |
| --- | --- |
| Pages 单文件 25 MiB | 超过直接拒绝部署，所以安装包走 R2（脚本自动处理） |
| R2 `r2.dev` 速率限制 | 小流量够用；正式分发建议绑自定义域名 |
| Pages Functions 冷启动 | 首次请求约 100~300 ms，之后很快 |
| SPA 路由 | 项目没有 `404.html`，Pages 会自动回落到 `index.html`，`/practices` 这类深链可直接打开 |
| 函数环境变量 | `functions/api/*` 依赖 `SUPABASE_SERVICE_ROLE_KEY` 等，需在 Pages 项目 Settings → Variables 配好（或用 `FUNC_` 前缀写进 `.env.cf`） |

## 回滚

- Pages：dashboard → 项目 → Deployments → 选上一版 → **Rollback**
- R2：旧版本安装包不会被删，改 `latest.json` 里的 `version`/`platforms` 即可回退更新推送
