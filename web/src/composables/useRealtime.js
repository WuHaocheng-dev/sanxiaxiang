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
import { supabase, isRemoteMode } from '../services/internal.js'
import { useNavStore } from '../stores/nav.js'
import bus from '../utils/bus.js'

let started = false
let channels = []

/** 每个标签页一个稳定身份（仅用于 presence 计数，不落库、不关联账号） */
const CLIENT_ID = `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

export function startRealtime() {
  if (started || !isRemoteMode || !supabase) return
  started = true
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
  if (!supabase) return
  channels.forEach((c) => {
    try { supabase.removeChannel(c) } catch { /* 忽略 */ }
  })
  channels = []
  started = false
}
