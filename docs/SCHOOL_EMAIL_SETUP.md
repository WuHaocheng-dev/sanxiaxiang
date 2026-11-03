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

发信必须有发件人域名。`pages.dev` 不是我们的域名，不能拿来发信。
Resend / 腾讯企业邮 / 阿里云邮件推送 / SendGrid **都要求验证一个你能改 DNS 的域名**。

所以开通这件事有两个前置条件：

- [ ] 一个域名（几十块/年，`.com` / `.cn` 都行）
- [ ] 一个发信服务账号（Resend 免费 100 封/天，够用很久）

> 顺带解决另一件事：绑上自有域名后，国内访问也不会再卡在
> `sanxiaxiang-team.pages.dev` 上（实测首字节 2.8s–29s）。

## 三、开通步骤（约 10 分钟）

### 方案 A：Resend（推荐，最省事）

1. 注册 <https://resend.com>，添加你的域名，按提示在 DNS 加两条记录（SPF / DKIM）
2. 创建一个 API Key（`re_` 开头）
3. 在仓库根目录 `.env.cf` 追加两行：

```ini
FUNC_RESEND_API_KEY=re_你的key
FUNC_MAIL_FROM=no-reply@你的域名
```

4. 重新部署一次：

```bash
node scripts/deploy-cf.mjs --pages-only
```

脚本第 7 步会把 `FUNC_XXX` 自动写成线上环境变量 `XXX`（这是既有机制，不用手工配）。

### 方案 B：自建中转

如果你已经有一台能发 SMTP 的机器（或用了别的邮件 API），把它包成一个 HTTP 接口：

- 请求：`POST`，JSON `{ to, subject, text, html }`
- 成功返回 2xx 即可

然后配置：

```ini
FUNC_MAIL_WEBHOOK_URL=https://你的中转地址/send
FUNC_MAIL_WEBHOOK_TOKEN=可选的口令
```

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
