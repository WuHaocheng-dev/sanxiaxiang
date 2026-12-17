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
import { isRemoteMode, supabase } from '../internal.js'
import { maskName } from '../../utils/privacy.js'

const LS_FOLLOWS = 'social:follows'
const LS_THREADS = 'social:threads'

/**
 * 目标统一转成 key + 展示信息。
 *
 * key 存进 follows.subject，是关注关系的唯一标识。
 * 用 `team:` 前缀是为了和早期本地数据兼容；论坛「关注作者」也走这里，
 * 于是作者名同样带 `team:` 前缀——语义上不精确，但 key 唯一性不受影响。
 * 若将来要区分「关注人」和「关注队伍」，在这里加 kind 参数即可，
 * 届时需要迁移一次 subject 值。
 */
function normalizeTarget(t) {
  if (!t) return null
  if (typeof t === 'string') return { key: `team:${t}`, name: t, school: '' }
  const name = t.name || t.teamName
  if (!name) return null
  return { key: `team:${name}`, name, school: t.school || '' }
}

/** 当前登录用户 id（未登录返回空串） */
async function currentUid() {
  if (!isRemoteMode) return ''
  const { data } = await supabase.auth.getUser()
  return data?.user?.id || ''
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
    if (isRemoteMode) {
      const uid = await currentUid()
      if (!uid) return []
      const { data, error } = await supabase
        .from('follows').select('subject, created_at')
        .eq('follower_id', uid).order('created_at', { ascending: false })
      if (error) return []
      return (data || []).map((r) => ({
        key: r.subject,
        name: String(r.subject || '').replace(/^team:/, ''),
        school: '',
        followedAt: r.created_at
      }))
    }
    return readLS(LS_FOLLOWS, [])
  },

  async isFollowing(target) {
    const t = normalizeTarget(target)
    if (!t) return false
    if (isRemoteMode) {
      const uid = await currentUid()
      if (!uid) return false
      const { data, error } = await supabase
        .from('follows').select('id')
        .eq('follower_id', uid).eq('subject', t.key).maybeSingle()
      return error ? false : Boolean(data)
    }
    return readLS(LS_FOLLOWS, []).some((f) => f.key === t.key)
  },

  /**
   * 关注 / 取消。返回 { following, count }。
   *
   * 2026-11-03 修：此前只有本地分支，远端模式下关注只写进 localStorage，
   * follows 表长期 0 行。现在远端写库。
   * 注意 follows.subject 和 follower_id 都受 RLS 约束（只能写自己那行），
   * 所以这里不做「替别人关注」之类的事。
   */
  async toggleFollow(target) {
    const t = normalizeTarget(target)
    if (!t) return { following: false, count: 0 }

    if (isRemoteMode) {
      const uid = await currentUid()
      if (!uid) throw new Error('登录后才能关注')
      const { data: exist, error: qErr } = await supabase
        .from('follows').select('id')
        .eq('follower_id', uid).eq('subject', t.key).maybeSingle()
      if (qErr) throw qErr

      if (exist) {
        const { error } = await supabase.from('follows').delete().eq('id', exist.id)
        if (error) throw error
      } else {
        const { error } = await supabase.from('follows').insert({ follower_id: uid, subject: t.key })
        if (error) throw error
      }

      const { count } = await supabase
        .from('follows').select('id', { count: 'exact', head: true }).eq('subject', t.key)
      return { following: !exist, count: count || 0 }
    }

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
    const out = {}
    if (isRemoteMode) {
      const uid = await currentUid()
      if (!uid) {
        for (const t of targets || []) {
          const n = normalizeTarget(t)
          if (n) out[n.key] = false
        }
        return out
      }
      const { data } = await supabase.from('follows').select('subject').eq('follower_id', uid)
      const keys = new Set((data || []).map((r) => r.subject))
      for (const t of targets || []) {
        const n = normalizeTarget(t)
        if (n) out[n.key] = keys.has(n.key)
      }
      return out
    }
    const keys = new Set(readLS(LS_FOLLOWS, []).map((f) => f.key))
    for (const t of targets || []) {
      const n = normalizeTarget(t)
      if (n) out[n.key] = keys.has(n.key)
    }
    return out
  },

  /* ================= 私信 ================= */

  /** 会话列表（最近消息在前） */
  async listThreads() {
    if (isRemoteMode) return listThreadsRemote()
    const list = readLS(LS_THREADS, [])
    return [...list].sort((a, b) => (b.lastAt || '').localeCompare(a.lastAt || ''))
  },

  /** 未读私信总数（顶栏红点） */
  async totalUnread() {
    if (isRemoteMode) {
      const uid = await currentUid()
      if (!uid) return 0
      // RLS 的 select 策略已经把范围限死在「我参与的会话」里，
      // 所以这里只要「不是我发的 + 未读」两个条件
      const { count, error } = await supabase
        .from('dm_messages')
        .select('id', { count: 'exact', head: true })
        .neq('sender', uid).is('read_at', null)
      return error ? 0 : (count || 0)
    }
    return readLS(LS_THREADS, []).reduce((s, t) => s + (t.unread || 0), 0)
  },

  /**
   * 打开与某支队伍的会话（没有则建），返回 thread。
   * 远端模式下这里要把「队伍名」解析成队长的 uid——
   * dm_threads.pair_key 是两个人的 uid，没有「队伍」这个参与方。
   */
  async openThread(target) {
    const t = normalizeTarget(target)
    if (!t) return null

    if (isRemoteMode) {
      const uid = await currentUid()
      if (!uid) return null // 未登录：页面会引导去登录
      const peer = await teamOwnerUid(t.name)
      if (!peer) throw new Error('这支队伍还没绑定创建人，暂时收不到私信')
      if (peer === uid) throw new Error('这是你自己创建的队伍，不用私信自己')

      const key = [uid, peer].sort().join('|')
      const { data: exist } = await supabase
        .from('dm_threads').select('id, subject').eq('pair_key', key).maybeSingle()

      let threadId = exist?.id
      if (!threadId) {
        const { data: created, error } = await supabase
          .from('dm_threads').insert({ pair_key: key, subject: t.name })
          .select('id').single()
        if (error) throw error
        threadId = created.id
      } else if (!exist.subject) {
        // 补上队伍名，列表里才能显示成「XX 队」而不是一串 uid
        await supabase.from('dm_threads').update({ subject: t.name }).eq('id', threadId)
      }
      const th = await threadById(threadId)
      if (th) return th
      // 极端情况下刚插进去还读不到，返回一个可用骨架，输入框不至于不出现
      const prof = await peerProfile(peer)
      return {
        id: threadId,
        peerKey: `uid:${peer}`,
        peerName: prof.name,
        peerSchool: prof.school,
        messages: [],
        lastText: '',
        lastAt: new Date().toISOString(),
        unread: 0,
        demo: false
      }
    }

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
        demo: true
      }
      list.push(th)
      writeLS(LS_THREADS, list)
    }
    return th
  },

  /** 进会话即清未读 */
  async markRead(threadId) {
    if (isRemoteMode) {
      const uid = await currentUid()
      if (!uid) return true
      // 只标对方发来的；自己发的消息本来就不算未读
      const { error } = await supabase
        .from('dm_messages')
        .update({ read_at: new Date().toISOString() })
        .eq('thread_id', threadId).neq('sender', uid).is('read_at', null)
      if (error) console.warn('[dm] 标记已读失败：', error.message)
      return true
    }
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

    if (isRemoteMode) {
      const uid = await currentUid()
      if (!uid) throw new Error('登录后才能发私信')
      const { error } = await supabase
        .from('dm_messages')
        .insert({ thread_id: threadId, sender: uid, body: clean.slice(0, 1000) })
      if (error) throw error
      // insert 已经成功，消息对方就能收到。
      // 后面这两步（刷新 last_at、取回会话）失败不能报「发送失败」——
      // 否则用户会以为没发出去而重复发送，对方收到两条一样的。
      try {
        await supabase.from('dm_threads')
          .update({ last_at: new Date().toISOString() }).eq('id', threadId)
        const th = await threadById(threadId)
        if (th) return th
      } catch (e) {
        console.warn('[dm] 发送后刷新会话失败（消息已送达）：', e?.message || e)
      }
      return null
    }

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

/* ---------------- 私信远端实现（上面几个方法共用） ---------------- */

/** 队伍名 → 队长的 uid；查不到返回空串（种子队伍没有 creator） */
async function teamOwnerUid(name) {
  if (!name) return ''
  const { data } = await supabase
    .from('teams').select('creator_id').eq('name', name).maybeSingle()
  return data?.creator_id || ''
}

async function peerProfile(uid) {
  if (!uid) return { name: '队友', school: '' }
  const { data } = await supabase
    .from('profiles').select('nickname, school').eq('id', uid).maybeSingle()
  return {
    name: maskName(data?.nickname || '') || '队友',
    school: data?.school || ''
  }
}

/**
 * 按 id 取单个会话。
 * 发完消息、刚建会话后用这个，而不是把整个会话列表重拉一遍：
 * 列表查询要连表查所有人的最近消息，慢且容易拿不到刚写入的那一行
 * （页面因此显示「还没有消息」，用户以为没发出去）。
 */
async function threadById(threadId) {
  if (!threadId) return null
  const uid = await currentUid()
  if (!uid) return null

  const { data: t, error } = await supabase
    .from('dm_threads').select('id, pair_key, subject, last_at')
    .eq('id', threadId).maybeSingle()
  if (error || !t) return null

  const peer = String(t.pair_key || '').split('|').find((x) => x && x !== uid) || ''
  const [msgRes, prof] = await Promise.all([
    supabase.from('dm_messages')
      .select('sender, body, created_at, read_at')
      .eq('thread_id', threadId)
      .order('created_at', { ascending: true }),
    peerProfile(peer)
  ])

  const list = msgRes?.data || []
  const last = list[list.length - 1]
  return {
    id: t.id,
    peerKey: `uid:${peer}`,
    peerName: prof.name,
    peerSchool: prof.school,
    messages: list.map((m) => ({
      sender: m.sender === uid ? 'me' : `uid:${m.sender}`,
      text: m.body,
      at: m.created_at
    })),
    lastText: last ? String(last.body).slice(0, 40) : '',
    lastAt: t.last_at,
    unread: list.filter((m) => m.sender !== uid && !m.read_at).length,
    demo: false
  }
}

/**
 * 拉会话列表。
 * dm_threads 只存 pair_key（两个 uid），对方是谁、叫什么要另外查：
 * 一次 profiles 批量查询解决，避免每个会话都单独查一遍。
 */
async function listThreadsRemote() {
  const uid = await currentUid()
  if (!uid) return []

  const { data: rows, error } = await supabase
    .from('dm_threads')
    .select('id, pair_key, subject, last_at')
    .order('last_at', { ascending: false })
    .limit(50)
  if (error || !rows?.length) return []

  const ids = rows.map((r) => r.id)
  const { data: msgs } = await supabase
    .from('dm_messages')
    .select('thread_id, sender, body, created_at, read_at')
    .in('thread_id', ids)
    .order('created_at', { ascending: true })

  const peers = [...new Set(
    rows.map((r) => String(r.pair_key || '').split('|').find((x) => x && x !== uid)).filter(Boolean)
  )]
  let profMap = new Map()
  if (peers.length) {
    const { data: profs } = await supabase
      .from('profiles').select('id, nickname, school').in('id', peers)
    profMap = new Map((profs || []).map((p) => [p.id, p]))
  }
  return rows.map((r) => {
    const peer = String(r.pair_key || '').split('|').find((x) => x && x !== uid) || ''
    const prof = profMap.get(peer)
    const mine = (msgs || []).filter((m) => m.thread_id === r.id)
    const last = mine[mine.length - 1]
    return {
      id: r.id,
      peerKey: `uid:${peer}`,
      peerName: maskName(prof?.nickname || '') || r.subject || '队友',
      peerSchool: prof?.school || '',
      messages: mine.map((m) => ({
        sender: m.sender === uid ? 'me' : `uid:${m.sender}`,
        text: m.body,
        at: m.created_at
      })),
      lastText: last ? String(last.body).slice(0, 40) : '',
      lastAt: r.last_at,
      unread: mine.filter((m) => m.sender !== uid && !m.read_at).length,
      demo: false
    }
  })
}
