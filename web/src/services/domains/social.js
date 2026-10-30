/**
 * 领域：社交关系（关注 / 私信）
 * ------------------------------------------------------------------
 * 定位判断：三下乡平台的社交核心是「人跟着事走」——
 *   关注的对象是队伍（要去看它今年又做了什么），不是陌生人交友；
 *   私信的对象是队长（约时间、要联系方式），公开社区是广场、私信是后门。
 * 参考：抖音的「关注」Feed 让关注关系有消费出口；微信的会话列表把未读讲清楚。
 *
 * 表名约定（远端模式）：
 *   follows      (follower_id, target_key, target_name, target_school, created_at)
 *   dm_threads   (id, peer_key, peer_name, peer_school, last_text, last_at)
 *   dm_messages  (id, thread_id, sender, text, created_at)
 * 演示模式（无 .env）：写入 localStorage，key 见下；页面调用方式不变。
 *
 * 目标标识：统一用 `team:{队伍名}` 字符串 key——
 * 档案、社区帖、组队大厅三处的队伍名是同一个事实来源，避免 id 体系对不上。
 */
import { isRemoteMode } from '../internal.js'

const LS_FOLLOWS = 'social:follows'
const LS_THREADS = 'social:threads'

/** 目标统一转成 key + 展示信息 */
function normalizeTarget(t) {
  if (!t) return null
  if (typeof t === 'string') return { key: `team:${t}`, name: t, school: '' }
  const name = t.name || t.teamName
  if (!name) return null
  return { key: `team:${name}`, name, school: t.school || '' }
}

function readLS(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key))
    return Array.isArray(v) ? v : fallback
  } catch {
    return fallback
  }
}
function writeLS(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val))
    return true
  } catch {
    return false
  }
}

export default {
  /* ================= 关注 ================= */

  /** 我关注的列表（新关注的在前） */
  async listFollows() {
    return readLS(LS_FOLLOWS, [])
  },

  async isFollowing(target) {
    const t = normalizeTarget(target)
    if (!t) return false
    return readLS(LS_FOLLOWS, []).some((f) => f.key === t.key)
  },

  /**
   * 关注 / 取消。返回 { following, count }：
   * count 是展示用的粉丝量（本地模式＝关注行为本身不可见，标演示值即可，
   * 真实数字等远端模式由数据库聚合）。
   */
  async toggleFollow(target) {
    const t = normalizeTarget(target)
    if (!t) return { following: false, count: 0 }
    const list = readLS(LS_FOLLOWS, [])
    const idx = list.findIndex((f) => f.key === t.key)
    let following
    if (idx >= 0) {
      list.splice(idx, 1)
      following = false
    } else {
      list.unshift({ ...t, followedAt: new Date().toISOString() })
      following = true
    }
    writeLS(LS_FOLLOWS, list)
    return { following, count: 128 + list.length }
  },

  /** 一批目标的关注状态（列表页用，避免逐个 await） */
  async whichFollowing(targets) {
    const keys = new Set(readLS(LS_FOLLOWS, []).map((f) => f.key))
    const out = {}
    for (const t of targets || []) {
      const n = normalizeTarget(t)
      if (n) out[n.key] = keys.has(n.key)
    }
    return out
  },

  /* ================= 私信 ================= */

  /** 会话列表（最近消息在前） */
  async listThreads() {
    const list = readLS(LS_THREADS, [])
    return [...list].sort((a, b) => (b.lastAt || '').localeCompare(a.lastAt || ''))
  },

  /** 未读私信总数（顶栏红点） */
  async totalUnread() {
    return readLS(LS_THREADS, []).reduce((s, t) => s + (t.unread || 0), 0)
  },

  /**
   * 打开与某支队伍的会话（没有则建），返回 thread。
   * 登录前的会话也允许创建——发消息才要求登录，跟发帖一个逻辑。
   */
  async openThread(target) {
    const t = normalizeTarget(target)
    if (!t) return null
    const list = readLS(LS_THREADS, [])
    let th = list.find((x) => x.peerKey === t.key)
    if (!th) {
      th = {
        id: `th-${Date.now().toString(36)}`,
        peerKey: t.key,
        peerName: t.name,
        peerSchool: t.school,
        messages: [],
        lastText: '',
        lastAt: new Date().toISOString(),
        unread: 0,
        demo: !isRemoteMode
      }
      list.push(th)
      writeLS(LS_THREADS, list)
    }
    return th
  },

  /** 进会话即清未读 */
  async markRead(threadId) {
    const list = readLS(LS_THREADS, [])
    const th = list.find((x) => x.id === threadId)
    if (th && th.unread) {
      th.unread = 0
      writeLS(LS_THREADS, list)
    }
    return true
  },

  /** 发消息。返回更新后的 thread。 */
  async sendMessage(threadId, text) {
    const clean = String(text || '').trim()
    if (!clean) return null
    const list = readLS(LS_THREADS, [])
    const th = list.find((x) => x.id === threadId)
    if (!th) return null
    th.messages.push({ sender: 'me', text: clean.slice(0, 500), at: new Date().toISOString() })
    th.lastText = clean.slice(0, 40)
    th.lastAt = new Date().toISOString()
    writeLS(LS_THREADS, list)
    return th
  }
}
