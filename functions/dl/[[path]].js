// functions/dl/[[path]].js
// 安装包同源下载代理：/dl/<文件名> → GitHub Releases（或任意 DL_BASES 镜像）。
//
// 为什么要绕这一层（2026-11-01）：
//   1. 安装包（Setup 90 MB / APK 19 MB）超过 Cloudflare Pages 单文件 25 MiB 上限，
//      不能直接躺在静态站里；
//   2. 国内访问 github.com 的 release 资源经常几百 KB/s 甚至直接超时，
//      但本站域名（pages.dev/自有域）是通的 —— 让 Cloudflare 边缘去取 GitHub，
//      用户只跟本站握手，出网这一段走 CF 骨干网，快且稳；
//   3. 以后换源（R2 / 对象存储 / 备用镜像）只改环境变量 DL_BASES，下载页和已安装客户端都不用动。
//
// 约定：
//   - 只放行安装包类文件名（白名单正则），避免变成开放代理被人拿去刷流量。
//   - 支持 Range / If-Range / HEAD —— 断点续传、下载器多线程、electron-updater 都靠它。
//   - 完整 GET（无 Range）进边缘缓存：同区域第二次下载直接命中，不重复回源 GitHub。
const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(exe|apk|dmg|msi|zip|7z)$/i

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, HEAD, OPTIONS',
  'access-control-allow-headers': 'range, if-range, if-none-match'
}

const json = (obj, status = 500) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS }
  })

/** 安装包几乎不变：文件名里带版本号，缓存一年；换版本就是换文件名 */
const CACHE_OK = 'public, max-age=31536000, immutable'

function baseList(env) {
  const raw = String(env.DL_BASES || env.DL_BASE || '').trim()
  return raw
    .split(/[,\s]+/)
    .map((s) => s.replace(/\/+$/, ''))
    .filter(Boolean)
}

export async function onRequest(context) {
  const { request, env, params } = context

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (!['GET', 'HEAD'].includes(request.method)) return json({ error: 'method not allowed' }, 405)

  const rest = Array.isArray(params.path) ? params.path.join('/') : (params.path || '')
  const file = String(rest).replace(/^\/+/, '')
  if (!FILE_RE.test(file)) return json({ error: 'invalid file name', file }, 400)

  const bases = baseList(env)
  if (!bases.length) return json({ error: 'DL_BASES 未配置（应指向 GitHub Releases 的 download 目录）' }, 500)

  const url = new URL(request.url)
  const range = request.headers.get('range')
  const inm = request.headers.get('if-none-match')

  // 只缓存完整响应：Range 分片各取各的，混进同一 key 会互相污染
  const cache = caches.default
  const cacheKey = new Request(`${url.origin}/dl/${file}`, { method: 'GET' })

  if (!range) {
    const hit = await cache.match(cacheKey)
    if (hit) {
      const res = new Response(hit.body, hit)
      res.headers.set('x-dl-cache', 'hit')
      Object.entries(CORS).forEach(([k, v]) => res.headers.set(k, v))
      return res
    }
  }

  const fwd = new Headers()
  if (range) fwd.set('range', range)
  if (inm) fwd.set('if-none-match', inm)
  if (request.headers.get('if-range')) fwd.set('if-range', request.headers.get('if-range'))
  fwd.set('user-agent', 'Sanxiaxiang-Download-Proxy')

  let lastStatus = 0
  let lastDetail = ''
  for (const base of bases) {
    const target = `${base}/${file}`
    let upstream
    try {
      upstream = await fetch(target, { method: request.method, headers: fwd, redirect: 'follow' })
    } catch (e) {
      lastStatus = 502
      lastDetail = `${target} → ${String(e?.message || e)}`
      continue
    }
    if (!upstream.ok && upstream.status !== 304) {
      lastStatus = upstream.status
      lastDetail = `${target} → HTTP ${upstream.status}`
      continue
    }

    const out = new Headers()
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']) {
      const v = upstream.headers.get(h)
      if (v) out.set(h, v)
    }
    Object.entries(CORS).forEach(([k, v]) => out.set(k, v))
    // 上游是 GitHub 时自带 content-disposition，可能写成 inline；统一成 attachment 并带原文件名
    const disp = upstream.headers.get('content-disposition')
    if (disp && /attachment/i.test(disp)) out.set('content-disposition', disp)
    else out.set('content-disposition', `attachment; filename="${file}"`)

    if (upstream.status === 200 && !range) {
      out.set('cache-control', CACHE_OK)
      out.set('x-dl-cache', 'miss')
      const res = new Response(upstream.body, { status: 200, headers: out })
      // 90 MB 的响应体用 waitUntil 落缓存，不阻塞当前下载
      try {
        context.waitUntil(cache.put(cacheKey, res.clone()))
      } catch { /* 缓存失败不影响下载 */ }
      return res
    }

    out.set('cache-control', range ? 'public, max-age=3600' : CACHE_OK)
    return new Response(upstream.body, { status: upstream.status, headers: out })
  }

  return json(
    {
      error: '安装包暂不可用',
      detail: lastDetail,
      hint: '先在本地跑 node scripts/publish-release.mjs 把安装包发到 GitHub Releases，或在 Cloudflare 变量里改 DL_BASES'
    },
    lastStatus === 404 ? 404 : 502
  )
}
