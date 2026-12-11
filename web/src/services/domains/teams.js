/**
 * 领域：组队大厅 teams
 * 表名约定（远端模式）：teams、events
 * 说明：队伍报名 / 过来人咨询为 mock 写操作（写入 localStorage），
 *       后续接真实表时只需替换实现，页面调用方式不变。
 *
 * 数据容错：src/data/teams.json、events.json 由内容 agent 填充；
 * 文件缺失时使用本文件内置的演示种子兜底，保证模块可演示、可测试；
 * 一旦内容 agent 放入真实数据，自动优先读取真实数据。
 */
import { supabase, getData, remoteOrLocal } from '../internal.js'
import { todayISO } from '../../utils/date.js'
import { maskName } from '../../utils/privacy.js'
import { cityInfo, findCityByName, findProvinceCode } from '../../data/cities.js'

const LS_JOINED = 'teams:joined' // 已报名队伍 id 列表
const LS_CONSULTS = 'teams:consults' // 过来人咨询记录

// ---------- 演示种子（真实数据文件就位后自动被覆盖） ----------
const DEMO_TEAMS = [
  {
    id: 1,
    name: '静宁苹果产业升级调研团',
    school: '兰州大学',
    themes: ['产业调研', '乡村振兴'],
    province: '甘肃',
    city: '平凉·静宁',
    season: '成果季',
    intro: '围绕静宁苹果全产业链开展暑期调研：走访合作社、冷库与电商直播间，产出产业升级建议书。现招募文案整理与数据可视化队员。',
    leader: '静宁实践团',
    members: [
      { name: '静宁实践团', role: '队长' },
      { name: '苹果树下', role: '调研组' },
      { name: '塞外微光', role: '文案组' }
    ],
    status: '招募中',
    pinned: true,
    createdAt: '2026-09-12'
  },
  {
    id: 2,
    name: '县域农网电气服务队',
    school: '内蒙古科技大学',
    themes: ['电力服务', '电气工程'],
    province: '内蒙古',
    city: '包头',
    season: '实践季',
    intro: '面向县域配电网开展安全用电宣讲与线路巡检辅助服务，要求电气相关专业、能吃苦，队长带队全程跟岗供电所师傅。',
    leader: '包头小普',
    members: [
      { name: '包头小普', role: '队长' },
      { name: '塞外微光', role: '技术组' }
    ],
    status: '招募中',
    pinned: true,
    createdAt: '2026-07-01'
  },
  {
    id: 3,
    name: '长征红色足迹宣讲团',
    school: '西北师范大学',
    themes: ['红色宣讲', '文化记录'],
    province: '甘肃',
    city: '白银',
    season: '申报季',
    intro: '求助：我们需要一名会剪短视频的队友，把宣讲素材剪成 3 分钟以内的成片，优先分享过 b 站账号者。',
    leader: '长征路小文',
    members: [
      { name: '长征路小文', role: '队长' }
    ],
    status: '求助中',
    pinned: true,
    createdAt: '2026-10-08'
  },
  {
    id: 4,
    name: '留守儿童美育支教队',
    school: '天水师范学院',
    themes: ['支教助学', '美育'],
    province: '甘肃',
    city: '天水',
    season: '实践季',
    intro: '在乡镇中心小学开设两周美育课，教案与教具已备齐，队伍已满员，欢迎交流教案。',
    leader: '美育种子',
    members: [
      { name: '美育种子', role: '队长' },
      { name: '苹果树下', role: '队员' }
    ],
    status: '已满员',
    pinned: false,
    createdAt: '2026-06-20'
  },
  {
    id: 5,
    name: '非遗皮影记录小组',
    school: '西安美术学院',
    themes: ['文化记录', '非遗'],
    province: '陕西',
    city: '渭南',
    season: '成果季',
    intro: '已结项：完成了关中皮影戏 12 位老艺人的口述史记录。队伍转为「过来人」，欢迎低年级同学来请教选题与拍摄经验。',
    leader: '影影绰绰',
    members: [
      { name: '影影绰绰', role: '队长' },
      { name: '静宁实践团', role: '队员' }
    ],
    status: '已结项',
    pinned: false,
    createdAt: '2026-08-30'
  },
  {
    id: 6,
    name: '农村直播电商助农队',
    school: '中国农业大学',
    themes: ['电商助农', '产业调研'],
    province: '山东',
    city: '烟台',
    season: '申报季',
    intro: '为下一学期的苹果直播带货做筹备：招募选品与场控同学，要求有基础拍摄能力，开学后双周线上例会。',
    leader: '田间直播间',
    members: [
      { name: '田间直播间', role: '队长' }
    ],
    status: '招募中',
    pinned: false,
    createdAt: '2026-10-15'
  }
]

const DEMO_EVENTS = [
  { id: 1, title: '暑期实践成果报告会', type: '成果汇报', date: '2026-10-15', location: '校大礼堂', host: '校团委', desc: '各省级重点团队轮流汇报实践成果与调研报告亮点。', season: '成果季' },
  { id: 2, title: '优秀实践团队现场答辩', type: '评审答辩', date: '2026-10-22', location: '行政楼报告厅', host: '社会实践中心', desc: '30 支入围团队答辩，现场评选年度优秀团队。', season: '成果季' },
  { id: 3, title: '媒体投稿经验分享会', type: '经验交流', date: '2026-10-28', location: '线上·腾讯会议', host: '平台运营组', desc: '邀请中华网、中国大学生网收录稿件的团队分享投稿格式与选题技巧。', season: '成果季' },
  { id: 4, title: '2026 实践成果展·校内站', type: '成果展览', date: '2026-11-05', location: '学生活动中心', host: '校学生会', desc: '展板 + 影像放映 + 老艺人皮影表演专场。', season: '展示季' },
  { id: 5, title: '年度实践交流年会', type: '交流年会', date: '2026-12-10', location: '线上', host: '萤火·乡土青行', desc: '跨校团队年度复盘，发布下一年度路线图。', season: '展示季' },
  { id: 6, title: '2027 暑期立项宣讲会', type: '立项宣讲', date: '2026-03-15', location: '校图书馆报告厅', host: '校团委', desc: '新一轮三下乡立项政策解读与组队辅导。', season: '申报季' },
  { id: 7, title: '暑期出征仪式', type: '出征仪式', date: '2026-07-10', location: '学校南门广场', host: '校团委', desc: '全体实践团队授旗出征。', season: '实践季' }
]

// ---------- 季节工具 ----------
// 申报季：3-5 月组队立项；实践季：7-8 月田野实践；成果季：9-10 月总结；展示季：其余月份展览交流
export function seasonOfDate(dateStr) {
  const m = new Date(dateStr).getMonth() + 1
  if (m >= 3 && m <= 5) return '申报季'
  if (m >= 7 && m <= 8) return '实践季'
  if (m >= 9 && m <= 10) return '成果季'
  return '展示季'
}

/* ---------------- 远端行 ↔ 页面模型 ----------------
   表里存的是 teams 的原始列（description / themes[] / status='forming'），
   页面要的是 intro / themes / status='招募中' / leader / members。
   这层映射必须集中在这里，否则每个页面都会各自猜字段。 */
const TEAM_COLUMNS =
  'id,name,description,themes,theme,school,province,city,season,status,contact,pinned,max_members,creator_id,created_at,join_policy,announcement,skill_needs,home_city_code,practice_city_code'

/**
 * 城市字段归一：优先用库里的六位码；旧行没有码时从 province/city 文本反推。
 * 文本是历史遗留（「平凉·静宁」「甘肃省」），只在读时兜底，不再作为匹配依据。
 */
function resolveTeamCity(r) {
  const provinceCode = findProvinceCode(r.province || '')
  const practice =
    cityInfo(r.practice_city_code) ||
    findCityByName(r.city || '', provinceCode) ||
    null
  const home = cityInfo(r.home_city_code) || null
  return { provinceCode, practice, home }
}

/** 演示/本地队伍没走 mapTeam，这里补一次城市码，保证列表与推荐口径一致 */
function normalizeLocalTeam(t) {
  if (!t) return t
  const provinceCode = t.provinceCode || findProvinceCode(t.province || '')
  const practice =
    cityInfo(t.practiceCityCode) ||
    findCityByName(t.city || '', provinceCode) ||
    null
  const home = cityInfo(t.homeCityCode) || null
  return {
    ...t,
    provinceCode,
    practiceCityCode: practice?.code || '',
    practiceCityName: practice?.short || '',
    homeCityCode: home?.code || '',
    homeCityName: home?.short || ''
  }
}

const ROLE_LABEL = { leader: '队长', co_leader: '副队长', member: '队员' }

/** status 归一：数据库里是 forming/active/full/closed，页面文案是中文四种 */
function statusLabelOf(s) {
  if (s === 'forming' || s === 'active' || s === '招募中') return '招募中'
  if (s === 'full' || s === '已满员') return '已满员'
  if (s === 'closed' || s === '已结项') return '已结项'
  if (s === 'help' || s === '求助中') return '求助中'
  return s || '招募中'
}

function mapTeam(r, members = []) {
  const active = members.filter((m) => (m.status || 'active') === 'active')
  const pending = members.filter((m) => m.status === 'pending')
  const toMember = (m) => ({
    id: m.id,
    userId: m.user_id,
    // 公开名单里把手机号/QQ 号昵称遮住：队长是谁不该等于"队长的手机号是多少"
    name: maskName(m.profiles?.nickname || m.profiles?.username || '队员'),
    avatar: m.profiles?.avatar_url || '',
    role: ROLE_LABEL[m.role] || '队员',
    rawRole: m.role || 'member',
    note: m.note || '',
    joinedAt: String(m.joined_at || '').slice(0, 10)
  })
  const list = active.map(toMember)
  const pendingList = pending.map(toMember)
  const leader = list.find((m) => m.rawRole === 'leader')
  /* 种子队伍的简介里带着「（示例数据）」前缀。
     把它留在正文里会让平台显得像半成品——但直接删掉又是对读者的隐瞒。
     所以剥出来做成角标：正文干净，来源照样标得清楚。
     单一事实源是 teams.is_demo；简介前缀保留为历史数据的兜底。 */
  const rawIntro = String(r.description || '')
  const isDemo = r.is_demo === true || /^[（(]示例数据[）)]/.test(rawIntro)
  const { provinceCode, practice, home } = resolveTeamCity(r)
  return {
    id: r.id,
    name: r.name,
    school: r.school || '',
    themes: Array.isArray(r.themes) && r.themes.length ? r.themes : (r.theme ? [r.theme] : []),
    skillNeeds: Array.isArray(r.skill_needs) ? r.skill_needs : [],
    province: r.province || '',
    city: r.city || '',
    provinceCode,
    practiceCityCode: practice?.code || '',
    practiceCityName: practice?.short || '',
    homeCityCode: home?.code || '',
    homeCityName: home?.short || '',
    season: r.season || '',
    intro: rawIntro.replace(/^[（(]示例数据[）)]\s*/, ''),
    isDemo,
    contact: r.contact || '',
    announcement: r.announcement || '',
    joinPolicy: r.join_policy === 'approval' ? 'approval' : 'open',
    status: statusLabelOf(r.status),
    pinned: Boolean(r.pinned),
    maxMembers: Number(r.max_members) || 12,
    creatorId: r.creator_id || null,
    leader: leader?.name || '队长',
    leaderId: leader?.userId || r.creator_id || null,
    members: list,
    pendingMembers: pendingList,
    memberCount: list.length,
    createdAt: String(r.created_at || '').slice(0, 10)
  }
}

/** team_members 带出 profiles 昵称（依赖 team_members.user_id → profiles.id 外键）
 *  注意：pending 行只有本人与队内管理能读到（RLS），游客拿到的就是纯 active 名单。 */
async function fetchMembers(teamId) {
  const q = supabase
    .from('team_members')
    .select('id,team_id,user_id,role,status,note,joined_at,profiles(nickname,username,avatar_url)')
    .order('joined_at', { ascending: true })
  if (teamId != null) q.eq('team_id', Number(teamId))
  const { data, error } = await q
  if (error) throw error
  return data || []
}

/** 本地演示模式新建的队伍（与种子数据合并展示） */
const LS_LOCAL_TEAMS = 'teams:local'
function readLocalTeams() {
  try {
    const rows = JSON.parse(localStorage.getItem(LS_LOCAL_TEAMS) || '[]')
    return Array.isArray(rows) ? rows : []
  } catch {
    return []
  }
}
function writeLocalTeams(rows) {
  try {
    localStorage.setItem(LS_LOCAL_TEAMS, JSON.stringify(rows))
  } catch { /* 隐私模式忽略 */ }
}

export default {
  /** 队伍列表（pinned/置顶排序由页面完成） */
  getTeams() {
    return remoteOrLocal(
      async () => {
        const [teamsRes, memRes] = await Promise.all([
          supabase
            .from('teams')
            .select(TEAM_COLUMNS)
            .order('pinned', { ascending: false })
            .order('created_at', { ascending: false }),
          fetchMembers()
        ])
        if (teamsRes.error) throw teamsRes.error
        const byTeam = {}
        for (const m of memRes) (byTeam[m.team_id] = byTeam[m.team_id] || []).push(m)
        return (teamsRes.data || []).map((r) => mapTeam(r, byTeam[r.id] || []))
      },
      () => {
        const rows = getData('teams', [])
        const base = Array.isArray(rows) && rows.length ? rows : DEMO_TEAMS
        // 本地新建的排最前，保证「我刚建的队」立刻能看到
        return [...readLocalTeams(), ...base].map(normalizeLocalTeam)
      }
    )
  },

  /** 单支队伍详情 */
  async getTeam(id) {
    const localFind = () => {
      const rows = [...readLocalTeams(), ...(getData('teams', []) || [])]
      const source = rows.length ? rows : DEMO_TEAMS
      return normalizeLocalTeam(source.find((t) => String(t.id) === String(id)) || null)
    }
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from('teams')
          .select(TEAM_COLUMNS)
          .eq('id', Number(id))
          .maybeSingle()
        if (error) throw error
        if (!data) return localFind()
        const members = await fetchMembers(data.id).catch(() => [])
        return mapTeam(data, members)
      } catch (e) {
        console.warn('[teams] 远端读取失败，降级本地数据：', e?.message || e)
        return localFind()
      }
    }
    await new Promise((r) => setTimeout(r, 200))
    return localFind()
  },

  /**
   * 创建队伍。
   * 建队人自动成为队长由数据库触发器保证（teams → team_members.role='leader'），
   * 前端不重复写成员表，否则触发器和前端各插一次会撞 unique(team_id,user_id)。
   */
  async createTeam(payload = {}) {
    // 城市码是唯一匹配依据：接受码或名称，名称走本地城市表反查，存不进就留空。
    const practiceCity =
      cityInfo(payload.practiceCityCode) ||
      findCityByName(payload.practiceCity || payload.city, payload.provinceCode || findProvinceCode(payload.province)) ||
      null
    const homeCity =
      cityInfo(payload.homeCityCode) ||
      findCityByName(payload.homeCity, payload.homeProvinceCode || '') ||
      null
    const row = {
      name: String(payload.name || '').trim(),
      description: String(payload.intro || '').trim().slice(0, 2000),
      school: String(payload.school || '').trim().slice(0, 60) || null,
      province: String(payload.province || '').trim().slice(0, 20) || null,
      city: String(payload.city || practiceCity?.name || '').trim().slice(0, 30) || null,
      practice_city_code: practiceCity?.code || null,
      home_city_code: homeCity?.code || null,
      season: String(payload.season || '').trim() || null,
      themes: Array.isArray(payload.themes) ? payload.themes.slice(0, 5) : [],
      skill_needs: Array.isArray(payload.skillNeeds) ? payload.skillNeeds.slice(0, 6) : [],
      contact: String(payload.contact || '').trim().slice(0, 60) || null,
      max_members: Math.max(1, Math.min(60, Number(payload.maxMembers) || 12)),
      join_policy: payload.joinPolicy === 'approval' ? 'approval' : 'open',
      status: 'forming'
    }
    if (row.name.length < 2) throw new Error('队伍名称至少 2 个字')

    if (supabase) {
      const { data: userData } = await supabase.auth.getUser()
      const uid = userData?.user?.id
      if (!uid) {
        const err = new Error('登录后才能创建队伍')
        err.code = 'NEED_AUTH'
        throw err
      }
      const { data, error } = await supabase
        .from('teams')
        .insert({ ...row, creator_id: uid })
        .select(TEAM_COLUMNS)
        .single()
      if (error) {
        // 23505：同校同名队伍已存在（库里是 (lower(name), lower(school)) 唯一）
        if (error.code === '23505') throw new Error('你们学校已经有一支同名队伍了，换个名字或直接加入它')
        throw new Error(error.message || '创建失败，请稍后重试')
      }
      const members = await fetchMembers(data.id).catch(() => [])
      return mapTeam(data, members)
    }

    // 演示模式：写 localStorage，队长是自己
    const id = `local-${Date.now()}`
    const team = {
      id,
      name: row.name,
      school: row.school || '',
      themes: row.themes,
      province: row.province || '',
      city: row.city || '',
      provinceCode: findProvinceCode(row.province) || '',
      practiceCityCode: row.practice_city_code || '',
      practiceCityName: practiceCity?.short || '',
      homeCityCode: row.home_city_code || '',
      homeCityName: homeCity?.short || '',
      season: row.season || seasonOfDate(todayISO()),
      intro: row.description,
      contact: row.contact || '',
      status: '招募中',
      pinned: false,
      maxMembers: row.max_members,
      joinPolicy: row.join_policy,
      skillNeeds: row.skill_needs,
      announcement: '',
      leader: '我',
      members: [{ name: '我', role: '队长', rawRole: 'leader' }],
      pendingMembers: [],
      memberCount: 1,
      createdAt: todayISO()
    }
    writeLocalTeams([team, ...readLocalTeams()])
    return team
  },

  /** 退出队伍（队长不能退，否则队伍没人管） */
  async leaveTeam(teamId) {
    if (!supabase) {
      const ids = this.getJoinedTeamIds().filter((x) => x !== String(teamId))
      localStorage.setItem(LS_JOINED, JSON.stringify(ids))
      return { ok: true, message: '已退出队伍' }
    }
    const { data, error } = await supabase.rpc('team_leave', { p_team_id: Number(teamId) })
    if (error) return { ok: false, message: error.message || '退出失败' }
    if (!data?.ok) return { ok: false, code: data?.code, message: data?.message || '退出失败' }
    return { ok: true, message: data.message }
  },

  /** 队长调整队内角色（副队长 / 队员）。权限在数据库侧二次校验，前端拦不住也别想绕过。 */
  async setMemberRole(teamId, userId, role) {
    if (!supabase) return { ok: false, message: '演示模式不支持' }
    const { data, error } = await supabase.rpc('team_set_member_role', {
      p_team_id: Number(teamId),
      p_user_id: userId,
      p_role: role
    })
    if (error) return { ok: false, message: error.message }
    return data || { ok: false, message: '操作失败' }
  },

  /** 队长/副队长把某人移出队伍 */
  async removeMember(teamId, userId) {
    if (!supabase) return { ok: false, message: '演示模式不支持' }
    const { data, error } = await supabase.rpc('team_remove_member', {
      p_team_id: Number(teamId),
      p_user_id: userId
    })
    if (error) return { ok: false, message: error.message }
    return data || { ok: false, message: '操作失败' }
  },

  /** 队长转让（换人接手）：事务内同时改 teams.creator_id 与两人 role */
  async transferLeader(teamId, newLeaderId) {
    if (!supabase) return { ok: false, message: '演示模式不支持' }
    const { data, error } = await supabase.rpc('team_transfer_leader', {
      p_team_id: Number(teamId),
      p_new_leader: newLeaderId
    })
    if (error) return { ok: false, message: error.message }
    return data || { ok: false, message: '转让失败' }
  },

  /** 队长解散队伍（级联删除成员关系） */
  async disbandTeam(teamId) {
    if (!supabase) {
      writeLocalTeams(readLocalTeams().filter((t) => String(t.id) !== String(teamId)))
      return { ok: true, message: '队伍已解散' }
    }
    const { data, error } = await supabase.rpc('team_disband', { p_team_id: Number(teamId) })
    if (error) return { ok: false, message: error.message }
    return data || { ok: false, message: '解散失败' }
  },

  /** 审批入队申请（队长/副队长） */
  async reviewJoin(memberId, approve) {
    if (!supabase) return { ok: false, message: '演示模式不支持' }
    const { data, error } = await supabase.rpc('team_review_join', {
      p_member_id: Number(memberId),
      p_approve: Boolean(approve)
    })
    if (error) return { ok: false, message: error.message }
    return data || { ok: false, message: '操作失败' }
  },

  /** 修改队伍资料 / 公告 / 加入方式（队长改全部，副队长只能改公告与加入方式） */
  async updateTeamInfo(teamId, patch = {}) {
    if (!supabase) return { ok: false, message: '演示模式不支持' }
    const args = { p_team_id: Number(teamId) }
    if (patch.announcement !== undefined) args.p_announcement = patch.announcement
    if (patch.joinPolicy !== undefined) args.p_join_policy = patch.joinPolicy
    if (patch.name !== undefined) args.p_name = patch.name
    if (patch.intro !== undefined) args.p_description = patch.intro
    if (patch.themes !== undefined) args.p_themes = patch.themes
    if (patch.maxMembers !== undefined) args.p_max_members = Number(patch.maxMembers)
    if (patch.contact !== undefined) args.p_contact = patch.contact
    const { data, error } = await supabase.rpc('team_update_info', args)
    if (error) return { ok: false, message: error.message }
    return data || { ok: false, message: '保存失败' }
  },

  /** 当前用户在某队里的角色（未加入返回 null；待审返回 'pending'） */
  async myRoleIn(teamId) {
    if (!supabase) return this.isJoined(teamId) ? 'member' : null
    const { data: userData } = await supabase.auth.getUser()
    const uid = userData?.user?.id
    if (!uid) return null
    const { data } = await supabase
      .from('team_members')
      .select('role,status')
      .eq('team_id', Number(teamId))
      .eq('user_id', uid)
      .maybeSingle()
    if (!data) return null
    return data.status === 'pending' ? 'pending' : (data.role || null)
  },

  /**
   * 报名加入队伍。
   * 远端模式走 RPC team_join：人数上限、满员、审批开关、重复申请都在数据库侧判定，
   * 前端只负责把结果翻译成一句话。直接 INSERT 的权限已收回——否则谁都能绕过审批。
   * 本地模式：写 localStorage，仅用于演示。
   */
  async joinTeam(teamId, note = '') {
    const rememberLocal = () => {
      const applied = JSON.parse(localStorage.getItem(LS_JOINED) || '[]')
      if (!applied.map(String).includes(String(teamId))) applied.push(String(teamId))
      localStorage.setItem(LS_JOINED, JSON.stringify(applied))
    }

    if (supabase && Number.isFinite(Number(teamId))) {
      const { data: userData } = await supabase.auth.getUser()
      const uid = userData?.user?.id
      if (!uid) {
        return { ok: false, needAuth: true, teamId: String(teamId), status: 'unauthenticated', message: '登录后才能申请加入队伍' }
      }
      const { data, error } = await supabase.rpc('team_join', {
        p_team_id: Number(teamId),
        p_note: String(note || '').slice(0, 120) || null
      })
      if (error) {
        return { ok: false, teamId: String(teamId), status: 'error', message: error.message || '加入失败，请稍后重试' }
      }
      if (!data?.ok) {
        return { ok: false, code: data?.code, teamId: String(teamId), status: 'error', message: data?.message || '加入失败' }
      }
      rememberLocal()
      return {
        ok: true,
        teamId: String(teamId),
        status: data.status === 'pending' ? 'applied' : 'joined',
        message: data.message
      }
    }

    await new Promise((r) => setTimeout(r, 200))
    rememberLocal()
    return { ok: true, teamId: String(teamId), status: 'applied', message: '申请已发送，等待队长与你站内联系' }
  },

  /** 当前用户已报名的队伍 id 列表 */
  getJoinedTeamIds() {
    try {
      return JSON.parse(localStorage.getItem(LS_JOINED) || '[]').map(String)
    } catch {
      return []
    }
  },

  /** 单队是否已报名 */
  isJoined(teamId) {
    return this.getJoinedTeamIds().includes(String(teamId))
  },

  /**
   * 我在哪些队里（远端以 team_members 为准，换设备/换浏览器也丢不了）。
   * 本地缓存只作兜底：网络抖动时按钮状态不至于突然变回「加入」。
   */
  async getMyTeamIds() {
    const local = this.getJoinedTeamIds()
    if (!supabase) return local
    try {
      const { data: userData } = await supabase.auth.getUser()
      const uid = userData?.user?.id
      if (!uid) return local
      const { data, error } = await supabase
        .from('team_members')
        .select('team_id')
        .eq('user_id', uid)
      if (error) throw error
      return [...new Set([...local, ...(data || []).map((r) => String(r.team_id))])]
    } catch {
      return local
    }
  },

  /**
   * 我的队伍：把我参与的所有队伍按「管理 / 在队 / 待审」分组。
   * 用途是解决一个很实际的问题——建完队、加完队之后，下次打开应用找不到回去的路。
   */
  async getMyTeams() {
    const empty = { leading: [], staffing: [], joined: [], pending: [] }
    if (!supabase) {
      const ids = this.getJoinedTeamIds()
      const all = await this.getTeams()
      const rows = all.filter((t) => ids.includes(String(t.id)))
      return { ...empty, joined: rows }
    }
    const { data: userData } = await supabase.auth.getUser()
    const uid = userData?.user?.id
    if (!uid) return empty

    const { data: mine, error } = await supabase
      .from('team_members')
      .select('team_id,role,status')
      .eq('user_id', uid)
    if (error || !mine?.length) return empty

    const ids = [...new Set(mine.map((m) => m.team_id))]
    const [teamsRes, memRes] = await Promise.all([
      supabase.from('teams').select(TEAM_COLUMNS).in('id', ids),
      supabase
        .from('team_members')
        .select('id,team_id,user_id,role,status,note,joined_at,profiles(nickname,username,avatar_url)')
        .in('team_id', ids)
    ])
    if (teamsRes.error) return empty

    const byTeam = {}
    for (const m of memRes.data || []) (byTeam[m.team_id] = byTeam[m.team_id] || []).push(m)

    const out = { leading: [], staffing: [], joined: [], pending: [] }
    for (const m of mine) {
      const row = (teamsRes.data || []).find((t) => t.id === m.team_id)
      if (!row) continue
      const team = mapTeam(row, byTeam[row.id] || [])
      if (m.status === 'pending') out.pending.push(team)
      else if (m.role === 'leader') out.leading.push(team)
      else if (m.role === 'co_leader') out.staffing.push(team)
      else out.joined.push(team)
    }
    return out
  },

  /** 活动日历列表 */
  async getEvents() {
    // 表里的时间列叫 event_date，旧代码 order('date') 会直接被 PostgREST 判 400
    // （column events.date does not exist），然后静默降级成本地示例数据 ——
    // 表现是日历永远只有那几条假活动。
    const rows = await remoteOrLocal(
      () => supabase.from('events').select('*').order('event_date', { ascending: true }),
      () => {
        const local = getData('events', [])
        return Array.isArray(local) && local.length ? local : DEMO_EVENTS
      }
    )
    return (Array.isArray(rows) ? rows : []).map((r) => ({
      id: r.id,
      title: r.title || '',
      type: r.type || r.event_type || '',
      // 远端是 timestamptz，前端只按天分组，取前 10 位就够
      date: r.date || String(r.event_date || '').slice(0, 10),
      location: r.location || '',
      organizer: r.organizer || '',
      desc: r.desc || r.description || ''
    }))
  },

  /** 当前所处季节（按本地月份推断） */
  getCurrentSeason() {
    return seasonOfDate(todayISO())
  },

  /**
   * 过来人咨询（mock：写入 localStorage，返回受理单号）。
   */
  async consultTeam(teamId, message) {
    await new Promise((r) => setTimeout(r, 200))
    const list = JSON.parse(localStorage.getItem(LS_CONSULTS) || '[]')
    const ticket = `CNS-${Date.now()}`
    list.push({ teamId: String(teamId), message: String(message || '').slice(0, 200), ticket, at: Date.now() })
    localStorage.setItem(LS_CONSULTS, JSON.stringify(list))
    return { ticket, status: 'sent' }
  }
}
