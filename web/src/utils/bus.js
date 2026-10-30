/**
 * 轻量事件总线（mock 实时通知用）：on / off / emit
 * 用法：import bus from '@/utils/bus.js'
 *   const off = bus.on('notify', (msg) => console.log(msg))
 *   bus.emit('notify', '新回复')
 */
const listeners = new Map()

const bus = {
  on(event, handler) {
    if (!listeners.has(event)) listeners.set(event, new Set())
    listeners.get(event).add(handler)
    return () => bus.off(event, handler)
  },
  off(event, handler) {
    listeners.get(event)?.delete(handler)
  },
  emit(event, payload) {
    listeners.get(event)?.forEach((h) => {
      try { h(payload) } catch (e) { console.error(e) }
    })
  }
}

export default bus
