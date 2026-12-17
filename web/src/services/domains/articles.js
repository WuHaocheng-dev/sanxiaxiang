/**
 * 领域：实践动态 articles
 * 表名约定（远端模式）：articles
 */
import { supabase, getData, remoteOrLocal, sanitizeKeyword } from '../internal.js'

export default {
  /** 列表：{ list, total }，支持分页 / 分类 / 关键词 */
  async getArticles({ page = 1, size = 6, category = '', keyword = '' } = {}) {
    const localList = () => {
      let list = [...getData('articles', [])]
      if (category) list = list.filter((a) => a.category === category)
      if (keyword) {
        const kw = String(keyword).toLowerCase()
        list = list.filter((a) => (a.title + a.summary).toLowerCase().includes(kw))
      }
      list.sort((a, b) => String(b.date).localeCompare(String(a.date)))
      return { list: list.slice((page - 1) * size, page * size), total: list.length }
    }
    if (supabase) {
      // 远端失败（缺表/缺列/网络）降级本地种子，页面不白屏（与 remoteOrLocal 同约定）
      try {
        let q = supabase
          .from('articles')
          .select('*', { count: 'exact' })
          .order('date', { ascending: false })
          .range((page - 1) * size, page * size - 1)
        if (category) q = q.eq('category', category)
        if (keyword) {
          const kw = sanitizeKeyword(keyword)
          if (kw) q = q.or(`title.ilike.%${kw}%,summary.ilike.%${kw}%`)
        }
        const { data, count, error } = await q
        if (error) throw error
        return { list: data, total: count ?? 0 }
      } catch (e) {
        console.warn('[articles] 远端读取失败，降级本地数据：', e?.message || e)
        return localList()
      }
    }
    return localList()
  },

  /** 详情 */
  getArticle(id) {
    return remoteOrLocal(
      () => supabase.from('articles').select('*').eq('id', id).single(),
      () => getData('articles', []).find((a) => String(a.id) === String(id)) || null
    )
  }
}
