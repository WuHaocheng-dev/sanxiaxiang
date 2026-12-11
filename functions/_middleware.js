/**
 * 站点访问门禁：在 Cloudflare Pages 边缘做 HTTP Basic Auth。
 *
 * 目的：把“站点本身”锁成私密，而不是只把 GitHub 仓库设为 private。
 * 只要 Pages 项目环境变量里配置了 SITE_BASIC_USER / SITE_BASIC_PASS，
 * 所有页面、静态资源和同源接口都会先要求登录；未配置时自动放行，
 * 方便本地预览和以后正式公开时直接删掉这两个变量。
 *
 * 注意：这是访问门禁，不是数据库级权限。Supabase 的 anon key 仍在前端，
 * 真正的数据权限由 RLS 决定；若要连数据也完全不可被匿名读取，需要同时收紧 RLS。
 */
export async function onRequest(context) {
  const { request, next, env } = context
  const user = env.SITE_BASIC_USER
  const pass = env.SITE_BASIC_PASS

  // 未配置口令时不锁站，避免部署环境缺变量导致整站不可用
  if (!user || !pass) return next()

  const header = request.headers.get('Authorization') || ''
  if (header.startsWith('Basic ')) {
    try {
      const decoded = atob(header.slice(6))
      const idx = decoded.indexOf(':')
      const inputUser = idx >= 0 ? decoded.slice(0, idx) : ''
      const inputPass = idx >= 0 ? decoded.slice(idx + 1) : ''
      if (inputUser === user && inputPass === pass) return next()
    } catch {
      // 非法 Base64 按未认证处理
    }
  }

  return new Response('需要访问口令', {
    status: 401,
    headers: {
      'WWW-Authenticate': 'Basic realm="XiangTuQingXing", charset="UTF-8"',
      'Cache-Control': 'no-store',
      'Content-Type': 'text/plain; charset=utf-8'
    }
  })
}
