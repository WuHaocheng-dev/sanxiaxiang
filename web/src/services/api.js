/**
 * 动态领域聚合器（页面组件唯一允许的数据入口）
 *
 * 机制：import.meta.glob 自动收集 src/services/domains/*.js，
 * 把各领域导出的方法对象合并为一个 API 对象（Object.assign）。
 * 后续 teams / profile / ai 等领域由对应模块 agent 在 domains/ 下新建文件即可，
 * 无需修改本文件。
 *
 * 用法：
 *   import api from '@/services/api.js'
 *   const list = await api.getArticles({ page: 1, size: 6 })
 */
const domainModules = import.meta.glob('./domains/*.js', {
  eager: true,
  import: 'default'
})

const api = Object.assign({}, ...Object.values(domainModules))

export { isRemoteMode } from './internal.js'
export default api
