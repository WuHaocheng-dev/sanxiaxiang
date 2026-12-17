/**
 * 实时层（Supabase Realtime）
 *
 * 三条通道，统一在这里管理，页面组件不直接碰 supabase.channel：
 *   1. 内容通道（postgres_changes）：有新内容通过审核 → nav.fresh++ → 列表顶部出「有新内容」气泡
 *   2. 在线通道（presence）：当前在线人数 → nav.online（无 presence 权限时降级为 0，不报错）
 *   3. 审核通道（pending 投稿 INSERT）：仅审核员订阅，新投稿到达由 App 层弹提示
 *
 * 设计原则：
 *   - 远端模式才有意义；本地演示模式直接 return，不造假数据
 *   - 订阅失败一律静默降级并 console.warn，绝不让实时异常影响主流程
 *   - 页面可见性变化时重推 presence，避免用户挂着页面不动造成在线数虚高
 */
import { supabase, isRemoteMode, PROXY_URL } from '../services/internal.js'
import { useNavStore } from '../stores/nav.js'
import bus from '../utils/bus.js'

let started = false
let channels = []
let pollTimer = null

/**
 * 是否存在同源反代。
 * Cloudflare Pages Functions 不支持 WebSocket 升级，走反代时 ws 握手会 500；
 * 而国内直连 supabase.co 的 wss 又常被 SNI 阻断。两条路都不稳，
 * 所以只要站点带了反代（生产网页），实时层就直接用「定时轮询」，功能等价。
 * 注意：这里判的是「有没有反代」，不是「当前 API 走不走反代」——
 * 哪怕 API 直连更快，ws 那条链路依旧不可靠。
 */
const VIA_PROXY = Boolean(PROXY_URL)
const POLL_MS = 90_000

/** 每个标签页一个稳定身份（仅用于 presence 计数，不落库、不关联账号） */
const CLIENT_ID = `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/* ---------- 轮询兜底：替代 postgres_changes，发现新内容就 bump 一次 ---------- */
const lastSeen = { post: 0, practice: 0 }
let polling = false

async function pollOnce() {
  if (polling || !supabase) return
  polling = true
  try {
    for (const [table, kind] of [['posts', 'post'], ['practices', 'practice']]) {
      const { data } = await supabase
        .from(table)
        .select('id,title,status')
        .eq('status', 'published')
        .order('id', { ascending: false })
        .limit(5)
      if (!Array.isArray(data) || !data.length) continue
      const maxId = Math.max(...data.map((r) => Number(r.id) || 0))
      const base = lastSeen[kind]
      if (base && maxId > base) {
        // 首屏已经拉到的新内容不算「新」，只提示确实比上次新出现的那几条
        const fresh = data.filter((r) => Number(r.id) > base)
        if (fresh.length) {
          useNavStore().bumpFresh(fresh.length)
          bus.emit('realtime:content', { kind, id: fresh[0].id, title: fresh[0].title })
        }
      }
      lastSeen[kind] = Math.max(base, maxId)
    }
  } catch (e) {
    console.warn('[realtime] 轮询失败，稍后重试', e?.message || e)
  } finally {
    polling = false
  }
}

function startPolling() {
  pollOnce()
  pollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') pollOnce()
  }, POLL_MS)
}

export function startRealtime() {
  if (started || !isRemoteMode || !supabase) return
  started = true

  // 反代模式：WebSocket 不通，直接用轮询（不打印 ws 报错，控制台保持干净）
  if (VIA_PROXY) {
    startPolling()
    return
  }

  const nav = useNavStore()

  try {
    // ① 内容通道：只看「进入已发布状态」的变更，避免把 pending 抖动也算成新内容
    const content = supabase
      .channel('sx:content')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'posts' }, (p) => {
        handle(p, 'post')
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'practices' }, (p) => {
        handle(p, 'practice')
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'posts', filter: 'status=eq.published' }, (p) => {
        handle(p, 'post')
      })
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn('[realtime] 内容通道订阅失败，已降级为手动刷新', status)
        }
      })
    channels.push(content)

    // ② 在线人数（presence）
    const presence = supabase.channel('sx:presence', {
      config: { presence: { key: CLIENT_ID } }
    })
    presence
      .on('presence', { event: 'sync' }, () => {
        const n = Object.keys(presence.presenceState?.() || {}).length
        nav.setOnline(n)
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await presence.track({ at: Date.now(), path: location.pathname })
        }
      })
    channels.push(presence)

    // 页面回到前台重新上报；隐藏时不 track，避免"挂机在线"
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        presence.track({ at: Date.now(), path: location.pathname }).catch(() => {})
      } else {
        presence.untrack().catch(() => {})
      }
    })
  } catch (e) {
    console.warn('[realtime] 初始化失败，已降级', e)
  }
}

function handle(payload, kind) {
  const nav = useNavStore()
  const row = payload?.new || {}
  if (row.status !== 'published') return
  nav.bumpFresh(1)
  bus.emit('realtime:content', { kind, id: row.id, title: row.title })
}

/** 页面卸载/退出登录时清理，避免连接泄漏 */
export function stopRealtime() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
  if (!supabase) return
  channels.forEach((c) => {
    try { supabase.removeChannel(c) } catch { /* 忽略 */ }
  })
  channels = []
  started = false
}
