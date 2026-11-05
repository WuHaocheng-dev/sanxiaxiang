// functions/sb/[[path]].js
// Supabase 同源反代：把 /sb/* 原样转发到 SUPABASE_URL/*。
//
// 为什么需要它（2026-11-01）：
//   国内多数网络对 *.supabase.co 做了 SNI 阻断 —— TCP 能连上，TLS 握手中途被 RST，
//   浏览器表现就是「一直转圈 / 登录没反应 / 图片裂开」。而本站域名（pages.dev 或自有域）
//   可以正常访问，于是把 Supabase 藏到同源路径下，绕开域名级阻断。
//   顺带的好处：① 免跨域，CSP 不用再放行 supabase.co；② 登录态与站点同源，减少一次 preflight；
//   ③ 以后换 Supabase 项目/区域，前端不用重新打包。
//
// 约定：
//   - 只做透传，不改业务语义；apikey / Authorization 头原样带给 Supabase。
//   - 允许的路径前缀白名单，避免变成任意 URL 的开放代理。
//   - 响应回写 CORS（ACAO=*），让 Capacitor / Electron 这类非同源壳子也能复用同一入口。
//     （不带 cookie，靠 Authorization 头，所以 * 是安全的。）
const ALLOW = ['auth/v1', 'rest/v1', 'storage/v1', 'realtime/v1', 'functions/v1']

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info, x-supabase-api-version, accept-profile, content-profile, prefer, range, x-upsert',
  'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'access-control-expose-headers': 'content-range, x-supabase-api-version',
  'access-control-max-age': '86400'
}

/** 不转发给上游的请求头：CF 注入的连接级头 + 由 fetch 自己管理的头 */
const DROP_REQ = [
  'host', 'cf-connecting-ip', 'cf-ipcountry', 'cf-ray', 'cf-visitor', 'cf-worker',
  'x-forwarded-proto', 'x-forwarded-for', 'x-real-ip', 'connection', 'content-length'
]

/** 不能回写给浏览器的响应头：fetch 已解压，再带 content-encoding 会乱码 */
const DROP_RES = ['content-encoding', 'content-length', 'transfer-encoding', 'connection']

const json = (obj, status = 500) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS }
  })

export async function onRequest(context) {
  const { request, env, params } = context

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })

  const base = String(env.SUPABASE_URL || '').replace(/\/+$/, '')
  if (!base) return json({ error: 'SUPABASE_URL 未配置' }, 500)

  const rest = Array.isArray(params.path) ? params.path.join('/') : (params.path || '')
  const clean = String(rest).replace(/^\/+/, '')
  if (!ALLOW.some((p) => clean === p || clean.startsWith(p + '/'))) {
    return json({ error: 'unsupported supabase path', path: clean }, 404)
  }

  const url = new URL(request.url)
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
    return json({ error: 'upstream unreachable', detail: String(e?.message || e) }, 502)
  }

  const out = new Headers(res.headers)
  DROP_RES.forEach((h) => out.delete(h))
  Object.entries(CORS).forEach(([k, v]) => out.set(k, v))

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
