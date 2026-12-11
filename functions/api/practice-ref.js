// functions/api/practice-ref.js
// 档案“被参考”轻量闭环：不新建表，复用 app_events（已有 RLS 与唯一写入口）。
//
// 契约：
//  - GET  /api/practice-ref?id=<practiceId>  返回 { ok, count }
//  - POST /api/practice-ref { id, sid }      记录一次参考；同一 sid + 档案只记一次
//  - 只接受合法档案 id；sid 与 /api/track 同格式
//  - 失败一律返回 200 + ok:false，不能影响档案页主体
//  - 不记 IP、不记正文；event='practice_ref'，props 只放 practice_id

const MAX_ID = 64
const EVENT = 'practice_ref'

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  })
}

function cut(v, max) {
  const s = String(v ?? '').trim()
  return s.length > max ? s.slice(0, max) : s
}

function validId(v) {
  return /^[0-9a-z][0-9a-z-]{0,63}$/i.test(String(v || ''))
}

function sbHeaders(env, extra = {}) {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    ...extra
  }
}

async function countRefs(env, id) {
  const url = new URL(`${env.SUPABASE_URL}/rest/v1/app_events`)
  url.searchParams.set('select', 'id')
  url.searchParams.set('event', `eq.${EVENT}`)
  url.searchParams.set('props->>practice_id', `eq.${id}`)
  const res = await fetch(url, {
    headers: sbHeaders(env, {
      Prefer: 'count=exact',
      Range: '0-0'
    })
  })
  if (!res.ok) return 0
  const range = res.headers.get('content-range') || ''
  const total = parseInt(range.split('/')[1] || '0', 10)
  return Number.isFinite(total) ? total : 0
}

async function alreadyRef(env, id, sid) {
  const url = new URL(`${env.SUPABASE_URL}/rest/v1/app_events`)
  url.searchParams.set('select', 'id')
  url.searchParams.set('event', `eq.${EVENT}`)
  url.searchParams.set('sid', `eq.${sid}`)
  url.searchParams.set('props->>practice_id', `eq.${id}`)
  url.searchParams.set('limit', '1')
  const res = await fetch(url, { headers: sbHeaders(env) })
  if (!res.ok) return false
  const rows = await res.json().catch(() => [])
  return Array.isArray(rows) && rows.length > 0
}

export async function onRequest(context) {
  const { request, env } = context
  try {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
      return json({ ok: false, count: 0, reason: 'not_configured' })
    }

    const url = new URL(request.url)
    if (request.method === 'GET') {
      const id = cut(url.searchParams.get('id'), MAX_ID)
      if (!validId(id)) return json({ ok: false, count: 0, reason: 'bad_id' }, 400)
      return json({ ok: true, count: await countRefs(env, id) })
    }

    if (request.method !== 'POST') return json({ ok: false, reason: 'method' }, 405)

    // 与 /api/track 同一套同源校验；没有 Origin 的脚本请求不记
    const origin = request.headers.get('origin') || ''
    let originHost = ''
    let siteHost = ''
    try { originHost = new URL(origin).host } catch { /* 非法 origin */ }
    try { siteHost = new URL(env.SITE_URL).host } catch { /* 未配置 */ }
    if (!originHost || !siteHost || originHost !== siteHost) {
      return json({ ok: false, count: 0, reason: 'origin' })
    }

    let body
    try { body = await request.json() } catch { return json({ ok: false, count: 0, reason: 'body' }) }

    const id = cut(body?.id, MAX_ID)
    if (!validId(id)) return json({ ok: false, count: 0, reason: 'bad_id' }, 400)

    const sid = cut(body?.sid, 40)
    if (!/^[A-Za-z0-9_-]{16,40}$/.test(sid)) {
      return json({ ok: false, count: 0, reason: 'sid' })
    }

    if (await alreadyRef(env, id, sid)) {
      return json({ ok: true, already: true, count: await countRefs(env, id) })
    }

    const insert = await fetch(`${env.SUPABASE_URL}/rest/v1/app_events`, {
      method: 'POST',
      headers: sbHeaders(env, {
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      }),
      body: JSON.stringify([{
        sid,
        event: EVENT,
        path: `/practices/${id}`.slice(0, 200),
        props: { practice_id: id }
      }])
    })
    if (!insert.ok) return json({ ok: false, count: await countRefs(env, id) })

    return json({ ok: true, count: await countRefs(env, id) })
  } catch {
    return json({ ok: false, count: 0 })
  }
}
