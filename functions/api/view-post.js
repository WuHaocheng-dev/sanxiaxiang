// functions/api/view-post.js
// POST /api/view-post  { id }
// service role 调 RPC bump_views(id)，仅对 status='published' 帖 views+1。
// 无鉴权、无限流（轻量埋点）。
// 环境变量：SITE_URL / SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY
// 依赖：schema.sql §20.6.4 创建的 public.bump_views(p_id bigint)

export async function onRequest(context) {
  const { request, env } = context;

  // Origin 精确 host 比对
  const origin = request.headers.get('origin') || '';
  let originHost = '', siteHost = '';
  try { originHost = new URL(origin).host; } catch {}
  try { siteHost = new URL(env.SITE_URL).host; } catch {}
  if (!originHost || !siteHost || originHost !== siteHost) {
    return new Response('forbidden', { status: 403 });
  }
  if (request.method !== 'POST') return new Response('method not allowed', { status: 405 });

  // 安全修复 2026-10-29：补 IP 限流（每 IP 每小时 60 次），防循环刷浏览量。
  // 未绑定 RL_KV 时降级放行（与 admin-login 同模式），仅埋点场景可接受。
  if (env.RL_KV) {
    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    const hour = new Date().toISOString().slice(0, 13);
    const rlKey = `rl:view:${ip}:${hour}`;
    const cnt = parseInt((await env.RL_KV.get(rlKey)) || '0', 10);
    if (cnt >= 60) return new Response('too many requests', { status: 429 });
    await env.RL_KV.put(rlKey, String(cnt + 1), { expirationTtl: 3600 });
  }

  let body;
  try { body = await request.json(); }
  catch { return new Response('bad json', { status: 400 }); }

  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) return new Response('bad id', { status: 400 });

  await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/bump_views`, {
    method: 'POST',
    headers: {
      'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
      'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ p_id: id })
  });

  return new Response(null, { status: 204 });
}
