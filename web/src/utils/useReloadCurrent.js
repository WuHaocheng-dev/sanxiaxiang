/**
 * 「有新内容」气泡的刷新协议
 * ------------------------------------------------------------------
 * GlobalOverlays 的气泡点击后 emit('reload:current')，由当前列表页接住重载。
 * 此前只 emit 没人听——气泡点了像坏的一样。列表页统一用本 composable 接：
 *   useReloadCurrent(load)
 * 组件卸载自动退订，重复订阅由 bus 的 Set 结构兜底。
 */
import { onUnmounted } from 'vue'
import bus from './bus.js'

export function useReloadCurrent(fn) {
  const off = bus.on('reload:current', fn)
  onUnmounted(off)
}
