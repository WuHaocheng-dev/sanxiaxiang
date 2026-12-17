/**
 * services 内部共享层（不要被 api.js 的 glob 收集，也不要被页面组件直接 import）
 * 职责：
 *  - 判断远端/本地双模式并按需创建 supabase 客户端
 *  - 容错加载 src/data/*.json（文件缺失/为空时返回默认值，页面不报错）
 *  - 统一的 remoteOrLocal 异步桥
 */
import { createClient } from '@supabase/supabase-js'
import bus from '../utils/bus.js'

const RAW_SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '')
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || ''

/** 同源反代路径（Cloudflare Pages Functions：functions/sb/[[path]].js） */
const PROXY_PATH = '/sb'
/** 离线壳（Capacitor / Electron）用的绝对反代地址，可留空表示直连 */
const PROXY_BASE = (import.meta.env.VITE_SUPABASE_PROXY_BASE || '').replace(/\/+$/, '')

/* -------- 接入通道选择：默认同源反代，直连加速需显式开启 -------- */

const isHttp = typeof location !== 'undefined' && /^https?:$/.test(location.protocol)
const isLoopback =
  isHttp && /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/.test(location.hostname)
// 注意：@capacitor/core 在纯浏览器里也会往 window 挂一个 Capacitor 对象，
// 所以不能用 `!!window.Capacitor` 判断「是不是装了 App」——那会把网页误判成原生壳，
// 直接走回 supabase.co（国内就是 TLS 被 RST）。必须问 isNativePlatform()。
const CAP = typeof window !== 'undefined' ? window.Capacitor : null
const IS_NATIVE = Boolean(
  CAP && (typeof CAP.isNativePlatform === 'function' ? CAP.isNativePlatform() : CAP.isNative)
)
const PROXY_OFF = import.meta.env.VITE_SUPABASE_PROXY === 'off'

/** 浏览器网页可用的同源反代地址；本地 dev / 原生壳没有 */
const WEB_PROXY = isHttp && !isLoopback && !PROXY_OFF ? `${location.origin}${PROXY_PATH}` : ''

/**
 * 通道策略：
 *   auto  —— 生产网页。默认直接走同源 /sb 反代，不探测、不直连 supabase.co。
 *            只有显式设 VITE_NET_PREFER_DIRECT=1 时才先探测一次直连：
 *            带 apikey 的 /auth/v1/health 返回 2xx 才走直连，否则回落到反代。
 *   fixed —— 本地 dev / 原生壳 / 显式关闭反代。地址写死，不探测。
 *
 * 2026-11-06 改回「反代优先」：
 *   11-03 引入的直连优先确实更快（实测中位 741ms vs 反代 1753ms），但 health
 *   端点不带 apikey 会返回 401，旧判据「任何 HTTP 响应都算通」把它当成直连可用，
 *   于是在国内被 SNI 阻断的网络里仍会选直连 —— 随后真实请求 TLS RST，
 *   控制台刷 ERR_CONNECTION_RESET，登录/列表时好时坏（11-04~11-06 冒烟连续复现）。
 *   站点做 /sb 反代本来就是为了绕阻断，速度优势不值得拿可用性换。
 *   海外或线路稳定的环境仍可显式开 VITE_NET_PREFER_DIRECT=1 走加速通道。
 */
const PREFER_DIRECT = import.meta.env.VITE_NET_PREFER_DIRECT === '1'
const ENGINE = WEB_PROXY ? 'auto' : 'fixed'
const FIXED_BASE = IS_NATIVE || !isHttp ? PROXY_BASE || RAW_SUPABASE_URL : RAW_SUPABASE_URL

/** 可用的同源/绝对反代地址；空串表示没有反代可用 */
export const PROXY_URL = ENGINE === 'auto' ? WEB_PROXY : IS_NATIVE || !isHttp ? PROXY_BASE : ''

/** 当前实际通道：'direct' | 'proxy'。未开启直连探测时一开始就是 proxy，没有 'unknown' 等待 */
let channel = ENGINE === 'auto'
  ? (PREFER_DIRECT ? 'unknown' : 'proxy')
  : FIXED_BASE === PROXY_BASE && PROXY_BASE ? 'proxy' : 'direct'

/**
 * supabase-js 用的 base 固定写成直连地址：
 * 真正的切换发生在 resilientFetch 里（把 URL 前缀换成反代地址），
 * 这样不用重建 client，也不会丢掉已登录的会话。
 */
export const SUPABASE_URL = ENGINE === 'auto' ? RAW_SUPABASE_URL : FIXED_BASE
export const isRemoteMode = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)

/** 给图片/媒体用的地址（同步返回，必须能立刻拼出 src） */
export function assetBase() {
  if (channel === 'direct') return RAW_SUPABASE_URL
  // 'proxy' 或还没探测出结果：优先同源反代 —— 站点自己可达，反代一定可达
  return PROXY_URL || RAW_SUPABASE_URL
}

/* ---------------- 探测 ---------------- */

const PROBE_TIMEOUT = 4000
const OP_TIMEOUT = 30000
let probePromise = null

async function reachable(url, ms, headers = {}) {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), ms)
  try {
    // 只认 2xx，且探测要带 apikey：401/404 只说明对面回了话，
    // 不能证明真实业务请求可用（11-04~11-06 就是被 health 的 401 骗过去走了直连）。
    const r = await fetch(url, { method: 'GET', headers, signal: ctl.signal, cache: 'no-store' })
    return r.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/** 探测并定下通道。多处并发调用共享同一个 promise，不会重复打。 */
export function warmUpNet() {
  if (!PREFER_DIRECT || ENGINE !== 'auto' || probePromise) return probePromise || Promise.resolve(channel)
  probePromise = (async () => {
    const t0 = Date.now()
    const ok = await reachable(`${RAW_SUPABASE_URL}/auth/v1/health`, PROBE_TIMEOUT, { apikey: SUPABASE_ANON_KEY })
    channel = ok ? 'direct' : 'proxy'
    if (ok) {
      console.info(`[net] 直连 Supabase 可用（探测 ${Date.now() - t0}ms），走直连`)
    } else {
      console.info(`[net] 直连 Supabase 不通（探测 ${Date.now() - t0}ms），改走同源反代`)
    }
    return channel
  })()
  return probePromise
}

/* ---------------- 带超时与降级的 fetch ---------------- */

function isConnError(e) {
  if (!e) return false
  if (e.name === 'TypeError') return true // fetch 连接层失败（RST / DNS / 断网）
  return /failed to fetch|networkerror|load failed|err_connection/i.test(String(e.message || ''))
}
function isTimeout(e) {
  return e?.name === 'AbortError' || e?.name === 'TimeoutError'
}

/** 把请求地址前缀从直连换成反代（Request / string 两种入参都支持） */
function toProxy(input, proxy) {
  if (typeof input === 'string') return input.replace(RAW_SUPABASE_URL, proxy)
  if (input && typeof input.url === 'string') {
    const u = input.url.replace(RAW_SUPABASE_URL, proxy)
    try {
      return new Request(u, input)
    } catch {
      return u
    }
  }
  return input
}

async function fetchWithTimeout(input, init = {}, ms) {
  const ctl = new AbortController()
  const outer = init?.signal
  let onOuter
  if (outer) {
    if (outer.aborted) ctl.abort()
    else {
      onOuter = () => ctl.abort()
      outer.addEventListener('abort', onOuter, { once: true })
    }
  }
  const timer = setTimeout(() => {
    const err = new DOMException('network timeout', 'TimeoutError')
    ctl.abort(err)
  }, ms)
  try {
    return await fetch(input, { ...init, signal: ctl.signal })
  } finally {
    clearTimeout(timer)
    if (onOuter) outer.removeEventListener('abort', onOuter)
  }
}

/**
 * supabase-js 的 fetch 入口。
 *
 * 行为：
 *   1. 非 Supabase 地址（例如直接上传到第三方）原样放行，不改写；
 *   2. 通道未定时先等探测结果（并发共享同一个探测）；
 *   3. 直连失败且判定为「连接层失败」→ 永久切到反代并重试一次；
 *   4. 反代失败 → 默认网页只在反代上重试幂等请求，不回退直连
 *      （回退直连只给显式开启加速的网页与原生壳，详见下方注释）。
 *
 * 安全性：写请求（POST/PATCH/DELETE）只在「连接层失败」时重试 ——
 * 那种失败发生在 TLS 阶段，请求根本没到服务器，重试不会造成重复写入；
 * 若是超时（可能已经写进去了）则不重试，交给上层报错，避免重复提交。
 */
export async function resilientFetch(input, init = {}) {
  const url = typeof input === 'string' ? input : input?.url || String(input || '')
  if (!url.startsWith(RAW_SUPABASE_URL) || !PROXY_URL) return fetch(input, init)

  if (channel === 'unknown') await warmUpNet()

  const method = String(init?.method || input?.method || 'GET').toUpperCase()
  const idempotent = method === 'GET' || method === 'HEAD'

  if (channel === 'proxy') {
    try {
      return await fetchWithTimeout(toProxy(input, PROXY_URL), init, OP_TIMEOUT)
    } catch (e) {
      const retryable = isConnError(e) || (idempotent && isTimeout(e))
      if (!retryable) throw e
      /**
       * 生产网页的默认通道是同源 /sb，它存在的理由就是国内直连 supabase.co 会被 SNI 阻断。
       * 11-22 冒烟暴露出这里的老逻辑：链路一抖就把 channel 永久切成 direct，
       * 于是原本「零直连」的站点开始刷 supabase.co 的 ERR_CONNECTION_RESET。
       * 所以默认网页只允许在反代上重试（且仅幂等请求），绝不回退直连；
       * 只有显式开了 VITE_NET_PREFER_DIRECT=1（海外/稳定线路）或原生壳固定通道时，
       * 才保留原样的双通道互备。
       */
      if (ENGINE === 'auto' && !PREFER_DIRECT) {
        if (!idempotent) throw e
        console.warn('[net] 反代读取失败，原通道重试一次：', e?.message || e)
        return fetchWithTimeout(toProxy(input, PROXY_URL), init, OP_TIMEOUT)
      }
      channel = 'direct'
      console.warn('[net] 反代不可用，回退直连：', e?.message || e)
      return fetchWithTimeout(input, init, OP_TIMEOUT)
    }
  }

  // channel === 'direct'
  try {
    return await fetchWithTimeout(input, init, OP_TIMEOUT)
  } catch (e) {
    const retryable = isConnError(e) || (idempotent && isTimeout(e))
    if (!retryable) throw e
    channel = 'proxy'
    console.warn('[net] 直连中断，改走同源反代：', e?.message || e)
    return fetchWithTimeout(toProxy(input, PROXY_URL), init, OP_TIMEOUT)
  }
}


/**
 * 把历史数据里存的绝对 supabase.co 资源地址改写成当前接入地址。
 * 早期上传的帖子图片在库里存的是 https://<ref>.supabase.co/storage/v1/...，
 * 国内直接渲染会被 SNI 阻断 + 被 CSP 拦；改写成当前通道地址即可加载。
 */
export function rewriteRemoteUrl(url) {
  if (typeof url !== 'string' || !url) return url
  if (!/^https?:\/\/[^/]*supabase\.(co|in)\//i.test(url)) return url
  try {
    const u = new URL(url)
    return `${assetBase()}${u.pathname}${u.search}`
  } catch {
    return url
  }
}

export const supabase = isRemoteMode
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { fetch: resilientFetch }
    })
  : null

/* ---------------- 登录态：一次读取，全站复用 ---------------- */

/**
 * 缓存的当前用户。
 *
 * 为什么要缓存：`supabase.auth.getUser()` 是**一次真实的网络请求**（GET /auth/v1/user）。
 * 全站 23 处调它取 uid，每个写操作于是都多一次往返 —— 反代 1.7s 的中位延迟下，
 * 「点赞」这种一次点击的动作要等 3 秒以上，用户体感就是「点了没反应」。
 *
 * 而 RLS 校验的是请求头里的 JWT，不是这个接口，所以「从我自己的会话里取 uid」
 * 完全等价，且读的是 localStorage，0 延迟。真正需要服务端确认 token 有效的场景
 * （改密码、注销）仍然会走原来的接口。
 */
let cachedUser
async function currentUser() {
  if (!supabase) return null
  if (cachedUser !== undefined) return cachedUser
  try {
    const { data } = await supabase.auth.getSession()
    cachedUser = data?.session?.user || null
  } catch {
    cachedUser = null
  }
  return cachedUser
}

if (supabase) {
  // 登录 / 登出 / token 刷新时同步缓存
  supabase.auth.onAuthStateChange((_evt, session) => {
    cachedUser = session?.user || null
  })
  // 把 getUser() 接到缓存上：调用方一行都不用改
  const realGetUser = supabase.auth.getUser.bind(supabase.auth)
  supabase.auth.getUser = async (jwt) => {
    // 显式传 jwt 的调用（校验别人的 token）仍然走服务端
    if (jwt) return realGetUser(jwt)
    const user = await currentUser()
    if (user) return { data: { user }, error: null }
    return realGetUser()
  }
}

/** 当前登录用户 id（拿不到返回空串）。写操作统一用这个，别再单独打一次 getUser。 */
export async function authUid() {
  const u = await currentUser()
  return u?.id || ''
}

/**
 * 强制改写走反代的地址；拿不到就返回空串。
 * 图片加载失败时用这个做第二次尝试：直连明明可用、偏偏这张图裂了，
 * 或者探测时直连通、之后运营商开始阻断——两条路都兜一下。
 */
export function forceProxyUrl(url) {
  if (!PROXY_URL || typeof url !== 'string') return ''
  if (!/^https?:\/\/[^/]*supabase\.(co|in)\//i.test(url)) return ''
  try {
    const u = new URL(url)
    return `${PROXY_URL}${u.pathname}${u.search}`
  } catch {
    return ''
  }
}


// ---------- 容错数据加载 ----------
/* 种子数据装载策略（性能优化 2026-12-11）：
   此前用 eager glob 把 src/data 下所有 JSON 打进主入口包（约 100KB 原始体、
   gzip 约 25–30KB），而线上远端模式下这些种子基本只在「读失败兜底 / 演示模式」才用到，
   等于让每个真实用户首屏都白下这批数据。
   现在改为懒加载：只有 regions.json 保持同步（省份筛选用 provinceIndex() 需要同步数据），
   其余一律按需 import —— 演示模式在 mount 前 await 加载完，远端模式后台静默加载，
   首屏入口包因此瘦身，且失败了也只是回到「空列表 + 离线横幅」，不会白屏。 */
const EAGER_SEEDS = new Set(['regions'])
const loaded = {}
const allSeedModules = import.meta.glob('../data/*.json')
const eagerSeedModules = import.meta.glob('../data/regions.json', { eager: true })
const seedKey = (path) => path.replace(/^.*\//, '').replace(/\.json$/, '')
Object.entries(eagerSeedModules).forEach(([path, mod]) => {
  const key = seedKey(path)
  if (EAGER_SEEDS.has(key)) loaded[key] = mod?.default ?? mod
})
let _seedsPromise = null
/** 懒加载其余种子数据（幂等，重复调用复用同一 Promise） */
export function loadSeeds() {
  if (_seedsPromise) return _seedsPromise
  _seedsPromise = Promise.all(
    Object.entries(allSeedModules)
      .filter(([path]) => !EAGER_SEEDS.has(seedKey(path)))
      .map(async ([path, importer]) => {
        const mod = await importer()
        loaded[seedKey(path)] = mod?.default ?? mod
      })
  ).catch((e) => {
    console.warn('[seeds] 种子数据加载失败，按空数据兜底：', e?.message || e)
  })
  return _seedsPromise
}

/**
 * 容错读取本地数据文件。
 * @param {string} key 数据文件名（不含扩展名），如 'articles'
 * @param {any} fallback 文件缺失/为空时的默认值，列表类传 []，对象类传 {}
 */
export function getData(key, fallback) {
  const v = loaded[key]
  if (v === undefined || v === null) return fallback
  if (Array.isArray(fallback) && !Array.isArray(v)) return fallback
  return v
}

const delay = (ms = 200) => new Promise((r) => setTimeout(r, ms))

/**
 * 关键词清洗：PostgREST 的 or=(...)/ilike 过滤器里 `,` `(` `)` 是语法字符，`%` `_` 是通配符。
 * 用户随手输入「支教,调研」会把整条查询拼坏（接口 400 → 列表直接空），
 * 输入 `%` 又变成「匹配一切」。这里统一去语法字符、把通配符转义成字面量，并限制长度。
 */
export function sanitizeKeyword(raw, max = 50) {
  return String(raw ?? '')
    .replace(/[,()*:"'\\]/g, ' ')
    .replace(/[%_]/g, (m) => `\\${m}`)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

/**
 * 远端模式执行 supabase 调用；本地模式等待 200ms 后返回 localFallback()。
 *
 * 容错约定（2026-10-29 补）：远端调用失败（缺表 42P01 / 缺列 42703 / 网络抖动 / RLS 拒绝）
 * 一律降级为本地种子数据并 console.warn，页面不白屏。
 * 仅用于「读」路径——写路径不得走本桥（写失败必须抛错让用户感知）。
 */
export async function remoteOrLocal(remoteCall, localFallback) {
  if (isRemoteMode) {
    try {
      const res = await remoteCall()
      // 两种返回约定都兼容：
      // ① supabase 原始结果 { data, error }（多数调用）；
      // ② 已经映射好的数组（getPractices 等在 remoteCall 里就做了 fromRow 转换）。
      //    此前直接对数组解构 { data, error }，得到 undefined —— 远端明明查到了数据，
      //    列表却是空的；而库连接失败时反而走本地兜底「看起来正常」，把 bug 藏了半个月。
      if (Array.isArray(res)) return res
      // ③ 已经映射好的单个对象（getForumPost / getTeamDetail 这类详情接口）。
      //    它们返回的是 { id, title, ... }，解构 data/error 会双双得到 undefined，
      //    于是「帖子明明在库里，详情页却永远显示未找到」。判据是：既不是数组，
      //    也不带 data/error 这两个键，就当成业务对象直接透传。
      if (res && typeof res === 'object' && !('data' in res) && !('error' in res)) return res
      const { data, error } = res || {}
      if (error) throw error
      return data
    } catch (e) {
      console.warn('[remoteOrLocal] 远端读取失败，降级本地数据：', e?.message || e)
      /* 2026-12-03：降级不再完全静默。种子数据只是「看起来正常」的占位内容，
         用户拿着它当真实数据用会误事（比如把示例队伍当成可加入的队）。
         发一个全局事件，由 GlobalOverlays 弹低频横幅告知「当前是离线备用数据」。 */
      try { bus.emit('net:degraded', { message: e?.message || String(e) }) } catch { /* 总线不可用则忽略 */ }
      return typeof localFallback === 'function' ? localFallback() : localFallback
    }
  }
  await delay()
  return typeof localFallback === 'function' ? localFallback() : localFallback
}
