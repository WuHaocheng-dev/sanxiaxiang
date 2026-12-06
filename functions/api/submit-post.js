// functions/api/submit-post.js
// 兼容提交入口：发帖主路径为登录后客户端直写（RLS 兜底）。
// 职责：Origin 精确校验 → IP 限流 → JWT 身份解析（不信 body.author_id）
//       → 写入门票 can_write('content') → 24h 配额 post_quota_left()
//       → 敏感词过滤 → 用「用户自己的 JWT」写库，让 RLS 做最终裁决。
// 部署：SUPABASE_URL / SUPABASE_ANON_KEY（公开前端 key）/ SUPABASE_SERVICE_ROLE_KEY（仅用于兜底与用户校验）
// 绑定：Cloudflare Pages 项目 → Settings → Functions → 自动识别 functions/ 目录。

const DEFAULT_BLOCK = ['赌博', '色情', '违禁药', '法轮功'];
const DEFAULT_WARN  = ['加微信', '私聊'];

export async function onRequest(context) {
  const { request, env } = context;

  // 1. Origin 精确 host 校验（防 evil-你的域名.pages.dev 绕过 endsWith）
  const origin = request.headers.get('origin') || '';
  let originHost = '';
  try { originHost = new URL(origin).host; } catch { /* 非法 origin */ }
  let siteHost = '';
  try { siteHost = new URL(env.SITE_URL).host; } catch { /* 未配置 SITE_URL */ }
  if (!originHost || !siteHost || originHost !== siteHost) {
    return json({ error: 'forbidden' }, 403);
  }

  // 2. 仅接受 POST
  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return json({ error: 'not-configured' }, 503);
  }

  // 3. IP 粗限流（KV，每日 50 次）。真正的每日额度由数据库按账号判定。
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const day = new Date().toISOString().slice(0, 10);
  const rlKey = `rl:post:${ip}:${day}`;
  const cnt = parseInt((await env.RL_KV.get(rlKey)) || '0', 10);
  if (cnt >= 50) return json({ error: '今日提交次数已用完' }, 429);

  // 4. 解析请求体
  let body;
  try { body = await request.json(); }
  catch { return json({ error: 'bad json' }, 400); }

  // 5. 身份解析：不再信任 body.author_id，从 Supabase JWT 取真实 uid
  let authorId = null;
  const authHeader = request.headers.get('authorization') || '';
  const userToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  const projectKey = env.SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
  if (userToken) {
    const userRes = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: projectKey, Authorization: `Bearer ${userToken}` }
    });
    if (userRes.ok) {
      const user = await userRes.json();
      if (user && user.id) authorId = user.id;
    } else {
      return json({ error: '登录状态无效，请重新登录' }, 401);
    }
  }
  if (!authorId) return json({ error: '需要登录后发帖' }, 401);

  // 5.5 字段校验
  const { title, content, category, theme, idempotency_key } = body;
  const images = Array.isArray(body.images)
    ? body.images
        .filter((u) => typeof u === 'string' && u.length <= 500 && isSafeUrl(u))
        .slice(0, 9)
    : [];
  const teamName = typeof body.team_name === 'string' ? body.team_name.slice(0, 30) : '';
  const contact = typeof body.contact === 'string' ? body.contact.slice(0, 50) : '';
  const topic = ['筹备期', '进行中', '复盘期', '其他'].includes(body.topic) ? body.topic : '其他';
  if (!title || title.length < 4 || title.length > 100) return json({ error: 'title 长度 4-100' }, 400);
  if (!content || content.length < 1 || content.length > 20000) return json({ error: 'content 长度 1-20000' }, 400);
  if (!['article', 'gallery', 'forum', 'resource'].includes(category)) return json({ error: 'category 非法' }, 400);
  if (theme && !['支教', '调研', '助农', '红色寻访', '其他'].includes(theme)) return json({ error: 'theme 非法' }, 400);

  // 6. 写入门票 + 每日配额：直接调用数据库权威函数，避免 service_role 绕过 RLS
  const gate = await rpc(env, projectKey, userToken, 'can_write', { p_kind: 'content' });
  if (!gate.ok) return json({ error: '写权限校验暂不可用', code: 'gate_unavailable' }, 503);
  if (gate.data !== true) {
    return json({ error: '请先在个人资料里填写昵称，再发布内容', code: 'profile_incomplete' }, 403);
  }

  const quota = await rpc(env, projectKey, userToken, 'post_quota_left', {});
  if (!quota.ok) return json({ error: '发帖额度校验暂不可用', code: 'quota_unavailable' }, 503);
  if (Number(quota.data) <= 0) {
    return json({ error: '今日发帖额度已用完（认证用户 20 条/24 小时，未认证 3 条/24 小时）', code: 'quota_exhausted' }, 429);
  }

  // 7. 敏感词过滤：优先 KV 热加载，失败回退默认数组
  let blockWords = DEFAULT_BLOCK, warnWords = DEFAULT_WARN;
  try {
    if (env.SENSITIVE_WORDS_KV) {
      const kvBlock = await env.SENSITIVE_WORDS_KV.get('block');
      const kvWarn  = await env.SENSITIVE_WORDS_KV.get('warn');
      if (kvBlock) blockWords = JSON.parse(kvBlock);
      if (kvWarn)  warnWords  = JSON.parse(kvWarn);
    }
  } catch { /* KV 解析失败，用默认 */ }

  const text = (title || '') + (content || '');
  if (blockWords.some(w => text.includes(w))) {
    return json({ error: '内容包含违规词' }, 422);
  }
  // warn 词当前不改变发布状态：社区动态仍先发后审，靠人工抽检与举报下架兜底
  void warnWords;

  // 8. 用用户 JWT 写库：RLS 会再次执行 can_write / post_quota_left，
  //    即使前面的预检被并发绕过，数据库仍是最终门槛。
  //    社区动态按「先发后审」立即 published；其他兼容 category 仍进 pending。
  const status = category === 'forum' ? 'published' : 'pending';
  const insertRes = await fetch(`${env.SUPABASE_URL}/rest/v1/posts`, {
    method: 'POST',
    headers: {
      'apikey': projectKey,
      'Authorization': `Bearer ${userToken}`,
      'Content-Type': 'application/json',
      'Prefer': 'return=representation,resolution=ignore-duplicates'
    },
    body: JSON.stringify({
      title, content, category, theme, status,
      team_name: teamName,
      contact,
      topic,
      images,
      author_id: authorId,
      idempotency_key: idempotency_key || crypto.randomUUID()
    })
  });

  if (!insertRes.ok) {
    const detail = await insertRes.text().catch(() => '');
    if (insertRes.status === 401 || insertRes.status === 403) {
      return json({ error: '没有发布权限，请重新登录或完善资料', code: 'forbidden' }, 403);
    }
    if (insertRes.status === 400 && detail.includes('内容包含违规词')) {
      return json({ error: '内容包含违规词' }, 422);
    }
    return json({ error: '入库失败', detail: detail.slice(0, 300) }, 500);
  }

  let inserted = await insertRes.json();
  // ignore-duplicates 冲突时返回空数组 → 回查已有行（幂等重发场景）
  if (Array.isArray(inserted) && inserted.length === 0) {
    const key = idempotency_key || '';
    const existing = await fetch(
      `${env.SUPABASE_URL}/rest/v1/posts?idempotency_key=eq.${encodeURIComponent(key)}&select=*`,
      { headers: { apikey: projectKey, Authorization: `Bearer ${userToken}` } }
    ).then((r) => r.json());
    inserted = Array.isArray(existing) && existing.length ? existing : null;
    if (!inserted) return json({ ok: true, duplicate: true }, 200);
    return json({ ok: true, duplicate: true, post: inserted[0] }, 200);
  }

  // 9. 累加 IP 限流计数
  await env.RL_KV.put(rlKey, String(cnt + 1), { expirationTtl: 86400 });

  return json({ ok: true, post: inserted[0] }, 201);
}

async function rpc(env, projectKey, userToken, name, payload) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: projectKey,
      Authorization: `Bearer ${userToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload || {})
  });
  const data = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data };
}

// 仅放行本站相对路径或 http(s) URL；拦 javascript:/data:/vbscript:
function isSafeUrl(u) {
  if (typeof u !== 'string' || !u) return false;
  if (u.startsWith('/') && !u.startsWith('//')) return true;
  try {
    const url = new URL(u);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch { return false; }
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status, headers: { 'Content-Type': 'application/json' }
  });
}
