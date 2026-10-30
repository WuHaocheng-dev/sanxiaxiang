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

export default {
  /** 队伍列表（pinned/置顶排序由页面完成） */
  getTeams() {
    return remoteOrLocal(
      () => supabase.from('teams').select('*').order('pinned', { ascending: false }),
      () => {
        const rows = getData('teams', [])
        return Array.isArray(rows) && rows.length ? rows : DEMO_TEAMS
      }
    )
  },

  /** 单支队伍详情 */
  async getTeam(id) {
    const localFind = () => {
      const rows = getData('teams', [])
      const source = Array.isArray(rows) && rows.length ? rows : DEMO_TEAMS
      return source.find((t) => String(t.id) === String(id)) || null
    }
    if (supabase) {
      // 远端失败降级本地种子（与 remoteOrLocal 同约定）
      try {
        const { data, error } = await supabase.from('teams').select('*').eq('id', id).single()
        if (error) throw error
        return data
      } catch (e) {
        console.warn('[teams] 远端读取失败，降级本地数据：', e?.message || e)
        return localFind()
      }
    }
    await new Promise((r) => setTimeout(r, 200))
    return localFind()
  },

  /**
   * 报名加入队伍。
   * 远端模式：写入 team_members（RLS 要求 user_id = auth.uid()），真实的成员关系，
   *          队长在队伍成员列表里能直接看到你。
   * 本地模式：写 localStorage，仅用于演示。
   * 返回 { ok, teamId, status, message }。
   */
  async joinTeam(teamId) {
    const rememberLocal = () => {
      const applied = JSON.parse(localStorage.getItem(LS_JOINED) || '[]')
      if (!applied.map(String).includes(String(teamId))) applied.push(String(teamId))
      localStorage.setItem(LS_JOINED, JSON.stringify(applied))
    }

    if (supabase) {
      const { data: userData } = await supabase.auth.getUser()
      const uid = userData?.user?.id
      if (!uid) {
        return { ok: false, needAuth: true, teamId: String(teamId), status: 'unauthenticated', message: '登录后才能申请加入队伍' }
      }
      const { error } = await supabase
        .from('team_members')
        .insert({ team_id: Number(teamId), user_id: uid, role: 'member' })

      if (!error) {
        rememberLocal()
        return { ok: true, teamId: String(teamId), status: 'joined', message: '已加入队伍，队长可以在成员列表看到你' }
      }
      // 23505：unique(team_id,user_id) 冲突 = 早就在队里，不是失败
      if (error.code === '23505') {
        rememberLocal()
        return { ok: true, teamId: String(teamId), status: 'joined', message: '你已经在这支队伍里了' }
      }
      // 23503：队伍只存在于本地演示数据（远端没有这条 team），退回本地记录
      if (error.code === '23503') {
        await new Promise((r) => setTimeout(r, 120))
        rememberLocal()
        return { ok: true, teamId: String(teamId), status: 'applied', local: true, message: '申请已记录，等待队长与你联系（演示队伍）' }
      }
      return { ok: false, teamId: String(teamId), status: 'error', message: error.message || '加入失败，请稍后重试' }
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

  /** 活动日历列表 */
  getEvents() {
    return remoteOrLocal(
      () => supabase.from('events').select('*').order('date', { ascending: true }),
      () => {
        const rows = getData('events', [])
        return Array.isArray(rows) && rows.length ? rows : DEMO_EVENTS
      }
    )
  },

  /** 当前所处季节（按本地月份推断） */
  getCurrentSeason() {
    return seasonOfDate(new Date().toISOString().slice(0, 10))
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
