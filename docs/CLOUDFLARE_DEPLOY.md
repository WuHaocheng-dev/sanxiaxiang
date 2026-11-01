# Cloudflare 部署（免费域名 + 安装包分发 + 自动更新）

> 目标：`https://sanxiaxiang-team.pages.dev` 一个链接，任何人直接打开就能用（无分享码门禁），
> 安装包从 R2 下载（免费、不占 Pages 体积），桌面端自动更新也指向 R2。
>
> ⚠️ `sanxiaxiang.pages.dev` 已被他人占用（打开是另一所学校的页面），所以默认项目名用
> `sanxiaxiang-team`。想换名字：`CF_PROJECT=新名字 node scripts/deploy-cf.mjs`。

## 为什么这么拆

| 内容 | 放哪 | 原因 |
| --- | --- | --- |
| 网页（259 个文件 / 15 MB） | Cloudflare Pages | 无限带宽、全球 CDN、免费 HTTPS，`*.pages.dev` 域名，无需备案 |
| 安装包（Setup 90 MB / 便携版 90 MB / APK 19 MB） | Cloudflare R2 | Pages **单文件上限 25 MiB**，90 MB 的 exe 放不上去；R2 免费 10 GB、出网免费 |
| 更新清单 `latest.json` / `latest.yml` | R2（与安装包同目录） | electron-updater 只认 `<baseUrl>/<channel>/latest.json`，且下载器不会带 Cookie |

> 之前那套 WorkBuddy 托管链接的死穴：整站有分享码门禁（裸域名 403），`electron-updater`
> 拿不到 Cookie，所以自动更新永远挂不上。换到 Pages 后这两件事一起解决。

## 你需要做的（只做一次，约 2 分钟）

### ① 注册 / 登录 Cloudflare

https://dash.cloudflare.com/sign-up （免费，不需要绑卡）

### ② 建一个 API 令牌（只此一步）

https://dash.cloudflare.com/profile/api-tokens → **Create Token** → **Custom token**，权限三项：

- `Account` · **Cloudflare Pages** · Edit
- `Account` · **Workers R2 Storage** · Edit
- `Account` · **Account Settings** · Read（用于自动识别 Account ID）

建好后把那串令牌发我，或者自己写进 `.env.cf`：

```bash
cp .env.cf.example .env.cf
# 只填一行 CF_API_TOKEN=...
```

**其余全部自动**——Account ID 自动识别、R2 桶自动创建、`r2.dev` 公开访问自动开启并回填地址、
Pages 项目自动创建。不用你再去后台点任何东西。

> 唯一可能要你点一下的：R2 首次使用需要开通（dashboard → R2 → Enable，免费额度 10 GB，可能要求绑卡）。
> 如果不想绑卡，就用 `--pages-only` 只发网页，安装包先走网盘。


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
| `--pages-only` | 只发网页，不上传安装包（不想开 R2 时用） |

脚本会做这些事：

0. 用令牌自动开通：识别 Account ID → 建 R2 桶 → 开 `r2.dev` 公开访问 → 建 Pages 项目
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
