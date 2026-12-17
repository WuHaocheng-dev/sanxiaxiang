<script setup>
import { ref, computed, onMounted } from 'vue'
import api from '../../services/api.js'
import { THEMES, themeMeta } from './meta.js'
import { groupRegions, resolveRegion } from './regions.js'
import DomainIcon from '../../components/icons/DomainIcon.vue'

const list = ref([])
const nameMap = ref(new Map())
const loadingDone = ref(false)

/** 主题 × 省份两级聚合：[{ theme, provinces: [{name, count}], teamCount }] */
const matrix = computed(() => {
  const rows = Array.isArray(list.value) ? list.value : []
  return THEMES.map((theme) => {
    const inTheme = rows.filter((r) => r.theme === theme)
    const provMap = {}
    inTheme.forEach((r) => {
      const key = r.province || '未知省份'
      provMap[key] = (provMap[key] || 0) + 1
    })
    const provinces = Object.entries(provMap)
      .map(([code, count]) => ({ code, label: resolveRegion(code, nameMap.value), count }))
      .sort((a, b) => b.count - a.count)
    return { theme, provinces, teamCount: inTheme.length }
  }).filter((row) => row.provinces.length > 0)
})

const totalTeams = computed(() => list.value.length)
const totalProvinces = computed(() => new Set((list.value || []).map((r) => r.province).filter(Boolean)).size)

onMounted(async () => {
  const [rows, regions] = await Promise.all([
    api.getPractices({}),
    api.getRegions().catch(() => null)
  ])
  list.value = Array.isArray(rows) ? rows : []
  if (regions) nameMap.value = groupRegions(regions).nameMap
  loadingDone.value = true
})
</script>

<template>
  <div class="container page">
    <router-link to="/practices" class="back">← 返回档案列表</router-link>

    <h1 class="title">经验图谱</h1>
    <p class="intro">按主题 × 省份聚合的实践经验地图：看清楚哪类实践在哪里发生过，直接找到可请教的过来人。</p>

    <p v-if="!list.length && loadingDone" class="card state">图谱加载中…</p>

    <!-- 空态引导 -->
    <div v-else-if="matrix.length === 0" class="card state empty">
      <DomainIcon name="other" :size="42" :stroke="1.15" class="empty-icon" />
      <h2>档案共建中</h2>
      <p>欢迎各实践团队上传档案，让每一次实践的经验，成为下一次实践的起点。</p>
      <router-link to="/practices/new" class="btn">上传我的实践档案</router-link>
    </div>

    <template v-else>
      <!-- 总览条 -->
      <div class="overview">
        <div class="card overview-item"><b>{{ totalTeams }}</b><span>份实践档案</span></div>
        <div class="card overview-item"><b>{{ totalProvinces }}</b><span>个覆盖省份</span></div>
        <div class="card overview-item"><b>{{ totalTeams }}</b><span>位过来人可咨询</span></div>
      </div>

      <!-- 主题 × 省份矩阵卡片 -->
      <div class="matrix">
        <div v-for="row in matrix" :key="row.theme" class="card theme-card">
          <div class="theme-head">
            <span class="theme-badge" :style="{ '--tone': themeMeta(row.theme).tone }">
              <DomainIcon :name="themeMeta(row.theme).icon" :size="16" />
            </span>
            <h2>{{ row.theme }}类实践</h2>
            <span class="consult-badge"><i class="dot" />{{ row.teamCount }} 位过来人可咨询</span>
          </div>
          <p class="dim">→ 已落地地区：</p>
          <div class="prov-chips">
            <router-link
              v-for="pr in row.provinces"
              :key="pr.code"
              class="prov-chip"
              :to="`/practices?theme=${encodeURIComponent(row.theme)}&province=${encodeURIComponent(pr.code)}`"
            >{{ pr.label }}<em>{{ pr.count }}</em></router-link>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.page { padding-top: 20px; padding-bottom: 40px; max-width: 1024px; }
.back { font-size: 14px; }
.title { font-size: 22px; margin: 14px 0 6px; }
.intro { font-size: 14px; color: var(--c-text-soft); margin: 0 0 18px; }

.state { text-align: center; padding: 36px 20px; }
.empty-icon { color: var(--c-line); }
.empty h2 { font-size: 18px; margin: 10px 0 8px; }
.empty p { font-size: 14px; color: var(--c-text-soft); margin: 0 0 16px; }

.overview { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 18px; }
.overview-item { text-align: center; padding: 14px 6px; }
.overview-item b { display: block; font-size: 22px; color: var(--c-red); }
.overview-item span { font-size: 12px; color: var(--c-text-soft); }

.matrix { display: grid; grid-template-columns: 1fr; gap: 14px; }
.theme-card { padding: 18px 20px; }
.theme-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.theme-emoji { font-size: 22px; }
/* 主题徽标：淡染底 + 专色图标，比一个彩色 emoji 更克制，也更容易和标题对齐 */
.theme-badge {
  display: inline-flex; align-items: center; justify-content: center;
  width: 30px; height: 30px; border-radius: var(--r-sm);
  color: var(--tone, var(--c-green));
  background: color-mix(in srgb, var(--tone, var(--c-green)) 10%, #fff);
  border: 1px solid color-mix(in srgb, var(--tone, var(--c-green)) 18%, #fff);
}
.consult-badge .dot {
  width: 5px; height: 5px; border-radius: 50%;
  background: var(--c-green); display: inline-block; margin-right: 5px;
  flex: none;
}
.theme-head h2 { font-size: 17px; margin: 0; flex: 1; }
.consult-badge {
  display: inline-flex; align-items: center;
  font-size: 12px;
  color: var(--c-green);
  background: rgba(46, 90, 67, 0.08);
  border-radius: 999px;
  padding: 4px 10px;
}
.dim { font-size: 13px; color: var(--c-text-soft); margin: 12px 0 8px; }
.prov-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.prov-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 8px 14px;
  border: 1px solid var(--c-line);
  border-radius: 999px;
  color: var(--c-text);
  font-size: 14px;
  background: var(--c-card);
}
.prov-chip:hover { border-color: var(--c-red); text-decoration: none; }
.prov-chip em {
  font-style: normal;
  font-size: 12px;
  background: var(--c-red);
  color: #fff;
  border-radius: 999px;
  padding: 0 7px;
}

@media (min-width: 1024px) {
  .matrix { grid-template-columns: repeat(2, 1fr); }
}
</style>
