/**
 * demands 模块共享元数据：需求类型、提供条件、发布方、状态、匹配度算法。
 * 纯展示与计算常量，不与后端 schema 耦合。
 */

/**
 * 需求类型。icon 指向 components/icons/DomainIcon.vue 的自绘图标名，
 * tone 是每类的专色——七个类型七个色相，但要压在同一明度上，
 * 否则并排时有的跳有的沉，看起来像随手贴的标签。
 */
export const DEMAND_TYPES = [
  { value: '支教助学', icon: 'teach', tone: '#2E5A43', desc: '课业辅导、夏令营、推普' },
  { value: '产业调研', icon: 'research', tone: '#3D5A80', desc: '摸底、问卷、数据台账' },
  { value: '农技指导', icon: 'agri', tone: '#7A6A32', desc: '种植养殖、田间示范' },
  { value: '医疗健康', icon: 'health', tone: '#A8434F', desc: '筛查、科普、心理陪伴' },
  { value: '文化记录', icon: 'culture', tone: '#6E5478', desc: '非遗、口述史、影像档案' },
  { value: '电商助农', icon: 'commerce', tone: '#B0692F', desc: '店铺、包装、直播' },
  { value: '环境治理', icon: 'env', tone: '#2F6E73', desc: '水质、垃圾、村容整治' }
]

const FALLBACK_TYPE = { value: '', icon: 'other', tone: '#8A7A5D', desc: '' }

export const typeMeta = (t) => DEMAND_TYPES.find((x) => x.value === t) || { ...FALLBACK_TYPE, value: t }

export const PROVISIONS = ['食宿安排', '交通补贴', '场地支持', '本地向导', '指导教师', '保险代购']

export const ORG_TYPES = {
  gov: { label: '政府 / 事业单位', short: '政府' },
  school: { label: '学校', short: '学校' },
  coop: { label: '合作社 / 工坊', short: '合作社' },
  village: { label: '村集体', short: '村集体' },
  ngo: { label: '公益组织', short: '公益' }
}

export const orgLabel = (t) => ORG_TYPES[t]?.short || '发布方'

export const DEMAND_STATUS = {
  open: { label: '对接中', tone: 'open' },
  matched: { label: '已匹配', tone: 'matched' },
  closed: { label: '已结束', tone: 'closed' }
}

export const statusMeta = (s) => DEMAND_STATUS[s] || DEMAND_STATUS.open

/** 日期显示：2027-07-10 → 7月10日 */
export function fmtDate(d) {
  if (!d) return ''
  const [, m, day] = String(d).split('-')
  return `${Number(m)}月${Number(day)}日`
}

/** 时间窗显示：7月10日 — 7月24日 · 15 天 */
export function fmtRange(start, end) {
  if (!start || !end) return ''
  const days = Math.max(1, Math.round((new Date(end) - new Date(start)) / 86400000) + 1)
  return `${fmtDate(start)} — ${fmtDate(end)} · ${days} 天`
}

/** 距开始还有几天（负数表示已开始） */
export function daysUntil(start) {
  if (!start) return null
  const ms = new Date(start + 'T00:00:00') - new Date(new Date().toDateString())
  return Math.round(ms / 86400000)
}

/**
 * 出发倒计时文案。
 * 需求多半提前几个月发布，直接写"254 天后出发"既不直观也像个 bug，
 * 超过两个月统一换成月份；跨年的说"明年"。
 */
export function etaLabel(days) {
  if (days === null || days === undefined) return ''
  if (days < 0) return '已开始'
  if (days === 0) return '今天出发'
  if (days <= 60) return `${days} 天后出发`
  if (days <= 330) return `约 ${Math.round(days / 30)} 个月后出发`
  return `${Math.round(days / 365 * 10) / 10} 年后出发`
}

/**
 * 匹配度算法（0—100，可解释）。
 *
 * 为什么不用黑盒推荐：需求对接要的是"我该不该点进去看"，用户必须能看懂为什么匹配。
 * 所以评分拆成四项，每项都对应一个可展示的理由标签；分数 = 命中权重之和，封顶 100。
 *
 *   专业相关 40：需求的 matchTags 与我的专业/技能有交集
 *   地区相关 25：需求省份 = 我的常驻地/学校所在省
 *   类型偏好 20：需求类型命中我勾选的感兴趣方向
 *   条件友好 15：提供食宿或交通补贴（直接决定队伍能不能去）
 *
 * 未设置偏好时返回 null —— 页面不显示"0% 匹配"这种劝退标签，改为引导设置。
 */
export function matchScore(demand, prefs) {
  if (!prefs || (!prefs.skills?.length && !prefs.province && !prefs.types?.length)) return null

  let score = 0
  const reasons = []

  const skills = (prefs.skills || []).filter(Boolean)
  if (skills.length) {
    const hit = (demand.matchTags || []).filter((t) => skills.some((s) => t.includes(s) || s.includes(t)))
    if (hit.length) {
      score += 40
      reasons.push(`专业对口：${hit.slice(0, 2).join('、')}`)
    }
  }

  if (prefs.province && demand.province === prefs.province) {
    score += 25
    reasons.push(`就在${demand.province}，路费与沟通成本低`)
  }

  const typeHit = (demand.types || []).filter((t) => (prefs.types || []).includes(t))
  if (typeHit.length) {
    score += 20
    reasons.push(`是你想做的${typeHit[0]}`)
  }

  if ((demand.provisions || []).some((p) => p === '食宿安排' || p === '交通补贴')) {
    score += 15
    reasons.push('提供食宿/交通支持')
  }

  if (score === 0) return null
  return { score: Math.min(100, score), reasons }
}

/** 匹配度分档：只用于配色，不额外造概念 */
export function matchTone(score) {
  if (score >= 70) return 'high'
  if (score >= 45) return 'mid'
  return 'low'
}
