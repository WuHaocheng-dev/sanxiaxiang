# 微信扫码登录（个人主体小程序方案）

> 目标：用户在网页上「扫一下」就登录，不用填邮箱、不用记密码。
> 前提：**不需要企业执照、不需要 300 元认证、不需要域名 ICP 备案。**

## 为什么绕这一圈

微信官方的三条路，个人主体都走不通或代价很高：

| 方案 | 个人主体能不能用 | 卡点 |
| --- | --- | --- |
| 开放平台「网站应用」扫码登录 | ❌ | 要企业执照；300 元认证；域名要 ICP 备案且主体一致 |
| 公众号网页授权（微信内免登录） | ❌ | 要已认证服务号（企业主体，300 元/年） |
| **个人主体小程序** | ✅ | 只要身份证实名，0 元；代价是不能被搜索/分享 |

所以把小程序当成一个**扫码确认器**：网页生成一张带票据的小程序码，用户扫码进小程序点一下「确认登录」，网页那边就登进去了。体验和微信扫码几乎一样。

```
网页 /login
  │  ① POST /api/wxlogin?action=create
  ├──────────────► 生成 ticket（32 位 hex，5 分钟有效）+ 小程序码
  │  ② 显示二维码，每 2 秒 GET ?action=poll
  │
  │        用户微信扫码 ──► 小程序 pages/index（scene=ticket）
  │                              │ ③ wx.cloud.callFunction('wxlogin')
  │                              │    云函数拿到 OPENID（无需 AppSecret）
  │                              ▼
  │                        POST /api/wxlogin?action=confirm
  │                        （HMAC 签名：ticket.openid.时间戳）
  │                              │ ④ 找到/创建 Supabase 用户
  │                              │    签发 magiclink 的 hashed_token
  │                              ▼
  └──── ⑤ poll 拿到 token_hash → supabase.auth.verifyOtp() → 登录完成
```

关键点：
- **不碰 AppSecret 到客户端**，也不用 `code2session` —— 云函数里 `cloud.getWXContext()` 直接给 OPENID，微信已经验过身份。
- **不走邮件**：用 Supabase 管理端 `generate_link` 拿 `hashed_token`，前端 `verifyOtp` 直接换会话。
- **不需要把站点域名配进小程序白名单**（那要求 ICP 备案）：小程序只调云函数，云函数是服务端出口。

## 一、微信侧要做的（你来做，约 30–60 分钟）

1. **注册小程序**：<https://mp.weixin.qq.com> → 立即注册 → 小程序 → 邮箱激活 → 主体选**个人**（身份证 + 人脸核验）。
2. 记下 **AppID**：后台「开发管理 → 开发设置」。同一页点「生成」拿 **AppSecret**（只显示一次，存好）。
3. **不要开启「IP 白名单」**。Cloudflare 出口 IP 不固定，开了会报 `40164`。
4. **开通云开发**：微信开发者工具左上角「云开发」→ 新建环境（有免费额度，够用）。
5. 用 [微信开发者工具](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html) 导入本仓库的 `miniprogram/` 目录，`project.config.json` 里把 `appid` 换成你的。
6. 右键 `cloudfunctions/wxlogin` → **上传并部署（云端安装依赖）**；然后在云开发控制台把该函数**超时时间改成 20 秒**（默认 3 秒会不够）。
7. **提交审核并发布**。建议类目：`工具 > 信息查询`。⚠️ 小程序没发布，普通用户扫不开码，`getwxacodeunlimit` 也会报错。

> 云函数里的 `WX_BRIDGE_SECRET` 默认是占位符 `CHANGE_ME_bridge_secret`，要和下一步 Cloudflare 的完全一致。最省事的做法：云开发控制台给函数加环境变量 `WX_BRIDGE_SECRET=你生成的密钥`。

## 二、Cloudflare 侧要做的（我来配，或你自己跑）

在 `.env.cf` 追加三行，然后 `node scripts/deploy-cf.mjs --pages-only`：

```ini
WX_APPID=wx1234567890abcdef
WX_SECRET=小程序后台的AppSecret
WX_BRIDGE_SECRET=用 node -e "console.log(require('crypto').randomBytes(32).toString('hex'))" 生成
```

缺任意一个，`/api/wxlogin?action=status` 返回 `{"enabled":false}`，前端**自动不显示微信入口**，邮箱登录完全不受影响 —— 所以这套代码可以先上线、后配置。

## 三、数据库

已执行 `supabase/migrate_20261102_wxlogin.sql`，建了 `wx_login_tickets` 表：

- 开 RLS 但**不建任何 policy** → 只有 `service_role` 能读写，前端拿 anon key 读不到别人的 `token_hash`。
- `ticket` 一次性：`poll` 取到即写 `consumed_at`，并发兑换只有一个能成功。
- 过期票据在每次 `create` 时顺手删掉，不需要定时任务。

## 四、自测

```bash
# 1. 是否已启用（未配置时 enabled=false 是正常的）
curl -s "https://sanxiaxiang-team.pages.dev/api/wxlogin?action=status"

# 2. 生成二维码（浏览器里点「微信扫码登录」等价于这一步）
curl -s -X POST "https://sanxiaxiang-team.pages.dev/api/wxlogin?action=create" | head -c 200

# 3. 用微信扫弹出的码，点确认；网页应在 2 秒内进入登录态
```

## 五、常见错误码

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `41030 invalid page` | 小程序未发布 / 页面路径不对 | 先发布；确认页面是 `pages/index/index` |
| `40164 invalid ip` | 小程序开了 IP 白名单 | 关掉白名单 |
| `40001 / 42001` | access_token 失效 | 等一会儿重试（已缓存 7000 秒） |
| `45009` | 接口日调用超限 | 次日恢复；正式量大时申请提额 |
| 扫码后小程序白屏 | 云开发环境没选对 | 开发者工具里重新选环境、重新部署函数 |

## 六、费用与限制

- 小程序注册、认证：**0 元**（个人主体不认证也能发版，只是不能被搜索到）。
- 云开发：免费额度（每月一定调用量与 CDN 流量），做登录跳板绰绰有余。
- Cloudflare Pages Functions：免费额度内。
- Supabase：现有免费额度。
- 限制：个人主体小程序**不能被搜索、不能被分享到聊天**，用户只能扫码进入 —— 而我们本来就只需要扫码，正好不受影响。也因此它不能替代正式的微信登录品牌背书，页面上不要写成「微信官方登录」。

## 七、将来要升级成「真微信登录」怎么办

拿到学校/公司主体后：开放平台网站应用（300 元一次性）+ 一个已备案域名，把 `/login` 的微信入口从「小程序码」换成官方 OAuth 跳转即可。后端的 `wx_login_tickets`、Supabase 用户绑定逻辑都能复用，只需要换掉「谁来证明这个人是某个微信用户」这一段。
