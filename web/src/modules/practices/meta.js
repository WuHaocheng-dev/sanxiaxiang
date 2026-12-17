/**
 * practices 模块共享元数据：主题/产出类型/踩坑类型的展示映射。
 * 全部为展示层常量，不与后端 schema 耦合。
 */

export const THEMES = ['支教', '调研', '助农', '红色寻访', '其他']

/**
 * 主题视觉。icon 对应自绘图标名，tone 是该主题的专色。
 * gradient 保留给封面占位——但它不再是主角，只作底色（见 PracticeCard 的纹理层）。
 */
export const THEME_META = {
  '支教': { icon: 'teach', label: '支教', tone: '#2E5A43', gradient: 'linear-gradient(150deg,#2E5A43 0%,#40775A 55%,#5C9070 100%)' },
  '调研': { icon: 'research', label: '调研', tone: '#3D5A80', gradient: 'linear-gradient(150deg,#33496B 0%,#3D5A80 55%,#5B7FA6 100%)' },
  '助农': { icon: 'agri', label: '助农', tone: '#9A5A22', gradient: 'linear-gradient(150deg,#8E4A1C 0%,#B0692F 55%,#C8873A 100%)' },
  '红色寻访': { icon: 'flag', label: '红色寻访', tone: '#9E0B23', gradient: 'linear-gradient(150deg,#8C0A1F 0%,#A50B24 55%,#C8102E 100%)' },
  '其他': { icon: 'other', label: '其他', tone: '#7A6C55', gradient: 'linear-gradient(150deg,#6F6350 0%,#8A7A5D 55%,#A89880 100%)' }
}

export const themeMeta = (t) => THEME_META[t] || THEME_META['其他']

export const OUTPUT_TYPES = ['教案', '问卷', '访谈提纲', '宣传物料', '安全预案', '其他']

export const PITFALL_TYPES = ['有效做法', '无效做法', '对接注意', '物资经验']

/** 过程节点类型（写入 timeline jsonb 的 kind）。顺序即下拉顺序：立项 → 实践 → 产出 → 复盘 */
export const TIMELINE_KINDS = [
  { value: 'launch', label: '立项 / 对接' },
  { value: 'day', label: '实践进行' },
  { value: 'output', label: '产出 / 交付' },
  { value: 'review', label: '复盘 / 归档' }
]

/** 踩坑类型视觉：提醒式卡片左侧色条 */
export const PITFALL_META = {
  '有效做法': { color: 'var(--c-green)', desc: '被验证可行，可直接复用' },
  '对接注意': { color: 'var(--c-gold)', desc: '与村集体/学校对接前必读' },
  '物资经验': { color: '#7A5C3E', desc: '物资准备与消耗的实战经验' },
  '无效做法': { color: 'var(--c-red)', desc: '踩过的坑，后来者请避开' }
}

/** 审核状态映射（pending|published|rejected，无 approved 字样） */
export const STATUS_META = {
  pending: { label: '待审', color: 'var(--c-gold)' },
  published: { label: '已发布', color: 'var(--c-green)' },
  rejected: { label: '未通过', color: 'var(--c-red)' }
}
