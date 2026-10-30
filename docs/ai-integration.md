# AI 材料助手 —— 集成与待用户操作清单

> 本模块（`/ai`）代码已全部交付并通过自检。**默认开箱即用「本地知识库模式」**：
> 不联网、不花钱，直接基于平台知识库（14 条问答 + 3 份实践档案经验）回答问题。
> 要升级为「联网大模型模式」，才需要按下面四步配置——**带 🔒 的步骤必须你本人操作**（涉及账号密钥）。

---

## 现状（无需任何配置，已可用）

- 路由 `/ai` 已注册，顶导航与移动底部「更多」抽屉自动出现「AI助手」入口；
- 页面默认显示绿色徽章「本地知识库模式」，并提示"联网大模型需配置代理，见部署文档"；
- 该模式下所有回答都来自 `src/data/kb.json` 与 `practices.json` 的关键词检索，
  答案下方标注"来自知识库：<条目>"，断网也能用。

---

## 待你操作清单（升级联网大模型模式）

### ① 🔒 申请一个大模型 API Key（三选一）

| 平台 | 官网 | 说明 |
|---|---|---|
| DeepSeek | https://platform.deepseek.com | 注册后在「API Keys」创建；充值/赠送额度以官网为准，价格极低 |
| 阿里云百炼 | https://bailian.console.aliyun.com | 开通后在「API-KEY 管理」创建；新用户常有百万 token 体验额度 |
| Groq | https://console.groq.com | 注册即得免费层（有速率限制），适合先跑通 |

> 这一步要你本人注册账号、实名/充值并创建密钥，我无法代办。

### ② 🔒 部署 AI 代理（二选一）

代理代码已写好，在 `ai-proxy/`，完整图文步骤见 `ai-proxy/README.md`。任选其一：

- **Cloudflare Worker（推荐，免费 10 万请求/天）**：装 `wrangler` → `wrangler login` →
  `npx wrangler deploy worker.js --name sanxiaxiang-ai` → `wrangler secret put PROVIDER_API_KEY` 粘贴 key。
- **Vercel Functions**：把 `ai-proxy/vercel/` 的 `api/ai.js` 放入仓库，Vercel 自动识别，
  在环境变量里填 `PROVIDER_API_KEY`。

> 密钥必须用 secret / 环境变量注入，**不要写进代码**。

### ③ 🔒 把代理地址填入前端环境变量并重新构建

编辑 `web/.env`（没有就复制 `.env.example` 新建），填入你的代理地址：

```ini
# web/.env
VITE_AI_PROXY_URL=https://sanxiaxiang-ai.你的子域.workers.dev
```

然后重新构建部署：

```powershell
cd web
npm run build
# 把 dist 部署到 Cloudflare Pages / 你的静态托管
```

重新部署后，`/ai` 页面徽章自动从「本地知识库模式」变为金色「联网模式」。
**未配置时前端不会发起任何外部 AI 请求。**

### ④ 验证方法

1. 打开 `/ai`，确认徽章显示「联网模式」；
2. 随便问一句"申报书怎么写"，应在几秒内返回大模型回答（来源标注"联网大模型：xxx"）；
3. 若代理挂了，前端会自动降级回本地知识库，并显示"联网 AI 暂不可用，已自动切换为本地知识库回答"——页面始终可用。

---

## `.env.example` 完整模板（web 目录）

```ini
# 复制本文件为 .env 后填入真实值。严禁将含真实密钥的 .env 提交仓库。
# 两个 Supabase 变量都存在时，api.js 自动切换为真实数据模式；否则回退本地内存数据源。
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=

# AI 代理（可选）：留空或保持 mock 即前端不发起任何外部 AI 请求
VITE_AI_PROXY_URL=
VITE_AI_PROVIDER=mock
```

---

## 安全与合规说明（已在代码内实现）

- 前端**零密钥**：API Key 只存在于代理环境变量；
- 代理侧已做：POST-only、按 IP 每分钟 10 次限流、问题长度 ≤1000 字、明显提示词注入拦截；
- System 人设限定只答三下乡问题，涉及安全/补贴/政策时提示以学校团委与官方文件为准；
- AI 气泡固定带"仅供参考"小字，页面底部有免责声明，不收集个人隐私。

## 交付物自检记录

- `npm run build` 通过；
- dev 端口 5180 实测 `/` 与 `/ai` 均 200；
- `node scripts/check-ai.mjs` 全 PASS（徽章 / 知识库命中 / chip / 免责声明）；
- 代理两份实现均 `node --check` 通过（Worker 以 .mjs 方式校验 ESM 语法）。
