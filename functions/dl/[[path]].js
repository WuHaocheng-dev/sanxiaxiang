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

/**
 * 兜底源：GitHub 仓库里的某个分支（raw.githubusercontent.com/<repo>/<branch>/<file>）。
 *
 * 为什么需要它（2026-11-05）：
 *   Release 资产只能用 REST API 创建，而 API 要 personal access token。
 *   但**推代码的 SSH 密钥是能用的**——git push 不需要 token。
 *   所以留一条「用 git 把安装包推到仓库分支」的路：
 *     发布 → git push 安装包到发布仓的 packages 分支 → 代理从这里取
 *   Release 资产拿不到时自动回退到它，两条路互为备份。
 *
 *   用 raw.githubusercontent.com 而不是 github.com/.../raw/：
 *   前者是纯 CDN 域名，边缘节点访问更稳。
 */
function fallbackBase(env) {
  const repo = String(env.DL_REPO || '').trim()
  if (!repo) return ''
  const branch = String(env.DL_BRANCH || 'packages').trim()
  return `https://raw.githubusercontent.com/${repo}/${branch}`
}

export async function onRequest(context) {
  const { request, env, params } = context

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (!['GET', 'HEAD'].includes(request.method)) return json({ error: 'method not allowed' }, 405)

  const rest = Array.isArray(params.path) ? params.path.join('/') : (params.path || '')
  const file = String(rest).replace(/^\/+/, '')
  if (!FILE_RE.test(file)) return json({ error: 'invalid file name', file }, 400)

  const bases = baseList(env)
  const fb = fallbackBase(env)
  if (!bases.length && !fb) {
    return json({ error: 'DL_BASES 未配置（应指向 GitHub Releases 的 download 目录）' }, 500)
  }
  // 主源（Release 资产）在前，兜底源（仓库分支）在后
  const allBases = fb ? [...bases, fb] : bases

  const url = new URL(request.url)
  const range = request.headers.get('range')
  const inm = request.headers.get('if-none-match')

  // 只缓存完整响应：Range 分片各取各的，混进同一 key 会互相污染
  const cache = caches.default
  const cacheKey = new Request(`${url.origin}/dl/${file}`, { method: 'GET' })

  if (!range) {
    const hit = await cache.match(cacheKey)
    if (hit) {
      /* 缓存自愈：命中了一个空响应就丢掉重新回源。
         为什么会缓存进空文件？旧版本代码把 upstream.body（stream）同时交给
         响应和 clone()，clone 拿到的是已耗尽的流，写进缓存的就是 0 字节。
         那批脏缓存不会自己过期（immutable 一年），所以这里必须显式识别并清除 ——
         否则用户拿到的是一个「HTTP 200、内容为空」的安装包，装的时候才炸。 */
      const len = Number(hit.headers.get('content-length') || 0)
      if (len > 0) {
        const res = new Response(hit.body, hit)
        res.headers.set('x-dl-cache', 'hit')
        Object.entries(CORS).forEach(([k, v]) => res.headers.set(k, v))
        return res
      }
      // 空的：删掉，回源重取
      try {
        await cache.delete(cacheKey)
      } catch { /* 删不掉就靠回源覆盖 */ }
    }
  }

  const fwd = new Headers()
  if (range) fwd.set('range', range)
  if (inm) fwd.set('if-none-match', inm)
  if (request.headers.get('if-range')) fwd.set('if-range', request.headers.get('if-range'))
  fwd.set('user-agent', 'Sanxiaxiang-Download-Proxy')

  let lastStatus = 0
  let lastDetail = ''
  for (const base of allBases) {
    const target = `${base}/${file}`
    let upstream
    try {
      /* 上游一律用 GET，即使客户端发的是 HEAD。
         踩过的坑：之前原样转发 request.method，而 GitHub raw 对 HEAD 直接回 502，
         于是「检查链接」、下载器的预探测、以及未命中缓存的文件全都会拿到 502，
         看起来像安装包挂了，其实文件好好的。头信息 GET 一样拿得到。 */
      upstream = await fetch(target, { method: 'GET', headers: fwd, redirect: 'follow' })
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

      /* HEAD 只回头看，不下货：不读 body、不写缓存。
         否则每个探测请求都会把一个 90MB+ 的安装包整块读进内存再丢掉，
         既浪费边缘节点的内存，也让「检查一下链接通不通」这种动作变得很贵。
         content-length 已经从上游抄进 out 了，探测方照样能拿到真实体积。 */
      if (request.method === 'HEAD') {
        return new Response(null, { status: 200, headers: out })
      }

      /* 必须先把 body 读成字节，再分别构造「给用户的响应」和「进缓存的副本」。
         踩过的坑：直接 `new Response(upstream.body)` 再 `res.clone()` 去写缓存 ——
         upstream.body 是一个 stream，只能被读一次。clone() 拿到的是已被耗尽的流，
         于是缓存里存进了一个 0 字节的响应（content-length: 0）。
         表现是：第一次下载「成功」，之后所有用户拿到的都是空文件，
         而且 x-dl-cache: hit，看起来一切正常 —— 直到用户装的时候才发现是坏包。
         92MB 全读进内存是可接受的（Workers 内存上限 128MB），换来的是确定性。 */
      let bytes
      try {
        bytes = await upstream.arrayBuffer()
      } catch (e) {
        lastStatus = 502
        lastDetail = `${target} → 读取响应体失败：${String(e?.message || e)}`
        continue
      }
      if (!bytes || bytes.byteLength === 0) {
        // 上游给了 200 但没内容：不当成功，继续试下一个源
        lastStatus = 502
        lastDetail = `${target} → 上游返回空内容`
        continue
      }

      const res = new Response(bytes, { status: 200, headers: out })
      // 用同一份字节写缓存，不碰 stream
      try {
        const cached = new Response(bytes, { status: 200, headers: out })
        context.waitUntil(cache.put(cacheKey, cached))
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
