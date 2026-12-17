<script setup>
import { ref, onMounted } from 'vue'
import api from '../../services/api.js'
import { Check, Printer } from 'lucide-vue-next'

const report = ref(null)
const loading = ref(true)

onMounted(async () => {
  report.value = await api.generateReport()
  loading.value = false
})

function print() {
  window.print()
}
</script>

<template>
  <div class="container page">
    <router-link to="/profile" class="back no-print">← 返回个人中心</router-link>

    <div v-if="loading" class="card state-line">正在聚合你的实践档案…</div>

    <article v-else-if="report" class="card report">
      <header class="report-head">
        <h1 class="report-title">{{ report.title }}</h1>
        <p class="report-meta">生成时间：{{ report.generatedAt }} · 身份：{{ report.role }}</p>
      </header>

      <section class="block">
        <h2>一、团队与画像</h2>
        <p class="plain">{{ report.portrait }}</p>
      </section>

      <section class="block">
        <h2>二、成果统计</h2>
        <ul class="stat-list">
          <li v-for="(a, i) in report.achievements" :key="i"><Check :size="14" class="li-ic" />{{ a }}</li>
        </ul>
      </section>

      <section class="block">
        <h2>三、我的内容产出</h2>
        <ul class="post-list">
          <li v-for="p in report.posts" :key="p.id">
            <b>{{ p.title }}</b><span class="row-meta">{{ p.date }}</span>
          </li>
        </ul>
      </section>

      <section class="block">
        <h2>四、踩坑经验</h2>
        <ol class="lesson-list">
          <li v-for="(l, i) in report.lessons" :key="i">{{ l }}</li>
        </ol>
      </section>

      <footer class="report-foot">
        <p>平台定位：本报告仅作个人实践记录，官方报备/审核/立项由「创青春」承担。</p>
      </footer>
    </article>

    <div v-if="report" class="no-print bar">
      <button class="btn print-btn" @click="print"><Printer :size="15" /> 打印 / 存 PDF</button>
    </div>
  </div>
</template>

<style scoped>
.page { padding-top: 20px; padding-bottom: 32px; }
.back { font-size: 14px; }
.state-line { text-align: center; color: var(--c-text-soft); padding: 24px 0; }

.report-head { border-bottom: 2px solid var(--c-red); padding-bottom: 12px; margin-bottom: 16px; }
.report-title { font-size: 22px; margin: 0 0 6px; }
.report-meta { font-size: 13px; color: var(--c-text-soft); margin: 0; }
.block { margin-bottom: 18px; }
.block h2 { font-size: 16px; color: var(--c-red); margin: 0 0 8px; }
.plain { font-size: 14px; margin: 0; }
.stat-list, .post-list, .lesson-list { font-size: 14px; padding-left: 20px; margin: 0; }
.stat-list li, .post-list li, .lesson-list li { margin: 6px 0; }
/* 清单项用描边对勾而不是字形「✓」：字形在不同字体里粗细/位置都不同，
   与中文并排时基线会飘。 */
.stat-list { list-style: none; padding-left: 0; }
.stat-list li { display: flex; align-items: flex-start; gap: 7px; }
.li-ic { flex: none; margin-top: 3px; color: var(--c-green); }
.row-meta { color: var(--c-text-soft); font-size: 12px; margin-left: 8px; }
.report-foot { border-top: 1px solid var(--c-line); padding-top: 10px; }
.report-foot p { font-size: 12px; color: var(--c-text-soft); margin: 0; }

.bar { margin-top: 16px; display: flex; justify-content: center; }
.print-btn { min-height: 48px; padding: 12px 36px; font-size: 16px; display: inline-flex; align-items: center; gap: 7px; }

/* 打印样式：隐藏操作区，白底输出报告 */
@media print {
  .no-print { display: none !important; }
  .page { padding: 0; }
  .report { box-shadow: none; border: none; }
  :global(body) { background: #fff; }
}
</style>
