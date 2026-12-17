// functions/sb/[[path]].js
// Supabase 同源反代：把 /sb/* 转发到 SUPABASE_URL/*。
//
// 为什么需要它（2026-11-01）：
//   国内多数网络对 *.supabase.co 做了 SNI 阻断 —— TCP 能连上，TLS 握手中途被 RST，
//   浏览器表现就是「一直转圈 / 登录没反应 / 图片裂开」。而本站域名（pages.dev 或自有域）
//   可以正常访问，于是把 Supabase 藏到同源路径下，绕开域名级阻断。
//   顺带的好处：① 免跨域，CSP 不用再放行 supabase.co；② 登录态与站点同源，减少一次 preflight；
//   ③ 以后换 Supabase 项目/区域，前端不用重新打包。
//
// 安全边界（2026-12-07 收紧）：
//   - 只做透传，不改业务语义；apikey / Authorization 头原样带给 Supabase。
//   - 只代理 auth / rest / storage / realtime 四个前缀，并进一步限制子路径与方法；
//     functions/v1 没有前端调用，直接不开放。
//   - 浏览器跨域只允许同源 Origin，以及 SITE_ORIGINS（逗号分隔）里显式列出的域名。
//     不再回写 ACAO=*；无 Origin 的服务端请求（脚本/CI）不涉及 CORS，照常放行。
//   - 原生壳（Capacitor）若需要走这个反代，把它的精确 origin 加进 SITE_ORIGINS，
//     Electron 桌面端默认直连 Supabase，不依赖此入口。

const ROUTES = [
  {
    prefix: 'auth/v1',
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    // 管理端接口只应由服务端调用，不允许从浏览器经反代触达
    block: ['admin']
  },
  {
    prefix: 'rest/v1',
    methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    // 运维/提权类 RPC 即使 ACL 配错，也不允许经公网反代调用
    block: [
      'rpc/archive_stale_rejected',
      'rpc/purge_old_notifications',
      'rpc/purge_rejected_archive',
      'rpc/bump_views',
      'rpc/create_school_email_code',
      'rpc/record_ai_screen'
    ]
  },
  {
    prefix: 'storage/v1',
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    // 客户端只用到对象读写与图片渲染，不开放 bucket 管理
    only: ['object', 'render']
  },
  {
    prefix: 'realtime/v1',
    methods: ['GET', 'OPTIONS']
  }
]

const CORS_HEADERS =
  'authorization, apikey, content-type, x-client-info, x-supabase-api-version, ' +
  'accept-profile, content-profile, prefer, range, x-upsert, cache-control'
const CORS_EXPOSE = 'content-range, x-supabase-api-version'

/** 不转发给上游的请求头：CF 注入的连接级头 + 由 fetch 自己管理的头 */
const DROP_REQ = [
  'host', 'cf-connecting-ip', 'cf-ipcountry', 'cf-ray', 'cf-visitor', 'cf-worker',
  'x-forwarded-proto', 'x-forwarded-for', 'x-real-ip', 'connection', 'content-length'
]

/** 不能回写给浏览器的响应头：fetch 已解压，再带 content-encoding 会乱码 */
const DROP_RES = ['content-encoding', 'content-length', 'transfer-encoding', 'connection']

function normalizeOrigin(value) {
  try {
    return new URL(String(value).trim()).origin
  } catch {
    return ''
  }
}

function allowedOrigins(env) {
  return String(env.SITE_ORIGINS || '')
    .split(',')
    .map(normalizeOrigin)
    .filter(Boolean)
}

/** 同源，或 SITE_ORIGINS 显式白名单；无 Origin 的脚本/CI 请求不属于 CORS 范畴 */
function originAllowed(env, requestUrl, origin) {
  if (!origin) return true
  return origin === requestUrl.origin || allowedOrigins(env).includes(origin)
}

function applyCors(headers, origin, methods) {
  const vary = headers.get('vary') || ''
  if (!/\borigin\b/i.test(vary)) headers.set('vary', vary ? `${vary}, Origin` : 'Origin')
  if (origin) headers.set('access-control-allow-origin', origin)
  if (methods) headers.set('access-control-allow-methods', methods)
  headers.set('access-control-allow-headers', CORS_HEADERS)
  headers.set('access-control-expose-headers', CORS_EXPOSE)
  headers.set('access-control-max-age', '86400')
}

function json(obj, status, origin, extra = {}) {
  const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  applyCors(headers, origin)
  for (const [k, v] of Object.entries(extra)) headers.set(k, v)
  return new Response(JSON.stringify(obj), { status, headers })
}

/** 匹配前缀，并检查子路径限制 / 禁用清单 */
function matchRoute(clean) {
  for (const route of ROUTES) {
    if (clean !== route.prefix && !clean.startsWith(route.prefix + '/')) continue
    const rest = clean.slice(route.prefix.length).replace(/^\/+/, '')

    if (route.only && !route.only.some((p) => rest === p || rest.startsWith(p + '/'))) {
      return { error: 404, message: `unsupported ${route.prefix} subpath` }
    }
    if (route.block && route.block.some((p) => rest === p || rest.startsWith(p + '/'))) {
      return { error: 403, message: `${route.prefix} path is not proxied` }
    }
    return { route, rest }
  }
  return { error: 404, message: 'unsupported supabase path' }
}

export async function onRequest(context) {
  const { request, env, params } = context
  const url = new URL(request.url)
  const origin = request.headers.get('origin') || ''

  if (!originAllowed(env, url, origin)) {
    return json({ error: 'origin not allowed' }, 403, '')
  }

  const rest = Array.isArray(params.path) ? params.path.join('/') : (params.path || '')
  const clean = String(rest).replace(/^\/+/, '')
  const matched = matchRoute(clean)

  if (request.method === 'OPTIONS') {
    if (matched.error) return json({ error: matched.message }, matched.error, origin)
    if (!matched.route.methods.includes('OPTIONS')) {
      return json({ error: 'method not allowed' }, 405, origin, { allow: matched.route.methods.join(', ') })
    }
    const headers = new Headers()
    applyCors(headers, origin, matched.route.methods.join(', '))
    const requested = request.headers.get('access-control-request-headers')
    if (requested) headers.set('access-control-allow-headers', requested)
    return new Response(null, { status: 204, headers })
  }

  if (matched.error) return json({ error: matched.message, path: clean }, matched.error, origin)
  if (!matched.route.methods.includes(request.method)) {
    return json({ error: 'method not allowed' }, 405, origin, { allow: matched.route.methods.join(', ') })
  }

  const base = String(env.SUPABASE_URL || '').replace(/\/+$/, '')
  if (!base) return json({ error: 'SUPABASE_URL 未配置' }, 500, origin)

  const target = `${base}/${clean}${url.search}`

  const headers = new Headers(request.headers)
  DROP_REQ.forEach((h) => headers.delete(h))
  // Supabase Auth 会拿 Origin/Referer 做跳转白名单校验，这里统一改写成源站，
  // 保证「站点域名被拦/换成自定义域」时重置密码链接依然指向正确位置。
  if (headers.has('origin')) headers.set('origin', base)
  if (headers.has('referer')) {
    try {
      const r = new URL(headers.get('referer'))
      headers.set('referer', base + r.pathname + r.search)
    } catch {
      headers.delete('referer')
    }
  }

  const init = { method: request.method, headers, redirect: 'manual' }
  if (!['GET', 'HEAD'].includes(request.method)) {
    init.body = request.body
    init.duplex = 'half'
  }

  let res
  try {
    res = await fetch(target, init)
  } catch (e) {
    return json({ error: 'upstream unreachable', detail: String(e?.message || e) }, 502, origin)
  }

  const out = new Headers(res.headers)
  DROP_RES.forEach((h) => out.delete(h))
  applyCors(out, origin, matched.route.methods.join(', '))

  // 存储对象的安全兜底：反代让 Supabase Storage 文件变成了「本站同源内容」。
  // 如果放任 text/html、SVG、JS 直接打开，任何能上传的账号都能在站点 origin 下拿到执行上下文
  // （读 localStorage 里的登录态 = 存储型 XSS）。图片/视频/音频/PDF 正常渲染不受影响，
  // 其余类型一律降级成下载，并给直链访问套一个 sandbox CSP（对 <img>/<video> 子资源无影响）。
  if (clean.startsWith('storage/v1/')) {
    out.set('x-content-type-options', 'nosniff')
    out.set('content-security-policy', "sandbox; default-src 'none'")
    const ct = String(out.get('content-type') || '').toLowerCase()
    const safeType = /^(image\/(jpeg|png|webp|gif|avif)|video\/|audio\/|application\/pdf|application\/octet-stream)/.test(ct)
    if (ct && !safeType) {
      out.set('content-type', 'application/octet-stream')
      out.set('content-disposition', 'attachment')
    }
  }

  // 上游返回的绝对跳转（邮件里的 action_link、storage 直链等）改写成同源路径，
  // 否则浏览器跟着 Location 又回到被阻断的 supabase.co。
  const loc = out.get('location')
  if (loc && loc.startsWith(base)) {
    out.set('location', `${url.origin}/sb${loc.slice(base.length)}`)
  }
  // Set-Cookie 里若带 Domain=xxx.supabase.co 会被浏览器拒绝，统一去掉 Domain 属性
  const cookie = out.get('set-cookie')
  if (cookie && /domain=/i.test(cookie)) {
    out.set('set-cookie', cookie.replace(/;\s*domain=[^;]+/gi, ''))
  }

  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out })
}
