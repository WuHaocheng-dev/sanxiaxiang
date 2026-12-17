/**
 * 领域：平台统计 stats / 全国数据大屏 dashboard
 * 表名约定（远端模式）：stats（单行）、map（逐年一行）、subject_dist（主题分布）
 */
import { supabase, getData, remoteOrLocal } from '../internal.js'

const FALLBACK = {
  volunteerHours: 0,
  teams: 0,
  provinces: 0,
  articlesCount: 0,
  mediaCount: 0,
  galleryCount: 0
}

/** 示例地图数据：本地模式且 map.json 未填充时使用（页面统一标注「示例数据·开放共建」） */
const EXAMPLE_MAP = {
  year: 2026,
  totalTeams: 12,
  totalVolunteers: 186,
  totalHours: 293,
  provinces: [
    { name: '甘肃', teams: 4, volunteers: 52, hours: 128 },
    { name: '陕西', teams: 2, volunteers: 30, hours: 46 },
    { name: '北京', teams: 2, volunteers: 26, hours: 32 },
    { name: '四川', teams: 1, volunteers: 20, hours: 28 },
    { name: '内蒙古', teams: 1, volunteers: 18, hours: 22 },
    { name: '河南', teams: 1, volunteers: 22, hours: 21 },
    { name: '湖南', teams: 1, volunteers: 18, hours: 16 }
  ]
}

/** 示例主题分布（本地模式且 subject.json 未填充时使用） */
const EXAMPLE_SUBJECTS = [
  { name: '红色研学', value: 32 },
  { name: '产业帮扶', value: 26 },
  { name: '公益课堂', value: 20 },
  { name: '乡村调研', value: 14 },
  { name: '电商助农', value: 8 }
]

/** stats 表为 snake_case 列；页面契约是 camelCase —— 此处显式映射（同 practices fromRow 模式） */
function mapStatsRow(row = {}) {
  return {
    volunteerHours: row.volunteer_hours ?? 0,
    teams: row.teams ?? 0,
    provinces: row.provinces ?? 0,
    articlesCount: row.articles_count ?? 0,
    mediaCount: row.media_count ?? 0,
    galleryCount: row.gallery_count ?? 0
  }
}

/** map 表 snake_case → 页面 camelCase */
function mapMapRow(row = {}) {
  return {
    year: row.year,
    totalTeams: row.total_teams ?? 0,
    totalVolunteers: row.total_volunteers ?? 0,
    totalHours: row.total_hours ?? 0,
    provinces: Array.isArray(row.provinces) ? row.provinces : []
  }
}

export default {
  /** { volunteerHours, teams, provinces, articlesCount, mediaCount, galleryCount } */
  /**
   * 全国地图数据：{ year, totalTeams, totalVolunteers, totalHours,
   * provinces: [{ name, teams, volunteers, hours }] }
   * 数据缺失时返回示例数据（页面标注「示例数据·开放共建」）。
   */
  getMapData() {
    return remoteOrLocal(
      async () => {
        const { data, error } = await supabase
          .from('map')
          .select('*')
          .order('year', { ascending: false })
          .limit(1)
          .maybeSingle()
        if (error) throw error
        if (!data) throw new Error('map 数据缺失') // 触发本地兜底（示例数据）
        return { data: mapMapRow(data) }
      },
      () => {
        const d = getData('map', null)
        if (d && Array.isArray(d.provinces)) return d
        return EXAMPLE_MAP
      }
    )
  },

  /** 主题分布：[{ name, value }]，按 value 倒序；缺失时返回示例数据 */
  getSubjectDistribution() {
    return remoteOrLocal(
      () => supabase.from('subject_dist').select('*').order('value', { ascending: false }),
      () => {
        const d = getData('subject', null)
        if (Array.isArray(d) && d.length) return d
        return EXAMPLE_SUBJECTS
      }
    )
  }
}
