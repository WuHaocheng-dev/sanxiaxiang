<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import api from '../../services/api.js'
import PracticeCard from './components/PracticeCard.vue'
import Skeleton from '../../components/Skeleton.vue'
import { THEMES, themeMeta } from './meta.js'
import { groupRegions, resolveRegion } from './regions.js'
import DomainIcon from '../../components/icons/DomainIcon.vue'
import { PenLine } from 'lucide-vue-next'
import { useReloadCurrent } from '../../utils/useReloadCurrent.js'

const route = useRoute()

const list = ref([])
const loading = ref(true)
const theme = ref('')
const province = ref('')
const keywordInput = ref('')
const keyword = ref('')

/* ---------- 关注 Feed（抖音式「推荐 / 关注」双视角） ----------
   关注的是队伍：档案作者 teamName 与组队大厅同源（team:队伍名）。
   只在用户真有关注时出现「只看关注」chip，不占空人的地方。 */
const onlyFollowed = ref(false)
const followedKeys = ref(new Set())
const viewList = computed(() =>
  onlyFollowed.value ? list.value.filter((p) => followedKeys.value.has(`team:${p.teamName}`)) : list.value
)
const followedCount = computed(() =>
  onlyFollowed.value ? viewList.value.length : 0
)
async function loadFollows() {
  try {
    const follows = await api.listFollows()
    followedKeys.value = new Set(follows.map((f) => f.key))
  } catch { /* 关注列表读不到就不显示 chip */ }
}
function setOnlyFollowed() {
  onlyFollowed.value = !onlyFollowed.value
}

/** 个人待审核提示区：本人投稿（远端 created_by / 本地 localStorage）中的 pending 档案只本人可见 */
const pendingCount = ref(0)

/** 行政区划代码 → 名称反查表 */
const nameMap = ref(new Map())

/** 省份下拉选项从已发布数据动态归纳（代码反查为名称） */
const provinces = computed(() => {
  const set = new Map()
  listAll.value.forEach((p) => {
    if (p.province && !set.has(p.province)) set.set(p.province, resolveRegion(p.province, nameMap.value))
  })
  return [...set.entries()].map(([code, label]) => ({ code, label }))
})
const listAll = ref([])

/** 是否有生效中的筛选：决定空态是「还没人上传」还是「这个条件没结果」 */
const hasFilter = computed(() => Boolean(theme.value || province.value || keyword.value))

/**
 * 收录口径（写死在页面上的“全国”是空话，页脚必须如实说清现在有什么）：
 * 数量、省份数、示例条数全部由已发布数据实时算出来，队伍变多时自动跟着变，不会过期。
 */
const coverage = computed(() => {
  const all = listAll.value
  const provs = new Set(all.map((p) => p.province).filter(Boolean))
  const samples = all.filter((p) => p.sample).length
  const teams = new Set(all.map((p) => p.teamName).filter(Boolean))
  return { total: all.length, provinces: provs.size, samples, teams: teams.size }
})

/** URL 里的省份可能是定位得到的「甘肃」或 2 位码「62」，而下拉选项用的是档案里的 province 值。
 *  不回填就会出现「列表已按甘肃筛选，下拉却显示全部省份」的错位。 */
function syncProvinceFromQuery() {
  const raw = province.value
  if (!raw) return
  const short = (s) => String(s || '').replace(/(壮族自治区|回族自治区|维吾尔自治区|自治区|特别行政区|省|市)$/, '')
  const hit = provinces.value.find(
    (p) => p.code === raw || String(p.code).slice(0, 2) === String(raw).slice(0, 2) || p.label === raw || short(p.label) === short(raw)
  )
  if (hit) province.value = hit.code
}

function clearFilters() {
  theme.value = ''
  province.value = ''
  keyword.value = ''
  keywordInput.value = ''
  load()
}

let loadedAll = false
async function load() {
  loading.value = true
  const filtered = hasFilter.value
  const tasks = []
  // 全量只拉一次（供省份下拉归纳与「全部」视图）；切筛选时只拉筛选结果，
  // 避免每点一个 chip 都把全量列表重新请求一遍
  if (!loadedAll) {
    tasks.push(
      api.getPractices({}).then((rows) => {
        listAll.value = Array.isArray(rows) ? rows : []
        loadedAll = true
      })
    )
  }
  if (filtered) {
    tasks.push(
      api.getPractices({ theme: theme.value, province: province.value, keyword: keyword.value })
        .then((rows) => { list.value = Array.isArray(rows) ? rows : [] })
    )
  }
  if (!nameMap.value.size) {
    tasks.push(api.getRegions().then((rows) => { if (rows) nameMap.value = groupRegions(rows).nameMap }).catch(() => null))
  }
  try {
    await Promise.all(tasks)
    syncProvinceFromQuery()
    if (!filtered) list.value = listAll.value
  } catch {
    list.value = []
  } finally {
    loading.value = false
  }
}

function setTheme(t) {
  theme.value = theme.value === t ? '' : t
  load()
}
function onProvinceChange() { load() }
function search() {
  keyword.value = keywordInput.value.trim()
  load()
}

useReloadCurrent(load)
onMounted(() => {
  // 支持从经验图谱带筛选条件跳转：/practices?theme=支教&province=甘肃&keyword=苹果
  // 此前只读了 theme/province，URL 里的 keyword 被丢掉 → 用户以为搜了，其实列表没过滤
  theme.value = route.query.theme || ''
  province.value = route.query.province || ''
  keyword.value = String(route.query.keyword || '').trim()
  keywordInput.value = keyword.value
  load()
  loadFollows()
  // 个人待审核提示区：我的投稿中 pending 的数量
  api.getMyPractices().then((mine) => {
    pendingCount.value = mine.filter((p) => p.status === 'pending').length
  }).catch(() => {})
})
</script>

<template>
  <div class="page">
    <!-- 价值主张横幅 -->
    <section class="hero">
      <div class="container hero-inner">
        <h1 class="hero-title">实践档案</h1>
        <p class="hero-sub">让每一次实践的经验，成为下一次实践的起点</p>
        <!-- 如实标注收录范围：现在只有一支队的一线材料，就不要让它看起来像全国汇总 -->
        <p v-if="coverage.total" class="hero-note">
          已收录 {{ coverage.total }} 份档案 · {{ coverage.teams }} 支队伍 · {{ coverage.provinces }} 个省级地区
          <template v-if="coverage.samples">，其中 {{ coverage.samples }} 份标「示例」的是结构样本，不是真实队伍</template>
        </p>
        <div class="hero-actions">
          <router-link to="/practices/new" class="btn hero-btn">＋ 新建档案</router-link>
          <router-link to="/practices/map" class="btn hero-btn-ghost">经验图谱</router-link>
        </div>
      </div>
    </section>

    <div class="container">
      <!-- 个人待审核提示区（先审后发：本人本地提交的 pending 档案仅在此可见） -->
      <div v-if="pendingCount > 0" class="notice">
        <PenLine :size="15" class="notice-ic" />
        <span>你有 {{ pendingCount }} 份档案处于「待审核」状态，审核通过后将公开展示（先审后发）。</span>
      </div>

      <!-- 筛选区：主题 chips + 省份下拉 + 搜索 -->
      <div class="toolbar">
        <div class="chips" role="tablist" aria-label="主题筛选">
          <button
            v-if="followedKeys.size"
            class="chip chip-follow"
            :class="{ on: onlyFollowed }"
            @click="setOnlyFollowed"
          >关注{{ onlyFollowed && !followedCount ? ' · 暂无新档案' : '' }}</button>
          <button class="chip" :class="{ on: theme === '' }" @click="setTheme('')">全部</button>
          <button
            v-for="t in THEMES"
            :key="t"
            class="chip chip-themed"
            :class="{ on: theme === t }"
            :style="{ '--tone': themeMeta(t).tone }"
            @click="setTheme(t)"
          ><DomainIcon :name="themeMeta(t).icon" :size="15" />{{ t }}</button>
        </div>

        <div class="filters">
          <select v-model="province" class="select" aria-label="按省份筛选" @change="onProvinceChange">
            <option value="">全部省份</option>
            <option v-for="pr in provinces" :key="pr.code" :value="pr.code">{{ pr.label }}</option>
          </select>
          <div class="search">
            <input
              v-model="keywordInput"
              placeholder="搜索队名 / 学校 / 关键词…"
              aria-label="关键词搜索"
              @keyup.enter="search"
            />
            <button class="btn search-btn" @click="search">搜索</button>
          </div>
        </div>
      </div>

      <!-- 列表：移动单列 → 桌面三列 -->
      <div v-if="loading" class="grid">
        <div v-for="i in 3" :key="i" class="card">
          <Skeleton height="140px" radius="10px" style="margin-bottom: 12px" />
          <Skeleton height="18px" style="margin-bottom: 10px" />
          <Skeleton :rows="2" height="12px" />
        </div>
      </div>
      <div v-else-if="viewList.length === 0" class="card state empty">
        <DomainIcon :name="hasFilter ? 'research' : 'other'" :size="42" :stroke="1.15" class="empty-icon" />
        <h2>{{ hasFilter ? '这个条件下还没有档案' : '档案共建中' }}</h2>
        <p>{{ hasFilter ? '换个主题或省份看看，或清空筛选浏览全部档案。' : '还没有团队上传档案。欢迎各实践团队上传档案，让经验流转起来。' }}</p>
        <div class="empty-actions">
          <button v-if="hasFilter" class="btn btn-ghost" @click="clearFilters">清空筛选</button>
          <router-link to="/practices/new" class="btn">上传我的实践档案</router-link>
        </div>
      </div>

      <div v-else class="grid">
        <PracticeCard v-for="p in viewList" :key="p.id" :p="p" :name-map="nameMap" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.page { padding-bottom: 24px; }

/* 与成果展厅同一套"深酒红 + 细纹"，全站页头共用一种材质，
   而不是每页一个渐变方向——那会让人一眼看出是随手调的。 */
.hero {
  position: relative;
  overflow: hidden;
  isolation: isolate;
  color: #fff;
  padding: 42px 0 38px;
  text-align: center;
  margin: 14px 16px 0;
  border-radius: var(--r-lg);
  background: radial-gradient(135% 160% at 50% -35%, #8E1226 0%, #6B0C1B 48%, #400811 100%);
}
.hero::before {
  content: '';
  position: absolute;
  inset: 0;
  background-image: repeating-linear-gradient(45deg, rgba(255, 255, 255, 0.04) 0 1px, transparent 1px 9px);
  mix-blend-mode: overlay;
  pointer-events: none;
}
.hero > * { position: relative; z-index: 1; }
.hero-title { font-size: 26px; margin: 0 0 8px; letter-spacing: 1px; }
.hero-sub { font-size: 15px; opacity: 0.94; margin: 0 0 20px; }
.hero-note {
  font-size: 12.5px;
  line-height: 1.7;
  opacity: 0.78;
  margin: -10px 0 18px;
}
.hero-actions { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }
.hero-btn { background: #fff; color: var(--c-red); min-height: 44px; }
.hero-btn:hover { background: #f3e9e9; }
.hero-btn-ghost {
  background: transparent;
  color: #fff;
  border: 1px solid #fff;
  min-height: 44px;
}

.toolbar { margin: -18px 0 20px; position: relative; z-index: 2; }
.notice {
  display: flex; align-items: flex-start; gap: 7px;
  margin-bottom: 12px;
  font-size: 13.5px;
  color: #9A6B1F;
  background: rgba(232, 163, 61, 0.12);
  border: 1px solid rgba(232, 163, 61, 0.35);
  border-radius: 8px;
  padding: 10px 14px;
  line-height: 1.6;
}
.notice-ic { flex: none; margin-top: 2px; }
.chips {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding: 10px;
  background: var(--c-card);
  border: 1px solid var(--c-line);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  -webkit-overflow-scrolling: touch;
}
.chip {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  flex: 0 0 auto;
  border: 1px solid var(--c-line);
  background: var(--c-card);
  color: var(--c-text-soft);
  border-radius: 999px;
  padding: 10px 16px;
  min-height: 44px; /* 触控区 ≥44px */
  font-size: 14px;
  cursor: pointer;
  transition: background 0.16s, border-color 0.16s, color 0.16s;
}
.chip svg { flex: none; color: var(--ink-4); transition: color 0.16s; }
.chip:hover { border-color: var(--ink-5); }
/* 「只看关注」放在最前，样式上与主题 chips 区分开（小红点语义：有人在更新） */
.chip-follow { border-style: dashed; }
.chip-follow.on { border-color: var(--c-green); color: var(--c-green); border-style: solid; font-weight: 600; }
.chip:hover svg { color: var(--ink-3); }
.chip.on { background: var(--c-red); border-color: var(--c-red); color: #fff; }
.chip.on svg { color: #fff; }
/* 主题 chip 选中时用它自己的专色，而不是全站红——
   红在此页代表"主操作"，筛选状态用专色能让颜色分工更清楚。 */
.chip-themed.on {
  background: color-mix(in srgb, var(--tone, var(--c-green)) 10%, #fff);
  border-color: color-mix(in srgb, var(--tone, var(--c-green)) 42%, #fff);
  color: color-mix(in srgb, var(--tone, var(--c-green)) 86%, #000);
  font-weight: 500;
}
.chip-themed.on svg { color: var(--tone, var(--c-green)); }

.filters { display: flex; flex-direction: column; gap: 10px; margin-top: 10px; }
.select {
  min-height: 44px;
  padding: 10px 12px;
  border: 1px solid var(--c-line);
  border-radius: 8px;
  background: var(--c-card);
  font-size: 14px;
  color: var(--c-text);
}
.search { display: flex; gap: 8px; }
.search input {
  flex: 1;
  min-height: 44px;
  padding: 10px 12px;
  border: 1px solid var(--c-line);
  border-radius: 8px;
  font-size: 14px;
  background: var(--c-card);
}
.search-btn { min-height: 44px; padding: 10px 18px; }

.grid { display: grid; grid-template-columns: 1fr; gap: 14px; }

.state { text-align: center; padding: 36px 20px; }
.empty-icon { color: var(--c-line); margin-bottom: 10px; }
.empty h2 { font-size: 18px; margin: 0 0 8px; }
.empty p { font-size: 14px; color: var(--c-text-soft); margin: 0 0 16px; }
.empty-actions { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }

@media (min-width: 768px) {
  .filters { flex-direction: row; align-items: center; }
  .select { width: 200px; }
  .search { flex: 1; }
}
@media (min-width: 1024px) {
  .grid { grid-template-columns: repeat(3, 1fr); }
}
</style>
