// functions/api/submit-post.js
// MVP 提交入口（兼容通道）：发帖主路径为登录后客户端直写（RLS 兜底）。
// 职责：Origin 精确校验 → 限流 → JWT 身份解析（不信 body.author_id）→ 敏感词过滤（KV 热加载）
//       → 幂等去重（ignore-duplicates，不覆写已有行）→ service_role 写库。
// 部署：wrangler secret put SUPABASE_SERVICE_ROLE_KEY
// 绑定：Cloudflare Pages 项目 → Settings → Functions → 自动识别 functions/ 目录。
// 环境变量：SITE_URL / SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / RL_KV / SENSITIVE_WORDS_KV（KV namespace）

// 默认敏感词表（KV 读不到时兜底）。部署后可在 Cloudflare KV → SENSITIVE_WORDS_KV
// 里写 key=block / warn，value=JSON 数组，热更新无需重新部署。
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

  // 3. 限流（IP 每日 50 次，KV 计数）
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const day = new Date().toISOString().slice(0, 10);
  const rlKey = `rl:post:${ip}:${day}`;
  const cnt = parseInt((await env.RL_KV.get(rlKey)) || '0', 10);
  if (cnt >= 50) return json({ error: '今日提交次数已用完' }, 429);

  // 4. 解析请求体
  let body;
  try { body = await request.json(); }
  catch { return json({ error: 'bad json' }, 400); }

  // 5. 身份解析（安全修复 2026-10-29）：不再信任 body.author_id——此前任何人可传他人 uid
  //    冒名发帖（service_role 绕过 RLS）。现从 Supabase JWT 解析真实 uid；
  //    posts.author_id 为 NOT NULL，未登录直接 401（主路径为客户端直写，此入口仅兼容）。
  let authorId = null;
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
      if (user && user.id) authorId = user.id;
    } else {
      return json({ error: '登录状态无效，请重新登录' }, 401);
    }
  }
  if (!authorId) return json({ error: '需要登录后发帖' }, 401);

  // 5.5 字段校验
  const { title, content, category, theme, idempotency_key } = body;
  // images：仅允许 http(s) 或本站相对路径；拦 javascript:/data:text/html/外链脚本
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
  if (!['article','gallery','forum','resource'].includes(category)) return json({ error: 'category 非法' }, 400);
  if (theme && !['支教','调研','助农','红色寻访','其他'].includes(theme)) return json({ error: 'theme 非法' }, 400);

  // 6. 敏感词过滤：优先 KV 热加载，失败回退默认数组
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
  // MVP 一律先审后发，warn 词不做额外分支，status 固定 pending
  void warnWords;

  // 7. service_role 写库（安全修复 2026-10-29）：merge-duplicates 会按 idempotency_key
  //    整行覆写——已知他人 key 即可篡改其已发布帖子。改用 ignore-duplicates：
  //    冲突时不写入，改为回查已有行返回，幂等语义不变但杜绝覆写。
  //    Prefer: missing=merge 让 Supabase 在唯一冲突时返回已有行，不报错
  const insertRes = await fetch(`${env.SUPABASE_URL}/rest/v1/posts`, {
    method: 'POST',
    headers: {
      'apikey': env.SUPABASE_SERVICE_ROLE_KEY,
      'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      'Prefer': 'return=representation,resolution=ignore-duplicates'
    },
    body: JSON.stringify({
      title, content, category, theme, status: 'pending',
      team_name: teamName,
      contact,
      topic,
      images,
      author_id: authorId,               // 一律取 JWT 解析结果，不信任 body
      idempotency_key: idempotency_key || crypto.randomUUID()
    })
  });

  if (!insertRes.ok) {
    const detail = await insertRes.text().catch(() => '');
    // bad_words 触发器（schema §21.1）拦截时返回 422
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
      { headers: { 'apikey': env.SUPABASE_SERVICE_ROLE_KEY, 'Authorization': `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` } }
    ).then((r) => r.json());
    inserted = Array.isArray(existing) && existing.length ? existing : null;
    if (!inserted) return json({ ok: true, duplicate: true }, 200);
    return json({ ok: true, duplicate: true, post: inserted[0] }, 200);
  }

  // 8. 累加限流计数
  await env.RL_KV.put(rlKey, String(cnt + 1), { expirationTtl: 86400 });

  return json({ ok: true, post: inserted[0] }, 201);
}

// 仅放行本站相对路径或 http(s) URL；拦 javascript:/data:/vbscript:
function isSafeUrl(u) {
  if (typeof u !== 'string' || !u) return false;
  if (u.startsWith('/') && !u.startsWith('//')) return true;   // 本站相对路径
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
