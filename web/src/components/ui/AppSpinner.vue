<script setup>
/**
 * 加载指示器：内联转圈。用于按钮内/小块 loading，块级加载请用骨架屏。
 */
defineProps({
  size: { type: [Number, String], default: 16 },
  color: { type: String, default: 'currentColor' },
  label: { type: String, default: '加载中' }
})
</script>

<template>
  <span class="spinner" :style="{ '--sp-size': `${parseInt(size, 10) || 16}px`, '--sp-color': color }" :aria-label="label" role="status">
    <svg class="sp-svg" viewBox="0 0 24 24" aria-hidden="true">
      <circle class="sp-track" cx="12" cy="12" r="9" />
      <circle class="sp-head" cx="12" cy="12" r="9" />
    </svg>
  </span>
</template>

<style scoped>
.spinner { display: inline-flex; width: var(--sp-size); height: var(--sp-size); vertical-align: -2px; }
.sp-svg { width: 100%; height: 100%; animation: mx-spin 720ms linear infinite; }
.sp-track { fill: none; stroke: currentColor; stroke-width: 2.6; opacity: 0.18; }
.sp-head {
  fill: none; stroke: var(--sp-color); stroke-width: 2.6; stroke-linecap: round;
  stroke-dasharray: 22 44;
}
</style>
