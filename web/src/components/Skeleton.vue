<script setup>
/**
 * 通用骨架屏块：灰色呼吸动画。
 * 用法：<Skeleton height="160px" radius="12px" /> 或 <Skeleton :rows="4" />
 */
defineProps({
  width: { type: String, default: '100%' },
  height: { type: String, default: '16px' },
  radius: { type: String, default: '8px' },
  // rows>0 时渲染多行文本骨架
  rows: { type: Number, default: 0 },
  gap: { type: String, default: '10px' }
})
</script>

<template>
  <div v-if="rows > 0" class="sk-group" :style="{ gap }">
    <div
      v-for="i in rows"
      :key="i"
      class="sk"
      :style="{ height, width: i === rows ? '60%' : '100%', borderRadius: radius }"
    ></div>
  </div>
  <div v-else class="sk" :style="{ width, height, borderRadius: radius }"></div>
</template>

<style scoped>
.sk {
  background: linear-gradient(90deg, #ece7df 25%, #f5f1ea 37%, #ece7df 63%);
  background-size: 400% 100%;
  animation: sk-breathe 1.4s ease infinite;
}
.sk-group { display: flex; flex-direction: column; }
@keyframes sk-breathe {
  0% { background-position: 100% 50%; }
  100% { background-position: 0 50%; }
}
@media (prefers-reduced-motion: reduce) {
  .sk { animation: none; }
}
</style>
