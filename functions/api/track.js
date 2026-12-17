// functions/api/track.js
// 匿名行为事件收口：前端只往这里发，不直接碰 Supabase。
//
// 契约（2026-12-11）：
//  - 仅 POST；Origin 必须与本站 host 一致（与 mentor-apply 同规则）。
//  - 每批最多 20 条；sid / 事件名 / 路径 / props 全部限长，props 只收白名单键。
//  - 每 IP 每天最多 200 条事件，超出静默丢弃（埋点不该给用户报错）。
//  - 无论成功失败都回 204：统计失败绝不能影响业务。
//  - 不记 IP、不记 query、不记正文；uid 暂不解析 JWT，保持 null。

const MAX_EVENTS = 20
const MAX_PER_DAY = 200
const PROP_KEYS = new Set(['id', 'type', 'teamId', 'demandId', 'topic', 'theme', 'from', 'role', 'share'])

function noContent() {
  return new Response(null, { status: 204 })
}

function cut(v, max) {
  const s = String(v ?? '').trim()
  return s.length > max ? s.slice(0, max) : s
}

function cleanProps(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {}
  const out = {}
  for (const [k, v] of Object.entries(input)) {
    if (!PROP_KEYS.has(k)) continue
    if (v == null) continue
    if (!['string', 'number', 'boolean'].includes(typeof v)) continue
    out[k] = cut(v, 120)
  }
  return out
}

export async function onRequest(context) {
  const { request, env } = context
  try {
    if (request.method !== 'POST') return noContent()

    const origin = request.headers.get('origin') || ''
    let originHost = ''
    try { originHost = new URL(origin).host } catch { /* 非法 origin */ }
    let siteHost = ''
    try { siteHost = new URL(env.SITE_URL).host } catch { /* 未配置 */ }
    if (!originHost || !siteHost || originHost !== siteHost) return noContent()
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return noContent()

    let body
    try { body = await request.json() } catch { return noContent() }

    const sid = cut(body?.sid, 40)
    if (!/^[A-Za-z0-9_-]{16,40}$/.test(sid)) return noContent()

    const incoming = Array.isArray(body?.events) ? body.events.slice(0, MAX_EVENTS) : []
    if (!incoming.length) return noContent()

    const rows = []
    for (const e of incoming) {
      const event = cut(e?.e, 40)
      if (!/^[a-z][a-z0-9_]{2,40}$/.test(event)) continue
      rows.push({
        sid,
        uid: null,
        event,
        path: cut(e?.p, 200) || null,
        ref: cut(e?.ref, 80) || null,
        props: cleanProps(e?.props)
      })
    }
    if (!rows.length) return noContent()

    // IP 日额度按“事件条数”计，不是请求数；埋点批量发送不应绕过限额
    const ip = request.headers.get('cf-connecting-ip') || 'unknown'
    const day = new Date().toISOString().slice(0, 10)
    const rlKey = `rl:track:${ip}:${day}`
    if (env.RL_KV) {
      const used = parseInt((await env.RL_KV.get(rlKey)) || '0', 10) || 0
      if (used + rows.length > MAX_PER_DAY) return noContent()
      try {
        await env.RL_KV.put(rlKey, String(used + rows.length), { expirationTtl: 86400 })
      } catch { /* KV 写失败不影响落库 */ }
    }

    await fetch(`${env.SUPABASE_URL}/rest/v1/app_events`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify(rows)
    })
  } catch {
    // 全部吞掉：埋点是旁路，不允许把异常抛给浏览器
  }
  return noContent()
}
