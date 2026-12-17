/**
 * 前端错误上报
 *
 * 为什么需要：线上白屏、提交失败、渲染异常，运营端此前完全不知道 ——
 * 上一轮能发现「导师申请假成功」纯属运气（恰好去查了表行数），不是有监控。
 *
 * 三条硬约束：
 *  1. 上报本身绝不能抛错，否则一个异常变两个；
 *  2. 不能拖慢主流程 —— 全部 fire-and-forget，不 await 到业务里；
 *  3. 不能刷屏 —— 同一条错误（同路径 + 同文案）30 分钟内只报一次，
 *     否则一个循环渲染异常能把表写满十万行。
 *
 * 隐私：只记路径，不记 query（可能含 token）、不记 IP、UA 截前 200 字。
 * 读权限只给审核员/管理员（见 migrate_20261112_error_logs.sql）。
 */
import { supabase, isRemoteMode } from './internal.js'
import { APP_VERSION } from './version.js'

const STORE_KEY = 'sx:reported-v1'
const COOLDOWN_MS = 30 * 60 * 1000
const MAX_KEYS = 60

/** 同一条错误是否刚报过 */
function seenRecently(fp) {
  try {
    const map = JSON.parse(sessionStorage.getItem(STORE_KEY) || '{}')
    const at = map[fp]
    return Boolean(at && Date.now() - at < COOLDOWN_MS)
  } catch {
    return false
  }
}

function markSeen(fp) {
  try {
    const map = JSON.parse(sessionStorage.getItem(STORE_KEY) || '{}')
    map[fp] = Date.now()
    const keys = Object.keys(map)
    // 只留最近 60 条指纹，别把 sessionStorage 撑爆
    if (keys.length > MAX_KEYS) {
      keys.sort((a, b) => map[a] - map[b])
        .slice(0, keys.length - MAX_KEYS)
        .forEach((k) => delete map[k])
    }
    sessionStorage.setItem(STORE_KEY, JSON.stringify(map))
  } catch { /* sessionStorage 不可用（隐私模式）就放弃去重，不影响上报 */ }
}

/** 页面路径：只取 pathname，不带 query 和 hash（可能含 token / 手机号） */
function currentPath() {
  try {
    return location.pathname.slice(0, 300) || '/'
  } catch {
    return '/'
  }
}

/**
 * 上报一条错误。
 * @param {any} err  Error 实例或任意抛出物
 * @param {{level?: string, extra?: string}} [opts]
 */
export async function reportError(err, opts = {}) {
  if (!isRemoteMode) return
  try {
    const message = String(err?.message || err || '未知错误').trim().slice(0, 2000)
    if (!message) return

    const path = currentPath()
    const fp = `${path}|${message}`.slice(0, 200)
    if (seenRecently(fp)) return
    markSeen(fp)

    const { data: auth } = await supabase.auth.getUser()
    await supabase.from('error_logs').insert({
      user_id: auth?.user?.id || null,
      level: String(opts.level || 'error').slice(0, 20),
      message,
      stack: (err?.stack ? String(err.stack) : '').slice(0, 6000) || null,
      path,
      ua: (navigator.userAgent || '').slice(0, 200),
      app_version: String(APP_VERSION || '').slice(0, 40)
    })
  } catch {
    // 上报失败一律静默：这是监控，不是业务，不能因为它影响用户
  }
}

/**
 * 装上全局监听。在 main.js 里调用一次即可。
 */
export function installErrorReporter() {
  if (typeof window === 'undefined') return

  // 捕获阶段监听：img/script 的资源错误不冒泡，只有 capture 收得到。
  // 属于「资源加载」而不是「代码异常」的，跳过 —— main.js 已有图片回退逻辑。
  window.addEventListener('error', (e) => {
    const el = e.target
    if (el && el !== window && el.tagName) return
    reportError(e.error || new Error(e.message || '脚本错误'), { level: 'error' })
  }, true)

  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason
    reportError(r instanceof Error ? r : new Error(String(r || '未处理的 Promise 拒绝')), {
      level: 'promise'
    })
  })
}
