<script setup>
/**
 * 轻量 toast：订阅 bus 的 'notify' 事件，底部弹出 2.2s。
 */
import { ref, onMounted, onUnmounted } from 'vue'
import bus from '../../../utils/bus.js'

const msg = ref('')
let timer = null
function show(text) {
  msg.value = String(text || '')
  clearTimeout(timer)
  timer = setTimeout(() => { msg.value = '' }, 2200)
}
let off = null
onMounted(() => { off = bus.on('notify', show) })
onUnmounted(() => { off && off(); clearTimeout(timer) })
</script>

<template>
  <transition name="toast">
    <div v-if="msg" class="toast">{{ msg }}</div>
  </transition>
</template>

<style scoped>
.toast {
  position: fixed;
  left: 50%;
  bottom: 84px;
  transform: translateX(-50%);
  background: var(--c-text);
  color: #fff;
  font-size: 14px;
  padding: 10px 18px;
  border-radius: 999px;
  box-shadow: var(--shadow);
  z-index: 300;
  max-width: 86vw;
  text-align: center;
}
.toast-enter-active, .toast-leave-active { transition: opacity 0.2s, transform 0.2s; }
.toast-enter-from, .toast-leave-to { opacity: 0; transform: translate(-50%, 8px); }
</style>
