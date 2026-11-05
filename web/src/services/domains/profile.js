/**
 * 领域：个人中心 profile（MVP 版）+ 管理后台（按专业评审报告 P0 改造）
 *
 * MVP 约定：
 *  - 不做账号体系（C 端）：无注册/登录交互，身份仅展示占位（访客 · 免注册）。
 *  - 实践里程由真实数据算出（见 getMilestones），不做积分/排行榜。
 *
 * 管理后台双模式：
 *  - 远端模式（VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY 存在）：
 *      Supabase 邮箱魔法链接登录，profiles.role ∈ moderator/admin 才放行；
 *      前端守卫仅为体验层，RLS 后端兜底已在 schema.sql 就绪（admin/profiles 策略）。
 *  - 本地/打包模式（无 Supabase 环境变量）：
 *      登录口令 = import.meta.env.VITE_SITE_ADMIN_TOKEN，由构建环境注入，
 *      口令绝不写进页面文案、不写进仓库；未配置时登录直接拒绝并提示联系运维。
 *
 * 审计：通过/驳回动作一律写入 audit_logs（本地为 localStorage 'profile:audit-logs'），
 *      记录操作人、动作、对象、时间、驳回理由。
 */
import { getData, supabase, isRemoteMode } from '../internal.js'

const LS_PROFILE = 'profile:me'
const LS_MYPOSTS = 'profile:myposts'
const LS_ADMIN_GATE = 'profile:admin-gate' // 演示模式下的会话门禁标记（仅页面读取）
const LS_ADMIN_BOOTED = 'profile:admin-booted' // 演示待审核数据只 bootstrap 一次
const LS_AUDIT = 'profile:audit-logs'

const DEFAULT_PROFILE = {
  nickname: '萤火同学（访客）',
  school: '未填写（MVP 免注册）',
  role: '访客 · 免注册',
  reputation: 60
}

/**
 * 实践里程：四段，全部由真实数据算出来。
 *
 * 为什么不是"徽章墙"：
 *   旧实现是六枚写死的假徽章（🌱🍎💡📢🤝🏅），全部 locked:true，且没有任何页面调用。
 *   这种设计在公益场景里尤其糟：它承诺了激励却不兑现，还把"支教 20 学时"这类
 *   根本采不到的数据写成规则。现在的四段只对应平台上真能发生的动作，且每一段
 *   都能说清"凭什么算完成"。
 *
 * 为什么不做排行榜/积分：
 *   三下乡是公益实践，一旦排名就会出现刷量队；完成感来自"这段路走完了"，
 *   不来自比别人高几分。
 */

// 我的帖子演示种子（首次访问写入 localStorage）
const DEMO_MYPOSTS = [
  { id: 101, title: '我们队今年在静宁苹果园的 21 天', date: '2026-10-18', excerpt: '从介绍信到蹲点冷库，把一趟县域产业调研完整复盘了一遍……' },
  { id: 102, title: '投稿中华网前后，我们改了 6 稿', date: '2026-10-25', excerpt: '官媒投稿不是写完就投：标题、电头、数据出处都要按对方格式调整……' }
]

function readProfile() {
  try {
    return { ...DEFAULT_PROFILE, ...JSON.parse(localStorage.getItem(LS_PROFILE) || '{}') }
  } catch {
    return { ...DEFAULT_PROFILE }
  }
}

/** RPC 未安装（迁移未执行）判定：PostgREST 找不到函数时的几种报错形态 */
function isMissingFunction(error) {
  const code = error?.code || ''
  const msg = String(error?.message || '')
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    /could not find the function|function .* does not exist|schema cache/i.test(msg)
  )
}

/** 把服务端异常翻译成人能看懂的一句话 */
function describeReviewError(msg = '') {
  const m = String(msg)
  if (/moderator required|forbidden: moderator/i.test(m)) return '当前账号没有审核权限（需要审核员或管理员角色）'
  if (/anonymous/i.test(m)) return '请先登录管理员账号'
  if (/已被其他审核员领取|claim/i.test(m)) return '这条已被其他审核员领取，请刷新队列后再试'
  if (/至少 5 个字/.test(m)) return '驳回必须填写至少 5 个字的理由'
  if (/target not found/i.test(m)) return '内容不存在或已被删除'
  if (/audit_logs|只追加/.test(m)) return '审计写入失败，操作已回滚'
  return m || '审核失败，请稍后重试'
}

function readJson(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null')
    return v ?? fallback
  } catch {
    return fallback
  }
}

/** 演示 bootstrap：forum 种子全为 open、practices 暂存为空，注入 1 条帖子 + 1 条档案待审核演示数据 */
function bootstrapPending() {
  if (localStorage.getItem(LS_ADMIN_BOOTED)) return
  localStorage.setItem(LS_ADMIN_BOOTED, '1')
  const forumRows = getData('forum', [])
  if (Array.isArray(forumRows)) {
    forumRows.push({
      id: 901,
      title: '【待审】求带：想在学校开三下乡经验分享会，场地怎么申请？',
      content: '新学期想面向大一同学做一场组队经验分享，问学生活动中心场地预约流程。',
      author: '萌新小杨',
      date: new Date().toISOString().slice(0, 10),
      topic: '筹备期',
      status: 'pending',
      replies: []
    })
  }
  const list = readJson('practices:pending-submissions', [])
  list.push({
    id: 902,
    title: '静宁苹果产业调研档案（待审）',
    author: '静宁实践团',
    date: new Date().toISOString().slice(0, 10),
    theme: '产业调研',
    province: '甘肃',
    summary: '围绕静宁苹果全产业链的 21 天调研：合作社、冷库、电商直播间。',
    status: 'pending',
    outputs: ['产业升级建议书', '访谈记录 102 人次'],
    pitfalls: ['介绍信须提前两周']
  })
  localStorage.setItem('practices:pending-submissions', JSON.stringify(list))
}

export default {
  /** 当前用户档案（C 端 MVP：仅展示，无注册登录） */
  /** 我的帖子：localStorage 种子聚合 */
  /** 我的收藏：forum 种子 × localStorage forum:saved */
  /** 我的关注：forum 种子 × localStorage forum:followed */
  /**
   * 实践里程（四段）：立项 → 对接 → 执行 → 归档。
   * 每段给出 done / 证据文案 / 还差什么，页面只负责画，不做判断。
   */
  async getMilestones() {
    await new Promise((r) => setTimeout(r, 120))
    const pracs = readJson('practices:pending-submissions', [])
    const joined = readJson('teams:joined', [])
    const claims = readJson('demands:claims', [])
    const myDemands = readJson('demands:local', [])
    const posts = readJson(LS_MYPOSTS, [])

    const reportPosts = posts.length + readJson('forum:runtime:posts', []).length
    const timelineNodes = pracs.reduce((s, p) => s + (Array.isArray(p.timeline) ? p.timeline.length : 0), 0)
    const outputs = pracs.reduce((s, p) => s + (Array.isArray(p.outputs) ? p.outputs.length : 0), 0)
    const published = pracs.filter((p) => p.status === 'published' || p.status === 'open').length

    return [
      {
        key: 'launch',
        name: '立项',
        desc: '有一份要做的实践',
        done: pracs.length > 0 || reportPosts > 0,
        evidence: pracs.length ? `已建档 ${pracs.length} 份` : reportPosts ? `已记录 ${reportPosts} 条` : '',
        next: '新建一份实践档案，或先发一条动态'
      },
      {
        key: 'connect',
        name: '对接',
        desc: '和需求方连上',
        done: claims.length > 0 || myDemands.length > 0,
        evidence: claims.length ? `已申请 ${claims.length} 条需求` : myDemands.length ? `已发布 ${myDemands.length} 条需求` : '',
        next: '在需求广场申请一次对接，或自己发一条需求'
      },
      {
        key: 'field',
        name: '执行',
        desc: '过程留下了记录',
        done: timelineNodes >= 2 || joined.length > 0,
        evidence: timelineNodes ? `过程节点 ${timelineNodes} 个` : joined.length ? `已报名 ${joined.length} 支队伍` : '',
        next: '在档案里补两个过程节点（哪天做了什么）'
      },
      {
        key: 'archive',
        name: '归档',
        desc: '产出可以给别人用',
        done: outputs > 0 && (published > 0 || outputs >= 2),
        evidence: outputs ? `可复用产出 ${outputs} 项` : '',
        next: '补一条可复用产出：教案、问卷、访谈提纲都算'
      }
    ]
  },

  /**
   * 一键生成实践报告：聚合 我的档案 + stats + 我的帖子 + 已报名队伍。
   */
  async generateReport() {
    await new Promise((r) => setTimeout(r, 250))
    const p = readProfile()
    const stats = getData('stats', {})
    const posts = readJson(LS_MYPOSTS, DEMO_MYPOSTS)
    const joined = readJson('teams:joined', [])
    const hours = Number(stats.volunteerHours) || 0
    return {
      title: `2026 三下乡实践报告 · ${p.nickname}`,
      generatedAt: new Date().toLocaleString('zh-CN'),
      nickname: p.nickname,
      school: p.school,
      // 报告可能被导出成对外材料，这里不暴露数据库里的原始角色
      // （管理员的 role 是 admin，直接拼出来等于自报身份）
      role: '实践者',
      reputation: p.reputation,
      hours,
      joinedTeams: joined.length,
      articlesCount: Number(stats.articlesCount) || posts.length,
      mediaCount: Number(stats.mediaCount) || 0,
      provinces: Number(stats.provinces) || 1,
      posts,
      portrait: `${p.school ? p.school + ' · ' : ''}累计记录 ${posts.length} 篇实践内容，覆盖 ${Number(stats.provinces) || 1} 个省份。`,
      achievements: [
        `志愿服务时长 ${hours} 小时`,
        `实践成果稿件 ${Number(stats.articlesCount) || posts.length} 篇`,
        `获媒体收录 ${Number(stats.mediaCount) || 0} 次`,
        `参与队伍报名 ${joined.length} 支`
      ],
      lessons: [
        '介绍信要提前两周开：学院团委 + 当地对接单位双轨并行，临时补办会耽误进村。',
        '安全培训不能省：安全帽、绝缘鞋、带队人签字，一样都不能少。',
        '官媒投稿要按对方格式改：电头、数据出处、采访对象脱敏，改满 6 稿是常态。'
      ]
    }
  },

  // ---------------- 管理后台（Functions 鉴权对接 + 演示模式兜底） ----------------
  // 服务端契约（Functions 并行开发中）：
  //   GET  /api/admin-me      → 200 {ok:true,role} / 401 / 404|503
  //   POST /api/admin-login   {token} → 200 {ok:true} / 401 / 503
  //   POST /api/admin-logout  → 204
  // 本地/打包无 Functions 时自动落入演示模式：404/503 判定，
  // 登录仍比对构建期注入的 import.meta.env.VITE_SITE_ADMIN_TOKEN（页面不显示、不硬编码默认值）。

  /** 演示模式是否已配置本地口令（仅决定按钮可用态，不回显值） */
  demoTokenConfigured() {
    return Boolean(import.meta.env.VITE_SITE_ADMIN_TOKEN)
  },

  /** 挂载自检：返回 { authed, role, mode }；mode='demo' 表示服务不可用 */
  async adminCheckSession() {
    try {
      const res = await fetch('/api/admin-me', { headers: { Accept: 'application/json' } })
      if (res.status === 200) {
        const data = await res.json().catch(() => null)
        if (data && data.ok) return { authed: true, role: data.role || 'admin', mode: 'remote' }
      }
      if (res.status === 401) return { authed: false, mode: 'remote' }
      // 404/503/非 JSON（SPA 回退）→ 演示模式：会话标记即会话（mock 无服务端 cookie）
      if (sessionStorage.getItem(LS_ADMIN_GATE) === '1') return { authed: true, mode: 'demo' }
      return { authed: false, mode: 'demo' }
    } catch {
      if (sessionStorage.getItem(LS_ADMIN_GATE) === '1') return { authed: true, mode: 'demo' }
      return { authed: false, mode: 'demo' }
    }
  },

  /**
   * 登录：先 POST /api/admin-login；服务不可用（404/503/非 JSON）时
   * 落入演示模式本地比对。成功写入会话标记。
   */
  async adminLogin(token) {
    const t = String(token || '').trim()
    try {
      const res = await fetch('/api/admin-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: t })
      })
      if (res.status === 200) {
        const data = await res.json().catch(() => null)
        if (data && data.ok) {
          sessionStorage.setItem(LS_ADMIN_GATE, '1')
          return { ok: true, mode: 'remote' }
        }
      }
      if (res.status === 401) return { ok: false, message: '访问口令无效。', mode: 'remote' }
      // 404/503/非 JSON → 落入演示模式
    } catch {
      // 网络异常 → 演示模式
    }
    const expected = import.meta.env.VITE_SITE_ADMIN_TOKEN || ''
    if (!expected) return { ok: false, reason: 'unconfigured', message: '未配置演示口令。' }
    if (t !== expected) return { ok: false, message: '访问口令无效。', mode: 'demo' }
    sessionStorage.setItem(LS_ADMIN_GATE, '1')
    return { ok: true, mode: 'demo' }
  },

  /** 退出：POST /api/admin-logout（忽略失败）+ 清除本地演示会话标记 */
  async adminLogout() {
    try {
      await fetch('/api/admin-logout', { method: 'POST' })
    } catch {
      // 演示模式无服务，忽略
    }
    sessionStorage.removeItem(LS_ADMIN_GATE)
    return { ok: true }
  },

  /** 审核队列：security definer rpc 单请求取帖子+档案（含联系方式，函数内自查 moderator 角色）。
   *  替代原直连 select：直连列名与表结构错位（region_code/duration/headcount 不存在），
   *  且 contact 被列权限拦截必 401；rpc 以 owner 身份执行，契约稳定。 */
  async getPendingItems() {
    if (supabase) {
      const { data, error } = await supabase.rpc('get_review_queue')
      if (error) throw error
      return (data || []).map((r) => ({
        kind: r.kind,
        kindLabel: r.kind === 'forum' ? '帖子' : '实践档案',
        id: r.id,
        title: r.title,
        author: r.author || (r.kind === 'practice' ? '—' : '匿名团队'),
        date: String(r.created_at || '').slice(0, 10),
        summary: r.summary || '',
        status: r.status,
        images: Array.isArray(r.images) ? r.images : [],
        contact: r.contact || '',
        // source=intake：小队用录入链接自己交的，审核台要能一眼区分「站内投稿」和「外部收集」
        source: r.source || 'self',
        teamName: r.team || r.author || '',
        // 小队自填的档案要能看图再决定通不通过，没图的旧数据保持空数组
        photos: Array.isArray(r.images) ? r.images : [],
        region: [r.province, r.city].filter(Boolean).join(' ')
      }))
    }
    await new Promise((r) => setTimeout(r, 200))
    bootstrapPending()
    const runtimePending = readJson('forum:runtime:posts', []).filter((p) => p.status === 'pending')
    const forumRows = [
      ...(Array.isArray(getData('forum', [])) ? getData('forum', []) : []),
      ...runtimePending
    ]
      .filter((p) => p.status === 'pending')
      .map((p) => ({
        kind: 'forum',
        kindLabel: '帖子',
        id: p.id,
        title: p.title,
        author: p.author,
        date: p.date,
        summary: p.content,
        status: p.status,
        images: Array.isArray(p.images) ? p.images : []
      }))
    const practiceRows = readJson('practices:pending-submissions', [])
      .filter((p) => p.status === 'pending')
      .map((p) => ({
        kind: 'practice',
        kindLabel: '实践档案',
        id: p.id,
        title: p.title,
        author: p.author || p.team_name,
        date: p.date,
        summary: p.summary,
        status: p.status,
        images: [],
        teamName: p.team_name,
        region: p.region_code,
        startDate: p.start_date,
        endDate: p.end_date,
        duration: p.duration,
        headcount: p.headcount,
        outputs: p.outputs,
        pitfalls: p.pitfalls,
        contact: p.contact
      }))
    return [...forumRows, ...practiceRows]
  },

  /**
   * 小队录入链接清单（仅 moderator/admin）。
   * 令牌存在 team_intake_tokens（无 RLS 策略），anon 读不到，只能经这个后端接口取。
   */
  async adminIntakeList() {
    if (!supabase) return { ok: false, message: '本地演示模式不支持' }
    const { data } = await supabase.auth.getSession()
    const token = data?.session?.access_token
    if (!token) return { ok: false, message: '请先登录管理员账号' }
    try {
      const res = await fetch('/api/moderation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'intake_list' })
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || !j.ok) return { ok: false, message: j.error || '读取失败' }
      return { ok: true, items: j.items || [] }
    } catch {
      return { ok: false, message: '网络不可用' }
    }
  },

  /** 重置某队的录入链接（旧链接立即失效） */
  async adminRotateIntake(teamId) {
    if (!supabase) return { ok: false, message: '本地演示模式不支持' }
    const { data } = await supabase.auth.getSession()
    const token = data?.session?.access_token
    if (!token) return { ok: false, message: '请先登录管理员账号' }
    try {
      const res = await fetch('/api/moderation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'intake_rotate', teamId })
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || !j.ok) return { ok: false, message: j.error || '重置失败' }
      return { ok: true, token: j.token }
    } catch {
      return { ok: false, message: '网络不可用' }
    }
  },

  /**
   * 审核动作：approve / reject（reject 必须带理由）。
   * 更新运行时状态，并写 audit_logs（操作人/动作/对象/时间/理由）。
   */
  async reviewItem(kind, id, action, reason = '', operatorLabel = '管理员') {
    if (supabase) {
      const { data: userData } = await supabase.auth.getUser()
      const uid = userData?.user?.id
      if (!uid) return { ok: false, message: '请先登录管理员账号' }

      const note = action === 'reject' ? String(reason || '').trim().slice(0, 200) : ''
      if (action === 'reject' && note.length < 5) {
        return { ok: false, message: '驳回必须填写至少 5 个字的理由' }
      }

      // 唯一放行入口：review_decide()
      // 服务端会校验 moderator/admin、查抢单锁、写 reviewed_by / published_at 并落审计，
      // 前端不能再直接 update status —— 那样 reviewed_by 为空、审计也会因列名不符而静默失败。
      const { data, error } = await supabase.rpc('review_decide', {
        kind: kind === 'forum' ? 'post' : 'practice',
        tid: Number(id),
        action: action === 'approve' ? 'approve' : 'reject',
        reason: note || null
      })

      if (!error && data?.ok) {
        return { ok: true, item: { id, kind, status: data.to } }
      }
      if (error && !isMissingFunction(error)) {
        return { ok: false, message: describeReviewError(error.message) }
      }

      // 兜底：老库尚未执行 review_pipeline 迁移时（函数不存在），退回直连 update，
      // 但字段与审计列名一律对齐 schema.sql，避免写出「看似成功、实际没留痕」的假结果。
      const nextStatus = action === 'approve' ? 'published' : 'rejected'
      const patch = {
        status: nextStatus,
        review_state: 'done',
        reviewed_by: uid,
        reviewed_at: new Date().toISOString(),
        review_note: note || null
      }
      if (action === 'approve') patch.published_at = new Date().toISOString()
      const table = kind === 'forum' ? 'posts' : 'practices'
      const { error: upErr } = await supabase.from(table).update(patch).eq('id', id)
      if (upErr) return { ok: false, message: upErr.message }
      try {
        await supabase.from('audit_logs').insert({
          operator_id: uid,
          action: action === 'approve' ? 'review.approve' : 'review.reject',
          target_type: kind === 'forum' ? 'post' : 'practice',
          target_id: String(id),
          result: 'success'
        })
      } catch { /* 审计失败不阻断审核，但审核本身已落库 */ }
      return { ok: true, item: { id, kind, status: nextStatus } }
    }
    await new Promise((r) => setTimeout(r, 200))
    let target = null
    if (kind === 'forum') {
      // 先找运行时新帖（localStorage），再找种子注入的演示待审帖；posts/practices 状态统一 pending/published/rejected
      const runtimeList = readJson('forum:runtime:posts', [])
      target = runtimeList.find((p) => String(p.id) === String(id))
      if (target) {
        target.status = action === 'approve' ? 'published' : 'rejected'
        localStorage.setItem('forum:runtime:posts', JSON.stringify(runtimeList))
      } else {
        target = (Array.isArray(getData('forum', [])) ? getData('forum', []) : [])
          .find((p) => String(p.id) === String(id))
        if (!target) return { ok: false, message: '未找到该帖子' }
        // 种子帖只读：改内存对象刷新即丢，审核结果必须落到 localStorage 覆盖层
        // （forum.js mergePosts 读取 forum:seed:status 作为最终状态）
        const overrides = readJson('forum:seed:status', {})
        overrides[String(id)] = action === 'approve' ? 'published' : 'rejected'
        localStorage.setItem('forum:seed:status', JSON.stringify(overrides))
      }
    } else {
      const list = readJson('practices:pending-submissions', [])
      target = list.find((p) => String(p.id) === String(id))
      if (!target) return { ok: false, message: '未找到该档案' }
      target.status = action === 'approve' ? 'published' : 'rejected'
      localStorage.setItem('practices:pending-submissions', JSON.stringify(list))
    }
    // audit_logs（本地：localStorage；远端模式后续落 supabase.audit_logs 表）
    const logs = readJson(LS_AUDIT, [])
    logs.unshift({
      operator: operatorLabel,
      action: action === 'approve' ? '通过' : '驳回',
      objectKind: kind === 'forum' ? '帖子' : '实践档案',
      objectId: String(id),
      title: target.title || '',
      reason: action === 'reject' ? String(reason || '').slice(0, 200) : '',
      at: new Date().toISOString()
    })
    localStorage.setItem(LS_AUDIT, JSON.stringify(logs.slice(0, 50)))
    return { ok: true, item: { ...target, kind, kindLabel: kind === 'forum' ? '帖子' : '实践档案' } }
  },

  /** 审核记录（audit_logs 本地视图） */
  async getAuditLogs() {
    await new Promise((r) => setTimeout(r, 100))
    return readJson(LS_AUDIT, [])
  },

  /**
   * 我的投稿：本人帖子（posts.category='forum'）+ 本人实践档案（practices.created_by）。
   * 含待审/已发布/未通过状态与驳回理由。
   */
  async getMySubmissions() {
    if (supabase) {
      const { data: userData } = await supabase.auth.getUser()
      const uid = userData?.user?.id
      if (!uid) return []
      const { data: postRows, error: e1 } = await supabase
        .from('posts')
        .select('id,title,created_at,status,images,review_note')
        .eq('category', 'forum')
        .eq('author_id', uid)
        .order('created_at', { ascending: false })
      if (e1) throw e1
      // 注意：这里不能再 select contact。
      // 2026-11-05 起 posts/practices 的 contact 列已从 anon/authenticated 收回
      // （页面上承诺「仅管理员可见」，但原先整表可读，属于说了不给看其实全公开）。
      // 一旦请求里带上 contact，整条查询会 401，"我的投稿"直接白屏。
      const { data: pracRows, error: e2 } = await supabase
        .from('practices')
        .select('id,team_name,title,summary,region_code,start_date,end_date,duration,headcount,outputs,pitfalls,status,created_at')
        .eq('created_by', uid)
        .order('created_at', { ascending: false })
      if (e2) console.warn('[profile] 我的档案查询失败', e2)
      return [
        ...(postRows || []).map((r) => ({
          kind: 'post',
          kindLabel: '帖子',
          id: r.id,
          title: r.title,
          date: String(r.created_at || '').slice(0, 10),
          status: r.status,
          images: Array.isArray(r.images) ? r.images : [],
          reviewNote: r.review_note || ''
        })),
        ...(pracRows || []).map((r) => ({
          kind: 'practice',
          kindLabel: '实践档案',
          id: r.id,
          title: r.title,
          date: String(r.created_at || '').slice(0, 10),
          status: r.status,
          images: [],
          reviewNote: '',
          teamName: r.team_name,
          summary: r.summary,
          region: r.region_code,
          startDate: r.start_date,
          endDate: r.end_date,
          duration: r.duration,
          headcount: r.headcount,
          outputs: r.outputs,
          pitfalls: r.pitfalls,
          contact: r.contact
        }))
      ]
    }
    // 本地演示：运行时新帖 + 档案暂存区
    const runtime = readJson('forum:runtime:posts', []).map((p) => ({
      kind: 'post',
      kindLabel: '帖子',
      id: p.id,
      title: p.title,
      date: p.date,
      status: p.status === 'open' ? 'published' : p.status === 'closed' ? 'rejected' : p.status || 'pending',
      images: Array.isArray(p.images) ? p.images : [],
      reviewNote: ''
    }))
    const pracs = readJson('practices:pending-submissions', []).map((p) => ({
      kind: 'practice',
      kindLabel: '实践档案',
      id: p.id,
      title: p.title,
      date: p.date,
      status: p.status || 'pending',
      images: [],
      reviewNote: '',
      teamName: p.team_name,
      summary: p.summary,
      region: p.region_code,
      startDate: p.start_date,
      endDate: p.end_date,
      duration: p.duration,
      headcount: p.headcount,
      outputs: p.outputs,
      pitfalls: p.pitfalls,
      contact: p.contact
    }))
    return [...runtime, ...pracs]
  },

  /**
   * 注销账号：删除登录账号与全部个人数据。
   *
   * 为什么走 RPC 而不是前端连删：
   *   anon key 没有删 auth.users 的权限，而 service_role 密钥不能下发到浏览器。
   *   delete_my_account() 是 SECURITY DEFINER 函数，以库 owner 身份执行，
   *   内部用 auth.uid() 取当前用户 —— 不接受任何参数，调用者只能删自己。
   *
   * 隐私政策承诺「注销后删除全部个人数据」，这个函数就是那句承诺的落地。
   * 失败必须显性抛出，不能让用户以为注销了而数据还在。
   */
  async deleteAccount() {
    if (!isRemoteMode) throw new Error('当前是离线演示环境，没有可注销的账号')
    const { data, error } = await supabase.rpc('delete_my_account')
    if (error) throw new Error(error.message || '注销失败，请稍后重试')
    return data || { ok: true }
  },

  /**
   * 运营端：错误日志列表（RLS 只放行 moderator / admin）。
   *
   * 此前线上白屏、提交失败，运营端完全无从知晓 —— 只能等用户开口。
   * 这张表就是那份「用户没说出口的抱怨」。
   */
  async listErrorLogs(limit = 50) {
    if (!isRemoteMode || !supabase) return []
    const { data, error } = await supabase.from('error_logs')
      .select('id, level, message, stack, path, ua, app_version, created_at')
      .order('created_at', { ascending: false })
      .limit(Math.min(Number(limit) || 50, 200))
    if (error) {
      console.warn('[errorLogs] 读取失败：', error.message)
      return []
    }
    return (data || []).map((r) => ({
      id: r.id,
      level: r.level,
      message: r.message,
      stack: r.stack || '',
      path: r.path || '',
      ua: r.ua || '',
      version: r.app_version || '',
      at: r.created_at
    }))
  }
}
