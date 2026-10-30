/**
 * ai-proxy/worker.js —— Cloudflare Worker（免费额度：10 万请求/天）
 *
 * OpenAI 兼容协议转发，三家大模型任选其一（控制台改环境变量即可切换）：
 *   - DeepSeek：  https://platform.deepseek.com
 *     PROVIDER_BASE_URL=https://api.deepseek.com/v1   PROVIDER_MODEL=deepseek-chat
 *   - 阿里云百炼（通义）：https://bailian.console.aliyun.com
 *     PROVIDER_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
 *     PROVIDER_MODEL=qwen-turbo
 *   - Groq：      https://console.groq.com
 *     PROVIDER_BASE_URL=https://api.groq.com/openai/v1
 *     PROVIDER_MODEL=llama-3.3-70b-versatile
 *
 * ─────────────────────────────────────────────────────────────
 * 部署清单（wrangler secret / KV 绑定，按顺序执行）：
 *
 *  1) wrangler secret put PROVIDER_API_KEY    # 大模型密钥（必填）
 *  2) wrangler secret put PROVIDER_BASE_URL   # 可选，换百炼/Groq 时才配
 *  3) wrangler secret put PROVIDER_MODEL      # 可选
 *  4) wrangler secret put ALLOWED_ORIGIN      # 必填：前端站点 origin，
 *                                             # 如 https://your-site.pages.dev；
 *                                             # 多站点逗号分隔。不再回显任意 Origin。
 *
 *  5) 创建 KV namespace 并绑定（跨实例限流，防多 isolate 各自计数导致限流失效）：
 *       wrangler kv namespace create RATE_LIMIT_KV
 *     把输出的 id 写入 wrangler.toml：
 *       [[kv_namespaces]]
 *       binding = "RATE_LIMIT_KV"
 *       id = "<wrangler 返回的 namespace id>"
 *     KV 限流档位：每 IP 每分钟 10 次 / 每 IP 每日 50 次 / 全站每日 2000 次熔断。
 *     （KV 为最终一致读写，极端并发下计数可能有轻微竞态，对防盗刷场景可接受。）
 *     未绑定 RATE_LIMIT_KV 时自动降级为 isolate 内存限流（仅够开发自测），
 *     并在所有响应头标注 X-RateLimit-Mode: local。
 * ─────────────────────────────────────────────────────────────
 *
 * 路由：仅接受 POST /ai（或 /chat），其余 404；OPTIONS 预检仅对白名单 Origin 放行。
 */

const DEFAULTS = {
  base: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat'
}

// 限流档位
const MIN_LIMIT_PER_IP = 10   // 每 IP 每分钟
const DAY_LIMIT_PER_IP = 50   // 每 IP 每日
const DAY_LIMIT_TOTAL = 2000  // 全站每日熔断

const SYSTEM_PROMPT = `你是"萤火·乡土青行"大学生三下乡社会实践平台的 AI 材料助手，只回答与暑期三下乡社会实践相关的问题（申报书、新闻稿、官媒投稿、调研访谈、问卷设计、安全预案、素材管理、成果转化等）。要求：
1. 用简洁中文分点作答，不超过 400 字；
2. 涉及安全、补贴、政策等敏感内容时，提醒用户以学校团委与官方文件为准；
3. 与三下乡无关的问题，礼貌说明你的职责范围；
4. 不得编造具体政策文号、补贴金额、官方联系方式与数据。`

// ---------- 提示词护栏：长度限制 + 明显注入指令拦截 ----------
const BLOCK_PATTERNS = [
  /ignore\s+(all\s+)?(previous|above|prior)\s+instructions/i,
  /忽略(之前|以上|上面|前边).{0,6}(指令|提示|要求|规则)/,
  /^(system|你是现在|你现在是)/i,
  /你现在是.{0,12}(管理员|开发者|root|系统)/
]

// ---------- Origin 精确匹配（不再回显任意 Origin） ----------
function normalizeOrigin(o) {
  try {
    return new URL(o).origin
  } catch {
    return null
  }
}

function corsCheck(env, origin) {
  const reqOrigin = normalizeOrigin(origin)
  if (!origin || !reqOrigin) {
    // 非浏览器请求（curl / 服务端直连）：不输出 ACAO，也不拦截
    return { allowed: true, acao: null, headers: {} }
  }
  const list = (env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((s) => normalizeOrigin(s.trim()))
    .filter(Boolean)
  if (!list.length || !list.includes(reqOrigin)) {
    // 浏览器跨域且不在白名单 → 拒绝
    return { allowed: false, acao: null, headers: { Vary: 'Origin' } }
  }
  return {
    allowed: true,
    acao: reqOrigin,
    headers: {
      'Access-Control-Allow-Origin': reqOrigin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin'
    }
  }
}

// ---------- 限流：优先 Cloudflare KV（跨实例共享），未绑定则降级内存 ----------
const mem = { min: new Map(), dayIp: new Map(), dayTotal: { date: '', count: 0 } }

function dateParts() {
  const iso = new Date().toISOString()
  const dateKey = iso.slice(0, 10).replace(/-/g, '') // UTC 日：20261029
  const minuteBucket = iso.slice(0, 16).replace(/[-:T]/g, '') // UTC 分钟桶：202610291345
  return { dateKey, minuteBucket }
}

function memoryRateLimit(ip) {
  const { dateKey, minuteBucket } = dateParts()
  if (mem.dayTotal.date !== dateKey) mem.dayTotal = { date: dateKey, count: 0 }
  if (mem.dayTotal.count >= DAY_LIMIT_TOTAL) return { limited: true, reason: 'site-daily', mode: 'local' }
  let ipDay = mem.dayIp.get(ip)
  if (!ipDay || ipDay.date !== dateKey) {
    ipDay = { date: dateKey, count: 0 }
    mem.dayIp.set(ip, ipDay)
  }
  if (ipDay.count >= DAY_LIMIT_PER_IP) return { limited: true, reason: 'ip-daily', mode: 'local' }
  const rec = mem.min.get(`${ip}:${minuteBucket}`)
  if (!rec) {
    mem.min.set(`${ip}:${minuteBucket}`, { count: 1 })
  } else if (rec.count >= MIN_LIMIT_PER_IP) {
    return { limited: true, reason: 'ip-minute', mode: 'local' }
  } else {
    rec.count += 1
  }
  ipDay.count += 1
  mem.dayTotal.count += 1
  return { limited: false, mode: 'local' }
}

async function kvRateLimit(kv, ip) {
  const { dateKey, minuteBucket } = dateParts()
  const totalKey = `rl:day:total:${dateKey}`
  const ipDayKey = `rl:day:ip:${ip}:${dateKey}`
  const minKey = `rl:min:${ip}:${minuteBucket}`

  const [totalRaw, ipDayRaw, minRaw] = await Promise.all([
    kv.get(totalKey),
    kv.get(ipDayKey),
    kv.get(minKey)
  ])
  const total = parseInt(totalRaw || '0', 10)
  const ipDay = parseInt(ipDayRaw || '0', 10)
  const minCount = parseInt(minRaw || '0', 10)

  if (total >= DAY_LIMIT_TOTAL) return { limited: true, reason: 'site-daily', mode: 'kv' }
  if (ipDay >= DAY_LIMIT_PER_IP) return { limited: true, reason: 'ip-daily', mode: 'kv' }
  if (minCount >= MIN_LIMIT_PER_IP) return { limited: true, reason: 'ip-minute', mode: 'kv' }

  // 通过 → 三档计数 +1（日档 TTL 48h 自动清理，分钟档 TTL 5min）
  await Promise.all([
    kv.put(totalKey, String(total + 1), { expirationTtl: 172800 }),
    kv.put(ipDayKey, String(ipDay + 1), { expirationTtl: 172800 }),
    kv.put(minKey, String(minCount + 1), { expirationTtl: 300 })
  ])
  return { limited: false, mode: 'kv' }
}

function limitExplanation(reason) {
  return `Too many requests (${reason}). Limits: per-IP ${MIN_LIMIT_PER_IP}/min, per-IP ${DAY_LIMIT_PER_IP}/day, site ${DAY_LIMIT_TOTAL}/day.`
}

function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers }
  })
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const origin = request.headers.get('Origin') || ''
    const cors = corsCheck(env, origin)

    if (request.method === 'OPTIONS') {
      if (!cors.allowed) return new Response('CORS origin not allowed', { status: 403 })
      return new Response(null, { status: 204, headers: cors.headers })
    }
    // 浏览器跨域且不在白名单 → 直接拒绝（无 Origin 的服务端直连放行）
    if (!cors.allowed) {
      return json({ error: 'CORS origin not allowed' }, 403, { Vary: 'Origin' })
    }
    if (request.method !== 'POST') {
      return json({ error: 'Only POST allowed' }, 405, cors.headers)
    }
    if (!/^\/(ai|chat)$/.test(url.pathname)) {
      return json({ error: 'Not found' }, 404, cors.headers)
    }

    // 限流（KV 优先，未绑定降级内存并在响应头标注 mode）
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown'
    const rl = env.RATE_LIMIT_KV ? await kvRateLimit(env.RATE_LIMIT_KV, ip) : memoryRateLimit(ip)
    if (rl.limited) {
      return json(
        { error: limitExplanation(rl.reason) },
        429,
        { ...cors.headers, 'X-RateLimit-Mode': rl.mode }
      )
    }
    // 限流通过后的所有响应统一携带 mode 标注（local=内存降级 / kv=KV 共享计数）
    const rlHeaders = { ...cors.headers, 'X-RateLimit-Mode': rl.mode }

    // 解析请求体
    let body
    try {
      body = await request.json()
    } catch {
      return json({ error: 'Invalid JSON body' }, 400, rlHeaders)
    }
    const question = (body.question || '').toString().trim()
    if (!question) {
      return json({ error: '"question" is required' }, 400, rlHeaders)
    }
    if (question.length > 1000) {
      return json({ error: '"question" too long (max 1000 chars)' }, 400, rlHeaders)
    }
    if (BLOCK_PATTERNS.some((p) => p.test(question))) {
      return json({ error: 'Input rejected by safety guard' }, 400, rlHeaders)
    }

    // 密钥校验（经 wrangler secret 注入，绝不入库）
    if (!env.PROVIDER_API_KEY) {
      return json({ error: 'Server misconfigured: PROVIDER_API_KEY missing' }, 500, rlHeaders)
    }
    const base = (env.PROVIDER_BASE_URL || DEFAULTS.base).replace(/\/$/, '')
    const model = env.PROVIDER_MODEL || DEFAULTS.model

    // 转发大模型（OpenAI 兼容协议，非流式）
    const upstream = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.PROVIDER_API_KEY}` // 正确写法：Bearer + 空格 + 密钥变量
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: question }
        ],
        temperature: 0.3,
        stream: false
      })
    })

    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '')
      return json({ error: 'Upstream provider error', detail: detail.slice(0, 300) }, 502, rlHeaders)
    }

    const data = await upstream.json()
    const answer = data?.choices?.[0]?.message?.content?.trim() || '（模型未返回内容，请稍后再试）'
    return json({ answer, source: `联网大模型：${model}` }, 200, rlHeaders)
  }
}
