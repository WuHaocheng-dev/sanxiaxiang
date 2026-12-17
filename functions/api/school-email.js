// functions/api/school-email.js
// 学校邮箱验证：发一封带 6 位码的邮件到用户填的那个学校邮箱。
//
// 为什么必须由服务端发：
//   验证码的证明力来自「只有能登录该邮箱的人才收得到」。
//   如果码由前端生成或由前端拿到，等于没验证。
//   所以流程是：本函数用 service_role 调 RPC 生成码 → 库里只存 hash →
//   明文只在本函数内存里出现一次，直接交给邮件服务，不回前端。
//
// 为什么要求 .edu.cn：
//   edu.cn 是中国教育网专属域名，二级域只有具备办学资质的单位才能注册，
//   社会人员注册不到。所以「能收到 @xx.edu.cn 的信」≈「与该校有真实关系」。
//   这不是格式好看，是域名注册资质问题。
//
// 环境变量（缺任意一项时返回 mail-not-configured，前端降级到人工认证）：
//   SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY      已有
//   RESEND_API_KEY + MAIL_FROM                    走 Resend（需要自有域名，送达率最好）
//   BREVO_API_KEY + MAIL_FROM                     走 Brevo（免费 300 封/天，只需验证一个发件邮箱，不用域名）
//   SENDGRID_API_KEY + MAIL_FROM                  走 SendGrid（只需验证一个发件邮箱，不用域名）
//   MAIL_WEBHOOK_URL (+ MAIL_WEBHOOK_TOKEN)       走自建中转，body={to,subject,text,html}
//   RL_KV                                         已有，用于 IP 限流
//
// POST /api/school-email   { email }    需 Authorization: Bearer <supabase access token>

const CODE_TTL_MIN = 15

export async function onRequest(context) {
  const { request, env } = context

  // 探测：前端用它决定「显示邮箱验证」还是「直接引导人工认证」，
  // 而不是等用户点了发送才告知没开通
  if (request.method === 'GET') {
    return json({
      ok: true,
      configured: Boolean(
        (env.RESEND_API_KEY && env.MAIL_FROM) ||
        (env.BREVO_API_KEY && env.MAIL_FROM) ||
        (env.SENDGRID_API_KEY && env.MAIL_FROM) ||
        env.MAIL_WEBHOOK_URL
      )
    })
  }

  if (request.method !== 'POST') return json({ ok: false, reason: 'method' }, 405)

  // 同源校验：POST 必须带 Origin 且与站点一致，防 CSRF
  const origin = request.headers.get('origin') || ''
  let originHost = ''
  let siteHost = ''
  try { originHost = new URL(origin).host } catch { /* 未携带 */ }
  try { siteHost = new URL(env.SITE_URL).host } catch { /* 未配置 */ }
  if (siteHost && originHost && originHost !== siteHost) return json({ ok: false, reason: 'forbidden' }, 403)
  if (siteHost && !originHost) return json({ ok: false, reason: 'forbidden' }, 403)

  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return json({ ok: false, reason: 'not-configured' }, 503)
  }

  // IP 限流：同一 IP 每小时 20 次请求（一个宿舍共用出口也要够用，但不给刷）
  const ip = request.headers.get('cf-connecting-ip') || 'unknown'
  const hour = new Date().toISOString().slice(0, 13)
  const rlKey = `rl:schoolmail:${ip}:${hour}`
  if (env.RL_KV) {
    const cnt = parseInt((await env.RL_KV.get(rlKey)) || '0', 10)
    if (cnt >= 20) return json({ ok: false, reason: 'ip-limit' }, 429)
    await env.RL_KV.put(rlKey, String(cnt + 1), { expirationTtl: 3600 })
  }

  const user = await getUser(env, request)
  if (!user?.id) return json({ ok: false, reason: 'auth' }, 401)

  let body
  try { body = await request.json() } catch { return json({ ok: false, reason: 'bad-json' }, 400) }

  const email = String(body?.email || '').trim().toLowerCase()
  if (!email) return json({ ok: false, reason: 'bad-input' }, 400)

  // 半实名：真名必填，存私有表 user_real_names（RLS 全拒，仅此 service role 写入）。
  // 公开展示走 get_user_public_card 的打码（王＊），全名只有审核员/追责场景可见。
  const realName = String(body?.realName || '').trim()
  if (!/^[\u4e00-\u9fa5·]{2,20}$/.test(realName) && !/^[A-Za-z·' -]{2,30}$/.test(realName)) {
    return json({ ok: false, reason: 'bad-name' }, 400)
  }
  const upsertName = await fetch(`${env.SUPABASE_URL}/rest/v1/user_real_names`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'content-type': 'application/json',
      prefer: 'resolution=merge-duplicates'
    },
    body: JSON.stringify({ user_id: user.id, real_name: realName, updated_at: new Date().toISOString() })
  })
  if (!upsertName.ok) {
    const t = await upsertName.text().catch(() => '')
    console.error('[school-email] real-name upsert failed', upsertName.status, t.slice(0, 200))
    return json({ ok: false, reason: 'server' }, 500)
  }

  // 1) 生成码（包含域名校验、频率限制、邮箱占用检查，全部在库里做，前端绕不过）
  const rpc = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/create_school_email_code`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ p_user_id: user.id, p_email: email })
  })

  if (!rpc.ok) {
    const t = await rpc.text().catch(() => '')
    console.error('[school-email] rpc failed', rpc.status, t.slice(0, 200))
    return json({ ok: false, reason: 'server' }, 500)
  }

  const res = await rpc.json().catch(() => null)
  if (!res?.ok) return json({ ok: false, reason: res?.reason || 'server' }, 400)

  // 2) 发信
  const sent = await sendMail(env, res.email, res.code)
  if (!sent.ok) {
    return json({ ok: false, reason: sent.reason || 'mail-failed' }, 503)
  }

  return json({
    ok: true,
    masked: maskEmail(res.email),
    domain: res.domain,
    ttl: CODE_TTL_MIN
  })
}

/* ---------------- 内部 ---------------- */

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  })
}

function maskEmail(email) {
  const [name, domain] = String(email).split('@')
  if (!domain) return email
  const head = name.slice(0, 1)
  return `${head}${'*'.repeat(Math.max(2, Math.min(6, name.length - 1)))}@${domain}`
}

/** 用 /auth/v1/user 校验用户 token，拿回真实 user id */
async function getUser(env, request) {
  const auth = request.headers.get('authorization') || ''
  const token = auth.replace(/^Bearer\s+/i, '').trim()
  if (!token) return null
  try {
    const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        authorization: `Bearer ${token}`
      }
    })
    if (!r.ok) return null
    return await r.json()
  } catch {
    return null
  }
}

/**
 * 发信。四个通道按优先级命中，配任意一个即可：
 *   RESEND_API_KEY → Resend HTTP API（需要已验证的发信域名）
 *   BREVO_API_KEY  → Brevo HTTP API（只需验证一个发件邮箱，不用域名，免费 300 封/天）
 *   SENDGRID_API_KEY → SendGrid HTTP API（Single Sender Verification，不用域名）
 *   MAIL_WEBHOOK_URL → 自建/中转服务，签名为 {to, subject, text, html}
 * 都没配就明确告诉前端「没开通」，不要吞掉错误让人以为发了。
 */
async function sendMail(env, to, code) {
  const subject = `【乡土青行】学校邮箱验证码 ${code}`
  const text = [
    `你的验证码是：${code}`,
    ``,
    `15 分钟内有效，只用于验证你是 ${to.split('@')[1]} 的学生。`,
    `平台不会用这个邮箱做登录，也不会展示给其他人。`,
    ``,
    `如果这不是你本人的操作，请忽略这封邮件，你的账号不会有任何变化。`
  ].join('\n')

  const html = `
  <div style="font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;max-width:520px;margin:0 auto;padding:28px 24px;color:#2B2B2B">
    <p style="font-size:13px;color:#918A7E;margin:0 0 18px">乡土青行 · 学校邮箱验证</p>
    <p style="font-size:15px;line-height:1.8;margin:0 0 14px">你的验证码是</p>
    <p style="font-size:32px;font-weight:600;letter-spacing:6px;margin:0 0 20px;color:#C8102E">${code}</p>
    <p style="font-size:14px;line-height:1.9;color:#555;margin:0 0 8px">15 分钟内有效，只用来确认你是 <b>${escapeHtml(to.split('@')[1])}</b> 的学生。</p>
    <p style="font-size:14px;line-height:1.9;color:#555;margin:0 0 22px">这个邮箱不会用于登录，也不会展示给其他人。认证通过后，其他人只能看到你的学校名。</p>
    <p style="font-size:12.5px;line-height:1.8;color:#918A7E;margin:0;padding-top:16px;border-top:1px solid #E6DED0">
      如果这不是你本人的操作，请忽略这封邮件，你的账号不会有任何变化。
    </p>
  </div>`

  if (env.RESEND_API_KEY) {
    if (!env.MAIL_FROM) return { ok: false, reason: 'mail-not-configured' }
    try {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${env.RESEND_API_KEY}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, html, text })
      })
      if (!r.ok) {
        const t = await r.text().catch(() => '')
        console.error('[school-email] resend failed', r.status, t.slice(0, 200))
        return { ok: false, reason: 'mail-failed' }
      }
      return { ok: true }
    } catch (e) {
      console.error('[school-email] resend error', String(e).slice(0, 160))
      return { ok: false, reason: 'mail-failed' }
    }
  }

  if (env.BREVO_API_KEY) {
    // Brevo（原 Sendinblue）：免费档 300 封/天，只需在后台验证一个发件邮箱地址，
    // 不要求自有域名——个人主体、pages.dev 子域就能走通，是当前最省事的通道。
    if (!env.MAIL_FROM) return { ok: false, reason: 'mail-not-configured' }
    try {
      const r = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': env.BREVO_API_KEY,
          'content-type': 'application/json',
          accept: 'application/json'
        },
        body: JSON.stringify({
          sender: { name: '乡土青行', email: env.MAIL_FROM },
          to: [{ email: to }],
          subject,
          htmlContent: html,
          textContent: text
        })
      })
      if (!r.ok) {
        const t = await r.text().catch(() => '')
        console.error('[school-email] brevo failed', r.status, t.slice(0, 200))
        return { ok: false, reason: 'mail-failed' }
      }
      return { ok: true }
    } catch (e) {
      console.error('[school-email] brevo error', String(e).slice(0, 160))
      return { ok: false, reason: 'mail-failed' }
    }
  }

  if (env.SENDGRID_API_KEY) {
    // SendGrid 允许用「Single Sender Verification」验证一个普通邮箱地址（如 QQ 邮箱）
    // 而不需要自有域名——这是没有域名时唯一能走通的通道。
    // 代价：发件人显示成个人邮箱，进垃圾箱的概率比自有域名高，所以邮件正文里
    // 特意写了「翻一下垃圾邮件」。
    if (!env.MAIL_FROM) return { ok: false, reason: 'mail-not-configured' }
    try {
      const r = await fetch('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${env.SENDGRID_API_KEY}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: to }] }],
          from: { email: env.MAIL_FROM, name: '乡土青行' },
          subject,
          content: [
            { type: 'text/plain', value: text },
            { type: 'text/html', value: html }
          ]
        })
      })
      // SendGrid 成功返回 202 且 body 为空，不能按 JSON 解析
      if (!r.ok) {
        const t = await r.text().catch(() => '')
        console.error('[school-email] sendgrid failed', r.status, t.slice(0, 200))
        return { ok: false, reason: 'mail-failed' }
      }
      return { ok: true }
    } catch (e) {
      console.error('[school-email] sendgrid error', String(e).slice(0, 160))
      return { ok: false, reason: 'mail-failed' }
    }
  }

  if (env.MAIL_WEBHOOK_URL) {
    try {
      const r = await fetch(env.MAIL_WEBHOOK_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(env.MAIL_WEBHOOK_TOKEN ? { authorization: `Bearer ${env.MAIL_WEBHOOK_TOKEN}` } : {})
        },
        body: JSON.stringify({ to, subject, text, html })
      })
      if (!r.ok) return { ok: false, reason: 'mail-failed' }
      return { ok: true }
    } catch {
      return { ok: false, reason: 'mail-failed' }
    }
  }

  return { ok: false, reason: 'mail-not-configured' }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ))
}
