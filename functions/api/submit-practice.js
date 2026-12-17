// functions/api/submit-practice.js
// MVP 实践档案提交入口：与 submit-post.js 同构，写 practices 表。
// 环境变量：SITE_URL / SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / RL_KV / SENSITIVE_WORDS_KV

const DEFAULT_BLOCK = ['赌博', '色情', '违禁药', '法轮功'];

export async function onRequest(context) {
  const { request, env } = context;

  // 1. Origin 精确 host 校验
  const origin = request.headers.get('origin') || '';
  let originHost = '', siteHost = '';
  try { originHost = new URL(origin).host; } catch {}
  try { siteHost = new URL(env.SITE_URL).host; } catch {}
  if (!originHost || !siteHost || originHost !== siteHost) {
    return json({ error: 'forbidden' }, 403);
  }
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  // 2. 限流
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const day = new Date().toISOString().slice(0, 10);
  const rlKey = `rl:practice:${ip}:${day}`;
  const cnt = parseInt((await env.RL_KV.get(rlKey)) || '0', 10);
  if (cnt >= 20) return json({ error: '今日提交次数已用完' }, 429);

  let body;
  try { body = await request.json(); }
  catch { return json({ error: 'bad json' }, 400); }

  // 3. 身份解析（安全修复 2026-10-29）：不再信任 body.created_by——此前任何人可传他人 uid
  //    冒名提交档案。现从 Supabase JWT 解析真实 uid；未登录回退 null
  //    （practices.created_by 可空，保留 MVP 匿名档案提交；JWT 存在但无效则 401）。
  let createdBy = null;
  const authHeader = request.headers.get('authorization') || '';
  const userToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (userToken) {
    const userRes = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
      headers: {
        'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
        'Authorization': `Bearer ${userToken}`
      }
    });
    if (userRes.ok) {
      const user = await userRes.json();
      if (user && user.id) createdBy = user.id;
    } else {
      return json({ error: '登录状态无效，请重新登录' }, 401);
    }
  }

  // 3.5 字段长度补校验：school/team_name/location 此前无上限，单次可塞超长字符串
  const school = typeof body.school === 'string' ? body.school.trim().slice(0, 60) : '';
  const teamName = typeof body.team_name === 'string' ? body.team_name.trim().slice(0, 60) : '';
  const location = typeof body.location === 'string' ? body.location.slice(0, 200) : '';
  const title = typeof body.title === 'string' ? body.title : '';
  if (!title || title.length < 2 || title.length > 100) return json({ error: 'title 长度 2-100' }, 400);
  if (!school || !teamName) return json({ error: 'school / team_name 必填' }, 400);
  if (!['支教','调研','助农','红色寻访','其他'].includes(body.theme)) return json({ error: 'theme 非法' }, 400);
  if (body.province_code && !/^\d{6}$/.test(body.province_code)) return json({ error: 'province_code 必须 6 位数字' }, 400);
  if (body.start_date && body.end_date && body.end_date < body.start_date) {
    return json({ error: 'end_date 不能早于 start_date' }, 400);
  }

  // 4. 敏感词：KV 优先，默认兜底
  let blockWords = DEFAULT_BLOCK;
  try {
    if (env.SENSITIVE_WORDS_KV) {
      const kvBlock = await env.SENSITIVE_WORDS_KV.get('block');
      if (kvBlock) blockWords = JSON.parse(kvBlock);
    }
  } catch {}
  const text = title + school + teamName + location;   // 敏感词覆盖所有文本字段
  if (blockWords.some(w => text.includes(w))) {
    return json({ error: '内容包含违规词' }, 422);
  }

  // 5. service_role 写库（安全修复 2026-10-29）：merge-duplicates → ignore-duplicates，
  //    防止已知 idempotency_key 覆写他人/已审内容；冲突时回查已有行返回。
  const insertRes = await fetch(`${env.SUPABASE_URL}/rest/v1/practices`, {
    method: 'POST',
    headers: {
      'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
      'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      'Prefer': 'return=representation,resolution=ignore-duplicates'
    },
    body: JSON.stringify({
      title, school, team_name: teamName, theme: body.theme,
      province_code: body.province_code, city_code: body.city_code,
      county_code: body.county_code, province: body.province, city: body.city,
      location, service_target: body.service_target,
      start_date: body.start_date, end_date: body.end_date,
      duration_hours: body.duration_hours, member_count: body.member_count,
      status: 'pending',
      created_by: createdBy,             // 一律取 JWT 解析结果，不信任 body
      idempotency_key: body.idempotency_key || crypto.randomUUID()
    })
  });

  if (!insertRes.ok) {
    const detail = await insertRes.text().catch(() => '');
    return json({ error: '入库失败', detail: detail.slice(0, 300) }, 500);
  }

  let inserted = await insertRes.json();
  if (Array.isArray(inserted) && inserted.length === 0) {
    const key = body.idempotency_key || '';
    const existing = await fetch(
      `${env.SUPABASE_URL}/rest/v1/practices?idempotency_key=eq.${encodeURIComponent(key)}&select=*`,
      { headers: { 'apikey': env.SUPABASE_SERVICE_ROLE_KEY, 'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` } }
    ).then((r) => r.json());
    inserted = Array.isArray(existing) && existing.length ? existing : null;
    if (!inserted) return json({ ok: true, duplicate: true }, 200);
    return json({ ok: true, duplicate: true, practice: inserted[0] }, 200);
  }

  await env.RL_KV.put(rlKey, String(cnt + 1), { expirationTtl: 86400 });
  return json({ ok: true, practice: inserted[0] }, 201);
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status, headers: { 'Content-Type': 'application/json' }
  });
}
