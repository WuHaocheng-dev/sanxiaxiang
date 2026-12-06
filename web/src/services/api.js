/**
 * 动态领域聚合器（页面组件唯一允许的数据入口）
 *
 * 机制：import.meta.glob 自动收集 src/services/domains/*.js，
 * 把各领域导出的方法对象合并为一个 API 对象。
 * 后续 teams / profile / ai 等领域由对应模块 agent 在 domains/ 下新建文件即可，
 * 无需修改本文件。
 *
 * 用法：
 *   import api from '@/services/api.js'
 *   const list = await api.getArticles({ page: 1, size: 6 })
 */
/* 这里不能写 import: 'default'：
   那会编译成 `import { default as x } from './domains/geo.js'`，
   只要 domains/ 下有一个文件没写默认导出（比如纯计算的 geo.js），
   整个模块图就报 SyntaxError，main.js 不执行，开屏退场后直接白屏。
   改成命名空间导入，缺少 default 的模块在下面跳过并提示。 */

/* 2026-12-03 性能改造：eager → lazy。
   此前 eager:true 把全部 19 个 domain（含 cities/cityAnchors/geoAnchors 约 54KB
   地理数据与全部种子 JSON）全部打进首屏主包，index chunk 达到 239KB（gzip 100KB）。
   改为懒加载后：主包只保留壳层代码；各 domain 变成独立 chunk，
   在第一次 api 调用时并行拉取（与首屏数据请求的网络等待重叠，体感几乎无差）。
   兼容性：调用方仍是 `import api from '@/services/api.js'` + `api.xxx()`，
   语法不变；唯一区别是首次调用会先等 domains chunk 就位（同域静态资源，毫秒级）。 */
const domainModules = import.meta.glob('./domains/*.js')

const api = {}
let loadingAll = null
const owners = {}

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

/** 按字典序注册一个 domain 的方法（注册顺序与原 eager 模式保持一致，冲突判定结果不变） */
function registerDomain(path, mod) {
  const def = mod?.default
  /* 纯工具模块（如 geo.js）没有默认导出，不算领域模块，跳过即可。
     不要在这里抛错——它曾让整个应用白屏。 */
  if (!def || typeof def !== 'object') return
  for (const [name, fn] of Object.entries(def)) {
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

/** 首次触碰 api 时拉取全部 domain chunk（并行、共享同一次、整个会话只发生一次） */
function ensureLoaded() {
  if (!loadingAll) {
    const entries = Object.entries(domainModules)
    loadingAll = Promise.all(
      entries.map(([p, load]) =>
        load().then((m) => [p, m]).catch((e) => {
          console.warn(`[services/api] ${p} 加载失败，相关方法不可用：`, e?.message || e)
          return [p, null]
        })
      )
    ).then((pairs) => pairs.forEach(([p, m]) => { if (m) registerDomain(p, m) }))
  }
  return loadingAll
}

/**
 * Proxy 语义：
 *  - 已加载的方法 → 直接返回真实函数（零开销路径）；
 *  - 未加载时先触发 ensureLoaded()，并返回一个「等加载完成后转发调用」的函数，
 *    保证 `api.foo(...)` 的同步调用语法在首次访问时就可用；
 *  - then / Symbol 键返回 undefined，避免被误判为 thenable 或被枚举工具展开。
 */
const apiProxy = new Proxy(api, {
  get(target, name) {
    if (typeof name !== 'string' || name === 'then') return undefined
    if (!(name in target)) ensureLoaded()
    const v = target[name]
    if (v !== undefined) return v
    // 模块尚未就位：返回转发函数，加载完成后重查；仍不存在则显式报错（不静默）。
    // 注意必须 fn.apply(target, args)：domain 方法内部大量使用 this.xxx()
    // 互调（如 resources.js 的 getResourceCategories → this.getResources），
    // 直接 fn(...args) 会让 this 变成 undefined 直接 TypeError。
    return (...args) =>
      ensureLoaded().then(() => {
        const fn = target[name]
        if (typeof fn !== 'function') {
          throw new Error(`[services/api] 未知方法：${name}（domains/ 下没有导出它）`)
        }
        return fn.apply(target, args)
      })
  },
  has(target, name) {
    if (typeof name === 'string' && !(name in target)) ensureLoaded()
    return name in target
  }
})

export { isRemoteMode } from './internal.js'
export default apiProxy
