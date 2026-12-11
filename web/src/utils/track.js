/**
 * 匿名行为埋点（2026-12-11）
 *
 * 原则：
 *  - 只在关键动作调用，不逐页刷；page_view 只覆盖首页与三个核心列表。
 *  - 失败全静默：埋点是旁路，不能影响任何业务提交。
 *  - 不记 IP / query / 正文；sid 仅存本地，服务端不反查个人。
 *  - 服务端唯一入口 /api/track，前端不直连 Supabase。
 */
import { isRemoteMode } from '../services/internal.js'

const SID_KEY = 'sx:sid-v1'
const REF_KEY = 'sx:ref-v1'
const REF_TTL = 30 * 24 * 3600 * 1000
const QUEUE_LIMIT = 10
const FLUSH_MS = 15000
const PAGE_PATHS = new Set(['/', '/practices', '/teams', '/demands'])

let queue = []
let timer = 0
let started = false
let lastPage = ''
let lastPageAt = 0

function makeSid() {
  try {
    if (crypto?.randomUUID) return crypto.randomUUID().replace(/-/g, '')
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
  } catch {
    return ''
  }
}

export function getSid() {
  try {
    const saved = localStorage.getItem(SID_KEY)
    if (saved && /^[A-Za-z0-9_-]{16,40}$/.test(saved)) return saved
    const sid = makeSid()
    if (sid) localStorage.setItem(SID_KEY, sid)
    return sid
  } catch {
    // 隐私模式 localStorage 不可用：退回内存 id，只影响本次会话
    return makeSid()
  }
}

const sid = typeof window === 'undefined' ? '' : getSid()

function cleanProps(props) {
  const out = {}
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null) continue
    if (!['string', 'number', 'boolean'].includes(typeof v)) continue
    out[k] = String(v).slice(0, 120)
  }
  return out
}

/**
 * 渠道归因：?ref= 只在落地页出现一次，后续站内路由会丢掉 query。
 * 首次落地写入本地（30 天），之后所有事件都带同一个 ref，避免只有 page_view 能归因。
 */
function captureRef() {
  try {
    const q = new URLSearchParams(location.search).get('ref')
    if (q) localStorage.setItem(REF_KEY, JSON.stringify({ v: q.slice(0, 80), ts: Date.now() }))
  } catch { /* 隐私模式忽略 */ }
}

function currentRef() {
  try {
    const raw = localStorage.getItem(REF_KEY)
    if (!raw) return ''
    const data = JSON.parse(raw)
    if (!data?.v || !data?.ts || Date.now() - data.ts > REF_TTL) {
      localStorage.removeItem(REF_KEY)
      return ''
    }
    return String(data.v).slice(0, 80)
  } catch {
    return ''
  }
}

export function flush() {
  if (!queue.length || !isRemoteMode || typeof navigator === 'undefined') return
  const events = queue.splice(0, queue.length)
  const payload = JSON.stringify({
    sid,
    events: events.map((e) => ({ ...e, p: e.p.slice(0, 200) }))
  })
  try {
    const blob = new Blob([payload], { type: 'application/json' })
    if (navigator.sendBeacon?.('/api/track', blob)) return
  } catch { /* 回退 fetch */ }
  try {
    fetch('/api/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true
    }).catch(() => {})
  } catch { /* 静默 */ }
}

export function track(event, props = {}) {
  if (!isRemoteMode || typeof window === 'undefined') return
  if (!/^[a-z][a-z0-9_]{2,40}$/.test(String(event || ''))) return
  const ref = currentRef()
  queue.push({
    e: String(event),
    p: location.pathname.slice(0, 200),
    t: Date.now(),
    ref: ref.slice(0, 80),
    props: cleanProps(props)
  })
  if (queue.length >= QUEUE_LIMIT) flush()
}

/** 在 main.js 挂一次：路由 page_view + 定时/离页 flush */
export function installTracking(router) {
  if (started || typeof window === 'undefined') return
  started = true
  captureRef()

  const pageView = (path) => {
    const now = Date.now()
    // 首次进入可能同时命中 afterEach 与手动补发，1.5s 内同路径只记一次
    if (path === lastPage && now - lastPageAt < 1500) return
    lastPage = path
    lastPageAt = now
    track('page_view')
  }

  router.afterEach((to) => {
    const path = String(to.path || '')
    if (PAGE_PATHS.has(path)) pageView(path)
  })

  // 首次进入不走 afterEach（路由在 install 前已解析），这里补一条
  if (PAGE_PATHS.has(location.pathname)) pageView(location.pathname)

  timer = window.setInterval(flush, FLUSH_MS)
  window.addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush()
  })
}

export function stopTracking() {
  if (timer) window.clearInterval(timer)
  timer = 0
  flush()
}
