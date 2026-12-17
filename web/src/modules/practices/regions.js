/**
 * 行政区划工具（省-市-县三级级联）。
 * 数据源：src/data/regions.json，结构 [{ code, name, level: 'province'|'city'|'county', parent }]。
 * MVP 规则：提交时 practices.province / city 存 6 位 GB/T 2260 代码；
 *           展示时通过 buildNameMap 把代码反查为名称；非 6 位代码（旧文本数据）原样显示。
 */

/** 是否为 6 位行政区划代码 */
export const isRegionCode = (v) => typeof v === 'string' && /^\d{6}$/.test(v)

/** 拍平数据 → { provinces: [], nameMap: Map<code,name> }
 *  兼容两种形态：裸数组 [{code,name,level,parent}] 或 { regions: [...] } */
export function groupRegions(input) {
  const rows = Array.isArray(input) ? input : input?.regions
  if (!Array.isArray(rows)) return { provinces: [], nameMap: new Map() }
  const nameMap = new Map()
  rows.forEach((r) => r?.code != null && nameMap.set(String(r.code), r.name))

  const byParent = {}
  rows.forEach((r) => {
    if (!r?.code) return
    const key = String(r.parent ?? '')
    if (!byParent[key]) byParent[key] = []
    byParent[key].push(r)
  })

  const provinces = rows
    .filter((r) => r?.level === 'province' && r?.code != null)
    .map((p) => {
      const cities = (byParent[String(p.code)] || [])
        .filter((c) => c.level === 'city' || !c.level)
        .map((c) => ({
          code: String(c.code),
          name: c.name,
          counties: (byParent[String(c.code)] || []).map((x) => ({ code: String(x.code), name: x.name }))
        }))
      return { code: String(p.code), name: p.name, cities }
    })
  return { provinces, nameMap }
}

/** 展示用：代码反查名称；非代码原样返回 */
export function resolveRegion(value, nameMap) {
  if (value == null || value === '') return ''
  if (isRegionCode(value)) return nameMap?.get(value) || value
  return value
}
