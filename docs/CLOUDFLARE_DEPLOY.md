# Cloudflare Pages + GitHub Releases 部署（免费域名 + 安装包分发 + 自动更新）

> 目标：`https://sanxiaxiang-team.pages.dev` 一个链接，任何人直接打开就能用（无分享码门禁）；
> 安装包放 GitHub Releases（免费、不限流量），用户下载走本站 `/dl/` 同源代理，
> 桌面端自动更新清单随 Pages 一起发布到 `/update/stable/`。
>
> ⚠️ `sanxiaxiang.pages.dev` 已被他人占用（打开是另一所学校的页面），所以默认项目名用
> `sanxiaxiang-team`。想换名字：`CF_PROJECT=新名字 node scripts/deploy-cf.mjs`。

## 为什么这么拆

| 内容 | 放哪 | 原因 |
| --- | --- | --- |
| 网页（~260 个文件 / 15 MB） | Cloudflare Pages | 无限带宽、全球 CDN、免费 HTTPS，`*.pages.dev` 域名，无需备案 |
| 安装包（Setup 90 MB / 便携版 90 MB / APK 19 MB） | GitHub Releases（公开仓 `sanxiaxiang-releases`） | Pages **单文件上限 25 MiB**；Supabase Storage 免费版单文件上限 50 MB 也放不下；Releases 免费、不限流量、永久留存 |
| 安装包下载入口 | 本站 `/dl/<文件名>`（Pages Function） | 国内直连 github.com 常年几百 KB/s；CF 边缘代取 GitHub 并缓存，访客只与本站握手 |
| 更新清单 `latest.json` / `latest.yml` | Pages `/update/stable/` | 小文件，直接静态托管；yml 里的 `url` 在发布时改写成 `<SITE>/dl/<文件名>` 绝对地址 |
| 用户上传的图片/视频 | Supabase Storage `media` 桶 | 免费版单文件上限 50 MB，放安装包不合适；通过 `/sb` 同源反代访问 |

> 之前那套 WorkBuddy 托管链接的死穴：整站有分享码门禁（裸域名 403），`electron-updater`
> 拿不到 Cookie，所以自动更新永远挂不上。换到 Pages 后这两件事一起解决。

## 你需要做的（只做一次，约 2 分钟）

### ① 注册 / 登录 Cloudflare

https://dash.cloudflare.com/sign-up （免费，不需要绑卡）

### ② 建一个 API 令牌（只此一步）

https://dash.cloudflare.com/profile/api-tokens → **Create Token** → **Custom token**，权限两项：

- `Account` · **Cloudflare Pages** · Edit
- `Account` · **Account Settings** · Read（用于自动识别 Account ID）

建好后把那串令牌写进 `.env.cf`：

```bash
cp .env.cf.example .env.cf
# 只填一行 CF_API_TOKEN=...
```

**其余全部自动**——Account ID 自动识别、Pages 项目自动创建、`/dl` 的回源地址（`DL_BASES`）
随每次发布自动写入 Functions 环境变量。

### ③ GitHub Releases（安装包）

```bash
# 需要 gh（GitHub CLI）已 gh auth login；发布仓必须是 public
node scripts/publish-release.mjs --dry-run    # 预览
node scripts/publish-release.mjs              # 发版 v<版本> + 上传三端包 + 匿名下载校验
```

> 为什么单独建 `sanxiaxiang-releases` 这个公开仓：代码仓保持 private，
> 而私有仓的 release 资产匿名下载会 403。发布仓里只有安装包二进制，不含源码。

## 发布（两条命令）

```bash
node scripts/deploy-cf.mjs --dry-run   # 先干跑：只装配+体检，不联网，看清单对不对
node scripts/deploy-cf.mjs             # 真发布：部署 Pages + 校验 /dl 下载链路
```

常用开关：

| 参数 | 作用 |
| --- | --- |
| `--dry-run` | 只做本地装配与体检，打印将要执行的命令 |
| `--skip-build` | 复用已有 `web/dist`，不重新构建（省 60 秒） |
| `--pages-only` | 只发网页，跳过安装包链路校验 |

脚本会做这些事：

0. 用令牌自动开通：识别 Account ID → 建 Pages 项目
1. `npm run build`（web）
2. 装配 `.cf-dist/`：复制 `web/dist`，**剔除 exe/apk**（Pages 体积上限）
3. 下载页链接改写为 `/dl/<ASCII 文件名>`
4. 把 `release-channel/stable/` 的清单发布到 `/update/stable/`，yml 里的 `url` 改写为 `<SITE>/dl/<文件名>` 绝对地址
5. 体检：单文件 >25 MiB 直接报错、关键文件缺失告警
6. `wrangler pages deploy` 发布
7. 校验下载链路：HEAD `/dl/<文件名>` 与 `/update/stable/latest.yml`
8. 环境变量合并写入（`FUNC_XXX` → `XXX`；`DL_BASES` 自动指向本次的 GitHub Releases 目录）
   —— 是**读改写合并**，不会把已有的 `SUPABASE_URL` 等冲掉

## 发布后的收尾

```bash
# 1) 桌面端自动更新源（已内置在 desktop/update.config.json）：
#    "baseUrl": "https://sanxiaxiang-team.pages.dev/update"

# 2) 自检更新源
cd desktop && node scripts/verify-feed.js https://sanxiaxiang-team.pages.dev/update

# 3) Supabase 跳转白名单加上新域名
#    Authentication → URL Configuration → Redirect URLs 追加 https://sanxiaxiang-team.pages.dev/**
```

## 已知限制

| 项 | 说明 |
| --- | --- |
| Pages 单文件 25 MiB | 超过直接拒绝部署，所以安装包走 GitHub Releases + `/dl` 代理 |
| `/dl` 响应体上限 100 MB | Workers 免费版的单响应上限；90 MB 的 Setup 在限内，若以后出 >100 MB 的包需分卷 |
| `/dl` 首次下载 | 第一次要回源 GitHub 拉全量（几十秒），之后同区域走 CF 缓存，速度起飞 |
| Pages Functions 冷启动 | 首次请求约 100~300 ms，之后很快 |
| SPA 路由 | 项目没有 `404.html`，Pages 会自动回落到 `index.html`，`/practices` 这类深链可直接打开 |
| 函数环境变量 | `functions/api/*` 依赖 `SUPABASE_SERVICE_ROLE_KEY` 等，用 `FUNC_` 前缀写进 `.env.cf` 即可同步 |

## 回滚

- Pages：dashboard → 项目 → Deployments → 选上一版 → **Rollback**
- 安装包：旧版本 release 不删即永久可用；要回退更新推送，改 `release-channel/stable/latest.json` 的 `version` 后重跑发布
