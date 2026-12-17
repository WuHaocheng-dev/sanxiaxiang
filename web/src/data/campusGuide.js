/**
 * 校园办事与经验查询数据
 *
 * 由原「内科大实评库」(nkd-guide) 的 seed_docs.json 并入，
 * 全部为学校官网等公开来源整理的流程与提醒，字段：
 * slug / title / category / aliases / tags / summary / content /
 * source_url / source_type / quality_score。
 *
 * 维护方式：直接增删 campusGuide.json 中的词条即可，发版生效；
 * 每条尽量保留 source_url，便于核对官方原文。
 */
import docs from './campusGuide.json'

export const CAMPUS_CATEGORIES = [
  { id: 'all', label: '全部' },
  { id: 'policy', label: '教务与学籍' },
  { id: 'tip', label: '经验避雷' },
  { id: 'award', label: '评奖评优' },
  { id: 'micro_major', label: '微专业' },
  { id: 'course', label: '课程与选课' },
  { id: 'party', label: '入党流程' },
  { id: 'place', label: '校园生活' },
  { id: 'flow', label: '办事流程' },
  { id: 'kaoyan', label: '考研推免' }
]

export const CAMPUS_DOCS = docs

export function categoryLabel(id) {
  return CAMPUS_CATEGORIES.find((c) => c.id === id)?.label || id
}
