// functions/api/admin-me.js
// GET /api/admin-me  验 admin_session cookie 的 JWT 签名与 exp。
// 有效→200 {ok:true, role:'admin'}；无效/缺失→401。
// 环境变量：ADMIN_JWT_SECRET

export async function onRequest(context) {
  const { request, env } = context;

  if (request.method !== 'GET') return json({ ok: false, error: 'method not allowed' }, 405);
  if (!env.ADMIN_JWT_SECRET) return json({ ok: false, reason: 'not-configured' }, 503);

  const cookie = request.headers.get('cookie') || '';
  const match = cookie.match(/(?:^|;\s*)admin_session=([^;]+)/);
  if (!match) return json({ ok: false, error: 'no session' }, 401);

  const jwt = match[1];
  const verified = await verifyJWT(jwt, env.ADMIN_JWT_SECRET);
  if (!verified) return json({ ok: false, error: 'invalid or expired' }, 401);

  return json({ ok: true, role: verified.role });
}

// ---- 工具：base64url decode ----
function b64urlToBuf(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

async function verifyJWT(token, secret) {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [h, p, sig] = parts;
  const data = `${h}.${p}`;

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false, ['verify']
  );
  const sigBuf = b64urlToBuf(sig);
  const ok = await crypto.subtle.verify('HMAC', key, sigBuf, enc.encode(data));
  if (!ok) return null;

  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(b64urlToBuf(p)));
  } catch { return null; }

  const now = Math.floor(Date.now() / 1000);
  if (payload.exp && payload.exp < now) return null;
  return payload;
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status, headers: { 'Content-Type': 'application/json' }
  });
}
