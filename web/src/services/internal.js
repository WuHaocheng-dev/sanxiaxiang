/**
 * services 内部共享层（不要被 api.js 的 glob 收集，也不要被页面组件直接 import）
 * 职责：
 *  - 判断远端/本地双模式并按需创建 supabase 客户端
 *  - 容错加载 src/data/*.json（文件缺失/为空时返回默认值，页面不报错）
 *  - 统一的 remoteOrLocal 异步桥
 */
import { createClient } from '@supabase/supabase-js'

const RAW_SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '')
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || ''

/** 同源反代路径（Cloudflare Pages Functions：functions/sb/[[path]].js） */
const PROXY_PATH = '/sb'
/** 离线壳（Capacitor / Electron）用的绝对反代地址，可留空表示直连 */
const PROXY_BASE = (import.meta.env.VITE_SUPABASE_PROXY_BASE || '').replace(/\/+$/, '')

/**
 * 选择 Supabase 接入方式。
 *
 * 背景（2026-11-01）：国内多数网络对 *.supabase.co 做 SNI 阻断 —— TCP 通、TLS 被 RST，
 * 表现是登录一直转圈、投稿提交失败、Storage 图片裂开。站点域名本身可访问，
 * 所以浏览器场景一律走同源 /sb 反代；本地 dev、离线壳再按需直连或走绝对反代地址。
 */
function resolveSupabaseUrl() {
  if (!RAW_SUPABASE_URL) return ''
  // 注意：@capacitor/core 在纯浏览器里也会往 window 挂一个 Capacitor 对象，
  // 所以不能用 `!!window.Capacitor` 判断「是不是装了 App」——那会把网页误判成原生壳，
  // 直接走回 supabase.co（国内就是 TLS 被 RST）。必须问 isNativePlatform()。
  const cap = typeof window !== 'undefined' ? window.Capacitor : null
  const isNative = Boolean(
    cap && (typeof cap.isNativePlatform === 'function' ? cap.isNativePlatform() : cap.isNative)
  )
  const isHttp = typeof location !== 'undefined' && /^https?:$/.test(location.protocol)
  const isLoopback = isHttp && /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/.test(location.hostname)

  // 生产网页：同源 /sb 反代（绕 SNI 阻断，且免跨域）
  if (isHttp && !isLoopback && !isNative && import.meta.env.VITE_SUPABASE_PROXY !== 'off') {
    return `${location.origin}${PROXY_PATH}`
  }
  // 原生壳 / 桌面端（file://）：可选绝对反代地址，未配置则直连
  if ((isNative || !isHttp) && PROXY_BASE) return PROXY_BASE
  // 本地 dev、以及显式关闭反代的场景
  return RAW_SUPABASE_URL
}

export const SUPABASE_URL = resolveSupabaseUrl()
export const isRemoteMode = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)

/**
 * 把历史数据里存的绝对 supabase.co 资源地址改写成当前接入地址。
 * 早期上传的帖子图片在库里存的是 https://<ref>.supabase.co/storage/v1/...，
 * 直接渲染会被 SNI 阻断 + 被 CSP 拦；改写成 /sb/storage/v1/... 即可同源加载。
 */
export function rewriteRemoteUrl(url) {
  if (typeof url !== 'string' || !url) return url
  if (!/^https?:\/\/[^/]*supabase\.(co|in)\//i.test(url)) return url
  try {
    const u = new URL(url)
    return `${SUPABASE_URL}${u.pathname}${u.search}`
  } catch {
    return url
  }
}

export const supabase = isRemoteMode ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null

// ---------- 容错数据加载 ----------
const dataModules = import.meta.glob('../data/*.json', { eager: true })
const loaded = {}
Object.entries(dataModules).forEach(([path, mod]) => {
  const key = path.replace(/^.*\//, '').replace(/\.json$/, '')
  loaded[key] = mod?.default ?? mod
})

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
      return typeof localFallback === 'function' ? localFallback() : localFallback
    }
  }
  await delay()
  return typeof localFallback === 'function' ? localFallback() : localFallback
}
