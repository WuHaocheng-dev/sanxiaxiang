/**
 * 领域：行政区划 regions
 * 表名约定（远端模式）：regions；结构 [{ code, name, level, parent }]
 * level: province / city / county；parent 为上级 code（省级 parent='0'）
 */
import { supabase, getData, remoteOrLocal } from '../internal.js'

function localList() {
  const d = getData('regions', {})
  if (Array.isArray(d)) return d
  if (d && Array.isArray(d.regions)) return d.regions
  return []
}

export default {
  getRegions() {
    return remoteOrLocal(
      () => supabase.from('regions').select('*').order('code', { ascending: true }),
      () => localList()
    )
  },

  /** 由 code 查名称；查不到返回 '' */
}
