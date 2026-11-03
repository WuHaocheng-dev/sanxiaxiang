/**
 * 领域：交流社区 forum
 * 表名约定（远端模式）：forum、forum_reactions
 *
 * 本地 mock 设计：
 *  - 种子数据读 src/data/forum.json（内容 agent 维护，字段容错：缺 topic/pinned/featured 均给默认值）
 *  - 运行时产生的「新帖 / 回帖 / 浏览点赞收藏计数 / 通知」全部持久化到 localStorage，
 *    与种子层分离——内容 agent 更新 json 后页面仍能读到最新种子。
 *  - MVP 无账号体系：发帖 = 团队名称（必填）+ 可选联系方式，所有新帖一律 status=pending
 *    （先审后发，管理后台由另一模块 agent 读取 localStorage 待审队列）。
 */
import { supabase, getData, remoteOrLocal, isRemoteMode } from '../internal.js'
import { maskName } from '../../utils/privacy.js'

const LS = {
  runtimePosts: 'forum:runtime:posts',      // 运行时新帖数组
  runtimeReplies: 'forum:runtime:replies', // { [postId]: reply[] }
  react: 'forum:react',                    // { [postId]: { views, likes, collects } }
  me: 'forum:me',                           // { likedIds, collectedIds, followedAuthors }
  notifications: 'forum:notifications',     // 站内通知数组
  seedStatus: 'forum:seed:status',         // { [postId]: 'published'|'rejected' } 种子帖审核结果覆盖层
  profile: 'forum:me:profile'              // { name, verified }
}

/** 内置敏感词小词库（命中即拦截发帖） */
export const SENSITIVE_WORDS = ['代刷', '作弊', '色情', '暴力', '违规广告', '博彩']

/**
 * 公开读取允许的最小列集——绝不包含 contact。
 * RLS 只管行不管列：published 帖对所有人可读，select('*') 会把投稿人手机号/微信
 * 暴露给任何打开 DevTools 的访客。此处与 schema.sql 列级权限双重收紧。
 */
// 带作者信息：帖子卡片上要能看见「谁发的、哪个学校的、认证了没」。
// 之前只查帖子自己的列，卡片上只有团队名，读者无从判断可信度。
const PUBLIC_POST_COLUMNS =
  'id,title,content,topic,team_name,images,media,likes_count,is_pinned,status,created_at,updated_at,author_id,' +
  'author:profiles!posts_author_id_fkey(nickname,avatar_url,verify_status,school)'

function readJSON(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key))
    return v == null ? fallback : v
  } catch {
    return fallback
  }
}
function writeJSON(key, val) {
  localStorage.setItem(key, JSON.stringify(val))
}
function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
const uid = () => Date.now() + Math.floor(Math.random() * 1000)
const isUuid = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''))
const delay = (ms = 200) => new Promise((r) => setTimeout(r, ms))
const truncate = (s, n) => String(s || '').length > n ? String(s).slice(0, n) + '…' : String(s || '')

function getProfile() {
  return readJSON(LS.profile, { name: '我', verified: false })
}
function getMe() {
  return readJSON(LS.me, { likedIds: [], collectedIds: [], followedAuthors: [] })
}
function seedPosts() {
  const v = getData('forum', [])
  return Array.isArray(v) ? v : []
}
function runtimePosts() {
  return readJSON(LS.runtimePosts, [])
}
function runtimeRepliesMap() {
  return readJSON(LS.runtimeReplies, {})
}
function reactMap() {
  return readJSON(LS.react, {})
}

/** 状态归一：旧种子 status=open 视为 published，closed 为已关闭 */
function normStatus(s) {
  if (s === 'pending') return 'pending'
  if (s === 'closed') return 'closed'
  return 'published'
}

/** 远端 posts 行 → 域层帖子对象（字段映射与默认值兑底） */
function mapPostFromRemote(row = {}) {
  // 嵌套 select 在部分旧库/缺外键时可能返回对象或数组，统一取第一条
  const prof = Array.isArray(row.author) ? row.author[0] : row.author
  // 早期注册默认把 QQ 号 / 手机号当昵称，公开列表里直接露出会真的被加好友。
  // 这里做展示层脱敏：只影响显示，用户改完昵称立刻恢复正常。
  const shownName = maskName(prof?.nickname || '')
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    author: row.team_name || shownName || '匿名团队',
    authorId: row.author_id || '',
    authorName: shownName,
    authorAvatar: prof?.avatar_url || '',
    authorSchool: prof?.school || '',
    authorVerified: prof?.verify_status === 'verified',
    contact: row.contact || '',
    date: String(row.created_at || '').slice(0, 10),
    topic: row.topic || '其他',
    images: Array.isArray(row.images) ? row.images : [],
    media: Array.isArray(row.media) ? row.media : [],
    pinned: row.is_pinned === true,
    featured: false,
    status: normStatus(row.status),
    replies: [],
    views: 0,
    likes: row.likes_count || 0,
    collects: 0,
    heat: row.likes_count || 0
  }
}

/** 合并种子帖 + 运行时帖，附加回帖计数 / 反应计数 / 热度 */
function mergePosts() {
  const reacts = reactMap()
  const replyMap = runtimeRepliesMap()
  const seedStatus = readJSON(LS.seedStatus, {}) || {}
  return [...runtimePosts(), ...seedPosts()].map((p) => {
    const replies = [...(Array.isArray(p.replies) ? p.replies : []), ...(replyMap[p.id] || [])]
    const r = reacts[p.id] || { views: 0, likes: 0, collects: 0 }
    // 热度公式：浏览 + 评论×2 + 点赞×3 + 收藏×4
    const heat = (r.views || 0) + replies.length * 2 + (r.likes || 0) * 3 + (r.collects || 0) * 4
    return {
      ...p,
      topic: p.topic || '其他',
      pinned: p.pinned === true,
      featured: p.featured === true,
      // 种子帖的审核结果存在覆盖层里（种子 json 本身只读，不能就地改）
      status: normStatus(seedStatus[String(p.id)] || p.status),
      replies,
      views: r.views || 0,
      likes: r.likes || 0,
      collects: r.collects || 0,
      heat
    }
  })
}

function findPost(id) {
  return mergePosts().find((p) => String(p.id) === String(id)) || null
}

function pushNotification(n) {
  const list = readJSON(LS.notifications, [])
  list.unshift({ id: uid(), date: localDate(), read: false, ...n })
  writeJSON(LS.notifications, list.slice(0, 100))
  return list[0]
}

/** 从文本里解析 @提及（返回用户名数组） */
function parseMentions(text) {
  const m = String(text || '').match(/@([A-Za-z0-9_一-龥·]{2,20})/g) || []
  return [...new Set(m.map((s) => s.slice(1)))]
}

export default {
  /**
   * 帖子列表
   * @param {{topic?:string, status?:string, sort?:'new'|'hot'|'featured', limit?:number, before?:string}} opt
   *   topic: 筹备期/进行中/复盘期/其他；sort: 最新/最热/精华
   *   limit/before: 游标分页（before=上一页最后一条的 created_at；不传 limit 默认全量，兼容旧调用）
   *   游标分页而非 OFFSET：数据量增长后 OFFSET 越深越慢，游标恒定 O(log n)
   */
  getForumPosts({ topic = '', status = '', sort = 'new', limit = 0, before = '' } = {}) {
    return remoteOrLocal(
      async () => {
        // 只查 published 会让「未认证用户发的待审帖」从列表里凭空消失，
        // 用户明明看到了发布成功，回头却找不到自己的帖子 —— 体感就是「发帖没用」。
        // 所以额外并入当前用户自己的待审帖，并让渲染层打上「待审」标记。
        let uid = ''
        try {
          const { data: sess } = await supabase.auth.getSession()
          uid = sess?.session?.user?.id || ''
        } catch { /* 未登录按游客处理 */ }

        let q = supabase
          .from('posts')
          .select(PUBLIC_POST_COLUMNS)
          .eq('category', 'forum')
          .order('created_at', { ascending: false })
        q = uid
          ? q.or(`status.eq.published,and(status.eq.pending,author_id.eq.${uid})`)
          : q.eq('status', 'published')
        if (before) q = q.lt('created_at', before)
        if (limit > 0) q = q.limit(limit)
        const { data, error } = await q
        if (error) throw error
        return (data || []).map(mapPostFromRemote)
      },
      () => {
        let rows = mergePosts().filter((p) => p.status !== 'closed')
        if (topic) rows = rows.filter((p) => p.topic === topic)
        if (status) rows = rows.filter((p) => p.status === status)
        if (sort === 'featured') rows = rows.filter((p) => p.featured)
        const pinned = rows.filter((p) => p.pinned)
        const normal = rows.filter((p) => !p.pinned)
        const cmp =
          sort === 'hot'
            ? (a, b) => b.heat - a.heat
            : (a, b) => (b.date || '').localeCompare(a.date || '')
        normal.sort(cmp)
        const all = [...pinned.sort(cmp), ...normal]
        if (!limit) return all
        // 本地模式按 date 字段做同样的游标语义（date 为 YYYY-MM-DD 或完整时间串）
        let start = 0
        if (before) {
          const i = all.findIndex((p) => (p.created_at || p.date || '') < before)
          start = i < 0 ? all.length : i
        }
        return all.slice(start, start + limit)
      }
    )
  },

  getForumPost(id) {
    return remoteOrLocal(
      async () => {
        const { data, error } = await supabase.from('posts').select(PUBLIC_POST_COLUMNS).eq('id', id).single()
        if (error) throw error
        const post = mapPostFromRemote(data)
        const { data: replyRows } = await supabase
          .from('post_replies')
          .select('*')
          .eq('post_id', id)
          .order('created_at', { ascending: true })
        post.replies = (replyRows || []).map((r) => ({
          id: r.id,
          author: r.author_id ? '队员' : '热心队员',
          authorId: r.author_id || '',
          content: r.content,
          date: String(r.created_at || '').slice(0, 10),
          // 楼中楼：parent_id 由 review 之后的迁移补列，缺列时字段为 undefined，
          // 渲染层按"顶层楼"处理，不会报错
          parentId: r.parent_id != null ? String(r.parent_id) : null
        }))
        // 浏览量：本地 reactMap 自增与远端读回 views 合并展示。
        // 远端后端 increment 接口由架构 agent 并行补；接口未就绪前（data.views 缺列）
        // 前端只做容错合并，绝不因缺列报错。
        try {
          const reacts = reactMap()
          const r = reacts[post.id] || { views: 0, likes: 0, collects: 0 }
          r.views += 1
          reacts[post.id] = r
          writeJSON(LS.react, reacts)
          post.views = (Number(data.views) || 0) + r.views
        } catch { /* 保持 mapPostFromRemote 默认值 */ }
        return post
      },
      async () => {
        const post = findPost(id)
        if (!post) return null
        // 浏览量 +1（mock，容错写）
        try {
          const reacts = reactMap()
          reacts[post.id] = reacts[post.id] || { views: 0, likes: 0, collects: 0 }
          reacts[post.id].views += 1
          writeJSON(LS.react, reacts)
        } catch { /* 忽略写入失败 */ }
        return { ...post, views: post.views + 1 }
      }
    )
  },

  /** 敏感词检查：命中返回命中的词，否则 '' */
  containsSensitive(text) {
    const hit = SENSITIVE_WORDS.find((w) => String(text || '').includes(w))
    return hit || ''
  },

  /**
   * 发帖（MVP：无账号体系）。
   * payload = { title, content, topic, team(团队名称必填), contact(可选联系方式) }
   * 所有新帖一律 status=pending（先审后发）；命中敏感词抛错由组件拦截。
   */
  async createForumPost(payload = {}) {
    const hit = this.containsSensitive(`${payload.title || ''} ${payload.content || ''}`)
    if (hit) throw new Error(`内容包含敏感词「${hit}」，请修改后再发布`)
    if (supabase) {
      const { data: userData } = await supabase.auth.getUser()
      const uid = userData?.user?.id
      if (!uid) throw new Error('请先登录再发帖（邮箱魔法链接，无需注册）')

      // 发布即上线（v1.7.0）。
      // 旧实现一律写 pending 等人工审核，而全站只有 1 个管理员 ——
      // 结果每个人发完帖都石沉大海，反馈成「发帖功能不能用」。
      // 现在改为「先发后审」：内容立即出现在社区，卡片上标出作者是否已认证，
      // 违规内容靠敏感词前置拦截 + 举报下架 + 每日额度兜底。
      // 认证用户照旧直发，只是多一枚徽章。
      const row = {
        title: String(payload.title || '').trim(),
        content: String(payload.content || ''),
        category: 'forum',
        topic: ['筹备期', '进行中', '复盘期', '其他'].includes(payload.topic) ? payload.topic : '其他',
        team_name: String(payload.team || '').slice(0, 30),
        contact: String(payload.contact || '').slice(0, 50),
        images: Array.isArray(payload.images) ? payload.images.filter(Boolean).slice(0, 9) : [],
        media: Array.isArray(payload.media) ? payload.media.filter((m) => m && m.src).slice(0, 9) : [],
        author_id: uid,
        status: 'published'
      }
      // 离线队列重放幂等：仅当 idempotencyKey 是合法 uuid 才带上
      //（列类型 uuid，非 uuid 字符串会整单报错；缺列时由 DB 默认 gen_random_uuid() 兜底）
      if (isUuid(payload.idempotencyKey)) row.idempotency_key = payload.idempotencyKey
      const { data, error } = await supabase.from('posts').insert(row).select(PUBLIC_POST_COLUMNS).single()
      // 23505 = idempotency_key 唯一冲突：说明此前已入库（离线重放场景），视为成功出队
      if (error) {
        if (error.code === '23505' && row.idempotency_key) return mapPostFromRemote(row)
        throw error
      }
      return mapPostFromRemote(data)
    }
    await delay()
    const post = {
      id: payload.id || uid(),
      title: String(payload.title || '').trim() || '(无标题)',
      content: String(payload.content || ''),
      author: payload.team || '匿名团队',
      contact: payload.contact || '',
      date: payload.date || localDate(),
      topic: ['筹备期', '进行中', '复盘期', '其他'].includes(payload.topic) ? payload.topic : '其他',
      pinned: false,
      featured: false,
      status: 'pending',
      images: Array.isArray(payload.images) ? payload.images.filter(Boolean).slice(0, 9) : [],
      media: Array.isArray(payload.media) ? payload.media.filter((m) => m && m.src).slice(0, 9) : [],
      replies: []
    }
    const list = runtimePosts()
    list.unshift(post)
    writeJSON(LS.runtimePosts, list)
    return post
  },

  /**
   * 回帖；@他人 → 生成提及通知；回复他人帖 → 生成被回复通知（MVP 匿名回帖人）
   * reply.parentId 存在时表示"回复某一楼"（楼中楼）。
   */
  async addReply(postId, reply = {}) {
    // 回帖与发帖同一套敏感词拦截（此前只拦截了发帖，回帖是绕过缺口）
    const hit = this.containsSensitive(reply.content)
    if (hit) throw new Error(`回复包含敏感词「${hit}」，请修改后再发送`)
    const parentId = reply.parentId != null && reply.parentId !== '' ? reply.parentId : null
    if (supabase) {
      const { data: userData } = await supabase.auth.getUser()
      const uid = userData?.user?.id
      if (!uid) throw new Error('请先登录再回帖（邮箱魔法链接，无需注册）')
      const content = String(reply.content || '').trim()
      if (!content) throw new Error('回复内容不能为空')
      const row = { post_id: postId, author_id: uid, content: content.slice(0, 5000) }
      const { data, error } = await supabase
        .from('post_replies')
        .insert(parentId ? { ...row, parent_id: Number(parentId) } : row)
        .select()
        .single()
      // 23503/42703 等：老库还没有 parent_id 列 → 退化成顶层回复，不让用户白写一段话
      if (error && parentId && /parent_id/.test(error.message || '')) {
        const retry = await supabase.from('post_replies').insert(row).select().single()
        if (retry.error) throw retry.error
        return {
          id: retry.data.id,
          author: '我',
          content: retry.data.content,
          date: String(retry.data.created_at || '').slice(0, 10),
          parentId: null
        }
      }
      if (error) throw error
      return {
        id: data.id,
        author: '我',
        content: data.content,
        date: String(data.created_at || '').slice(0, 10),
        parentId: data.parent_id != null ? String(data.parent_id) : null
      }
    }
    await delay()
    const item = {
      id: uid(),
      author: reply.author || '热心队员',
      content: String(reply.content || ''),
      date: localDate(),
      parentId: parentId != null ? String(parentId) : null
    }
    const map = runtimeRepliesMap()
    map[postId] = map[postId] || []
    map[postId].push(item)
    writeJSON(LS.runtimeReplies, map)

    const post = findPost(postId)
    if (post && post.author !== item.author) {
      pushNotification({
        type: 'reply',
        text: `${item.author} 回复了你的帖子「${truncate(post.title, 20)}」`,
        postId: post.id
      })
    }
    parseMentions(item.content).forEach((name) => {
      if (name !== item.author) {
        pushNotification({ type: 'mention', text: `${item.author} 在回复中提到了 @${name}`, postId })
      }
    })
    return item
  },

  /** 点赞切换；赞他人帖 → 通知作者 */
  /**
   * 点赞切换。
   *
   * 2026-11-03 修：此前这里**只有本地 localStorage 分支**，远端模式下点了赞
   * 只写进自己浏览器，换设备/清缓存就没了，likes 表因此长期是 0 行——
   * 不是用户不点，是点了没落库。
   * posts.likes_count 由 trg_likes_sync 触发器回写，通知由 trg_notify_on_like 发，
   * 这里只管 likes 表的增删，然后读回真实计数。
   */
  async toggleLike(postId) {
    if (isRemoteMode) {
      const { data: u } = await supabase.auth.getUser()
      const uid = u?.user?.id
      if (!uid) throw new Error('登录后才能点赞')
      const pid = Number(postId)
      if (!Number.isFinite(pid)) throw new Error('帖子标识异常，刷新后重试')

      const { data: exist, error: qErr } = await supabase
        .from('likes').select('id').eq('user_id', uid).eq('post_id', pid).maybeSingle()
      if (qErr) throw qErr

      if (exist) {
        const { error } = await supabase.from('likes').delete().eq('id', exist.id)
        if (error) throw error
      } else {
        const { error } = await supabase.from('likes').insert({ user_id: uid, post_id: pid })
        if (error) throw error
      }

      const { data: row } = await supabase.from('posts').select('likes_count').eq('id', pid).maybeSingle()
      return { id: String(postId), liked: !exist, likes: Number(row?.likes_count) || 0 }
    }

    await delay()
    const pid = String(postId)
    const me = getMe()
    const reacts = reactMap()
    reacts[pid] = reacts[pid] || { views: 0, likes: 0, collects: 0 }
    const idx = me.likedIds.indexOf(pid)
    let liked
    if (idx >= 0) {
      me.likedIds.splice(idx, 1)
      reacts[pid].likes = Math.max(0, reacts[pid].likes - 1)
      liked = false
    } else {
      me.likedIds.push(pid)
      reacts[pid].likes += 1
      liked = true
    }
    writeJSON(LS.me, me)
    writeJSON(LS.react, reacts)
    if (liked) {
      const post = findPost(pid)
      if (post && post.author !== getProfile().name) {
        pushNotification({ type: 'like', text: `有人赞了你的帖子「${truncate(post.title, 20)}」`, postId: post.id })
      }
    }
    return { id: pid, liked, likes: reacts[pid].likes }
  },

  /**
   * 收藏切换。
   *
   * 同 toggleLike：之前只有本地分支，收藏永远进不了 favorites 表。
   * favorites 的 RLS 只让本人读自己那几行（防止被推断出谁收藏了什么），
   * 所以拿不到全站收藏总数，collects 返回 null，页面据此不显示数字——
   * 显示一个恒为 0 的数字比不显示更误导。
   */
  async toggleCollect(postId) {
    if (isRemoteMode) {
      const { data: u } = await supabase.auth.getUser()
      const uid = u?.user?.id
      if (!uid) throw new Error('登录后才能收藏')
      const pid = Number(postId)
      if (!Number.isFinite(pid)) throw new Error('帖子标识异常，刷新后重试')

      const { data: exist, error: qErr } = await supabase
        .from('favorites').select('id').eq('user_id', uid).eq('post_id', pid).maybeSingle()
      if (qErr) throw qErr

      if (exist) {
        const { error } = await supabase.from('favorites').delete().eq('id', exist.id)
        if (error) throw error
      } else {
        const { error } = await supabase.from('favorites').insert({ user_id: uid, post_id: pid })
        if (error) throw error
      }
      return { id: String(postId), collected: !exist, collects: null }
    }

    await delay()
    const pid = String(postId)
    const me = getMe()
    const reacts = reactMap()
    reacts[pid] = reacts[pid] || { views: 0, likes: 0, collects: 0 }
    const idx = me.collectedIds.indexOf(pid)
    let collected
    if (idx >= 0) {
      me.collectedIds.splice(idx, 1)
      reacts[pid].collects = Math.max(0, reacts[pid].collects - 1)
      collected = false
    } else {
      me.collectedIds.push(pid)
      reacts[pid].collects += 1
      collected = true
    }
    writeJSON(LS.me, me)
    writeJSON(LS.react, reacts)
    return { id: pid, collected, collects: reacts[pid].collects }
  },

  /**
   * 详情页打开时取「我对这篇帖子的动作状态」。
   * 远端模式下不查这一步，刷新后点赞/收藏按钮会回到未选中——
   * 用户会以为自己刚才的操作没生效，于是再点一次，反而取消掉了。
   */
  async getPostReactions(postId) {
    const pid = Number(postId)
    if (isRemoteMode && Number.isFinite(pid)) {
      const { data: u } = await supabase.auth.getUser()
      const uid = u?.user?.id
      if (!uid) return { liked: false, collected: false, likes: 0, collects: null }
      const [like, fav, row] = await Promise.all([
        supabase.from('likes').select('id').eq('user_id', uid).eq('post_id', pid).maybeSingle(),
        supabase.from('favorites').select('id').eq('user_id', uid).eq('post_id', pid).maybeSingle(),
        supabase.from('posts').select('likes_count').eq('id', pid).maybeSingle()
      ])
      return {
        liked: Boolean(like?.data),
        collected: Boolean(fav?.data),
        likes: Number(row?.data?.likes_count) || 0,
        collects: null
      }
    }
    const me = getMe()
    const reacts = reactMap()
    const r = reacts[String(postId)] || { likes: 0, collects: 0 }
    return {
      liked: me.likedIds.includes(String(postId)),
      collected: me.collectedIds.includes(String(postId)),
      likes: r.likes,
      collects: r.collects
    }
  },

  // 关注作者不在这里实现。
  // 原先 forum 和 social 各有一份 toggleFollow，api.js 用 Object.assign 合并时
  // 按文件名顺序后写覆盖，social 版把这份顶掉了，而两者返回字段不同
  // （{followed} vs {following}）——页面读 r.followed 永远 undefined。
  // 现在只保留 social.js 一份，以它为唯一事实来源。

  /** 举报：远端写入 reports 表（管理员后台可见）；本地演示仅生成受理通知 */
  async reportPost(postId, reason = '') {
    const ticket = `RPT-${Date.now()}`
    if (supabase) {
      // 修复 2026-10-29：此前写入 schema 中不存在的 feedback 表，远端必报错；
      // 改用 reports 表（reporter_id 为 not null 外键 → 必须登录；reason 长度 2-500）
      const { data: userData } = await supabase.auth.getUser()
      const uid = userData?.user?.id
      if (!uid) throw new Error('请先登录后再举报（邮箱魔法链接，无需注册）')
      const { error } = await supabase.from('reports').insert({
        reporter_id: uid,
        target_type: 'post',
        target_id: String(postId),
        reason: (String(reason || '').trim() || '未填写原因').slice(0, 500)
      })
      if (error) throw error
      return { id: postId, reason, ticket, status: 'received' }
    }
    await delay()
    pushNotification({
      type: 'report',
      text: `举报已受理（${truncate(reason || '未填写原因', 30)}），受理号 ${ticket}，处理结果将尽快通知你`,
      postId
    })
    return { id: postId, reason, ticket, status: 'received' }
  },

  /** 通知中心列表（远端：读本人的 notifications 表；本地：localStorage） */
  async getNotifications() {
    if (supabase) {
      const { data: userData } = await supabase.auth.getUser()
      const uid = userData?.user?.id
      if (uid) {
        const { data, error } = await supabase
          .from('notifications')
          .select('id, type, title, body, post_id, read_at, created_at')
          .eq('user_id', uid)
          .order('created_at', { ascending: false })
          .limit(50)
        if (!error) {
          return (data || []).map((n) => ({
            id: n.id,
            type: n.type,
            title: n.title,
            body: n.body || '',
            postId: n.post_id,
            date: String(n.created_at || '').slice(0, 10),
            createdAt: n.created_at,
            read: Boolean(n.read_at)
          }))
        }
        console.warn('[forum] 通知读取失败，降级本地：', error.message)
      }
    }
    await delay(120)
    return readJSON(LS.notifications, [])
  },

  /** 单条标记已读：进通知中心不再一键清空红点，用户看哪条标哪条 */
  async markOneRead(id) {
    if (!id) return
    if (supabase) {
      const { data: userData } = await supabase.auth.getUser()
      const uid = userData?.user?.id
      if (uid) {
        const { error } = await supabase
          .from('notifications')
          .update({ read_at: new Date().toISOString() })
          .eq('id', id)
          .eq('user_id', uid)
        if (!error) return
        console.warn('[forum] 单条已读失败：', error.message)
      }
    }
    const list = readJSON(LS.notifications, []).map((n) => (String(n.id) === String(id) ? { ...n, read: true } : n))
    writeJSON(LS.notifications, list)
  },

  /** 全部标记已读 */
  async markNotificationsRead() {
    if (supabase) {
      const { data: userData } = await supabase.auth.getUser()
      const uid = userData?.user?.id
      if (uid) {
        const { error } = await supabase
          .from('notifications')
          .update({ read_at: new Date().toISOString() })
          .eq('user_id', uid)
          .is('read_at', null)
        if (!error) return this.getNotifications()
        console.warn('[forum] 标记已读失败，降级本地：', error.message)
      }
    }
    const list = readJSON(LS.notifications, []).map((n) => ({ ...n, read: true }))
    writeJSON(LS.notifications, list)
    return list
  }
}
