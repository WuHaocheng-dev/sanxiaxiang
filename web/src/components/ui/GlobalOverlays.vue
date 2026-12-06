<script setup>
/**
 * 全局浮层（独立于 App.vue 挂载，避免与并行开发的布局改动冲突）
 * 职责三件事，都挂在 body 顶层：
 *   1. 路由顶部进度条 —— 由 router 钩子经 nav.loading 驱动
 *   2. 「有新内容」气泡 —— Realtime 推来新发布内容时顶部下拉提示（小红书式回访钩子）
 *   3. 审核员实时提醒 —— 新投稿待审时提示（未来接管理员台）
 * 在线人数已收进顶栏/右栏，不再做全局浮动徽标，避免压住正文。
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

/* ④ 数据通道降级横幅：远端读失败、页面回退到种子数据时告知用户。
   低频节流：60 秒内只弹一次，展示 6 秒自动消失；
   不做成常驻条 —— 降级往往是几秒的网络抖动，常驻反而制造焦虑。 */
const degraded = ref(false)
let degradedTimer = null
let lastDegradedAt = 0
bus.on('net:degraded', () => {
  const now = Date.now()
  if (now - lastDegradedAt < 60000) return
  lastDegradedAt = now
  degraded.value = true
  clearTimeout(degradedTimer)
  degradedTimer = setTimeout(() => { degraded.value = false }, 6000)
})
onUnmounted(() => clearTimeout(degradedTimer))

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

  <!-- ④ 数据降级横幅 -->
  <transition name="gp">
    <div v-if="degraded" class="net-degraded" role="status">
      网络波动，部分内容暂时展示的是离线备用数据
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

.gp-enter-active, .gp-leave-active { transition: opacity var(--dur-2) var(--ease-standard), transform var(--dur-2) var(--ease-decelerate); }
.gp-enter-from { opacity: 0; transform: translateY(-8px); }
.gp-leave-to { opacity: 0; transform: translateY(-8px); }

@media (min-width: 1024px) {
  .rt-wrap { top: 12px; }
}

/* 数据降级横幅：顶部居中；rt-hint 在其下方出现也不冲突（两者同时概率极低） */
.net-degraded {
  position: fixed;
  top: calc(14px + env(safe-area-inset-top));
  left: 50%;
  transform: translateX(-50%);
  z-index: var(--z-float);
  max-width: min(92vw, 420px);
  display: inline-flex; align-items: center;
  background: rgba(255, 253, 248, 0.96);
  border: 1px solid var(--c-line);
  border-left: 3px solid var(--c-gold);
  border-radius: var(--r-sm);
  padding: 8px 14px;
  font-size: 12.5px;
  color: var(--c-text-soft);
  box-shadow: var(--shadow-md);
  pointer-events: none;
}
</style>
