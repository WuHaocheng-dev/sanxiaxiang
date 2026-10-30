// functions/api/admin-login.js
// POST /api/admin-login  { token }
// 用 env.ADMIN_PANEL_TOKEN 比对；匹配后用 env.ADMIN_JWT_SECRET 自签 HMAC-SHA256 JWT，
// 写 HttpOnly Cookie admin_session。
// 环境变量：SITE_URL / ADMIN_PANEL_TOKEN / ADMIN_JWT_SECRET

const DAY = 43200; // 12h

export async function onRequest(context) {
  const { request, env } = context;

  // 1. Origin 精确 host 校验（与 submit-*.js 同模式）
  const origin = request.headers.get('origin') || '';
  let originHost = '', siteHost = '';
  try { originHost = new URL(origin).host; } catch {}
  try { siteHost = new URL(env.SITE_URL).host; } catch {}
  if (!originHost || !siteHost || originHost !== siteHost) {
    return json({ ok: false, error: 'forbidden' }, 403);
  }

  if (request.method !== 'POST') return json({ ok: false, error: 'method not allowed' }, 405);

  // 2. IP 限流：每 IP 每小时 10 次登录尝试，防爆破
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const hour = new Date().toISOString().slice(0, 13); // UTC 小时桶
  const rlKey = `rl:admin-login:${ip}:${hour}`;
  if (env.RL_KV) {
    const cnt = parseInt((await env.RL_KV.get(rlKey)) || '0', 10);
    if (cnt >= 10) return json({ ok: false, error: 'too many attempts' }, 429);
  }

  // 3. 未配置 token → 503，前端据此走演示模式
  if (!env.ADMIN_PANEL_TOKEN || !env.ADMIN_JWT_SECRET) {
    return json({ ok: false, reason: 'not-configured' }, 503);
  }

  // 4. 解析 body
  let body;
  try { body = await request.json(); }
  catch { return json({ ok: false, error: 'bad json' }, 400); }

  // 5. 常量时间比对 token（失败也计数）
  const matched = await timingSafeEqual(body.token || '', env.ADMIN_PANEL_TOKEN);
  if (env.RL_KV) {
    const cnt = parseInt((await env.RL_KV.get(rlKey)) || '0', 10);
    await env.RL_KV.put(rlKey, String(cnt + 1), { expirationTtl: 3600 });
  }
  if (!matched) {
    return json({ ok: false, error: 'invalid token' }, 401);
  }

  // 5. 自签 JWT
  const now = Math.floor(Date.now() / 1000);
  const jwt = await signJWT({
    sub: 'admin',
    role: 'admin',
    iat: now,
    exp: now + DAY
  }, env.ADMIN_JWT_SECRET);

  // 6. 写 Cookie
  const cookie = `admin_session=${jwt}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${DAY}`;
  return new Response(JSON.stringify({ ok: true, role: 'admin' }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Set-Cookie': cookie
    }
  });
}

// ---- 工具：base64url ----
function b64url(buf) {
  const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf;
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function signJWT(payload, secret) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const enc = new TextEncoder();
  const h = b64url(enc.encode(JSON.stringify(header)));
  const p = b64url(enc.encode(JSON.stringify(payload)));
  const data = `${h}.${p}`;
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return `${data}.${b64url(sig)}`;
}

async function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  const enc = new TextEncoder();
  const bufA = enc.encode(a);
  const bufB = enc.encode(b);
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) diff |= bufA[i] ^ bufB[i];
  return diff === 0;
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status, headers: { 'Content-Type': 'application/json' }
  });
}
