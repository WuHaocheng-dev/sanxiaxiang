<script setup>
/**
 * 主题分布横向条形图：纯 CSS，不引图表库。
 * props: subjects [{ name, value }]
 */
import { computed } from 'vue'

const props = defineProps({
  subjects: { type: Array, default: () => [] }
})

const max = computed(() => Math.max(1, ...props.subjects.map((s) => s.value || 0)))
function pct(v) {
  return Math.round(((v || 0) / max.value) * 100)
}
</script>

<template>
  <div v-if="subjects.length" class="bars">
    <div v-for="s in subjects" :key="s.name" class="bar-row">
      <span class="bar-name">{{ s.name }}</span>
      <div class="bar-track">
        <div class="bar-fill" :style="{ width: pct(s.value) + '%' }"></div>
      </div>
      <span class="bar-val">{{ s.value }}</span>
    </div>
  </div>
  <p v-else class="card state">主题分布数据待共建。</p>
</template>

<style scoped>
.bars { display: flex; flex-direction: column; gap: 12px; }
.bar-row { display: grid; grid-template-columns: 64px 1fr 34px; align-items: center; gap: 10px; }
.bar-name { font-size: 13px; color: var(--c-text-soft); text-align: right; }
.bar-track { height: 12px; border-radius: 999px; background: rgba(46, 90, 67, 0.1); overflow: hidden; }
.bar-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--c-green), var(--c-gold));
}
.bar-val { font-size: 13px; font-weight: 600; color: var(--c-red); }
.state { text-align: center; color: var(--c-text-soft); }
</style>
