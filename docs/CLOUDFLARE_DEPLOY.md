# Cloudflare Pages + GitHub Releases 部署（网页 + 安装包下载）

> 目标：`https://sanxiaxiang-team.pages.dev` 一个链接，任何人直接打开就能用；
> 安装包放 GitHub Releases，用户下载走本站 `/dl/` 同源代理。
> 桌面端**不做自动更新**，新版本由用户从下载页重新安装。
>
> ⚠️ `sanxiaxiang.pages.dev` 已被他人占用，默认项目名用 `sanxiaxiang-team`。
> 想换名字：`CF_PROJECT=新名字 node scripts/deploy-cf.mjs`。

## 为什么这么拆

| 内容 | 放哪 | 原因 |
| --- | --- | --- |
| 网页（约 260 个文件 / 15 MB） | Cloudflare Pages | 无限带宽、全球 CDN、免费 HTTPS，`*.pages.dev` 域名 |
| 安装包（Setup / 便携版 / APK） | GitHub Releases | Pages 单文件上限 25 MiB；Supabase Storage 免费版 50 MB 也放不下；Releases 免费且不限流量 |
| 安装包下载入口 | 本站 `/dl/<文件名>`（Pages Function） | 国内直连 github.com 很慢；CF 边缘代取 GitHub 并缓存 |
| 用户上传的图片/视频 | Supabase Storage `media` 桶 | 通过 `/sb` 同源反代访问 |

## 你需要做的（只做一次）

### ① 注册 / 登录 Cloudflare

https://dash.cloudflare.com/sign-up （免费，不需要绑卡）

### ② 建一个 API 令牌

https://dash.cloudflare.com/profile/api-tokens → **Create Token** → **Custom token**，权限两项：

- `Account` · **Cloudflare Pages** · Edit
- `Account` · **Account Settings** · Read（用于自动识别 Account ID）

建好后把令牌写进 `.env.cf`：

```bash
cp .env.cf.example .env.cf
# 只填一行 CF_API_TOKEN=...
```

**其余自动**：Account ID 自动识别、Pages 项目自动创建、`/dl` 的回源地址（`DL_BASES`）随每次发布自动写入 Functions 环境变量。

### ③ GitHub Releases（安装包）

发布仓必须是 public（私有仓的 release 资产匿名下载会 403）。上传示例：

```bash
gh release create v1.18.0 \
  deliverables/三下乡交流平台-Setup-1.18.0.exe \
  deliverables/三下乡交流平台-便携版-1.18.0.exe \
  deliverables/Sanxiaxiang-1.18.0.apk \
  --title "v1.18.0" --notes-file docs/CHANGELOG.md
```

## 发布（两条命令）

```bash
node scripts/deploy-cf.mjs --dry-run   # 只装配 + 体检，不联网
node scripts/deploy-cf.mjs             # 真发布：Pages + /dl 下载链路校验
```

脚本会做这些事：

0. 用令牌识别 Account ID、创建 Pages 项目（如不存在）
1. `npm run build`（web）
2. 装配 `.cf-dist/`：复制 `web/dist`，剔除 exe/apk
3. 下载页链接改写为 `/dl/<ASCII 文件名>`
4. 准备 `deliverables/` 里安装包的中文名 → ASCII 名映射
5. 体检：单文件 >25 MiB 直接报错、关键文件缺失告警
6. `wrangler pages deploy` 发布
7. 校验下载链路：HEAD `/dl/<文件名>`
8. 合并写入 Functions 环境变量（`FUNC_XXX` → `XXX`；`DL_BASES` 自动指向本次 GitHub Releases 目录）

**不再做**：生成 `latest.yml`/`latest.json`、发布 `/update/stable/`、校验更新清单。桌面端已移除自动更新。

## `/sb` 反代的安全边界

- 只代理 `auth/v1`、`rest/v1`、`storage/v1`、`realtime/v1`；`functions/v1` 不开放。
- `storage/v1` 只允许 `object` 与 `render` 子路径；`auth/v1/admin` 和运维类 RPC 直接拒绝。
- 每个前缀有独立的方法白名单；不在白名单内返回 405。
- 浏览器 CORS 只允许同源 Origin，以及 `SITE_ORIGINS` 里显式列出的 origin；不再回写 `ACAO=*`。
- 原生壳（Capacitor）如果需要走反代，在 `.env.cf` 里配置精确 origin：

```bash
FUNC_SITE_ORIGINS=https://localhost,https://app.example.com
```

- Electron 桌面端默认直连 Supabase，不依赖 `/sb`；无 Origin 的脚本/CI 请求不受 CORS 限制。

## 发布后的收尾

```bash
# 1) 下载页三个入口能打开
curl -I https://sanxiaxiang-team.pages.dev/download

# 2) /sb 反代健康（无 apikey 返回 401 属正常）
curl -I https://sanxiaxiang-team.pages.dev/sb/auth/v1/health

# 3) Supabase 跳转白名单加上新域名
#    Authentication → URL Configuration → Redirect URLs 追加 https://sanxiaxiang-team.pages.dev/**
```

## 已知限制

| 项 | 说明 |
| --- | --- |
| Pages 单文件 25 MiB | 超过直接拒绝部署，所以安装包走 GitHub Releases + `/dl` 代理 |
| `/dl` 响应体上限 100 MB | Workers 免费版单响应上限；90 MB 的 Setup 在限内，超过需分卷 |
| `/dl` 首次下载 | 第一次回源 GitHub 拉全量，之后同区域走 CF 缓存 |
| Pages Functions 冷启动 | 首次请求约 100~300 ms，之后很快 |
| SPA 路由 | 没有 `404.html`，Pages 自动回落到 `index.html`，深链可直接打开 |
| 函数环境变量 | `functions/api/*` 依赖的密钥用 `FUNC_` 前缀写进 `.env.cf` 同步 |
| 桌面端更新 | 不自动更新；用户需从下载页重新下载安装包 |

## 回滚

- Pages：dashboard → 项目 → Deployments → 选上一版 → **Rollback**
- 安装包：旧版本 release 不删即永久可用；用户可自行下载旧版安装，不存在“更新推送回退”。
