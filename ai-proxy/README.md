# ai-proxy —— 三下乡平台 AI 材料助手代理（免费部署）

前端 `/ai` 页面在配置 `VITE_AI_PROXY_URL` 后会 POST `{question, context}` 到这里，
本代理转发到 OpenAI 兼容协议的大模型平台（DeepSeek / 阿里云百炼通义 / Groq 任选）。
**前端绝不持有 API Key**，密钥只存在于代理侧的环境变量里。

两份等价实现，二选一部署：

| 文件 | 平台 | 免费额度（以官网实时公示为准） |
|---|---|---|
| `worker.js` | Cloudflare Workers | 免费版 10 万请求/天，https://developers.cloudflare.com/workers/pricing/ |
| `vercel/api/ai.js` | Vercel Functions | Hobby 个人版免费额度，https://vercel.com/pricing |

---

## 一、选一家拿大模型 Key（三选一，均有免费/极低价额度）

| 平台 | 官网 | 申请路径 | 本代理对应环境变量 |
|---|---|---|---|
| DeepSeek | https://platform.deepseek.com | 注册 → API Keys → 创建 → 充值（新用户常有赠送额度，以官网为准） | `PROVIDER_BASE_URL=https://api.deepseek.com/v1`、`PROVIDER_MODEL=deepseek-chat` |
| 阿里云百炼（通义千问） | https://bailian.console.aliyun.com | 开通服务 → API-KEY 管理 → 创建（新用户常有百万 token 体验额度，以官网为准） | `PROVIDER_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1`、`PROVIDER_MODEL=qwen-turbo` |
| Groq | https://console.groq.com | 注册 → API Keys → Create（免费层有速率限制，以官网为准） | `PROVIDER_BASE_URL=https://api.groq.com/openai/v1`、`PROVIDER_MODEL=llama-3.3-70b-versatile` |

> 不填 `PROVIDER_BASE_URL` / `PROVIDER_MODEL` 时默认 DeepSeek，只需配 `PROVIDER_API_KEY`。

---

## 二、Cloudflare Worker 部署步骤

1. 注册 Cloudflare 账号，安装 Wrangler：`npm i -g wrangler`，执行 `wrangler login` 完成授权。
2. 在本目录执行（把 worker.js 发布为 Worker）：
   ```powershell
   npx wrangler deploy worker.js --name sanxiaxiang-ai
   ```
3. 注入密钥（**必须用 secret，不要写进代码**）：
   ```powershell
   wrangler secret put PROVIDER_API_KEY        # 粘贴第一步拿到的 key
   wrangler secret put PROVIDER_BASE_URL       # 可选，换百炼/Groq 时才配
   wrangler secret put PROVIDER_MODEL          # 可选
   wrangler secret put ALLOWED_ORIGIN         # 必填，填前端站点 origin，如 https://your-site.pages.dev
   ```
4. 创建限流 KV namespace（跨实例共享计数，防多 isolate 各自计数导致限流失效）：
   ```powershell
   wrangler kv namespace create RATE_LIMIT_KV
   ```
   把输出的 `id` 写进 `wrangler.toml`：
   ```toml
   [[kv_namespaces]]
   binding = "RATE_LIMIT_KV"
   id = "<wrangler 返回的 namespace id>"
   ```
   不绑也能跑（自动降级 isolate 内存限流，响应头 `X-RateLimit-Mode: local`），但**生产必须绑**。
5. 部署完成后拿到地址，形如 `https://sanxiaxiang-ai.<你的子域>.workers.dev`。
   前端请求的就是根路径 POST `/ai`，直接把整个域名填进 `VITE_AI_PROXY_URL` 即可
   （代码只接受 POST `/ai` 或 `/chat`，其余 404）。

## 三、Vercel 部署步骤

1. 把本目录提交到 Git 仓库（或直接把 `vercel/` 目录结构放进已有仓库：`api/ai.js`）。
2. Vercel 导入项目，会自动识别 `api/ai.js` 为 Serverless Function，
   路由即 `https://<项目>.vercel.app/api/ai`。
3. 在项目 Settings → Environment Variables 里配置
   `PROVIDER_API_KEY`（必填）、`ALLOWED_ORIGIN`（必填，前端站点 origin）、`PROVIDER_BASE_URL` / `PROVIDER_MODEL`（可选）。
4. 重新 Deploy 一次让环境变量生效。
5. 前端 `VITE_AI_PROXY_URL=https://<项目>.vercel.app/api/ai`。

---

## 四、内置安全与限流

- **仅 POST** `/ai`（或 `/chat`），GET/OPTIONS 之外一律 405/404；
- **CORS**：`ALLOWED_ORIGIN` 写死前端域名（多个逗号分隔），浏览器跨域精确比对 Origin（Vercel 比对 host），不在白名单一律 403；无 Origin 的 curl/服务端直连放行；
- **三级限流**：每 IP 每分钟 10 次 / 每 IP 每日 50 次 / 全站每日 2000 次熔断（超限返回 429 并说明档位）；Worker 用 Cloudflare KV 跨实例共享计数（KV 最终一致，轻微竞态可接受），未绑 KV 时降级内存并在响应头标注 `X-RateLimit-Mode: local`；Vercel 版为内存实现（冷启动重置），生产可换 Vercel KV；
- **提示词护栏**：问题长度 ≤1000 字，拦截明显的"忽略之前指令"类注入模式；
- **System 人设**：限定只回答三下乡相关问题，敏感内容提示以学校团委/官方文件为准，禁止编造文号、金额、联系方式；
- **密钥**：经 wrangler secret / Vercel 环境变量注入，代码里零硬编码，仓库不入库。

## 五、与旧 `qianwen_proxy/proxy.js` 的差异（旧代码的 bug 与正确写法）

旧项目 `E:\Projects\02-Web开发\qianwen_proxy\proxy.js` 有三处关键缺陷，本次未改动旧项目文件，
在此列出供你自行修复：

1. **API Key 是占位符，从未填真**：
   旧代码 `const apiKey = "【删掉这里括号，粘贴你网页复制出来的sk-ws密钥】";`
   后续根本没有用这个变量，等于一直没接 key。
2. **Authorization 头拼错（致命）**：
   旧代码 `proxyReq.setHeader("Authorization", Bearer );`
   —— `Bearer` 是裸标识符，既不是字符串也不是 key 变量，运行时直接 `ReferenceError`；
   即使不报错，也完全没有带上 key。
   **正确写法**：`proxyReq.setHeader("Authorization", "Bearer " + apiKey)`
   （本代理两处实现均为模板串 `` `Bearer ${env.PROVIDER_API_KEY}` ``）。
3. **缺生产必需项**：旧代码只监听 `127.0.0.1:11435`，无 CORS、无限流、无输入校验、无路径限制。
   本代理补齐了 CORS、限流、护栏、POST-only、密钥注入。

> 建议：旧本地代理仅适合调试；上线直接用本目录的 Worker / Vercel 版本。
