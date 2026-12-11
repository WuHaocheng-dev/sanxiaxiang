<script setup>
/**
 * Lightbox 灯箱（全屏看图）
 * ------------------------------------------------------------------
 * 一处实现，展厅与帖子详情共用。设计目标是对齐「社交软件看图」的手感：
 *   · 沉浸全屏：图片按 contain 铺满可视区，不再是 62vh 的小窗
 *   · 手势：左右滑动切图、下滑关闭、双击放大（移动端不依赖按钮）
 *   · 桌面：方向键 / ESC / 悬浮箭头，几条路都能用
 *   · 相邻预加载：滑到第 2 张时第 3 张已在下载，不出现"白一下"
 *
 * props 保持与旧版兼容（list / index / srcOf），字段沿用 image/title/category/date/caption，
 * 因此调用方无需改动。
 */
import { ref, computed, watch, onUnmounted } from 'vue'
import { X, ChevronLeft, ChevronRight } from 'lucide-vue-next'

const props = defineProps({
  list: { type: Array, default: () => [] },
  index: { type: Number, default: -1 },
  srcOf: { type: Function, default: (item) => item && (item.image || item.src) }
})
const emit = defineEmits(['update:index'])

const open = computed(() => props.index >= 0 && !!props.list[props.index])
const cur = computed(() => props.list[props.index] || null)
const total = computed(() => props.list.length)

/* ---------- 手势状态 ---------- */
const dx = ref(0)
const dy = ref(0)
const dragging = ref(false)
const axis = ref('') // 'x' 横滑切换 | 'y' 下滑关闭
const zoom = ref(1)
let sx = 0
let sy = 0

function close() { emit('update:index', -1) }
function go(i) {
  if (i < 0 || i >= props.list.length || i === props.index) return
  zoom.value = 1
  emit('update:index', i)
}
const prev = () => go(props.index - 1)
const next = () => go(props.index + 1)

function onTouchStart(e) {
  if (e.touches.length > 1 || zoom.value > 1) return
  const t = e.touches[0]
  sx = t.clientX
  sy = t.clientY
  dragging.value = true
  axis.value = ''
}
function onTouchMove(e) {
  if (!dragging.value) return
  const t = e.touches[0]
  const mx = t.clientX - sx
  const my = t.clientY - sy
  if (!axis.value) {
    if (Math.abs(mx) < 8 && Math.abs(my) < 8) return
    axis.value = Math.abs(mx) > Math.abs(my) ? 'x' : 'y'
  }
  if (axis.value === 'x') {
    // 已在边界还继续拉：给 0.3 倍阻尼，手感上是"拉不动"而不是"没反应"
    const atEdge =
      (props.index === 0 && mx > 0) || (props.index === total.value - 1 && mx < 0)
    dx.value = atEdge ? mx * 0.3 : mx
  } else {
    // 只允许向下拖（向上拖没有语义）
    dy.value = my > 0 ? my : my * 0.3
  }
}
function onTouchEnd() {
  if (!dragging.value) return
  dragging.value = false
  if (axis.value === 'x') {
    if (dx.value < -62) next()
    else if (dx.value > 62) prev()
  } else if (axis.value === 'y' && dy.value > 110) {
    close()
  }
  dx.value = 0
  dy.value = 0
  axis.value = ''
}

/** 双击放大 / 还原（移动端最常见的看图动作） */
function toggleZoom() {
  zoom.value = zoom.value > 1 ? 1 : 2
}

/* ---------- 键盘 ---------- */
function onKey(e) {
  if (!open.value) return
  if (e.key === 'Escape') close()
  else if (e.key === 'ArrowLeft') prev()
  else if (e.key === 'ArrowRight') next()
}

/** 相邻图预加载：滑动过去时不出白屏 */
function preload() {
  ;[props.index + 1, props.index - 1].forEach((i) => {
    const item = props.list[i]
    const src = item && props.srcOf(item)
    if (!src) return
    const img = new Image()
    img.src = src
  })
}

/* ---------- 打开时锁背景滚动 + 绑定键盘 ---------- */
let prevOverflow = ''
watch(
  open,
  (v) => {
    if (v) {
      prevOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
      window.addEventListener('keydown', onKey)
      preload()
    } else {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKey)
      zoom.value = 1
    }
  },
  { immediate: true }
)

watch(() => props.index, () => { if (open.value) preload() })

onUnmounted(() => {
  document.body.style.overflow = prevOverflow
  window.removeEventListener('keydown', onKey)
})
</script>

<template>
  <teleport to="body">
    <transition name="lb">
      <div
        v-if="open"
        class="lb"
        role="dialog"
        aria-modal="true"
        aria-label="图片查看"
        @touchstart.passive="onTouchStart"
        @touchmove.passive="onTouchMove"
        @touchend="onTouchEnd"
      >
        <!-- 背景：随下滑进度逐渐变透明，形成"拖走"的物理感 -->
        <div class="lb-bg" :style="{ opacity: 1 - Math.min(0.85, dy / 420) }"></div>

        <!-- 顶部：计数 + 关闭 -->
        <header class="lb-top">
          <span class="lb-count">{{ index + 1 }} <i>/</i> {{ total }}</span>
          <button class="lb-btn" type="button" aria-label="关闭" @click="close">
            <X :size="20" />
          </button>
        </header>

        <!-- 图片区 -->
        <div class="lb-stage">
          <button
            v-if="total > 1"
            class="lb-arrow left"
            :class="{ off: index === 0 }"
            type="button"
            aria-label="上一张"
            @click.stop="prev"
          >
            <ChevronLeft :size="26" />
          </button>

          <div
            class="lb-frame"
            :style="{
              transform: `translate3d(${dx}px, ${dy}px, 0) scale(${zoom})`,
              transition: dragging ? 'none' : 'transform 320ms cubic-bezier(0.2,0,0,1)'
            }"
            @click.stop
            @dblclick="toggleZoom"
          >
            <img
              v-if="cur && (cur.image || cur.src)"
              :key="cur.image || cur.src"
              :src="srcOf(cur)"
              :alt="cur.title || '图片'"
              class="lb-img"
              draggable="false"
            />
            <div v-else class="lb-ph">图片暂不可用</div>
          </div>

          <button
            v-if="total > 1"
            class="lb-arrow right"
            :class="{ off: index >= total - 1 }"
            type="button"
            aria-label="下一张"
            @click.stop="next"
          >
            <ChevronRight :size="26" />
          </button>
        </div>

        <!-- 底部信息：毛玻璃浮层，不遮挡图片主体 -->
        <footer v-if="cur && (cur.title || cur.caption)" class="lb-info">
          <p class="lb-title">{{ cur.title }}</p>
          <p class="lb-meta">
            <span v-if="cur.category" class="lb-tag">{{ cur.category }}</span>
            <span v-if="cur.date">{{ cur.date }}</span>
          </p>
          <p v-if="cur.caption" class="lb-desc">{{ cur.caption }}</p>
        </footer>

        <p v-if="total > 1" class="lb-hint">左右滑动切换 · 下滑关闭</p>
      </div>
    </transition>
  </teleport>
</template>

<style scoped>
.lb {
  position: fixed;
  inset: 0;
  z-index: 400;
  display: flex;
  flex-direction: column;
  color: #fff;
  touch-action: none;
  overscroll-behavior: contain;
}
.lb-bg {
  position: absolute;
  inset: 0;
  background: #0B0705;
  transition: opacity 200ms var(--ease-standard);
}

.lb-top {
  position: relative;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: calc(10px + env(safe-area-inset-top)) 14px 0;
}
.lb-count {
  font-size: 13px;
  letter-spacing: 0.06em;
  color: rgba(255, 255, 255, 0.82);
  font-variant-numeric: tabular-nums;
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.1);
  backdrop-filter: blur(8px);
}
.lb-count i { font-style: normal; opacity: 0.45; margin: 0 2px; }

.lb-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border: none;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
  cursor: pointer;
  backdrop-filter: blur(8px);
  transition: background var(--dur-2) var(--ease-standard);
}
.lb-btn:hover { background: rgba(255, 255, 255, 0.22); }

.lb-stage {
  position: relative;
  z-index: 2;
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 0;
  padding: 10px 12px;
}
.lb-frame {
  display: flex;
  align-items: center;
  justify-content: center;
  max-width: 100%;
  max-height: 100%;
  will-change: transform;
}
.lb-img {
  max-width: 100%;
  max-height: min(78vh, 100%);
  object-fit: contain;
  border-radius: 6px;
  user-select: none;
  -webkit-user-drag: none;
  animation: lb-img-in 300ms var(--ease-decelerate) both;
}
@keyframes lb-img-in {
  from { opacity: 0; transform: scale(0.965); }
  to { opacity: 1; transform: none; }
}
.lb-ph {
  display: flex;
  align-items: center;
  justify-content: center;
  width: min(70vw, 320px);
  height: min(50vh, 240px);
  border-radius: var(--radius);
  background: linear-gradient(135deg, var(--c-red), var(--c-green));
  font-size: 14px;
  opacity: 0.9;
}

.lb-arrow {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 42px;
  height: 42px;
  border: none;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
  cursor: pointer;
  backdrop-filter: blur(8px);
  transition: opacity var(--dur-2) var(--ease-standard), background var(--dur-2) var(--ease-standard);
}
.lb-arrow:hover { background: rgba(255, 255, 255, 0.24); }
.lb-arrow.left { left: 10px; }
.lb-arrow.right { right: 10px; }
.lb-arrow.off { opacity: 0; pointer-events: none; }
/* 手机上没有 hover，箭头只会挡图 —— 直接交给手势 */
@media (hover: none) {
  .lb-arrow { display: none; }
}

.lb-info {
  position: relative;
  z-index: 3;
  margin: 0 12px 8px;
  padding: 12px 14px;
  border-radius: 14px;
  background: rgba(28, 20, 16, 0.62);
  border: 1px solid rgba(255, 255, 255, 0.1);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  animation: lb-info-in 320ms var(--ease-decelerate) 60ms both;
}
@keyframes lb-info-in {
  from { opacity: 0; transform: translate3d(0, 8px, 0); }
  to { opacity: 1; transform: none; }
}
.lb-title { margin: 0 0 4px; font-size: 14px; font-weight: 600; line-height: 1.45; }
.lb-meta { margin: 0; display: flex; align-items: center; gap: 8px; font-size: 12px; color: rgba(255, 255, 255, 0.62); }
.lb-tag {
  padding: 1px 7px;
  border-radius: 4px;
  background: rgba(232, 163, 61, 0.22);
  color: #F0C27B;
}
.lb-desc { margin: 6px 0 0; font-size: 12.5px; color: rgba(255, 255, 255, 0.72); line-height: 1.6; }

.lb-hint {
  position: relative;
  z-index: 3;
  margin: 0 0 calc(10px + env(safe-area-inset-bottom));
  text-align: center;
  font-size: 11.5px;
  letter-spacing: 0.08em;
  color: rgba(255, 255, 255, 0.34);
}
/* 桌面端给手势提示很怪：mouse 用不上滑动 */
@media (hover: hover) {
  .lb-hint { display: none; }
}

/* 手机上图片贴边：沉浸感来自"铺满"，不是留一圈黑边 */
@media (max-width: 640px) {
  .lb-stage { padding: 0; }
  .lb-img { border-radius: 0; max-height: 84vh; }
  .lb-info { margin: 0 10px 6px; }
}

/* ---------- 进出场 ---------- */
.lb-enter-active { transition: opacity 200ms var(--ease-standard); }
.lb-leave-active { transition: opacity 160ms var(--ease-accelerate); }
.lb-enter-from, .lb-leave-to { opacity: 0; }

@media (prefers-reduced-motion: reduce) {
  .lb-img, .lb-info { animation: none; }
}
</style>
