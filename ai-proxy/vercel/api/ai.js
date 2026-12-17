/**
 * ai-proxy/vercel/api/ai.js —— Vercel Serverless Functions（Node 18+ 运行时，个人版免费额度）
 *
 * 与 Cloudflare Worker（../worker.js）逻辑等价，供不用 Cloudflare 的用户选择。
 * 部署后路由为：https://<你的项目>.vercel.app/api/ai
 *
 * 环境变量（Vercel 项目 Settings → Environment Variables 配置）：
 *   PROVIDER_API_KEY   必填，平台密钥（同 Worker）
 *   PROVIDER_BASE_URL  可选，默认 DeepSeek（OpenAI 兼容协议，三家任选）
 *   PROVIDER_MODEL     可选，默认 deepseek-chat
 *   ALLOWED_ORIGIN     必填：前端站点 origin，如 https://your-site.pages.dev（多站点逗号分隔）；
 *                       做 host 精确比对，不再回显任意 Origin。
 *
 * 限流说明：Vercel serverless 实例冷启动后内存计数会重置，本文件默认用内存实现三档限流
 *   （每 IP 每分钟 10 次 / 每 IP 每日 50 次 / 全站每日 2000 次熔断），够个人公益项目自用。
 *   生产流量大时建议接入 Vercel KV（Upstash Redis），把 memoryRateLimit() 内部读写换成
 *   KV 命令即可，键设计与档位保持与 ../worker.js 一致（rl:min:<ip>:<分钟桶> 等）。
 */

const DEFAULTS = {
  base: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat'
}

// 限流档位（与 Worker 一致）
const MIN_LIMIT_PER_IP = 10
const DAY_LIMIT_PER_IP = 50
const DAY_LIMIT_TOTAL = 2000

const SYSTEM_PROMPT = `你是"萤火·乡土青行"大学生三下乡社会实践平台的 AI 材料助手，只回答与暑期三下乡社会实践相关的问题（申报书、新闻稿、官媒投稿、调研访谈、问卷设计、安全预案、素材管理、成果转化等）。要求：
1. 用简洁中文分点作答，不超过 400 字；
2. 涉及安全、补贴、政策等敏感内容时，提醒用户以学校团委与官方文件为准；
3. 与三下乡无关的问题，礼貌说明你的职责范围；
4. 不得编造具体政策文号、补贴金额、官方联系方式与数据。`

// ---------- 提示词护栏 ----------
const BLOCK_PATTERNS = [
  /ignore\s+(all\s+)?(previous|above|prior)\s+instructions/i,
  /忽略(之前|以上|上面|前边).{0,6}(指令|提示|要求|规则)/,
  /^(system|你是现在|你现在是)/i,
  /你现在是.{0,12}(管理员|开发者|root|系统)/
]

// ---------- Origin 精确匹配（host 比对，不回显任意 Origin） ----------
function corsCheck(req) {
  const origin = req.headers.origin || ''
  if (!origin) {
    // 非浏览器请求（curl / 服务端直连）：不输出 ACAO，也不拦截
    return { allowed: true, headers: {} }
  }
  let reqHost = null
  try {
    reqHost = new URL(origin).host
  } catch {
    return { allowed: false, headers: { Vary: 'Origin' } }
  }
  const list = (process.env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  for (const item of list) {
    try {
      if (new URL(item).host === reqHost) {
        return {
          allowed: true,
          headers: {
            'Access-Control-Allow-Origin': origin,
            'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
            'Access-Control-Max-Age': '86400',
            Vary: 'Origin'
          }
        }
      }
    } catch {
      /* 非法 origin 配置项跳过 */
    }
  }
  return { allowed: false, headers: { Vary: 'Origin' } }
}

// ---------- 内存三档限流（冷启动重置；生产可换 Vercel KV） ----------
const mem = { min: new Map(), dayIp: new Map(), dayTotal: { date: '', count: 0 } }

function dateParts() {
  const iso = new Date().toISOString()
  return {
    dateKey: iso.slice(0, 10).replace(/-/g, ''),
    minuteBucket: iso.slice(0, 16).replace(/[-:T]/g, '')
  }
}

function memoryRateLimit(ip) {
  const { dateKey, minuteBucket } = dateParts()
  if (mem.dayTotal.date !== dateKey) mem.dayTotal = { date: dateKey, count: 0 }
  if (mem.dayTotal.count >= DAY_LIMIT_TOTAL) return { limited: true, reason: 'site-daily' }
  let ipDay = mem.dayIp.get(ip)
  if (!ipDay || ipDay.date !== dateKey) {
    ipDay = { date: dateKey, count: 0 }
    mem.dayIp.set(ip, ipDay)
  }
  if (ipDay.count >= DAY_LIMIT_PER_IP) return { limited: true, reason: 'ip-daily' }
  const rec = mem.min.get(`${ip}:${minuteBucket}`)
  if (!rec) {
    mem.min.set(`${ip}:${minuteBucket}`, { count: 1 })
  } else if (rec.count >= MIN_LIMIT_PER_IP) {
    return { limited: true, reason: 'ip-minute' }
  } else {
    rec.count += 1
  }
  ipDay.count += 1
  mem.dayTotal.count += 1
  return { limited: false }
}

module.exports = async function handler(req, res) {
  const cors = corsCheck(req)

  if (req.method === 'OPTIONS') {
    if (!cors.allowed) return res.status(403).send('CORS origin not allowed')
    res.setHeader('Vary', 'Origin')
    return res.status(204).end()
  }
  if (!cors.allowed) {
    return res.status(403).json({ error: 'CORS origin not allowed' })
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Only POST allowed' })
  }
  res.setHeader('X-RateLimit-Mode', 'memory')

  const ip = (req.headers['x-forwarded-for'] || 'unknown').split(',')[0].trim()
  const rl = memoryRateLimit(ip)
  if (rl.limited) {
    return res.status(429).json({
      error: `Too many requests (${rl.reason}). Limits: per-IP ${MIN_LIMIT_PER_IP}/min, per-IP ${DAY_LIMIT_PER_IP}/day, site ${DAY_LIMIT_TOTAL}/day.`
    })
  }

  const body = req.body || {}
  const question = (body.question || '').toString().trim()
  if (!question) {
    return res.status(400).json({ error: '"question" is required' })
  }
  if (question.length > 1000) {
    return res.status(400).json({ error: '"question" too long (max 1000 chars)' })
  }
  if (BLOCK_PATTERNS.some((p) => p.test(question))) {
    return res.status(400).json({ error: 'Input rejected by safety guard' })
  }

  const apiKey = process.env.PROVIDER_API_KEY
  if (!apiKey) {
    return res.status(500).json({ error: 'Server misconfigured: PROVIDER_API_KEY missing' })
  }
  const base = (process.env.PROVIDER_BASE_URL || DEFAULTS.base).replace(/\/$/, '')
  const model = process.env.PROVIDER_MODEL || DEFAULTS.model

  let upstream
  try {
    upstream = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}` // 正确写法：Bearer + 空格 + 密钥变量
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
  } catch (e) {
    return res.status(502).json({ error: 'Upstream provider unreachable', detail: String(e).slice(0, 300) })
  }

  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => '')
    return res.status(502).json({ error: 'Upstream provider error', detail: detail.slice(0, 300) })
  }

  const data = await upstream.json()
  const answer = data?.choices?.[0]?.message?.content?.trim() || '（模型未返回内容，请稍后再试）'
  return res.status(200).json({ answer, source: `联网大模型：${model}` })
}
