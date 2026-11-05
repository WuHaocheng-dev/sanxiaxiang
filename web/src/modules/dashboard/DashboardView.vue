<script setup>
import { ref, computed, onMounted } from 'vue'
import api from '../../services/api.js'
import { Navigation } from 'lucide-vue-next'
import ChinaMap from './components/ChinaMap.vue'
import SubjectBars from './components/SubjectBars.vue'
import { getGeo, requestGeo, setManualProvince } from '../../services/domains/recommend.js'
import { PROVINCE_ANCHORS } from '../../data/geoAnchors.js'

// 用户上次定位/手动选择的省份（7 天内有效）；没有就让地图不画波纹。
// 用 ref 而不是普通常量：地图页自己也要能定位，定位完成后波纹必须立刻出现。
const myProvince = ref(getGeo()?.provinceName || '')
const geoBusy = ref(false)
const geoNote = ref('')

/**
 * 地图页定位：用户显式点击才请求，不做静默授权。
 * force:true 表示「我就要重新定位」——即便之前手动选过省，这次点击也以定位结果为准。
 */
async function locateMe() {
  if (geoBusy.value) return
  geoBusy.value = true
  geoNote.value = ''
  const g = await requestGeo(6000, { force: true })
  geoBusy.value = false
  if (!g) {
    geoNote.value = '定位失败：请允许浏览器使用位置，或直接用右侧下拉手动选择省份'
    return
  }
  myProvince.value = g.provinceName || ''
  const srcText = g.source === 'gps' ? 'GPS' : g.source === 'network' ? '网络' : '手动选择'
  geoNote.value = `已定位到 ${g.provinceName}（${srcText}，仅保留省份，不上传坐标）`
}

/** 手动纠偏：IP 常漂到运营商出口城市，用户点一下就能改，不必反复授权定位 */
const provinceOptions = [...new Map(PROVINCE_ANCHORS.map(([code, name]) => [name, { code, name }])).values()]
  .sort((a, b) => a.code.localeCompare(b.code))

function pickProvince(name) {
  if (!name || name === myProvince.value) return
  const hit = provinceOptions.find((p) => p.name === name)
  if (!hit) return
  setManualProvince(hit.code, hit.name)
  myProvince.value = hit.name
  geoNote.value = `已切换为 ${hit.name}（手动选择，7 天内优先于自动定位）`
}

const loading = ref(true)
const mapData = ref({ year: '', totalTeams: 0, totalVolunteers: 0, totalHours: 0, provinces: [] })
const subjects = ref([])

async function load() {
  loading.value = true
  const [m, s] = await Promise.all([api.getMapData(), api.getSubjectDistribution()])
  mapData.value = {
    year: m?.year ?? '',
    totalTeams: m?.totalTeams ?? 0,
    totalVolunteers: m?.totalVolunteers ?? 0,
    totalHours: m?.totalHours ?? 0,
    provinces: Array.isArray(m?.provinces) ? m.provinces : []
  }
  subjects.value = Array.isArray(s) ? s : []
  loading.value = false
}
onMounted(load)

// ---------- 当前实践季：3-5 申报季 / 6-8 实践季 / 9-11 成果季 / 12-2 展示季 ----------
const now = new Date()
const month = now.getMonth() + 1
const SEASONS = [
  { key: '申报季', months: '3–5月', desc: '队伍组建与选题申报' },
  { key: '实践季', months: '6–8月', desc: '下沉乡村，开展实地实践' },
  { key: '成果季', months: '9–11月', desc: '成果梳理、投稿与展厅上线' },
  { key: '展示季', months: '12–2月', desc: '年度总结与全国展示交流' }
]
const currentSeason = computed(() => {
  if (month >= 3 && month <= 5) return 0
  if (month >= 6 && month <= 8) return 1
  if (month >= 9 && month <= 11) return 2
  return 3
})

// ---------- 下拉刷新（触控阈值 80px） ----------
const pull = ref(0)
let startY = 0
function onTouchStart(e) {
  if (window.scrollY <= 0) startY = e.touches[0].clientY
}
function onTouchMove(e) {
  const dy = e.touches[0].clientY - startY
  if (dy > 0 && window.scrollY <= 0) pull.value = Math.min(dy * 0.5, 90)
}
async function onTouchEnd() {
  if (pull.value >= 80) await load()
  pull.value = 0
}
</script>

<template>
  <div class="dash-page" @touchstart="onTouchStart" @touchmove="onTouchMove" @touchend="onTouchEnd">
    <div class="ptr" :style="{ height: pull + 'px' }">
      <span v-if="pull > 0">{{ pull >= 80 ? '松开刷新…' : '下拉刷新…' }}</span>
    </div>

    <!-- 头部 -->
    <header class="hero">
      <div class="container hero-inner">
        <p class="hero-kicker">{{ mapData.year }} 实践年度</p>
        <h1 class="hero-title">全国实践数据大屏</h1>
        <div class="season-chip">当前实践季：{{ SEASONS[currentSeason].key }}（{{ SEASONS[currentSeason].months }}）</div>
      </div>
    </header>

    <div class="container body">
      <p v-if="loading" class="card state">数据加载中…</p>

      <template v-else>
        <!-- 大数字 -->
        <section class="big-nums">
          <div class="card bn">
            <div class="bn-num">{{ mapData.totalTeams }}</div>
            <div class="bn-label">实践团队（支）</div>
          </div>
          <div class="card bn">
            <div class="bn-num">{{ mapData.totalVolunteers }}</div>
            <div class="bn-label">实践志愿者（人）</div>
          </div>
          <div class="card bn">
            <div class="bn-num">{{ mapData.totalHours }}</div>
            <div class="bn-label">志愿服务时长（小时）</div>
          </div>
        </section>

        <!-- 实践季指示条 -->
        <section class="card season-bar" aria-label="实践年度季节">
          <div
            v-for="(s, i) in SEASONS"
            :key="s.key"
            class="season"
            :class="{ on: i === currentSeason }"
          >
            <div class="s-name">{{ s.key }}</div>
            <div class="s-months">{{ s.months }}</div>
            <div class="s-desc">{{ s.desc }}</div>
          </div>
        </section>

        <!-- 主题分布 -->
        <section class="card panel">
          <h2 class="panel-title">实践主题分布</h2>
          <SubjectBars :subjects="subjects" />
        </section>

        <!-- 地图热力图 -->
        <section class="card panel">
          <div class="panel-head">
            <h2 class="panel-title">全国实践地图 · 热力分布</h2>
            <div class="map-actions">
              <button class="map-locate" type="button" :disabled="geoBusy" @click="locateMe">
                <Navigation :size="14" />
                {{ geoBusy ? '定位中…' : myProvince ? '重新定位' : '定位我的省份' }}
              </button>
              <select
                class="map-pick"
                :value="myProvince"
                aria-label="手动选择定位省份"
                @change="pickProvince($event.target.value)"
              >
                <option value="" disabled>手动选省</option>
                <option v-for="p in provinceOptions" :key="p.code" :value="p.name">{{ p.name }}</option>
              </select>
            </div>
          </div>
          <p v-if="geoNote" class="map-geo-note" role="status">{{ geoNote }}</p>
          <p class="panel-sub">
            省份点亮 = 平台已收录该省的实践档案。当前共 {{ mapData.provinces.length }} 个省份点亮：
            {{ mapData.provinces.map(p => p.name).join('、') }}——这些省份有团队发布了实践档案，
            其余省份是还没人发布，不是数据缺失。<router-link to="/practices/new">发布你的实践档案，点亮你所在的省份 →</router-link>
          </p>
          <ChinaMap :provinces="mapData.provinces" :highlight="myProvince" />
          <p class="map-note">圆点大小=志愿者规模；移动端可左右滑动查看。</p>
        </section>

        <!-- 数据口径说明 -->
        <p class="disclaimer">
          * 本页数据来自平台已收录的实践档案（{{ mapData.totalTeams }} 支团队 / {{ mapData.totalVolunteers }} 名志愿者 /
          {{ mapData.totalHours }} 小时），随新档案发布实时累计，非官方统计口径。
        </p>
      </template>
    </div>
  </div>
</template>

<style scoped>
.ptr {
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  color: var(--c-text-soft);
}
/* 与实践档案/成果展厅同一套「印刷卡纸」材质，但保持数据大屏的山野绿身份：
   同色相深绿径向渐变 + 45° 细纹 + 底部发丝高光，替代原来红绿对角渐变
   （红绿在暗部混成脏褐，是上一版最"土"的一处）。内页 hero 统一圆角悬浮。 */
.hero {
  position: relative;
  overflow: hidden;
  isolation: isolate;
  color: #fff;
  padding: 48px 0 52px;
  text-align: center;
  margin: 14px 16px 0;
  border-radius: var(--r-lg);
  background: radial-gradient(135% 160% at 50% -35%, #24493A 0%, #173829 48%, #0C241A 100%);
}
.hero::before {
  content: '';
  position: absolute;
  inset: 0;
  background-image: repeating-linear-gradient(45deg, rgba(255, 255, 255, 0.04) 0 1px, transparent 1px 9px);
  mix-blend-mode: overlay;
  pointer-events: none;
}
.hero::after {
  content: '';
  position: absolute;
  left: 0; right: 0; bottom: 0;
  height: 1px;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.22), transparent);
}
.hero > * { position: relative; z-index: 1; }
.hero-kicker { font-size: 13px; opacity: 0.8; margin: 0 0 8px; letter-spacing: 2px; }
.hero-title { font-size: 26px; margin: 0 0 14px; letter-spacing: 2px; }
.season-chip {
  display: inline-block;
  min-height: 44px;
  line-height: 44px;
  padding: 0 20px;
  border-radius: 999px;
  background: var(--c-season-soft);
  border: 1px solid var(--c-season);
  color: var(--c-season);
  font-size: 14px;
}

.body { padding-top: 20px; }
.state { text-align: center; color: var(--c-text-soft); }

.big-nums { display: grid; grid-template-columns: 1fr; gap: 12px; }
.bn { text-align: center; padding: 18px 12px; }
.bn-num { font-size: 34px; font-weight: 800; color: var(--c-red); line-height: 1.2; }
.bn-label { font-size: 13px; color: var(--c-text-soft); }

.season-bar {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
  margin-top: 16px;
  padding: 16px;
}
.season {
  border: 1px dashed var(--c-line);
  border-radius: var(--radius);
  padding: 10px 12px;
  color: var(--c-text-soft);
}
.season.on {
  border: 1px solid var(--c-season);
  background: var(--c-season-soft);
  color: var(--c-text);
}
.s-name { font-weight: 700; color: var(--c-green); }
.season.on .s-name { color: var(--c-season); }
.s-months { font-size: 12px; }
.s-desc { font-size: 12px; opacity: 0.8; }

.panel { margin-top: 16px; }
.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}
.panel-title { font-size: 17px; margin: 0; }
/* 地图页定位入口：与「当前实践季」同色，属于数据页的功能色而非品牌主色 */
.map-locate {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid var(--c-season);
  border-radius: 999px;
  background: var(--c-season-soft);
  color: var(--c-season);
  font-size: 12.5px;
  cursor: pointer;
  transition: background var(--dur-2) var(--ease-standard), opacity var(--dur-2);
}
.map-locate:hover:not(:disabled) { background: var(--c-season-soft); filter: brightness(0.98); }
.map-locate:disabled { opacity: 0.55; cursor: progress; }
.map-actions { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.map-pick {
  min-height: 32px;
  padding: 0 8px;
  border: 1px solid var(--c-line);
  border-radius: 8px;
  background: var(--c-card);
  color: var(--c-text);
  font-size: 12.5px;
  cursor: pointer;
}
.map-pick:focus-visible { outline: 2px solid var(--c-season); outline-offset: 1px; }
.map-geo-note {
  margin: -4px 0 12px;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--c-text-soft);
}
.map-note { font-size: 12px; color: var(--c-text-soft); margin: 10px 0 0; }
.disclaimer { font-size: 12px; color: var(--c-text-soft); margin-top: 14px; }
.panel-sub {
  font-size: 13.5px; line-height: 1.75; color: var(--c-text-soft);
  margin: -6px 0 14px; padding: 10px 14px;
  background: var(--c-fill); border-radius: var(--r-sm);
}
.panel-sub a { color: var(--c-red); font-weight: 500; }

@media (min-width: 640px) {
  .big-nums { grid-template-columns: repeat(3, 1fr); }
  .season-bar { grid-template-columns: repeat(4, 1fr); }
}
</style>
