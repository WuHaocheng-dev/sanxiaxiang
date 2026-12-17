/**
 * 未保存离开保护（2026-12-11）
 *
 * 用法：useUnsavedGuard(() => dirty, '提示文案')
 *  - 站内路由离开：confirm，取消则留在当前页
 *  - 关闭标签/刷新：浏览器原生 beforeunload 提示
 * getDirty 必须把“已提交成功”排除掉，否则成功跳转会被自己拦下。
 */
import { onMounted, onBeforeUnmount } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'

export function useUnsavedGuard(getDirty, message = '内容还没保存，确定离开吗？') {
  const beforeUnload = (e) => {
    if (!getDirty()) return
    e.preventDefault()
    e.returnValue = ''
  }

  onMounted(() => window.addEventListener('beforeunload', beforeUnload))
  onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))

  onBeforeRouteLeave(() => {
    if (!getDirty()) return true
    return window.confirm(message)
  })
}
