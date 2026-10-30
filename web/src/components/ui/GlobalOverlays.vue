<script setup>
/**
 * 全局浮层（独立于 App.vue 挂载，避免与并行开发的布局改动冲突）
 * 职责四件事，都挂在 body 顶层：
 *   1. 路由顶部进度条 —— 由 router 钩子经 nav.loading 驱动
 *   2. 「有新内容」气泡 —— Realtime 推来新发布内容时顶部下拉提示（小红书式回访钩子）
 *   3. 在线人数徽标 —— 右下角显示 Presence 在线数（>1 才显示，避免自嗨）
 *   4. 审核员实时提醒 —— 新投稿待审时提示（未来接管理员台）
 */
import { computed, ref, onMounted, onUnmounted } from 'vue'
import { useNavStore } from '../../stores/nav.js'
import bus from '../../utils/bus.js'
import { ArrowUp } from 'lucide-vue-next'

const nav = useNavStore()
const hint = ref('')
let hintTimer = null
let offRoute = null

const freshText = computed(() => (nav.fresh >= 99 ? '99+' : String(nav.fresh)))

// Realtime 到达的内容在列表路径上才提示；在详情页打扰用户会适得其反
const LIST_ROUTES = ['/forum', '/practices', '/articles', '/']
function isListPath() {
  const p = location.pathname
  return LIST_ROUTES.some((r) => (r === '/' ? p === '/' : p.startsWith(r)))
}

bus.on('realtime:content', ({ kind, title }) => {
  if (!isListPath()) return
  hint.value = `${kind === 'post' ? '社区' : '实践档案'}新内容：${String(title || '').slice(0, 14)}`
  clearTimeout(hintTimer)
  hintTimer = setTimeout(() => { hint.value = '' }, 4000)
})

// 「有新内容」气泡点击 → 刷新当前路由数据（bus 通知列表组件自行重载）
function applyFresh() {
  bus.emit('reload:current')
  nav.clearFresh()
  hint.value = ''
}

onMounted(() => {
  // 路由切换后自动清掉上一路的提示，避免在错误页面残留
  offRoute = bus.on('route:change', () => { hint.value = '' })
})
onUnmounted(() => { offRoute?.(); clearTimeout(hintTimer) })
</script>

<template>
  <!-- ① 路由进度条 -->
  <transition name="gp">
    <div v-if="nav.loading" class="route-progress" role="presentation">
      <div class="route-progress__bar"></div>
    </div>
  </transition>

  <!-- ② 有新内容气泡 + 实时提醒条 -->
  <div class="rt-wrap" aria-live="polite">
    <transition name="gp">
      <button v-if="nav.fresh > 0" class="fresh-pill u-press" @click="applyFresh">
        <ArrowUp :size="14" />
        <span>{{ freshText }} 条新内容 · 点击刷新</span>
      </button>
    </transition>
    <transition name="gp">
      <div v-if="hint" class="rt-hint">{{ hint }}</div>
    </transition>
  </div>

  <!-- ③ 在线人数徽标 -->
  <transition name="gp">
    <div v-if="nav.online > 1" class="online-badge" :title="`当前 ${nav.online} 人在线`">
      <span class="dot"></span>{{ nav.online }} 人在线
    </div>
  </transition>
</template>

<style scoped>
.rt-wrap {
  position: fixed;
  top: 64px; left: 0; right: 0;
  z-index: var(--z-toast);
  display: flex; flex-direction: column; align-items: center; gap: 8px;
  pointer-events: none;
}
.fresh-pill, .rt-hint { pointer-events: auto; }

.fresh-pill {
  display: inline-flex; align-items: center; gap: 6px;
  background: var(--c-red); color: #fff;
  border: none; border-radius: 999px;
  padding: 8px 16px; min-height: 36px; font-size: 13px;
  box-shadow: var(--shadow-hover); cursor: pointer;
  animation: mx-pop var(--dur-3) var(--ease-spring) both;
}
.rt-hint {
  background: rgba(46, 90, 67, 0.94); color: #fff;
  font-size: 12.5px; padding: 6px 14px; border-radius: 999px;
  max-width: 88vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}

.online-badge {
  position: fixed; right: 12px;
  bottom: calc(72px + env(safe-area-inset-bottom));
  z-index: var(--z-float);
  display: inline-flex; align-items: center; gap: 6px;
  background: rgba(255, 255, 255, 0.94);
  border: 1px solid var(--c-line); border-radius: 999px;
  padding: 4px 10px; font-size: 11.5px; color: var(--c-text-soft);
  box-shadow: var(--shadow);
  pointer-events: none;
}
.online-badge .dot {
  width: 6px; height: 6px; border-radius: 50%;
  background: var(--c-green);
  animation: mx-pulse-ring 2.4s var(--ease-standard) infinite;
}

.gp-enter-active, .gp-leave-active { transition: opacity var(--dur-2) var(--ease-standard), transform var(--dur-2) var(--ease-decelerate); }
.gp-enter-from { opacity: 0; transform: translateY(-8px); }
.gp-leave-to { opacity: 0; transform: translateY(-8px); }

@media (min-width: 1024px) {
  .rt-wrap { top: 12px; }
  .online-badge { bottom: 16px; right: 16px; }
}
</style>
