# 学校邮箱验证 · 开通说明

> 代码已经全部就位（数据库、后端函数、前端页面）。
> 现在缺的只有一样东西：**一个能发信的通道**。
> 没配置时页面不会报错，而是明确写「这条通道还没开通，先用学生证认证」，
> 人工通道照常可用。

## 一、先回答那个担心：「随便编一个邮箱是不是就能用了」

不能。原因是验证的不是「格式像不像」，而是「**你能不能收到这封信**」。

| 做法 | 能挡住编造吗 | 说明 |
|---|---|---|
| 前端校验 `@xx.edu.cn` | ❌ 挡不住 | `whatever@nwafu.edu.cn` 格式永远合法 |
| 校验域名存在（DNS） | ❌ 挡不住 | `nwafu.edu.cn` 真实存在，但人不一定是这学校的 |
| **发一封带 6 位码的信，收到才算** | ✅ 挡得住 | 邮件服务器的密码在对方手里，与你的代码无关 |

补充两条硬事实：

1. `edu.cn` 是中国教育网的专属域名，二级域**只有具备办学资质的单位才能注册**，
   社会人员拿不到。所以「能收到 `@某校.edu.cn` 的信」≈「与该校有真实关系」。
2. 一个邮箱在库里是**唯一索引**，一个邮箱只能绑一个账号，换绑要 30 天冷却。
   这堵住了「一个学长邮箱注册十个号」。

## 二、为什么现在还用不了

发信需要一个**能发出去的信箱**。有两种拿到它的方式，成本差很多：

| 方式 | 需要域名吗 | 代价 | 送达率 |
|---|---|---|---|
| Resend + 自有域名 | 要（几十块/年） | 配 2 条 DNS 记录 | 高，发件人显示成 `no-reply@你的域名` |
| **SendGrid 单发件人验证** | **不要** | 只验证一个已有邮箱（QQ 邮箱也行） | 一般，发件人显示成个人邮箱，更容易进垃圾箱 |

所以「没有域名」不是死路：**先走 SendGrid 也能开**，等以后买了域名再换成 Resend。

> 顺带一提：绑上自有域名还能解决另一件事——国内访问不会再卡在
> `sanxiaxiang-team.pages.dev` 上（实测首字节 2.8s–29s）。

## 三、开通步骤（约 10 分钟）

### 方案 A：SendGrid（不需要域名，最快能开）

1. 注册 <https://sendgrid.com>（免费 100 封/天）
2. Settings → Sender Authentication → **Single Sender Verification**，
   填一个你常用的邮箱（QQ / 163 都行），收信点确认
3. 创建 API Key（`SG.` 开头，权限选 Mail Send 就够）
4. 在仓库根目录 `.env.cf` 追加两行：

```ini
FUNC_SENDGRID_API_KEY=SG.你的key
FUNC_MAIL_FROM=你刚验证的那个邮箱
```

### 方案 B：Resend（有域名时用这个，送达率更好）

1. 注册 <https://resend.com>，添加你的域名，按提示在 DNS 加两条记录（SPF / DKIM）
2. 创建一个 API Key（`re_` 开头）
3. `.env.cf` 追加：

```ini
FUNC_RESEND_API_KEY=re_你的key
FUNC_MAIL_FROM=no-reply@你的域名
```

### 方案 C：自建中转

如果你已经有一台能发 SMTP 的机器（或用了别的邮件 API），把它包成一个 HTTP 接口：

- 请求：`POST`，JSON `{ to, subject, text, html }`
- 成功返回 2xx 即可

```ini
FUNC_MAIL_WEBHOOK_URL=https://你的中转地址/send
FUNC_MAIL_WEBHOOK_TOKEN=可选的口令
```

### 最后一步（三个方案都一样）

```bash
node scripts/deploy-cf.mjs --pages-only
```

脚本第 7 步会把 `FUNC_XXX` 自动写成线上环境变量 `XXX`（既有机制，不用手工配）。

## 四、开通后怎么确认

```bash
curl -s https://sanxiaxiang-team.pages.dev/api/school-email
# 未开通： {"ok":true,"configured":false}
# 已开通： {"ok":true,"configured":true}
```

`configured: true` 之后，认证页（`/verify`）的「用学校邮箱认证」卡片
会自动从灰条变成可用的输入框，不需要再改代码。

## 五、防刷参数（已内置，可按需调）

| 限制 | 值 | 位置 |
|---|---|---|
| 码有效期 | 15 分钟 | `functions/api/school-email.js` `CODE_TTL_MIN` |
| 同一用户发送间隔 | 10 分钟 | `create_school_email_code` |
| 同一用户/邮箱 24h 上限 | 5 次 | 同上 |
| 单码尝试次数 | 5 次 | `confirm_school_email_code` |
| 同一 IP 每小时请求 | 20 次 | `functions/api/school-email.js` |

## 六、验证链路自检

```bash
node scripts/test-school-email.mjs
```

会用一个测试账号把「生成码 → 错码被拒 → 正确码通过 → profiles 置为 verified →
写权限放开 → 码不可重用」完整跑一遍，结束时自动恢复账号状态。19 项断言。

## 七、拿 Brevo API key 时的三个坑（都是实际踩过的）

### 1. 登录页报「我们目前无法处理您的请求」≠ 官网故障

症状：`login.brevo.com` 一直提示这句话，而 [status.brevo.com](https://status.brevo.com) 全绿，
换浏览器、换网络、挂代理、换机器都一样。

真正原因：登录页依赖 Google reCAPTCHA（`https://www.google.com/recaptcha/api.js`）。
国内这条请求加载不到，前端拿不到 token，Brevo 就用这句通用文案兜底。
所以它看起来像风控或宕机，实际是静默失败。

解法：把 recaptcha 的域名重写到 Google 给受限地区准备的官方镜像 `www.recaptcha.net`
（可直连）。浏览器装一个 URL 重写扩展，或用 Playwright 拦截：

```js
await context.route('**/*', route => {
  const u = new URL(route.request().url())
  if (/(^|\.)google\.com$|(^|\.)gstatic\.com$/.test(u.hostname) && /recaptcha/i.test(u.pathname)) {
    u.hostname = 'www.recaptcha.net'
    return route.continue({ url: u.toString() })
  }
  return route.continue()
})
```

重写之后，接口会返回真实业务错误（例如 `login.exception.bad_credentials`），
才谈得上排查。注意 `accounts.google.com` 在国内是超时的，所以「使用 Google 登录」这条路走不通。

### 2. 新 key 建好后仍然 401：账号开了 IP 白名单

报错长这样：

```
{"message":"We have detected you are using an unrecognised IP address x.x.x.x ... "}
```

位置：`Settings → Security → Authorized IPs → Blocking unauthorized IP addresses`。
这里的 **API keys 开关**必须关掉——Cloudflare Pages Functions 的出口 IP 不固定，
不可能逐个加白名单。SMTP keys 那个开关与此无关，可以保持原状。

### 3. 环境变量改了要重新部署才生效

`deploy-cf.mjs` 的顺序是「先发布 Pages（第 5 步）→ 再合并 env_vars（第 7 步）」，
而 Pages 的变量在部署时定格。所以第一次接通道时表现为：
明明变量已经写进去了，接口还是 `mail-not-configured`。**再跑一遍 `deploy-cf.mjs --pages-only`** 即可。

### 附：新建 key 的正确配置

`Settings → SMTP & API → API keys & MCP → Generate API key`

- 名称随意，例如 `sanxiaxiang-mail`
- Access 选 **Restricted**（Full access 没必要）
- Permissions 只给 **Transactional email → All**，其余全部 None
  （只给 `Read` 是发不了信的）
- key 只显示一次，页面关掉就再也看不到

另外：登录新设备要邮箱 6 位验证码，**创建 key 时还会再要一次**（弹窗「Verify it's you」），
两次都是发到账号邮箱。key 有「90 天不活动自动失效」的规则。
