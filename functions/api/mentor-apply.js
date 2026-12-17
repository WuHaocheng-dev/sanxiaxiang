// functions/api/mentor-apply.js
// 师者同行——老师/团委入驻申请的提交入口。
//
// 为什么要有这个函数（2026-12-11）：此前客户端在远端模式直接
// supabase.from('mentor_applications').insert(...)，这条路径走匿名 anon key、
// 表上 RLS 放行匿名 INSERT，等于把一个**无鉴权、无限流、无内容检查**的
// 公开写入口暴露给脚本党——两轮安全审计（11-03 / 12-03）都点名过这个口子。
// 现在提交统一收口到这里：Origin 精确校验 → IP 每日限流 → 字段/长度校验
// → 敏感词拦截 → 服务端用 anon key 落库（RLS 仍是最终裁决）。
//
// 部署：SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY + SITE_URL + RL_KV。
// 落库用 service_role：配套迁移（migrate_20261211_write_surface_lockdown.sql）已把该表的
// anon/authenticated INSERT 授权收回——函数是唯一写入口，RLS 之外不再有旁路。
// 联系方式仍只进库不回显（读取端在审核台，走个人 JWT + is_reviewer 策略）。

const DEFAULT_BLOCK = ['赌博', '色情', '违禁药', '法轮功', '代刷', '兼职加微'];

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status, headers: { 'Content-Type': 'application/json' }
  });
}

function cut(v, max) {
  const s = String(v ?? '').trim();
  return s.length > max ? s.slice(0, max) : s;
}

export async function onRequest(context) {
  const { request, env } = context;

  // 1. Origin 精确 host 校验（与 submit-post.js 同规则：防 evil-xxx.pages.dev 绕过）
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

  // 3. IP 限流（KV，每日 5 次）——申请是低频人工动作，5 次/天足够正常使用，
  //    脚本刷量一天每 IP 最多 5 条，配合表上的待审核状态不构成骚扰面。
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const day = new Date().toISOString().slice(0, 10);
  const rlKey = `rl:mentor:${ip}:${day}`;
  const cnt = parseInt((await env.RL_KV.get(rlKey)) || '0', 10);
  if (cnt >= 5) return json({ error: '今日申请次数已用完，请明日再试或直接联系平台' }, 429);

  // 4. 解析与校验（与前端同规则，前端校验只是体验，这里才是边界）
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad request' }, 400); }

  const name = cut(body?.name, 20);
  const school = cut(body?.school, 60);
  const role = cut(body?.role, 20);
  const phone = cut(body?.phone, 20).replace(/[\s-]/g, '');
  const title = cut(body?.title, 60);
  const email = cut(body?.email, 80);
  const teams_text = cut(body?.teams_text, 200);
  const note = cut(body?.note, 500);

  if (name.length < 2) return json({ error: '请填写真实姓名（至少 2 个字）' }, 400);
  if (!school) return json({ error: '请填写学校 / 单位全称' }, 400);
  if (!role) return json({ error: '请选择身份' }, 400);
  if (!/^1\d{10}$/.test(phone)) return json({ error: '请填写 11 位手机号' }, 400);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ error: '邮箱格式不正确' }, 400);
  }

  // 5. 敏感词（广告/违法引流最常落在备注和带的队伍说明里）
  const hay = `${name}|${school}|${title}|${teams_text}|${note}`.toLowerCase();
  const hit = DEFAULT_BLOCK.find((w) => hay.includes(w));
  if (hit) return json({ error: '内容包含不允许的词汇，请修改后重试' }, 400);

  // 6. 落库：service_role（表级 INSERT 已从 anon/authenticated 收回，本函数是唯一写入口）。
  //    不带 return=representation：插入后无需回读，少一次往返。
  const row = {
    name, school, role, phone,
    title: title || null,
    email: email || null,
    teams_text: teams_text || null,
    note: note || null,
    status: 'pending'
  };
  let res;
  try {
    res = await fetch(`${env.SUPABASE_URL}/rest/v1/mentor_applications`, {
      method: 'POST',
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal'
      },
      body: JSON.stringify(row)
    });
  } catch {
    return json({ error: '服务暂时不可用，请稍后重试' }, 502);
  }
  if (!res.ok) {
    // 400/404 等一律如实透传状态；细节不打给客户端（不泄漏表结构信息）
    return json({ error: '提交未成功，请稍后重试或直接联系平台' }, 500);
  }

  // 7. 累加限流计数（放在落库成功后：失败的重试不消耗额度）
  await env.RL_KV.put(rlKey, String(cnt + 1), { expirationTtl: 86400 });

  return json({ ok: true });
}
