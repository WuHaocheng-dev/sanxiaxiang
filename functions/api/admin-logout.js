// functions/api/admin-logout.js
// POST /api/admin-logout  清 admin_session cookie → 204。

export async function onRequest(context) {
  const { request, env } = context;

  const origin = request.headers.get('origin') || '';
  let originHost = '', siteHost = '';
  try { originHost = new URL(origin).host; } catch {}
  try { siteHost = new URL(env.SITE_URL).host; } catch {}
  if (!originHost || !siteHost || originHost !== siteHost) {
    return new Response('forbidden', { status: 403 });
  }

  if (request.method !== 'POST') return new Response('method not allowed', { status: 405 });

  const empty = 'admin_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0';
  return new Response(null, {
    status: 204,
    headers: { 'Set-Cookie': empty }
  });
}
