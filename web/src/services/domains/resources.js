/**
 * 领域：资料库 resources
 * 表名约定（远端模式）：resources
 * 字段容错：type 可能为 template/report/doc（英文枚举）或历史中文值（文档/手册/表格/模板），
 *          一律归一成展示徽章；分类由标题/标签/类型关键词推导，内容 agent 后续可直接扩标签。
 */
import { supabase, getData, remoteOrLocal } from '../internal.js'

/** 固定分类标签页（顺序即展示顺序） */
export const RESOURCE_CATEGORIES = ['申报模板', '推文模板', '新闻稿模板', '调研报告', '安全方案', '其他']

/** type → 徽章文案 */
export const TYPE_BADGE = {
  template: '模板', report: '报告', doc: '文档',
  模板: '模板', 报告: '报告', 文档: '文档', 手册: '文档', 表格: '文档'
}

/** 按标题/标签/类型推导所属分类（容错：匹配不到归「其他」） */
export function categorizeResource(item = {}) {
  const tags = Array.isArray(item.tags) ? item.tags : []
  const text = [item.title, ...tags, item.type, item.desc].filter(Boolean).join(' ')
  if (/申报/.test(text)) return '申报模板'
  if (/推文|公众号/.test(text)) return '推文模板'
  if (/新闻稿|通稿/.test(text)) return '新闻稿模板'
  if (/安全|预案|应急/.test(text)) return '安全方案'
  if (/调研报告|调研/.test(text)) return '调研报告'
  return '其他'
}

/** 季节标注：当前处于哪个实践季（依据月份） */
export function seasonLabel() {
  const m = new Date().getMonth() + 1
  if (m >= 7 && m <= 8) return '暑期实践季'
  if (m >= 1 && m <= 2) return '寒假实践季'
  if (m >= 9 && m <= 12) return '秋季实践季'
  return '春季实践季'
}

export default {
  getResources() {
    return remoteOrLocal(
      () => supabase.from('resources').select('*').order('id', { ascending: false }),
      () => getData('resources', [])
    )
  },

  /** 分类标签页（含每类数量，容错空数据） */
  async getResourceCategories() {
    const list = await this.getResources()
    const rows = Array.isArray(list) ? list : []
    const counts = Object.fromEntries(RESOURCE_CATEGORIES.map((c) => [c, 0]))
    rows.forEach((r) => {
      const c = categorizeResource(r)
      counts[c] = (counts[c] || 0) + 1
    })
    return RESOURCE_CATEGORIES.map((name) => ({ name, count: counts[name] || 0 }))
  },

  categorizeResource,
  TYPE_BADGE,
  seasonLabel
}
