/**
 * 领域：成果展厅 gallery
 * 表名约定（远端模式）：gallery
 * schema: [{ id, title, image, thumb, caption, date, category }]
 */
import { supabase, getData, remoteOrLocal } from '../internal.js'

export default {
  /** 展厅列表（按日期倒序）；数据缺失返回 [] */
  getGallery() {
    return remoteOrLocal(
      () => supabase.from('gallery').select('*').order('date', { ascending: false }),
      () => getData('gallery', [])
    )
  },

  /**
   * 从展厅数据动态推导分类列表（去重、保持首次出现顺序）。
   * 数据缺失/为空时返回 []，页面自行渲染空态。
   */
  async getGalleryCategories() {
    const list = await this.getGallery()
    if (!Array.isArray(list)) return []
    const seen = new Set()
    const cats = []
    for (const item of list) {
      const c = item && item.category
      if (c && !seen.has(c)) {
        seen.add(c)
        cats.push(c)
      }
    }
    return cats
  }
}
