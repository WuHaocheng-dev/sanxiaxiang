// functions/api/moderation.js
// 审核流水线 API（全量先审后发 · AI 预审 + 多管理员人工审核）
//
// 单个 POST 入口，按 body.action 分发：
//   queue    拉取待审队列（含联系方式，仅审核员可见）
//   claim    领取稿件（30 分钟软锁，防两名审核员撞车）
//   release  释放稿件
//   approve  放行 → status='published'（唯一放行通道）
//   reject   驳回（必须给 ≥5 字理由）
//   screen   AI 预审打分（只标记风险，**绝不改 status**）
//
// 鉴权模型（多管理员，非共享口令）：
//   优先：Authorization: Bearer <supabase access token> —— 每个审核员自己的账号，
//         放行时把该 token 转发给 PostgREST，RPC 里 auth.uid() 就是真实操作人，
//         审计日志落的是具体的人，不是"某个管理员"。
//   兜底：admin_session Cookie（历史共享口令通道）——**只允许读队列**，
//         写操作一律拒绝并提示"请用管理员账号登录"，避免共享口令下出现无法追责的操作。
//
// 环境变量：SITE_URL / SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY
//          / RL_KV / SENSITIVE_WORDS_KV / ADMIN_JWT_SECRET / AI_PROXY_URL / AI_PROXY_TOKEN / CRON_SECRET

const DEFAULT_BLOCK = ['赌博', '色情', '违禁药', '法轮功']

export async function onRequest(context) {
  const { request, env } = context

  // 1. Origin 精确 host 校验（防 *.pages.dev 子域绕过）
  const origin = request.headers.get('origin') || ''
  let originHost = ''
  try { originHost = new URL(origin).host } catch { /* 非法 origin */ }
  let siteHost = ''
  try { siteHost = new URL(env.SITE_URL).host } catch { /* 未配置 */ }
  // 定时触发场景（无 Origin）必须携带 CRON_SECRET
  const cronSecret = request.headers.get('x-cron-secret') || ''
  const isCron = Boolean(env.CRON_SECRET && cronSecret && cronSecret === env.CRON_SECRET)
  if (!isCron && (!originHost || !siteHost || originHost !== siteHost)) {
    return json({ error: 'forbidden' }, 403)
  }

  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405)

  // 2. IP 限流：读 120/小时、写 30/小时（先读计数再放行，超限直接 429）
  const ip = request.headers.get('cf-connecting-ip') || 'unknown'
  const hour = new Date().toISOString().slice(0, 13)
  let body
  try { body = await request.json() }
  catch { return json({ error: 'bad json' }, 400) }
  const action = String(body?.action || 'queue')
  const isWrite = ['claim', 'release', 'approve', 'reject'].includes(action)
  const rlKey = `rl:mod:${isWrite ? 'w' : 'r'}:${ip}:${hour}`
  const limit = isWrite ? 30 : 120
  const cnt = parseInt((await env.RL_KV?.get(rlKey)) || '0', 10)
  if (cnt >= limit) return json({ error: '操作过于频繁，请稍后再试' }, 429)
  await env.RL_KV?.put(rlKey, String(cnt + 1), { expirationTtl: 3600 })

  // 3. 身份判定
  const authHeader = request.headers.get('authorization') || ''
  const userToken = authHeader.replace(/^Bearer\s+/i, '').trim()
  let operator = null   // { kind:'user', token, id } | { kind:'legacy-admin' }

  if (userToken) {
    const who = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: env.SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${userToken}`
      }
    })
    if (!who.ok) return json({ error: '登录状态无效，请重新登录' }, 401)
    const u = await who.json()
    if (!u?.id) return json({ error: '登录状态无效' }, 401)
    operator = { kind: 'user', token: userToken, id: u.id, email: u.email }
  } else if (!isCron) {
    const legacy = await verifyLegacyAdmin(request, env)
    if (legacy) operator = { kind: 'legacy-admin' }
  }

  if (!operator && !isCron) return json({ error: '请先登录' }, 401)

  // 4. 写操作必须是具体账号，禁止共享口令裁决（这条是"可追责"的底线）
  if (isWrite && (!operator || operator.kind !== 'user')) {
    return json({ error: '裁决操作必须使用管理员个人账号登录（共享口令不可裁决）' }, 403)
  }

  try {
    switch (action) {
      case 'queue':    return json(await getQueue(env, body, operator))
      case 'claim':
      case 'release':
      case 'approve':
      case 'reject':   return json(await decide(env, body, action, operator))
      case 'screen':   return json(await screen(env, body, operator, isCron))
      case 'intake_list':   return json(await intakeList(env, operator))
      case 'intake_rotate': return json(await intakeRotate(env, body, operator))
      default:         return json({ error: 'unknown action' }, 400)
    }
  } catch (e) {
    return json({ error: e?.message || 'server error', detail: 'moderation' }, 500)
  }
}

/* ------------------------------ 队列读取 ------------------------------ */
async function getQueue(env, body, operator) {
  const limit = Math.min(parseInt(body?.limit, 10) || 50, 200)
  const kind = String(body?.kind || 'all')   // all | post | practice

  // 权限：优先用调用者自己的 RPC（函数内自查 role）；历史口令通道则用 service_role 读
  if (operator?.kind === 'user') {
    const res = await rpc(env, 'get_review_queue', {}, operator.token)
    if (!res.ok) return { error: '不是审核员或无权限读取队列', status: 403 }
    let rows = []
    try { rows = await res.json() } catch { rows = [] }
    return { ok: true, items: filterQueue(Array.isArray(rows) ? rows : [], kind, limit), operator: operator.email || operator.id }
  }

  const listKeys = 'id,title,status,created_at,review_note,ai_score,ai_label,ai_reasons,review_state,claimed_by,claimed_at,reviewed_by,reviewed_at'
  const out = []
  if (kind !== 'practice') {
    const r = await rest(env, `posts?select=${listKeys},content,team_name,contact,category,author_id&status=in.(draft,pending)&order=created_at.desc&limit=${limit}`)
    out.push(...(await r.json()).map((x) => ({ ...x, kind: 'post' })))
  }
  if (kind !== 'post') {
    const p = await rest(env, `practices?select=${listKeys},summary,school,team_name,location,contact,created_by&status=in.(draft,pending)&order=created_at.desc&limit=${limit}`)
    out.push(...(await p.json()).map((x) => ({ ...x, kind: 'practice' })))
  }
  return { ok: true, items: out, operator: 'legacy-admin' }
}

function filterQueue(rows, kind, limit) {
  return rows
    .filter((r) => r.status === 'pending' || r.status === 'draft')
    .filter((r) => kind === 'all' || r.kind === kind)
    .slice(0, limit)
}

/* ------------------------------ 决策（放行/驳回/领单） ------------------------------ */
async function decide(env, body, action, operator) {
  const kind = String(body?.kind || '')
  const id = Number(body?.id)
  if (!['post', 'practice'].includes(kind)) return { error: 'kind 必须为 post|practice', status: 400 }
  if (!Number.isInteger(id) || id <= 0) return { error: 'id 非法', status: 400 }
  if (action === 'reject') {
    const reason = String(body?.reason || '').trim()
    if (reason.length < 5) return { error: '驳回必须填写至少 5 个字的理由', status: 400 }
    if (reason.length > 200) return { error: '理由过长（≤200 字）', status: 400 }
  }

  // 关键：转发调用者自己的 JWT，RPC 内 auth.uid() 就是真实操作人 → 审计可追责
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/review_decide`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${operator.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      kind,
      tid: id,
      action,
      reason: action === 'reject' ? String(body?.reason || '').trim() : (body?.reason || null)
    })
  })
  if (!res.ok) {
    const msg = await res.text()
    return { error: parsePgError(msg), status: res.status === 403 ? 403 : 400 }
  }
  return { ok: true, result: await res.json() }
}

/* ------------------------------ AI 预审 ------------------------------ */
/**
 * 对未预审过的 pending 稿件打分。返回后不改变任何 status——AI 只有"标记权"。
 * AI 不可用时退化为本地启发式（敏感词 + 联系方式泄露 + 外链），保证队列永远有据可依。
 */
async function screen(env, body, operator, isCron) {
  const limit = Math.min(parseInt(body?.limit, 10) || 5, 20)
  const words = await loadBlockWords(env)

  const rows = []
  const p = await rest(env, `posts?select=id,title,content,team_name,contact&status=eq.pending&ai_checked_at=is.null&order=created_at.asc&limit=${limit}`)
  rows.push(...(await p.json()).map((x) => ({ ...x, kind: 'post' })))
  if (rows.length < limit) {
    const pr = await rest(env, `practices?select=id,title,summary,school,team_name,location,contact&status=eq.pending&ai_checked_at=is.null&order=created_at.asc&limit=${limit - rows.length}`)
    rows.push(...(await pr.json()).map((x) => ({ ...x, kind: 'practice' })))
  }
  if (!rows.length) return { ok: true, scanned: 0 }

  const results = []
  for (const row of rows) {
    const text = [row.title, row.content, row.summary, row.team_name, row.location].filter(Boolean).join(' ')
    const local = heuristic(text, words)
    let verdict = local

    // AI 可用则优先用模型结论，失败静默回落启发式（不阻塞审核）
    if (env.AI_PROXY_URL) {
      try {
        const ai = await askAI(env, { title: row.title, body: (row.content || row.summary || '').slice(0, 1500) })
        if (ai) verdict = ai
      } catch { /* 忽略，沿用启发式 */ }
    }

    await rpc(env, 'record_ai_screen', {
      kind: row.kind,
      tid: row.id,
      score: verdict.score,
      label: verdict.label,
      reasons: verdict.reasons,
      model: verdict.model || 'heuristic'
    })
    results.push({ id: row.id, kind: row.kind, ...verdict })
  }
  return { ok: true, scanned: results.length, results, by: isCron ? 'cron' : operator?.id || 'unknown' }
}

/** 本地启发式：即使没有模型也能给出一个可解释的分 */
function heuristic(text, words) {
  const reasons = []
  let score = 0
  const s = String(text || '')
  for (const w of words) {
    if (s.includes(w)) { score += 45; reasons.push(`命中敏感词：${w}`) }
  }
  // 公开展示内容里出现联系方式 = 隐私泄露风险（三下乡涉及留守儿童/未成年人，零容忍）
  if (/(1[3-9]\d{9})/.test(s)) { score += 30; reasons.push('正文疑似包含手机号') }
  if (/(微信[号:：]?\s*[a-zA-Z0-9_-]{5,}|加微|加V信)/.test(s)) { score += 20; reasons.push('疑似诱导私下加微信') }
  if (/(QQ|qq)[号:：]?\s*\d{6,}/.test(s)) { score += 15; reasons.push('疑似包含 QQ 号') }
  if (/(https?:\/\/)/.test(s)) { score += 10; reasons.push('包含外部链接，需人工核对') }
  if (s.length < 30) { score += 10; reasons.push('内容过短，疑似水帖') }

  score = Math.min(100, score)
  const label = score >= 60 ? 'block' : score >= 30 ? 'risk' : 'pass'
  return { score, label, reasons, model: 'heuristic' }
}

/** 调用既有 ai-proxy（/chat/completions 的简化封装），要求模型返回严格 JSON */
async function askAI(env, payload) {
  if (!env.AI_PROXY_URL) return null
  const question =
    '你是内容审核助手。判断下面这条大学生“三下乡”社会实践投稿是否存在违规风险。\n' +
    '风险维度：色情/赌博/违法、诈骗导流与私下留联系方式、涉及未成年人隐私（姓名/学校/人脸可识别信息）、人身攻击、虚假宣传、商业广告。\n' +
    '只输出一行 JSON：{"score":0-100 整数风险分,"label":"pass|risk|block","reasons":["原因1","原因2"]}\n' +
    '不要用代码块包裹，不要解释。\n\n' +
    `标题：${payload.title || ''}\n正文：${payload.body || ''}`
  const res = await fetch(env.AI_PROXY_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(env.AI_PROXY_TOKEN ? { Authorization: `Bearer ${env.AI_PROXY_TOKEN}` } : {})
    },
    body: JSON.stringify({ question, context: 'moderation' })
  })
  if (!res.ok) return null
  const data = await res.json().catch(() => null)
  const answer = String(data?.answer || '')
  const m = answer.match(/\{[\s\S]*?\}/)
  if (!m) return null
  try {
    const o = JSON.parse(m[0])
    const score = Math.max(0, Math.min(100, parseInt(o.score, 10) || 0))
    const label = ['pass', 'risk', 'block'].includes(o.label) ? o.label : (score >= 60 ? 'block' : score >= 30 ? 'risk' : 'pass')
    return { score, label, reasons: Array.isArray(o.reasons) ? o.reasons.slice(0, 5) : [], model: 'ai-proxy' }
  } catch {
    return null
  }
}

async function loadBlockWords(env) {
  try {
    const raw = await env.SENSITIVE_WORDS_KV?.get('block')
    const arr = raw ? JSON.parse(raw) : null
    return Array.isArray(arr) && arr.length ? arr : DEFAULT_BLOCK
  } catch {
    return DEFAULT_BLOCK
  }
}

/* ------------------------------ 小队录入链接 ------------------------------ */
/**
 * 审核员/管理员才能拿到的「录入链接清单」。
 * 令牌表 team_intake_tokens 没有 RLS 策略，anon 读不到；这里用 service_role 取，
 * 并且先校验调用者 role，避免任何登录用户都能把别人队伍的链接抄走。
 */
async function intakeList(env, operator) {
  const role = await operatorRole(env, operator)
  if (!['moderator', 'admin'].includes(role)) return { error: '需要审核员权限', status: 403 }

  const teamsRes = await rest(env, 'teams?select=id,name,school,province,city,is_demo&order=id.asc&limit=200')
  const teams = await teamsRes.json().catch(() => [])
  const tokRes = await rest(env, 'team_intake_tokens?select=team_id,token,created_at&limit=200')
  const toks = await tokRes.json().catch(() => [])
  const prRes = await rest(env, 'practices?select=team_id,status&limit=2000')
  const prs = await prRes.json().catch(() => [])

  const tokMap = new Map((Array.isArray(toks) ? toks : []).map((t) => [t.team_id, t]))
  const stat = new Map()
  for (const p of Array.isArray(prs) ? prs : []) {
    if (!p.team_id) continue
    const s = stat.get(p.team_id) || { total: 0, pending: 0 }
    s.total++
    if (p.status === 'pending') s.pending++
    stat.set(p.team_id, s)
  }

  return {
    ok: true,
    items: (Array.isArray(teams) ? teams : []).map((t) => ({
      teamId: t.id,
      name: t.name,
      school: t.school,
      region: [t.province, t.city].filter(Boolean).join(' '),
      isDemo: Boolean(t.is_demo),
      token: tokMap.get(t.id)?.token || null,
      total: stat.get(t.id)?.total || 0,
      pending: stat.get(t.id)?.pending || 0
    }))
  }
}

/** 重置某队令牌（旧链接立刻失效） */
async function intakeRotate(env, body, operator) {
  const role = await operatorRole(env, operator)
  if (!['moderator', 'admin'].includes(role)) return { error: '需要审核员权限', status: 403 }
  const teamId = Number(body?.teamId)
  if (!Number.isInteger(teamId) || teamId <= 0) return { error: 'teamId 非法', status: 400 }

  const token = Array.from(crypto.getRandomValues(new Uint8Array(16)))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')

  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/team_intake_tokens?team_id=eq.${teamId}`, {
    method: 'PATCH',
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    },
    body: JSON.stringify({ token, rotated_at: new Date().toISOString() })
  })
  if (!res.ok) return { error: '重置失败，请重试', status: 500 }
  const rows = await res.json().catch(() => [])
  if (!Array.isArray(rows) || !rows.length) {
    // 该队还没有令牌行，补一条
    const ins = await fetch(`${env.SUPABASE_URL}/rest/v1/team_intake_tokens`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation'
      },
      body: JSON.stringify({ team_id: teamId, token })
    })
    if (!ins.ok) return { error: '重置失败，请重试', status: 500 }
  }
  return { ok: true, teamId, token }
}

/** 读调用者的 profiles.role（用他自己的 JWT，避免越权） */
async function operatorRole(env, operator) {
  if (!operator || operator.kind !== 'user') return null
  const res = await fetch(
    `${env.SUPABASE_URL}/rest/v1/profiles?id=eq.${operator.id}&select=role`,
    {
      headers: {
        apikey: env.SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${operator.token}`
      }
    }
  )
  if (!res.ok) return null
  const rows = await res.json().catch(() => [])
  return Array.isArray(rows) && rows.length ? rows[0].role : null
}

/* ------------------------------ 基础设施 ------------------------------ */
function rest(env, path, opts = {}) {
  return fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json'
    },
    ...opts
  })
}

function rpc(env, name, args, token) {
  return fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${token || env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(args || {})
  })
}

function parsePgError(t) {
  try {
    const o = JSON.parse(t)
    return o.message || o.hint || o.details || '操作被拒绝'
  } catch {
    return String(t).slice(0, 200)
  }
}

/** 历史共享口令通道校验（只读队列） */
async function verifyLegacyAdmin(request, env) {
  if (!env.ADMIN_JWT_SECRET) return false
  const cookie = request.headers.get('cookie') || ''
  const m = cookie.match(/(?:^|;\s*)admin_session=([^;]+)/)
  if (!m) return false
  const jwt = m[1]
  const parts = jwt.split('.')
  if (parts.length !== 3) return false
  try {
    const enc = new TextEncoder()
    const key = await crypto.subtle.importKey('raw', enc.encode(env.ADMIN_JWT_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
    const ok = await crypto.subtle.verify('HMAC', key, b64urlToBuf(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`))
    if (!ok) return false
    const payload = JSON.parse(new TextDecoder().decode(b64urlToBuf(parts[1])))
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return false
    return true
  } catch {
    return false
  }
}

function b64urlToBuf(s) {
  const b = s.replace(/-/g, '+').replace(/_/g, '/')
  const pad = b + '='.repeat((4 - (b.length % 4)) % 4)
  const bin = atob(pad)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes.buffer
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status: obj?.status && status === 200 ? obj.status : status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  })
}
