// functions/api/wxlogin.js
// 微信扫码登录（个人主体小程序当跳板，零资质成本）
//
// 为什么这么做：微信开放平台「网站应用」要企业执照 + 300 元认证 + 域名 ICP 备案，
// 个人主体拿不到；而个人实名的小程序可以 0 元注册。于是把小程序当成一个「扫码确认器」：
// 用户扫码进小程序点一下确认，网页就登录了 —— 体验接近微信扫码登录，且完全合规。
//
// 角色分工：
//   网页          → create 拿 ticket + 小程序码；poll 轮询结果
//   小程序云函数  → confirm（带 openid + HMAC 签名），不需要 AppSecret
//   本文件        → 签发票据、换 Supabase 会话、写库
//
// 环境变量（缺任意一个则整体关闭，前端入口自动隐藏）：
//   WX_APPID / WX_SECRET      小程序后台「开发管理 → 开发设置」
//   WX_BRIDGE_SECRET          云函数与本文件共享的签名密钥（自己随机生成 32 位）
//   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / SITE_URL / RL_KV
//
// 重要：小程序必须已发布上线，普通用户才扫得开、getwxacodeunlimit 才给图。

const WX_API = 'https://api.weixin.qq.com'
const TICKET_TTL = 300          // 票据 5 分钟有效
const WX_USER_DOMAIN = 'wxlogin.local'  // 微信用户占位邮箱域名，不对真实投递
const MINIPROG_PAGE = 'pages/index/index'

export async function onRequest(context) {
  const { request, env } = context
  const url = new URL(request.url)
  const action = url.searchParams.get('action') || (request.method === 'POST' ? 'create' : 'status')

  const configured = Boolean(env.WX_APPID && env.WX_SECRET && env.WX_BRIDGE_SECRET)

  if (action === 'status') {
    return json({ enabled: configured })
  }
  if (!configured) {
    return json({ error: '微信登录未配置', code: 'not_configured' }, 501)
  }

  if (action === 'confirm') return handleConfirm({ request, env })
  if (action === 'create') return handleCreate({ request, env, url })
  if (action === 'poll') return handlePoll({ env, url })

  return json({ error: 'unknown action' }, 400)
}

/* ---------------- 网页：生成票据 + 小程序码 ---------------- */

async function handleCreate({ request, env, url }) {
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405)

  // 同源校验：这是浏览器发起的 POST，必须来自本站
  const origin = request.headers.get('origin') || ''
  const siteHost = safeHost(env.SITE_URL)
  if (siteHost && safeHost(origin) !== siteHost) return json({ error: 'forbidden' }, 403)

  const ip = request.headers.get('cf-connecting-ip') || 'unknown'
  const hour = new Date().toISOString().slice(0, 13)
  const rlKey = `rl:wxlogin:${ip}:${hour}`
  const cnt = parseInt((await env.RL_KV?.get(rlKey)) || '0', 10)
  if (cnt >= 30) return json({ error: '操作过于频繁，请稍后再试' }, 429)
  await env.RL_KV?.put(rlKey, String(cnt + 1), { expirationTtl: 3600 })

  // 顺手清理过期票据，省掉一个定时任务
  await rest(env, `wx_login_tickets?expires_at=lt.${new Date().toISOString()}`, { method: 'DELETE' })

  const ticket = randomHex(16)
  const expiresAt = new Date(Date.now() + TICKET_TTL * 1000).toISOString()
  const ins = await rest(env, 'wx_login_tickets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({ ticket, status: 'pending', expires_at: expiresAt })
  })
  if (!ins.ok) return json({ error: '创建登录票据失败' }, 500)

  let qr
  try {
    qr = await makeMiniProgramCode(env, ticket)
  } catch (e) {
    return json({ error: e.message || '小程序码生成失败' }, 502)
  }

  return json({
    ticket,
    qr: `data:image/png;base64,${qr}`,
    expiresIn: TICKET_TTL,
    hint: '微信扫一扫 → 在小程序里点「确认登录」'
  })
}

/* ---------------- 网页：轮询结果 ---------------- */

async function handlePoll({ env, url }) {
  const ticket = String(url.searchParams.get('ticket') || '').trim()
  if (!/^[0-9a-f]{32}$/.test(ticket)) return json({ error: 'invalid ticket' }, 400)

  const rows = await rest(
    env,
    `wx_login_tickets?ticket=eq.${ticket}&select=status,token_hash,user_id,is_new_user,expires_at,consumed_at`
  ).then((r) => r.json()).catch(() => [])
  const row = Array.isArray(rows) ? rows[0] : null
  if (!row) return json({ status: 'expired' }, 200)
  if (row.consumed_at) return json({ status: 'expired' }, 200)
  if (new Date(row.expires_at).getTime() < Date.now()) return json({ status: 'expired' }, 200)
  if (row.status !== 'confirmed' || !row.token_hash) return json({ status: 'pending' }, 200)

  // 一次性：先抢占 consumed_at，抢到的人才能拿走 token_hash（防同一票据被并发兑换两次）
  const claim = await rest(
    env,
    `wx_login_tickets?ticket=eq.${ticket}&consumed_at=is.null`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({ consumed_at: new Date().toISOString() })
    }
  ).then((r) => (r.ok ? r.json() : [])).catch(() => [])

  if (!Array.isArray(claim) || !claim.length) return json({ status: 'expired' }, 200)
  return json({
    status: 'confirmed',
    token_hash: row.token_hash,
    is_new_user: Boolean(row.is_new_user)
  })
}

/* ---------------- 小程序云函数：确认登录 ---------------- */

async function handleConfirm({ request, env }) {
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405)

  const body = await request.json().catch(() => ({}))
  const ticket = String(body.ticket || '').trim()
  const openid = String(body.openid || '').trim()
  const ts = Number(body.ts || 0)
  const sig = String(body.sig || '').trim()

  if (!/^[0-9a-f]{32}$/.test(ticket) || !openid || !sig) return json({ error: 'bad request' }, 400)
  // 时间窗 5 分钟，防重放
  if (!ts || Math.abs(Date.now() - ts) > 5 * 60 * 1000) return json({ error: 'expired signature' }, 401)

  const expect = await hmacHex(env.WX_BRIDGE_SECRET, `${ticket}.${openid}.${ts}`)
  if (!timingSafeEqual(expect, sig)) return json({ error: 'bad signature' }, 401)

  const rows = await rest(
    env,
    `wx_login_tickets?ticket=eq.${ticket}&select=ticket,status,expires_at,consumed_at`
  ).then((r) => r.json()).catch(() => [])
  const row = Array.isArray(rows) ? rows[0] : null
  if (!row) return json({ error: '票据不存在或已过期', code: 'no_ticket' }, 404)
  if (row.consumed_at || new Date(row.expires_at).getTime() < Date.now()) {
    return json({ error: '二维码已过期，请回网页刷新', code: 'expired' }, 410)
  }

  const { userId, isNew } = await ensureUser(env, openid)
  const tokenHash = await makeMagicToken(env, openid)

  const upd = await rest(env, `wx_login_tickets?ticket=eq.${ticket}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({
      status: 'confirmed',
      openid,
      user_id: userId,
      token_hash: tokenHash,
      is_new_user: isNew
    })
  })
  if (!upd.ok) return json({ error: '写入登录状态失败' }, 500)

  return json({ ok: true })
}

/* ---------------- Supabase 用户与会话 ---------------- */

/**
 * 找到「微信用户」的 Supabase 账号；默认不创建。
 * 用 openid 的哈希当邮箱前缀：openid 本身不落库到 auth.users 的明文邮箱里，
 * 也不依赖微信昵称（昵称会重名）。
 *
 * 2026-11-05 安全加固：
 *   原实现是「先 POST 建号，失败再查列表」——等于任何人扫一次码就自动获得账号，
 *   完全绕过 Supabase 的 disable_signup（站点已改为邀请制，真人都在库里）。
 *   现在反过来：先按邮箱查，查到了才放行；查不到只有显式设置 WX_ALLOW_SIGNUP=1 才建号，
 *   否则直接拒绝并提示联系管理员。这样“关注册”这道门对微信入口同样有效。
 */
async function ensureUser(env, openid) {
  const hash = await sha256Hex(openid)
  const email = `wx-${hash.slice(0, 20)}@${WX_USER_DOMAIN}`

  // 1. 先找（认证后台没有按邮箱查询的公开参数，只能分页过滤）
  const list = await sbFetch(env, '/auth/v1/admin/users?page=1&per_page=200')
    .then((r) => r.json())
    .catch(() => ({}))
  const hit = (list.users || []).find((u) => (u.email || '').toLowerCase() === email)
  if (hit) return { userId: hit.id, isNew: false }

  // 2. 没找到：确认没找到是因为翻页不够，而不是真的不存在
  if (Number(list.total || 0) > (list.users || []).length) {
    throw new Error('用户数量超出单页上限，无法确认账号是否存在，请改用邮箱登录')
  }

  // 3. 只有显式开启才允许注册新的微信账号
  if (String(env.WX_ALLOW_SIGNUP || '') !== '1') {
    throw new Error('该微信还没有开通账号，请联系管理员开通后再扫码登录')
  }

  const created = await sbFetch(env, '/auth/v1/admin/users', {
    method: 'POST',
    body: JSON.stringify({
      email,
      email_confirm: true,
      user_metadata: { provider: 'wechat', wx_openid_hash: hash.slice(0, 20) }
    })
  })

  if (created.ok) {
    const u = await created.json().catch(() => ({}))
    return { userId: u.id || u.user?.id || null, isNew: true }
  }
  throw new Error('创建微信账号失败，请联系管理员')
}

/** 用 admin 签发一次性 magiclink，把 hashed_token 交给前端 verifyOtp —— 全程不发邮件 */
async function makeMagicToken(env, openid) {
  const hash = await sha256Hex(openid)
  const email = `wx-${hash.slice(0, 20)}@${WX_USER_DOMAIN}`
  const res = await sbFetch(env, '/auth/v1/admin/generate_link', {
    method: 'POST',
    body: JSON.stringify({ type: 'magiclink', email })
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.hashed_token) {
    throw new Error(`签发会话失败：${data.msg || data.error_description || res.status}`)
  }
  return data.hashed_token
}

function sbFetch(env, path, opts = {}) {
  return fetch(`${env.SUPABASE_URL}${path}`, {
    ...opts,
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      ...(opts.headers || {})
    }
  })
}

/* ---------------- 微信小程序码 ---------------- */

async function getAccessToken(env) {
  const cached = await env.RL_KV?.get('wx:access_token')
  if (cached) return cached

  const res = await fetch(
    `${WX_API}/cgi-bin/token?grant_type=client_credential&appid=${env.WX_APPID}&secret=${env.WX_SECRET}`
  )
  const data = await res.json().catch(() => ({}))
  if (!data.access_token) {
    throw new Error(`获取 access_token 失败：${data.errmsg || '请检查 AppID / AppSecret'}（${data.errcode || '?'}）`)
  }
  await env.RL_KV?.put('wx:access_token', data.access_token, { expirationTtl: 7000 })
  return data.access_token
}

/**
 * 生成带 ticket 的小程序码。
 * scene 最长 32 字符 —— 刚好够我们用 32 位 hex 票据。
 */
async function makeMiniProgramCode(env, ticket) {
  const token = await getAccessToken(env)
  const res = await fetch(`${WX_API}/wxa/getwxacodeunlimit?access_token=${token}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      scene: ticket,
      page: MINIPROG_PAGE,
      check_path: false,
      env_version: 'release',
      width: 430
    })
  })

  const type = res.headers.get('content-type') || ''
  if (type.includes('application/json')) {
    const err = await res.json().catch(() => ({}))
    const map = {
      40001: 'access_token 失效，请稍后重试',
      41030: '小程序页面不存在，请确认已发布并包含 pages/index/index',
      42001: 'access_token 过期，请稍后重试',
      45009: '接口调用次数超限，请稍后再试',
      40164: '服务器出口 IP 不在小程序白名单（云开发可忽略此项）'
    }
    throw new Error(map[err.errcode] || `小程序码生成失败：${err.errmsg || '未知错误'}`)
  }

  const buf = new Uint8Array(await res.arrayBuffer())
  if (!buf.length) throw new Error('小程序码为空，通常是小程序尚未发布')
  return base64(buf)
}

/* ---------------- 工具 ---------------- */

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  })
}

function rest(env, path, opts = {}) {
  return fetch(`${env.SUPABASE_URL}/rest/v1/${encodeURI(path)}`, {
    ...opts,
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      ...(opts.headers || {})
    }
  })
}

function safeHost(u) {
  try { return new URL(u).host } catch { return '' }
}

function randomHex(bytes) {
  const a = new Uint8Array(bytes)
  crypto.getRandomValues(a)
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('')
}

async function sha256Hex(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function hmacHex(secret, msg) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg))
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('')
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function base64(bytes) {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  }
  return btoa(bin)
}
