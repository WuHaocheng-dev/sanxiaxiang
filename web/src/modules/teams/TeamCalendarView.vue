<script setup>
import { ref, computed, onMounted } from 'vue'
import { CalendarDays, MapPin, X } from 'lucide-vue-next'
import api from '../../services/api.js'

const events = ref([])
const loading = ref(true)
// 默认展示当前月（2026-10），前后月可切换
const now = new Date()
const cursor = ref(new Date(now.getFullYear(), now.getMonth(), 1))
const selected = ref(null)

onMounted(async () => {
  events.value = await api.getEvents()
  // 领域服务懒加载：等待一次再取季节，否则拿到的是代理转发函数。
  currentSeason.value = await api.getCurrentSeason()
  loading.value = false
})

const WEEK = ['一', '二', '三', '四', '五', '六', '日']

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const todayStr = ymd(new Date())

const eventsByDate = computed(() => {
  const map = {}
  events.value.forEach((e) => {
    if (!map[e.date]) map[e.date] = []
    map[e.date].push(e)
  })
  return map
})

const cells = computed(() => {
  const y = cursor.value.getFullYear()
  const m = cursor.value.getMonth()
  const first = new Date(y, m, 1)
  const offset = (first.getDay() + 6) % 7 // 周一开头
  const days = new Date(y, m + 1, 0).getDate()
  const arr = []
  for (let i = 0; i < offset; i++) arr.push(null)
  for (let d = 1; d <= days; d++) {
    const dateStr = ymd(new Date(y, m, d))
    arr.push({ date: dateStr, day: d, events: eventsByDate.value[dateStr] || [] })
  }
  return arr
})

const monthLabel = computed(() => `${cursor.value.getFullYear()} 年 ${cursor.value.getMonth() + 1} 月`)
const currentSeason = ref('')

function prevMonth() {
  cursor.value = new Date(cursor.value.getFullYear(), cursor.value.getMonth() - 1, 1)
}
function nextMonth() {
  cursor.value = new Date(cursor.value.getFullYear(), cursor.value.getMonth() + 1, 1)
}

// 展示季蓝：主题变量暂未提供蓝色，组件内局部定义 season-blue 记号；筹备季同金色
const SEASON_CLASS = {
  申报季: 'ev-gold',
  筹备季: 'ev-gold',
  实践季: 'ev-green',
  成果季: 'ev-red',
  展示季: 'ev-blue'
}
</script>

<template>
  <div class="container page">
    <router-link to="/teams" class="back">← 返回组队大厅</router-link>
    <h1 class="page-title">活动日历</h1>
    <p class="page-sub">当前处于「{{ currentSeason }}」。活动按季节着色，点击查看详情。</p>

    <div class="card cal-card">
      <div class="cal-head">
        <button class="nav-btn" @click="prevMonth" aria-label="上个月">‹</button>
        <span class="month-label">{{ monthLabel }}</span>
        <button class="nav-btn" @click="nextMonth" aria-label="下个月">›</button>
      </div>

      <div class="legend">
        <span class="lg"><i class="dot ev-gold" />申报季</span>
        <span class="lg"><i class="dot ev-green" />实践季</span>
        <span class="lg"><i class="dot ev-red" />成果季</span>
        <span class="lg"><i class="dot ev-blue" />展示季</span>
      </div>

      <p v-if="loading" class="state-line">加载中…</p>

      <div v-else class="grid">
        <div v-for="(w, i) in WEEK" :key="i" class="wk">{{ w }}</div>
        <template v-for="(c, i) in cells" :key="i">
          <div v-if="c" class="cell" :class="{ today: c.date === todayStr }">
            <span class="day">{{ c.day }}</span>
            <button
              v-for="e in c.events"
              :key="e.id"
              class="ev"
              :class="SEASON_CLASS[e.season] || 'ev-red'"
              @click="selected = e"
            >{{ e.title }}</button>
          </div>
          <div v-else class="cell empty" />
        </template>
      </div>
    </div>

    <!-- 事件详情弹层 -->
    <transition name="fade">
      <div v-if="selected" class="modal-mask" @click.self="selected = null">
        <div class="card modal">
          <div class="modal-head">
            <span class="status-line" :class="SEASON_CLASS[selected.season]">{{ selected.season }} · {{ selected.type }}</span>
            <button class="close" aria-label="关闭" @click="selected = null"><X :size="16" /></button>
          </div>
          <h2 class="modal-title">{{ selected.title }}</h2>
          <p class="modal-meta"><CalendarDays :size="13" class="inline-ic" />{{ selected.date }}<span class="dot-sep">·</span><MapPin :size="13" class="inline-ic" />{{ selected.location }}</p>
          <p class="modal-meta">主办：{{ selected.host }}</p>
          <p class="modal-desc">{{ selected.desc }}</p>
          <button class="btn" @click="selected = null">知道了</button>
        </div>
      </div>
    </transition>
  </div>
</template>

<style scoped>
.page { padding-top: 20px; padding-bottom: 32px; }
.back { font-size: 14px; }
.page-title { font-size: 24px; margin: 12px 0 4px; }
.page-sub { font-size: 13px; color: var(--c-text-soft); margin: 0 0 16px; }

.cal-card { padding: 14px; }
.cal-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
.month-label { font-size: 18px; font-weight: 600; }
.nav-btn {
  min-width: 44px; min-height: 44px; border-radius: 50%; font-size: 22px;
  border: 1px solid var(--c-line); background: var(--c-card); cursor: pointer; color: var(--c-text);
}
.legend { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 12px; font-size: 12px; color: var(--c-text-soft); }
.lg { display: inline-flex; align-items: center; gap: 5px; }
.dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
.ev-gold { background: var(--c-gold); }
.ev-green { background: var(--c-green); }
.ev-red { background: var(--c-red); }
.ev-blue { background: var(--season-blue, #3D6B99); }

.grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; }
.wk { text-align: center; font-size: 12px; color: var(--c-text-soft); padding: 4px 0; }
.cell {
  min-height: 76px; border: 1px solid var(--c-line); border-radius: 8px;
  padding: 4px; display: flex; flex-direction: column; gap: 3px;
  background: var(--c-card); overflow: hidden;
}
.cell.empty { border: none; background: transparent; }
.cell.today { border: 2px solid var(--c-red); }
.day { font-size: 12px; color: var(--c-text-soft); }
.today .day { color: var(--c-red); font-weight: 700; }
.ev {
  text-align: left; font-size: 11.5px; line-height: 1.3; color: #fff;
  border: none; border-radius: 4px; padding: 3px 5px; cursor: pointer;
  background: var(--c-red);
}
.ev.ev-gold { background: var(--c-gold); }
.ev.ev-green { background: var(--c-green); }
.ev.ev-red { background: var(--c-red); }
.ev.ev-blue { background: var(--season-blue, #3D6B99); }
.state-line { text-align: center; color: var(--c-text-soft); padding: 20px 0; }

.modal-mask {
  position: fixed; inset: 0; background: rgba(43, 43, 43, 0.45);
  display: flex; align-items: flex-end; justify-content: center; z-index: 300;
}
.modal { width: 100%; border-radius: var(--radius) var(--radius) 0 0; }
.modal-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.status-line { font-size: 12px; padding: 3px 10px; border-radius: 4px; color: #fff; background: var(--c-red); }
.status-line.ev-gold { background: var(--c-gold); }
.status-line.ev-green { background: var(--c-green); }
.status-line.ev-blue { background: var(--season-blue, #3D6B99); }
.close {
  display: inline-flex; align-items: center; justify-content: center;
  border: none; background: none; cursor: pointer; color: var(--c-text-soft);
  min-width: 44px; min-height: 44px; border-radius: 50%;
  transition: background 0.16s ease, color 0.16s ease;
}
.close:hover { background: var(--c-fill); color: var(--ink-1); }
.modal-title { font-size: 19px; margin: 0 0 8px; }
.modal-meta { font-size: 13px; color: var(--c-text-soft); margin: 4px 0; }
.dot-sep { margin: 0 7px; color: var(--ink-5); }
.modal-desc { font-size: 14px; margin: 10px 0 16px; }
.modal .btn { min-height: 44px; width: 100%; }

.fade-enter-active, .fade-leave-active { transition: opacity 0.2s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

@media (min-width: 768px) {
  .modal-mask { align-items: center; }
  .modal { width: 480px; border-radius: var(--radius); }
  .cell { min-height: 96px; }
}
</style>
