<script setup>
/**
 * 弱网横幅：离线时显示「离线模式·已排队 N 条」，联网自动消失。
 * 监听 offline.js 派发的 window 事件 offline:change。
 */
import { ref, onMounted, onUnmounted } from 'vue'
import { isOffline, pendingCount } from '../../../utils/offline.js'

const offline = ref(false)
const count = ref(0)

function refresh() {
  offline.value = isOffline()
  count.value = pendingCount()
}
function onChange(e) {
  count.value = e?.detail?.count ?? pendingCount()
  offline.value = isOffline()
}
function onOnline() {
  refresh()
}
onMounted(() => {
  refresh()
  window.addEventListener('offline:change', onChange)
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOnline)
})
onUnmounted(() => {
  window.removeEventListener('offline:change', onChange)
  window.removeEventListener('online', onOnline)
  window.removeEventListener('offline', onOnline)
})
</script>

<template>
  <transition name="slide">
    <div v-if="offline || count > 0" class="offline-banner">
      <span class="dot" aria-hidden="true"></span>
      {{ offline ? '离线模式' : '联网同步中' }} · 已排队 {{ count }} 条，联网后自动发布
    </div>
  </transition>
</template>

<style scoped>
.offline-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--c-gold);
  color: #3d2a08;
  font-size: 13px;
  padding: 8px 14px;
  border-radius: var(--radius);
  margin-bottom: 14px;
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #3d2a08;
  animation: blink 1.2s infinite;
}
@keyframes blink { 50% { opacity: 0.25; } }
.slide-enter-active, .slide-leave-active { transition: opacity 0.25s; }
.slide-enter-from, .slide-leave-to { opacity: 0; }
</style>
