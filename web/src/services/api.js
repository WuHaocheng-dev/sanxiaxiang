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

const api = {}

/**
 * 合并各领域导出的方法。
 *
 * 不能只是 Object.assign({}, ...)：同名方法会被按文件名顺序**静默覆盖**，
 * 而两个域的同名方法往往签名和返回字段都不一样，页面读到的字段因此是 undefined。
 * 真实踩过：forum.toggleFollow 返回 {followed}、social.toggleFollow 返回 {following}，
 * social 因字典序靠后赢了，帖子详情页读 r.followed 永远是 undefined，按钮永远显示未关注。
 *
 * 这里不抛错（抛错会让整个应用白屏，代价太大），而是把冲突收集起来并打醒目日志。
 * 新增/修改领域方法前先看一眼控制台有没有这条 warn。
 */
export const apiConflicts = []
const owners = {}
for (const [path, mod] of Object.entries(domainModules)) {
  if (!mod || typeof mod !== 'object') continue
  for (const [name, fn] of Object.entries(mod)) {
    if (name in owners) {
      apiConflicts.push({ name, overridden: owners[name], winner: path })
      console.warn(
        `[services/api] 方法名冲突：${name}\n` +
        `  ${owners[name]} 里的实现会被 ${path} 覆盖（文件名字典序靠后者生效）。\n` +
        `  如果两处返回字段不同，页面读到的就是 undefined，看起来像「点了没反应」。`
      )
    }
    owners[name] = path
    api[name] = fn
  }
}

export { isRemoteMode } from './internal.js'
export default api
