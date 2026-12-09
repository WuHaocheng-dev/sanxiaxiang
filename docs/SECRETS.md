# 本机密钥仓（DPAPI）

> 仓库里只留非敏感配置；需要保密的令牌、口令存在本机 Windows 用户的 DPAPI 加密仓里，
> 由 `scripts/lib/secrets.mjs` 统一读取，部署/备份/冒烟脚本不再各自解析 `.env.cf` 里的密钥。

## 1. 两个位置

| 位置 | 内容 | 是否入库 |
| --- | --- | --- |
| 仓库根 `.env.cf` | 非敏感配置（项目名、站点地址、仓库名等） | 否，已在 `.gitignore` |
| `%USERPROFILE%\.sx-secrets\env.dpapi` | 敏感项（TOKEN / KEY / SECRET / PASSWORD / PASS 结尾的键） | 否，且在仓库外 |

- `env.dpapi` 是 Windows DPAPI（`CurrentUser` 范围）加密后的 JSON，目录 ACL 收紧到当前用户 + SYSTEM。
- **本机绑定**：解密依赖当前 Windows 用户的凭据。文件拷到别的机器、或同一台机器换 Windows 账户，都解不开。不要尝试把它提交、打包或直接拷贝迁移。

## 2. 读取顺序

`scripts/lib/secrets.mjs` 的 `loadEnv()` 按下面的优先级填充 `process.env`（已存在的值不覆盖）：

1. 进程环境变量（CI Secret、临时 `$env:XXX`）
2. 仓库 `.env.cf`
3. `%USERPROFILE%\.sx-secrets\env.dpapi`

`deploy-cf.mjs`、`provision-cf.mjs`、`publish-release.mjs`、`backup-db*.mjs`、`db-query.mjs`、
`seed-content.mjs`、`smoke.mjs`、`test-intake.mjs`、`test-school-email.mjs`、
`reset-password.mjs`、`reset-admin-account.mjs` 都走这一套，不再要求密钥写在 `.env.cf`。

## 3. 初始化（新机器第一次）

```powershell
cd e:\Projects\02-Web开发\sanxiaxiang-platform
Copy-Item .env.cf.example .env.cf
# 按注释填写：非敏感项直接写在 .env.cf；令牌/口令也先写在这里，下一步会被搬走

node scripts/secure-env.mjs --dry-run   # 只列出会被搬进加密仓的键，不落盘
node scripts/secure-env.mjs             # 生成/更新 env.dpapi，并重写 .env.cf 只留非敏感项
```

脚本结束后会回读校验；输出 `✓ 加密仓回读校验通过` 才算成功。
验证读取是否生效：

```powershell
node scripts/db-query.mjs "select 1"
```

## 4. 哪些配置留在 `.env.cf`

只放 **泄露也不会直接造成损失** 的配置，例如：

- `CF_PROJECT`、`SITE_URL`、`CF_ACCOUNT_ID`
- `SUPABASE_PROJECT_REF`
- `GH_REPO`、`GH_TAG`
- `FUNC_*` 里的非敏感参数：`FUNC_DL_REPO`、`FUNC_DL_BRANCH`、`FUNC_SITE_ORIGINS`、`FUNC_MAIL_FROM`
- 测试账号邮箱 `SMOKE_EMAIL`

会被搬进加密仓的典型项：`CF_API_TOKEN`、`SUPABASE_ACCESS_TOKEN`、`SUPABASE_SERVICE_ROLE_KEY`、
`ADMIN_PANEL_TOKEN`、`ADMIN_PASSWORD`、`SMOKE_PASSWORD`、`WX_SECRET`、`FUNC_BREVO_API_KEY`。

> `FUNC_` 前缀的键在 `deploy-cf.mjs` 发布时会同步为 Pages Functions 环境变量。
> 键本身敏感（如 `FUNC_BREVO_API_KEY`）也不影响：脚本从合并后的环境里读，值仍来自加密仓。

## 5. 换机器怎么迁移

**不能直接拷 `env.dpapi`。** 迁移步骤：

1. 新机器 clone 仓库，`Copy-Item .env.cf.example .env.cf`，填好非敏感项。
2. 从密码管理器 / 原机器重新取回各个令牌，填进新机器的 `.env.cf`。
3. 跑 `node scripts/secure-env.mjs`，在新机器生成自己的 `env.dpapi`。
4. 删除临时明文（`.env.cf` 里的敏感行会被脚本自动移除；若中途放弃，手动清掉）。

如果必须从旧机器导出：旧机器上解密后经安全渠道传递，传到新机器再按上面第 2 步重新加密。
不要用聊天工具或邮件传明文，也不要把旧机器的 `env.dpapi` 当备份——它在任何新环境都无法解密。

## 6. 轮换某个令牌

1. 在 `.env.cf` 里临时填入新值（同名键覆盖加密仓里的旧值），例如：

   ```ini
   CF_API_TOKEN=新的令牌
   ```

2. 跑 `node scripts/secure-env.mjs`：新值进入加密仓，`.env.cf` 里的这一行被移除。
3. 跑对应的消费者：
   - Cloudflare / Functions 环境变量：`node scripts/deploy-cf.mjs`
   - Supabase 管理令牌：`node scripts/db-query.mjs "select 1"` 或 `node scripts/backup-db.mjs`
4. 确认新令牌可用后，去签发平台**吊销旧令牌**。
5. 如涉及线上后台口令，重新发布后再用 `/api/admin-me` 或后台登录验证一次。

## 7. 注意事项

- 加密仓只支持 Windows；在非 Windows 上检测到 `env.dpapi` 会直接报错，CI 请改用平台 Secret。
- 不要把任何密钥写进 `web/.env` 的 `VITE_*` 变量——它们会被打进前端 bundle。
- `.env.cf` 已被 git 忽略；不要为了省事把密钥写回仓库里的任何文件。
