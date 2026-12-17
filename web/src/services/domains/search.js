/**
 * 领域：全局搜索 search
 *
 * 远端模式走 RPC search_published(q, lim)：
 *   - 只在 status='published' 的内容里搜，待审/驳回内容不会漏出来
 *   - 用 pg_trgm 的 similarity() 排序，比前端 includes 更接近"相关度"
 *   - 返回上限由库端夹在 50，防深度翻页扫描
 * 函数不存在（未执行 scale_governance 迁移）或非远端模式时返回 null，
 * 由调用方回落到各列表的 keyword 过滤，保证任何环境都能搜。
 */
import { supabase, sanitizeKeyword } from '../internal.js'

const KIND_TO_PATH = {
  post: 'forum',
  practice: 'practices'
}

export default {
  /**
   * @returns {Promise<Array|null>} 命中列表；null 表示「远端不可用，请走本地回落」
   */
  async searchGlobal(keyword, limit = 12) {
    const kw = sanitizeKeyword(keyword, 60)
    if (!supabase || kw.length < 2) return null

    const { data, error } = await supabase.rpc('search_published', { q: kw, lim: limit })
    if (error) {
      // PGRST202 / 42883 = 函数未安装，静默回落；其他错误留一条 warn 便于排查
      if (!/could not find the function|does not exist|schema cache/i.test(error.message || '')) {
        console.warn('[search] RPC 失败，回落本地过滤：', error.message)
      }
      return null
    }
    if (!Array.isArray(data)) return null

    return data.map((r) => ({
      kind: r.kind,
      id: r.id,
      title: r.title,
      summary: r.summary,
      theme: r.theme,
      to: `/${KIND_TO_PATH[r.kind] || 'forum'}/${r.id}`,
      score: r.score
    }))
  }
}
