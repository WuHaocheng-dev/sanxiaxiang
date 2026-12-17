// functions/api/intake.js
// 小队资料录入通道（免注册）—— 给「别的小队」用的收材料入口
//
// 为什么免注册：三下乡小队通常只有一个队长愿意填表，让 8 个队员都注册账号再录材料，
// 转化率极低。这里用一个队内流转的随机令牌（teams.intake_token，32 位 hex）当门禁：
//   链接 = <SITE>/intake/<token>
//   谁能拿到链接谁就能录，录进来的内容一律 status=pending，必须过人工审核才可见。
// 令牌本身就是权限，所以要长、要能一键重置（换 token 即作废旧链接）。
//
//   GET  ?token=xxx            拉小队基本信息（填表页预填）+ 本队最近提交状态
//   POST {token, ...fields}    提交一份实践档案（进审核队列）
//   POST {token, meta:{...}}   更正本队信息（学校/省市/队长/联系方式），只补不改别人
//   POST multipart/form-data   上传一张照片（token + file），返回可直接展示的 URL
//
// 照片为什么必须由后端转发：免注册用户没有 JWT，Storage 的 insert 策略要求
// auth.uid() 与路径首段一致，anon 直传必然 401。这里用 service_role 代传，
// 路径隔离在 intake/<teamId>/ 下，并加「单 IP 每日 20 张 / 单队每日 60 张」的闸。
//
// 环境变量：SITE_URL / SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / RL_KV / SENSITIVE_WORDS_KV

const DEFAULT_BLOCK = ['赌博', '色情', '违禁药', '法轮功']
const THEMES = ['支教', '调研', '助农', '红色寻访', '其他']

export async function onRequest(context) {
  const { request, env } = context

  // 同源校验：浏览器的 GET fetch 通常不带 Origin（只有跨域或非安全方法才带），
  // 所以 GET 只能「带了就必须对」，POST 才强制要求 —— 后者是防 CSRF 的关键。
  const origin = request.headers.get('origin') || ''
  let originHost = ''
  let siteHost = ''
  try { originHost = new URL(origin).host } catch { /* 非法 origin / 未携带 */ }
  try { siteHost = new URL(env.SITE_URL).host } catch { /* 未配置 */ }
  const crossSite = originHost && siteHost && originHost !== siteHost
  if (crossSite) return json({ error: 'forbidden' }, 403)
  if (request.method !== 'GET' && siteHost && !originHost) return json({ error: 'forbidden' }, 403)

  const url = new URL(request.url)
  const ip = request.headers.get('cf-connecting-ip') || 'unknown'

  if (request.method === 'GET') {
    const token = String(url.searchParams.get('token') || '').trim()
    if (!isToken(token)) return json({ error: '链接无效或已失效' }, 400)

    const hour = new Date().toISOString().slice(0, 13)
    const rlKey = `rl:intake:r:${ip}:${hour}`
    const cnt = parseInt((await env.RL_KV?.get(rlKey)) || '0', 10)
    if (cnt >= 120) return json({ error: '访问过于频繁，请稍后再试' }, 429)
    await env.RL_KV?.put(rlKey, String(cnt + 1), { expirationTtl: 3600 })

    const team = await findTeamByToken(env, token)
    if (!team) return json({ error: '链接无效或已失效，请向平台管理员索取新链接' }, 404)

    const mine = await rest(
      env,
      `practices?team_id=eq.${team.id}&select=id,title,status,created_at&order=created_at.desc&limit=5`
    ).then((r) => r.json()).catch(() => [])

    return json({
      ok: true,
      team: {
        name: team.name,
        school: team.school,
        province: team.province,
        city: team.city,
        season: team.season,
        theme: team.theme,
        intro: team.description
      },
      submissions: (Array.isArray(mine) ? mine : []).map((x) => ({
        title: x.title,
        status: x.status,
        createdAt: x.created_at
      }))
    })
  }

  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405)

  const ctype = request.headers.get('content-type') || ''
  if (ctype.includes('multipart/form-data')) return uploadPhoto({ request, env, ip })

  let body
  try { body = await request.json() } catch { return json({ error: 'bad json' }, 400) }

  const token = String(body?.token || '').trim()
  if (!isToken(token)) return json({ error: '链接无效或已失效' }, 400)

  const team = await findTeamByToken(env, token)
  if (!team) return json({ error: '链接无效或已失效，请向平台管理员索取新链接' }, 404)

  // 只更新队伍信息、不提交档案：让小队把「学校/省市/队长」一次性补对，
  // 示例队伍缺学校正是数据不准的源头，这个入口比让管理员逐个问要快得多。
  if (body?.meta && !body?.title) return updateTeamMeta(env, team, body.meta)

  // 限流：单 IP 每天 15 份，单小队每天 30 份（一队一天录几十份通常是脚本）
  const day = new Date().toISOString().slice(0, 10)
  const ipKey = `rl:intake:ip:${ip}:${day}`
  const teamKey = `rl:intake:team:${team.id}:${day}`
  const ipCnt = parseInt((await env.RL_KV?.get(ipKey)) || '0', 10)
  if (ipCnt >= 15) return json({ error: '今天提交得有点多，明天再来吧' }, 429)
  const teamCnt = parseInt((await env.RL_KV?.get(teamKey)) || '0', 10)
  if (teamCnt >= 30) return json({ error: '本队今日提交已达上限，请明天继续' }, 429)

  /* ---------- 字段清洗与校验 ---------- */
  const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  const title = clean(body.title, 100)
  const summary = clean(body.summary, 800)
  const content = clean(body.content, 8000)
  const location = clean(body.location, 120)
  const serviceTarget = clean(body.service_target, 120)
  const contact = clean(body.contact, 60)
  const note = clean(body.note, 300)
  const theme = THEMES.includes(body.theme) ? body.theme : '其他'

  if (title.length < 4) return json({ error: '标题至少 4 个字，写清「做了什么 + 在哪做」' }, 400)
  if (summary.length < 20) return json({ error: '一句话简介至少 20 个字，方便别人检索' }, 400)

  const dateOk = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null)
  const startDate = dateOk(body.start_date)
  const endDate = dateOk(body.end_date)
  if (startDate && endDate && endDate < startDate) return json({ error: '结束日期不能早于开始日期' }, 400)

  const memberCount = clampInt(body.member_count, 0, 500)
  const durationHours = clampInt(body.duration_hours, 0, 5000)

  // 成果 / 踩坑：都是「一行一条」，最多 10 条
  const toLines = (v) =>
    (Array.isArray(v) ? v : String(v || '').split(/\r?\n/))
      .map((x) => String(x || '').trim())
      .filter(Boolean)
      .slice(0, 10)
      .map((x) => x.slice(0, 200))

  const outputs = toLines(body.outputs)
  const pitfalls = toLines(body.pitfalls)

  // 图片：首版只收已上传到平台图床/可信外链的 URL，避免免注册用户直传大文件
  const photos = (Array.isArray(body.photos) ? body.photos : [])
    .map((u) => String(u || '').trim())
    .filter((u) => /^https:\/\/[^\s"'<>]{8,500}$/i.test(u))
    .slice(0, 6)

  /* ---------- 敏感词 ---------- */
  let blockWords = DEFAULT_BLOCK
  try {
    const kv = await env.SENSITIVE_WORDS_KV?.get('block')
    if (kv) blockWords = JSON.parse(kv)
  } catch { /* 用默认表 */ }
  const scan = [title, summary, content, location, serviceTarget, outputs.join(' '), pitfalls.join(' ')].join(' ')
  const hit = blockWords.find((w) => scan.includes(w))
  if (hit) return json({ error: '内容包含不适宜的词，请修改后再提交' }, 422)

  /* ---------- 入库（service_role，绕过 RLS；status 固定 pending） ---------- */
  const row = {
    title,
    summary,
    team_name: team.name,
    team_id: team.id,
    school: team.school || null,
    theme,
    province: team.province || null,
    city: team.city || null,
    location: location || null,
    service_target: serviceTarget || null,
    start_date: startDate,
    end_date: endDate,
    member_count: memberCount,
    headcount: memberCount,
    duration_hours: durationHours,
    contact: contact || null,
    // outputs / pitfalls / photos 都是 NOT NULL jsonb（默认 '[]'）：
    // 这里显式传空数组，不能传 null —— 传 null 会被 23502 拦掉，前端只看到「提交失败」。
    outputs: outputs.length ? outputs : [],
    pitfalls: pitfalls.length ? pitfalls : [],
    photos,
    submitter_note: note || null,
    source: 'intake',
    status: 'pending',
    created_by: null,
    idempotency_key: crypto.randomUUID()
  }

  const res = await rest(env, 'practices', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    },
    body: JSON.stringify(row)
  })

  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    return json({ error: '提交失败，请稍后重试', detail: detail.slice(0, 200) }, 500)
  }

  const inserted = await res.json().catch(() => [])
  await env.RL_KV?.put(ipKey, String(ipCnt + 1), { expirationTtl: 86400 })
  await env.RL_KV?.put(teamKey, String(teamCnt + 1), { expirationTtl: 86400 })

  return json({ ok: true, id: Array.isArray(inserted) && inserted[0] ? inserted[0].id : null }, 201)
}

/* --------------------------- 队伍信息更正 --------------------------- */
/**
 * 小队自己补学校 / 省市。
 * 原则：只写「传了值」的字段；空串视为不改（避免手滑把已有信息清空）。
 * 队名、联系方式不给改：队名一改历史档案的归属就对不上；teams 是公开可读的，
 * 队长手机号写进去等于公示，联系方式放在每份档案的 contact 里（仅审核员可见）。
 */
async function updateTeamMeta(env, team, meta) {
  const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  const patch = {}
  const set = (k, v) => { if (v) patch[k] = v }

  set('school', clean(meta.school, 80))
  set('province', clean(meta.province, 40))
  set('city', clean(meta.city, 40))

  if (!Object.keys(patch).length) return json({ ok: true, changed: 0 })

  const res = await rest(env, `teams?id=eq.${team.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify(patch)
  })
  if (!res.ok) return json({ error: '保存失败，请重试' }, 500)
  const rows = await res.json().catch(() => [])
  const saved = Array.isArray(rows) && rows.length ? rows[0] : {}
  return json({
    ok: true,
    changed: Object.keys(patch).length,
    team: { school: saved.school || team.school, province: saved.province || team.province, city: saved.city || team.city }
  })
}

/* ---------------------------- 照片上传 ---------------------------- */
const MAX_PHOTO = 6 * 1024 * 1024
const OK_TYPE = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

async function uploadPhoto({ request, env, ip }) {
  const form = await request.formData().catch(() => null)
  if (!form) return json({ error: '上传格式不对，请刷新重试' }, 400)

  const token = String(form.get('token') || '').trim()
  if (!isToken(token)) return json({ error: '链接无效或已失效' }, 400)

  const team = await findTeamByToken(env, token)
  if (!team) return json({ error: '链接无效或已失效，请向平台管理员索取新链接' }, 404)

  const file = form.get('file')
  if (!file || typeof file === 'string') return json({ error: '没有收到图片' }, 400)
  if (file.size > MAX_PHOTO) return json({ error: '单张图片不要超过 6MB' }, 413)
  const ext = OK_TYPE[file.type]
  if (!ext) return json({ error: '只支持 JPG / PNG / WebP 图片' }, 415)

  // 限流：单 IP 每天 20 张、单队每天 60 张（正常一队一天录十几张够用）
  const day = new Date().toISOString().slice(0, 10)
  const ipKey = `rl:up:ip:${ip}:${day}`
  const teamKey = `rl:up:team:${team.id}:${day}`
  const ipCnt = parseInt((await env.RL_KV?.get(ipKey)) || '0', 10)
  if (ipCnt >= 20) return json({ error: '今天的上传次数用完了，明天再传' }, 429)
  const teamCnt = parseInt((await env.RL_KV?.get(teamKey)) || '0', 10)
  if (teamCnt >= 60) return json({ error: '本队今天上传的图片已达上限' }, 429)

  const path = `intake/${team.id}/${crypto.randomUUID()}.${ext}`
  const up = await fetch(`${env.SUPABASE_URL}/storage/v1/object/media/${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': file.type,
      'cache-control': 'public, max-age=31536000, immutable',
      'x-upsert': 'false'
    },
    body: await file.arrayBuffer()
  })
  if (!up.ok) {
    const detail = await up.text().catch(() => '')
    return json({ error: '图片上传失败，请重试', detail: detail.slice(0, 160) }, 502)
  }

  await env.RL_KV?.put(ipKey, String(ipCnt + 1), { expirationTtl: 86400 })
  await env.RL_KV?.put(teamKey, String(teamCnt + 1), { expirationTtl: 86400 })

  // 一定要回本站同源地址：supabase.co 在国内被 SNI 阻断，直接给它等于给一张裂图
  const site = String(env.SITE_URL || '').replace(/\/+$/, '')
  return json({ ok: true, url: `${site}/sb/storage/v1/object/public/media/${path}` }, 201)
}

/* ------------------------------ 工具 ------------------------------ */

function isToken(t) {
  return typeof t === 'string' && /^[a-f0-9]{24,64}$/i.test(t)
}

function clampInt(v, min, max) {
  const n = parseInt(v, 10)
  if (!Number.isFinite(n)) return null
  return Math.min(max, Math.max(min, n))
}

async function findTeamByToken(env, token) {
  // 令牌单独一张表（team_intake_tokens，RLS 无策略，只有 service_role 能读）——
  // 挂在 teams 上会被 anon 直接 select 出来，等于把门禁钥匙挂在门上
  const res = await rest(
    env,
    `team_intake_tokens?token=eq.${encodeURIComponent(token)}` +
      `&select=team_id,teams!inner(id,name,school,province,city,season,theme,description)&limit=1`
  )
  if (!res.ok) return null
  const rows = await res.json().catch(() => [])
  if (!Array.isArray(rows) || !rows.length) return null
  return rows[0].teams || null
}

function rest(env, path, opts = {}) {
  return fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    ...opts,
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      ...(opts.headers || {})
    }
  })
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  })
}
