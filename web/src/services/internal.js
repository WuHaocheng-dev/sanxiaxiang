/**
 * services 内部共享层（不要被 api.js 的 glob 收集，也不要被页面组件直接 import）
 * 职责：
 *  - 判断远端/本地双模式并按需创建 supabase 客户端
 *  - 容错加载 src/data/*.json（文件缺失/为空时返回默认值，页面不报错）
 *  - 统一的 remoteOrLocal 异步桥
 */
import { createClient } from '@supabase/supabase-js'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || ''
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || ''
export const isRemoteMode = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)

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
      const { data, error } = await remoteCall()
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
