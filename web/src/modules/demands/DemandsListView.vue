<script setup>
/**
 * 需求广场：实践地发需求，队伍认领。
 *
 * 设计取舍（三选一里选了第三个）：
 *  ① 表格 —— 信息密度高，但学生不会为了一份"需求 Excel"来这个站；
 *  ② 纯卡片流 —— 好看但难比较，十个村的招募期和条件没法横向看；
 *  ③ 卡片 + 匹配度 + 显性筛选 —— 学生先看"跟我有没有关系"，再看细节。
 *  所以卡片上必须出现：匹配分、时间窗、名额、给什么支持。这四项缺一个，
 *  学生就要点进去才知道能不能去，等于白逛。
 */
import { ref, computed, onMounted, watch } from 'vue'
import { todayISO } from '../../utils/date.js'
import { useReloadCurrent } from '../../utils/useReloadCurrent.js'
import { useRoute, useRouter } from 'vue-router'
import { MapPin, Search, CalendarDays, Users, Sparkles, SlidersHorizontal, ChevronRight, AlertTriangle, X, Plus, BadgeCheck } from 'lucide-vue-next'
import EmptyArt from '../../components/ui/EmptyArt.vue'
import api from '../../services/api.js'
import bus from '../../utils/bus.js'
import {
  DEMAND_TYPES, typeMeta, orgLabel, statusMeta, fmtRange, matchScore, matchTone, daysUntil
} from './meta.js'
import DomainIcon from '../../components/icons/DomainIcon.vue'

const route = useRoute()
const router = useRouter()

const all = ref([])
const loading = ref(true)
const type = ref('')
const province = ref('')
const keyword = ref('')
const urgentOnly = ref(false)
const sortBy = ref('default') // default | match | date
const prefs = ref(null)
const prefsOpen = ref(false)
const provinces = ref([])
// 「自上次来访新增」：需求是错过就没有的资源，回访得有个具体理由，
// 但只做被动计数，不弹通知（公益场景不做打扰式推送）。
const newSince = ref('')
const onlyNew = ref(false)
// 我发布过几条：有才显示入口，没有就不占位置
const myCount = ref(0)

// 偏好编辑态（打开面板时从 prefs 拷贝，取消不污染）
const draft = ref({ skillsText: '', province: '', types: [] })

useReloadCurrent(load)
/** 拉需求列表（首进与「有新内容」气泡刷新共用） */
async function load() {
  const [list, provs] = await Promise.all([api.getDemands({}), api.getDemandProvinces()])
  all.value = list
  provinces.value = provs
  loading.value = false
}

onMounted(async () => {
  // 支持从首页/组队页带 ?type=支教助学 直达
  if (route.query.type) type.value = String(route.query.type)
  prefs.value = await api.getPrefs()
  const seenAt = await api.getSeenAt()
  await load()
  if (seenAt) {
    newSince.value = todayISO(new Date(seenAt))
  }
  // 记「看过」要等页面真的展示出来：否则用户一进页面新标就消失，
  // 反而看不到这次更新了什么。
  api.markSeenAt()
  myCount.value = (await api.getMyDemands().catch(() => [])).length
})

// 外部（首页快捷入口）在同一路由上改变 query 时也要响应
watch(
  () => route.query.type,
  (v) => { if (v !== undefined) type.value = String(v || '') }
)

const stats = computed(() => ({
  total: all.value.length,
  open: all.value.filter((d) => d.status === 'open').length,
  slots: all.value.filter((d) => d.status === 'open').reduce((s, d) => s + (Number(d.slots) || 0), 0)
}))

/** 自上次来访上新了几条（用于"新增"筛选与计数） */
const freshCount = computed(() =>
  newSince.value
    ? all.value.filter((d) => d.status === 'open' && String(d.publishedAt || '') > newSince.value).length
    : 0
)

/** 装饰过的一行：原始需求 + 匹配结果 */
const rows = computed(() => {
  let list = all.value.slice()
  if (type.value) list = list.filter((d) => (d.types || []).includes(type.value))
  if (province.value) list = list.filter((d) => d.province === province.value)
  if (urgentOnly.value) list = list.filter((d) => d.urgent && d.status === 'open')
  if (onlyNew.value && newSince.value) {
    list = list.filter((d) => String(d.publishedAt || '') > newSince.value)
  }
  const kw = keyword.value.trim().toLowerCase()
  if (kw) {
    list = list.filter((d) =>
      [d.title, d.org, d.county, d.town, d.brief, ...(d.types || []), ...(d.matchTags || [])]
        .join(' ').toLowerCase().includes(kw)
    )
  }

  const decorated = list.map((d) => {
    const m = matchScore(d, prefs.value)
    return { ...d, match: m?.score ?? null, reasons: m?.reasons || [], left: daysUntil(d.startDate) }
  })

  if (sortBy.value === 'match') {
    // 没有匹配分的排最后，不要让"未设置偏好"的人看到乱序
    decorated.sort((a, b) => (b.match ?? -1) - (a.match ?? -1) || (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0))
  } else if (sortBy.value === 'date') {
    decorated.sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)))
  } else {
    decorated.sort((a, b) =>
      (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) ||
      String(b.publishedAt).localeCompare(String(a.publishedAt)))
  }
  return decorated
})

const matchedCount = computed(() => rows.value.filter((r) => r.match !== null).length)
const activeFilterCount = computed(
  () => [type.value, province.value, urgentOnly.value, onlyNew.value, keyword.value.trim()].filter(Boolean).length
)

function resetAll() {
  type.value = ''
  province.value = ''
  keyword.value = ''
  urgentOnly.value = false
  onlyNew.value = false
}

function openPrefs() {
  draft.value = {
    skillsText: (prefs.value?.skills || []).join('、'),
    province: prefs.value?.province || '',
    types: [...(prefs.value?.types || [])]
  }
  prefsOpen.value = true
}

function toggleDraftType(t) {
  const i = draft.value.types.indexOf(t)
  if (i >= 0) draft.value.types.splice(i, 1)
  else if (draft.value.types.length < 5) draft.value.types.push(t)
}

function savePrefs() {
  const skills = draft.value.skillsText
    .split(/[、,，\s/]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6)
  prefs.value = api.savePrefs({ skills, province: draft.value.province, types: draft.value.types })
  prefsOpen.value = false
  if (sortBy.value === 'default') sortBy.value = 'match'
  bus.emit('notify', prefs.value.skills.length || prefs.value.types.length
    ? '已按你的方向计算匹配度'
    : '偏好已保存，可随时修改')
}

function clearPrefs() {
  api.clearPrefs()
  prefs.value = null
  prefsOpen.value = false
  if (sortBy.value === 'match') sortBy.value = 'default'
  bus.emit('notify', '已清除匹配偏好')
}

const toneClass = (s) => `mt-${matchTone(s)}`
</script>

<template>
  <div class="container page">
    <div class="page-head">
      <div>
        <h1 class="page-title">乡约</h1>
        <p class="page-sub">
          村里发榜，队伍揭榜——要办什么事、缺什么人、吃住怎么安排，写清楚，看清楚，再接。
        </p>
      </div>
      <div class="head-side">
        <!-- 冷启动阶段「0 条在对接」是致命的：它把"还没人用"直接写在了首屏。
             有数据才展示这排统计，没数据时把空间还给需求列表。 -->
        <div v-if="stats.open > 0" class="head-stats">
          <div class="hs">
            <b>{{ stats.open }}</b>
            <span>条在对接</span>
          </div>
          <div class="hs">
            <b>{{ stats.slots }}</b>
            <span>个名额</span>
          </div>
          <div class="hs">
            <b>{{ provinces.length }}</b>
            <span>个省份</span>
          </div>
        </div>
        <div class="head-actions">
          <router-link v-if="myCount" to="/demands/mine" class="my-link">我发布的 {{ myCount }}</router-link>
          <router-link to="/demands/new" class="btn btn-sm publish-btn" data-test="demand-publish-entry">
            <Plus :size="15" />我要发需求
          </router-link>
        </div>
      </div>
    </div>

    <!-- 自上次来访新增：给回访一个具体理由，但不做通知打扰 -->
    <button
      v-if="freshCount"
      class="fresh-bar"
      :class="{ on: onlyNew }"
      @click="onlyNew = !onlyNew"
    >
      <BadgeCheck :size="15" />
      <span>自上次来访新增 <b>{{ freshCount }}</b> 条需求</span>
      <span class="fb-act">{{ onlyNew ? '显示全部' : '只看新增' }}</span>
    </button>

    <!-- 匹配偏好：未设置时是一句引导，设置后变成可编辑的「我的条件」条。
         这一条必须压成一行——首屏高度要留给需求本身，不能让一段解释占掉 180px。 -->
    <div v-if="!prefs" class="match-hint">
      <Sparkles :size="16" :stroke-width="1.6" />
      <p>说说你的专业，我们帮你挑对得上的</p>
      <button class="mh-btn" @click="openPrefs">设置 →</button>
    </div>
    <div v-else class="match-bar">
      <Sparkles :size="16" :stroke-width="1.6" />
      <span class="mb-text">
        按「{{ [...(prefs.skills || []), ...(prefs.types || [])].join(' · ') || '全省份' }}」为你匹配到
        <b>{{ matchedCount }}</b> 条
      </span>
      <button class="link-btn" @click="openPrefs">修改</button>
      <button class="link-btn quiet" @click="clearPrefs">清除</button>
    </div>

    <!-- 筛选 -->
    <div class="card filters">
      <div class="search-row">
        <Search :size="16" class="sr-icon" />
        <input
          v-model="keyword"
          class="search-input"
          type="search"
          placeholder="搜需求、县名或发布方，如「礼县」"
          aria-label="搜索需求"
        />
        <button v-if="keyword" class="sr-clear" aria-label="清空搜索" @click="keyword = ''">
          <X :size="15" />
        </button>
      </div>

      <div class="type-chips" role="tablist" aria-label="需求类型">
        <button class="chip" :class="{ on: type === '' }" @click="type = ''">全部</button>
        <button
          v-for="t in DEMAND_TYPES"
          :key="t.value"
          class="chip chip-typed"
          :class="{ on: type === t.value }"
          :style="{ '--tone': t.tone }"
          @click="type = type === t.value ? '' : t.value"
        >
          <DomainIcon :name="t.icon" :size="15" />{{ t.value }}
        </button>
      </div>

      <div class="filter-row">
        <label class="mini-field">
          <MapPin :size="14" />
          <select v-model="province" class="mini-select" aria-label="按省份筛选">
            <option value="">全部省份</option>
            <option v-for="p in provinces" :key="p" :value="p">{{ p }}</option>
          </select>
        </label>
        <button class="toggle" :class="{ on: urgentOnly }" @click="urgentOnly = !urgentOnly">
          <AlertTriangle :size="14" /> 只看急缺
        </button>
        <div class="spacer" />
        <label v-if="prefs" class="mini-field sort">
          <SlidersHorizontal :size="14" />
          <select v-model="sortBy" class="mini-select" aria-label="排序方式">
            <option value="default">最新发布</option>
            <option value="match">匹配度</option>
            <option value="date">出发最早</option>
          </select>
        </label>
        <button v-if="activeFilterCount" class="link-btn" @click="resetAll">清空筛选（{{ activeFilterCount }}）</button>
      </div>
    </div>

    <!-- 骨架 -->
    <div v-if="loading" class="cards">
      <div v-for="i in 3" :key="i" class="card skeleton">
        <div class="sk-line w60" />
        <div class="sk-line w90" />
        <div class="sk-line w40" />
      </div>
    </div>

    <!-- 列表 -->
    <div v-else-if="rows.length" class="cards">
      <router-link
        v-for="d in rows"
        :key="d.id"
        :to="`/demands/${d.id}`"
        class="card demand-card"
        :class="{ closed: d.status !== 'open' }"
      >
        <div class="dc-top">
          <div class="dc-types">
            <span
              v-for="t in d.types"
              :key="t"
              class="dc-type"
              :style="{ '--tone': typeMeta(t).tone }"
            >
              <DomainIcon :name="typeMeta(t).icon" :size="13" />{{ t }}
            </span>
            <span v-if="d.urgent && d.status === 'open'" class="dc-urgent">急缺</span>
          </div>
          <span v-if="d.match !== null" class="dc-match" :class="toneClass(d.match)">
            {{ d.match }}<i>%</i>
          </span>
        </div>

        <h2 class="dc-title">{{ d.title }}</h2>
        <p class="dc-brief">{{ d.brief }}</p>

        <div class="dc-meta">
          <span class="m"><MapPin :size="13" />{{ d.province }} · {{ d.city }} · {{ d.county }}{{ d.town ? ' ' + d.town : '' }}</span>
          <span class="m"><CalendarDays :size="13" />{{ fmtRange(d.startDate, d.endDate) }}</span>
          <span class="m"><Users :size="13" />{{ d.slots }} 人</span>
        </div>

        <div class="dc-foot">
          <span class="dc-org">{{ d.org }}<i>·</i>{{ orgLabel(d.orgType) }}</span>
          <!-- 核实状态：发布方是谁，是队伍买票前唯一能核的东西，必须露在卡片上 -->
          <span v-if="d.verifyStatus === 'verified'" class="dc-vf ok">
            <BadgeCheck :size="12" />已核实
          </span>
          <span v-else-if="d.verifyStatus === 'pending'" class="dc-vf wait">待核实</span>
          <span v-if="d.mine" class="dc-mine">我发布的</span>
          <span class="dc-tags">
            <span v-for="p in (d.provisions || []).slice(0, 2)" :key="p" class="dc-prov">{{ p }}</span>
            <span v-if="(d.provisions || []).length > 2" class="dc-prov more">+{{ d.provisions.length - 2 }}</span>
          </span>
          <span class="dc-go">
            <template v-if="d.status === 'open'">
              <template v-if="d.left !== null && d.left >= 0 && d.left <= 21">还剩 {{ d.left }} 天出发</template>
              <template v-else>查看详情</template>
            </template>
            <template v-else>{{ statusMeta(d.status).label }}</template>
            <ChevronRight :size="14" />
          </span>
        </div>
      </router-link>
    </div>

    <!-- 空状态：区分「真的还没有需求」与「筛选没筛到」，给出不同下一步 -->
    <div v-else class="card empty-state">
      <EmptyArt name="search" :size="104" />
      <template v-if="all.length === 0">
        <h2>还没有人发需求</h2>
        <p>如果你是村委、乡政府或实践地负责人，可以发出第一条；学生队伍也可以把这里转给对接人。</p>
        <router-link to="/demands/new" class="btn btn-sm">我要发需求</router-link>
      </template>
      <template v-else>
        <h2>没有对得上条件的需求</h2>
        <p>换个类型或省份试试。也可以先把条件放宽，看看各地眼下都在要什么人。</p>
        <button class="btn btn-quiet btn-sm" @click="resetAll">清空筛选</button>
      </template>
    </div>

    <!-- 偏好设置面板 -->
    <div v-if="prefsOpen" class="mask" @click.self="prefsOpen = false">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="设置匹配条件">
        <div class="sheet-head">
          <h3>我的条件</h3>
          <button class="icon-btn" aria-label="关闭" @click="prefsOpen = false"><X :size="18" /></button>
        </div>
        <p class="sheet-sub">只用来算匹配度，存在本地浏览器，不上传、不展示给发布方。</p>

        <label class="f-label">你的专业 / 技能</label>
        <input
          v-model="draft.skillsText"
          class="f-input"
          placeholder="如：园艺、摄影、小学教育（用顿号或逗号分开）"
        />

        <label class="f-label">常驻或学校所在省份</label>
        <select v-model="draft.province" class="f-select">
          <option value="">不限</option>
          <option v-for="p in provinces" :key="p" :value="p">{{ p }}</option>
        </select>

        <label class="f-label">想做的类型（最多 5 个）</label>
        <div class="f-chips">
          <button
            v-for="t in DEMAND_TYPES"
            :key="t.value"
            class="chip chip-typed"
            :class="{ on: draft.types.includes(t.value) }"
            :style="{ '--tone': t.tone }"
            @click="toggleDraftType(t.value)"
          ><DomainIcon :name="t.icon" :size="14" />{{ t.value }}</button>
        </div>

        <div class="sheet-actions">
          <button class="btn btn-quiet" @click="prefsOpen = false">取消</button>
          <button class="btn" @click="savePrefs">保存并计算匹配</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.page { padding-top: 24px; padding-bottom: 48px; }

.page-head {
  display: flex; align-items: flex-end; justify-content: space-between;
  gap: var(--sp-4); flex-wrap: wrap; margin-bottom: var(--sp-3);
}
.page-title { font-size: 26px; margin: 0; letter-spacing: -0.01em; }
.page-sub { font-size: 13.5px; color: var(--c-text-soft); margin: 8px 0 0; max-width: 46em; line-height: 1.65; }

.head-stats { display: flex; gap: var(--sp-4); }
.hs { display: flex; flex-direction: column; align-items: flex-end; }
.hs b { font-size: 22px; color: var(--c-green); font-variant-numeric: tabular-nums; line-height: 1.1; }
.hs span { font-size: 11.5px; color: var(--c-text-mute); margin-top: 2px; }
.head-side { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.head-actions { display: flex; align-items: center; gap: 10px; }
.my-link {
  font-size: 12.5px; color: var(--c-text-soft); white-space: nowrap;
  text-decoration: underline; text-underline-offset: 3px;
}
.my-link:hover { color: var(--c-green); }
.publish-btn {
  display: inline-flex; align-items: center; gap: 5px;
  height: 36px; min-height: 36px; padding: 0 15px; font-size: 13px;
  border-radius: 999px; white-space: nowrap;
}

/* 新增提示条：整条可点，不额外占一个筛选器位置 */
.fresh-bar {
  width: 100%; display: flex; align-items: center; gap: 7px;
  padding: 10px 13px; margin-bottom: 12px;
  border: 1px solid rgba(46, 90, 67, 0.18); border-radius: var(--r-sm);
  background: rgba(46, 90, 67, 0.05); color: var(--c-green);
  font-size: 13px; cursor: pointer; text-align: left;
  transition: background 0.15s, border-color 0.15s;
}
.fresh-bar:hover { background: rgba(46, 90, 67, 0.08); }
.fresh-bar b { font-variant-numeric: tabular-nums; }
.fresh-bar .fb-act {
  margin-left: auto; font-size: 12px; color: var(--ink-3);
  text-decoration: underline; text-underline-offset: 3px;
}
.fresh-bar.on { border-color: rgba(46, 90, 67, 0.45); background: rgba(46, 90, 67, 0.09); }

/* ---- 匹配条 ---- */
.match-hint, .match-bar {
  display: flex; align-items: center; gap: 10px;
  padding: 10px 12px; border-radius: var(--r-sm);
  background: linear-gradient(96deg, rgba(46, 90, 67, 0.06), rgba(200, 135, 58, 0.05));
  border: 1px solid rgba(46, 90, 67, 0.12);
  color: var(--c-green);
  margin-bottom: var(--sp-3);
}
.match-hint p {
  margin: 0; flex: 1; min-width: 0;
  font-size: 13px; color: var(--ink-2); line-height: 1.5;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
/* 入口做成"文字 + 箭头"：这里不需要一个描边按钮来抢注意力，
   用户要么会点，要么不会，给它按钮只会显得平台在推销自己的功能。 */
.mh-btn {
  flex: none; background: none; border: none; cursor: pointer;
  font-size: 12.5px; font-weight: 500; color: var(--c-green);
  padding: 6px 2px;
}
.match-bar .mb-text { font-size: 13px; color: var(--ink-2); flex: 1; }
.match-bar b { color: var(--c-green); font-size: 15px; }
.link-btn {
  background: none; border: none; cursor: pointer; font-size: 12.5px;
  color: var(--c-green); text-decoration: underline; text-underline-offset: 3px;
  min-height: 32px; padding: 0 4px;
}
.link-btn.quiet { color: var(--c-text-mute); text-decoration: none; }

/* ---- 筛选 ---- */
.filters { padding: 12px 14px 8px; margin-bottom: var(--sp-3); }
.filter-row { padding-top: 10px; border-top: 1px solid var(--c-line-soft); }
.search-row { position: relative; display: flex; align-items: center; margin-bottom: 12px; }
.sr-icon { position: absolute; left: 12px; color: var(--c-text-mute); pointer-events: none; }
.search-input {
  width: 100%; height: 42px; padding: 0 38px; border-radius: var(--r-sm);
  border: 1px solid var(--c-line); background: var(--c-fill); font-size: 14px;
}
.sr-clear {
  position: absolute; right: 8px; width: 28px; height: 28px; border-radius: 50%;
  border: none; background: var(--c-line); color: var(--ink-2); cursor: pointer;
  display: grid; place-items: center;
}
/* 七个类型在桌面宽度下本来就放得下，横滚只会让最后两个藏起来——
   桌面没有触摸手势，用户根本不会想到可以横拉。改成换行，全部可见。 */
.type-chips { display: flex; flex-wrap: wrap; gap: 6px; }

/* 移动端：七个类型横滚一行，换行会吃掉 74px 的首屏高度，
   而这 74px 正好是一张需求卡能不能被看见的分界线。 */
@media (max-width: 640px) {
  .type-chips {
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
    margin-right: -14px;
    padding-right: 14px;
    -webkit-overflow-scrolling: touch;
  }
  .type-chips::-webkit-scrollbar { display: none; }
}
.chip {
  flex-shrink: 0; height: 34px; padding: 0 13px; border-radius: 999px;
  border: 1px solid var(--c-line); background: #fff; color: var(--ink-2);
  font-size: 12.5px; cursor: pointer; white-space: nowrap;
  display: inline-flex; align-items: center; gap: 5px;
  transition: background 0.15s, border-color 0.15s, color 0.15s, box-shadow 0.15s;
}
.chip svg { flex: none; color: var(--ink-4); transition: color 0.15s; }
.chip:hover { border-color: var(--ink-5); }
.chip:hover svg { color: var(--ink-3); }
/* 选中态用类型自己的颜色，而不是全站同一个绿：
   七个类型七个色相，扫一眼就能定位"我要找的是哪一类"。
   底色只取 10% 的淡染，避免七个彩色胶囊一起出现变成儿童玩具。 */
.chip.on {
  background: color-mix(in srgb, var(--tone, var(--c-green)) 10%, #fff);
  border-color: color-mix(in srgb, var(--tone, var(--c-green)) 40%, #fff);
  color: color-mix(in srgb, var(--tone, var(--c-green)) 86%, #000);
  font-weight: 500;
  box-shadow: 0 1px 2px color-mix(in srgb, var(--tone, var(--c-green)) 16%, transparent);
}
.chip.on svg { color: var(--tone, var(--c-green)); }

/* 内容类型统一成下划线 Tab：七种类型色只留在卡片标签上，
   筛选层再摆七个彩色胶囊，会和“标签状态”抢同一层视觉。 */
.type-chips {
  gap: 20px;
  border-bottom: 1px solid var(--c-line);
  padding-bottom: 0;
  overflow-x: auto;
  scrollbar-width: none;
}
.type-chips::-webkit-scrollbar { display: none; }
.type-chips .chip {
  position: relative;
  height: 40px;
  padding: 0 1px;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--ink-3);
  font-size: 13px;
}
.type-chips .chip:hover { border: 0; color: var(--ink-1); }
.type-chips .chip:hover svg { color: currentColor; }
.type-chips .chip.on {
  background: transparent;
  border: 0;
  box-shadow: none;
  color: var(--c-red);
  font-weight: 600;
}
.type-chips .chip.on::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2px;
  background: var(--c-red);
}
.type-chips .chip.on svg { color: var(--c-red); }

.filter-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.spacer { flex: 1; }
.mini-field {
  display: inline-flex; align-items: center; gap: 4px; height: 34px; padding: 0 8px;
  border: 1px solid var(--c-line); border-radius: var(--r-sm); background: #fff;
  color: var(--ink-3);
}
.mini-select { border: none; background: none; font-size: 12.5px; color: var(--ink-2); outline: none; cursor: pointer; }
.mini-field.sort { padding-left: 6px; }
.toggle {
  display: inline-flex; align-items: center; gap: 4px; height: 34px; padding: 0 12px;
  border: 1px solid var(--c-line); border-radius: var(--r-sm); background: #fff;
  font-size: 12.5px; color: var(--ink-2); cursor: pointer;
}
.toggle.on { background: rgba(200, 16, 46, 0.07); border-color: rgba(200, 16, 46, 0.3); color: var(--c-red); }

/* ---- 卡片 ---- */
.cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.demand-card {
  display: block; padding: 16px 18px; position: relative; overflow: hidden;
  transition: box-shadow 0.18s ease, transform 0.18s ease, border-color 0.18s ease;
  color: inherit;
}
.demand-card::before {
  content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px;
  background: var(--c-green); opacity: 0.55;
}
.demand-card:hover {
  text-decoration: none; box-shadow: var(--shadow-sm);
  border-color: rgba(46, 90, 67, 0.22); transform: translateY(-1px);
}
.demand-card.closed::before { background: var(--ink-5); opacity: 0.5; }
.demand-card.closed { opacity: 0.72; }

.dc-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.dc-types { display: flex; gap: 6px; flex-wrap: wrap; min-width: 0; }
.dc-type {
  display: inline-flex; align-items: center; gap: 4px; line-height: 1.75;
  font-size: 11.5px; font-weight: 500;
  color: color-mix(in srgb, var(--tone, var(--c-green)) 80%, #000);
  background: color-mix(in srgb, var(--tone, var(--c-green)) 8%, #fff);
  padding: 1px 7px 1px 6px; border-radius: var(--r-xs);
}
.dc-type svg { flex: none; color: var(--tone, var(--c-green)); }
.dc-urgent {
  font-size: 11.5px; color: #fff; background: var(--c-red);
  padding: 2px 7px; border-radius: var(--r-xs); font-weight: 500;
}
.dc-match {
  flex-shrink: 0; font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums;
  display: inline-flex; align-items: baseline; line-height: 1;
}
.dc-match i { font-style: normal; font-size: 11.5px; margin-left: 1px; opacity: 0.7; }
.mt-high { color: var(--c-red); }
.mt-mid { color: var(--c-gold); }
.mt-low { color: var(--ink-4); }

.dc-title {
  font-size: 16px; margin: 8px 0 6px; line-height: 1.42; letter-spacing: -0.005em;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.dc-brief {
  font-size: 12.8px; color: var(--c-text-soft); margin: 0 0 10px; line-height: 1.6;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.dc-meta { display: flex; flex-wrap: wrap; gap: 4px 12px; margin-bottom: 10px; }
.dc-meta .m {
  display: inline-flex; align-items: center; gap: 4px;
  font-size: 11.8px; color: var(--ink-3); font-variant-numeric: tabular-nums;
}
.dc-foot {
  display: flex; align-items: center; gap: 8px; padding-top: 10px;
  border-top: 1px dashed var(--c-line-soft); flex-wrap: nowrap;
}
/* 发布方名字必须让位：「查看详情」被挤到下一行比机构名被截断难看得多 */
.dc-org {
  font-size: 11.8px; color: var(--ink-3); flex: 1 1 auto; min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.dc-org i { font-style: normal; margin: 0 4px; color: var(--ink-5); }
.dc-vf {
  display: inline-flex; align-items: center; gap: 2px; flex: none;
  font-size: 11.5px; line-height: 1.7; padding: 1px 6px; border-radius: var(--r-xs);
}
.dc-vf.ok { color: var(--c-green); background: rgba(46, 90, 67, 0.08); }
.dc-vf.wait { color: #946B23; background: rgba(200, 135, 58, 0.11); }
.dc-mine {
  flex: none; font-size: 11.5px; line-height: 1.7; padding: 1px 6px;
  border-radius: var(--r-xs); color: var(--ink-2); background: var(--c-fill);
  border: 1px solid var(--c-line-soft);
}
.dc-tags { display: inline-flex; gap: 4px; flex-shrink: 0; }
.dc-prov { font-size: 11.5px; color: var(--c-gold); background: rgba(200, 135, 58, 0.09); padding: 1px 6px; border-radius: var(--r-xs); }
.dc-prov.more { color: var(--ink-4); background: var(--c-fill); }
.dc-go {
  margin-left: auto; display: inline-flex; align-items: center; gap: 2px;
  font-size: 12px; color: var(--c-green); white-space: nowrap; flex-shrink: 0;
}

/* ---- 骨架 ---- */
.skeleton { padding: 18px; }
.sk-line { height: 12px; border-radius: 4px; background: linear-gradient(90deg, var(--c-fill), #fff, var(--c-fill)); background-size: 200% 100%; animation: sk 1.2s infinite; margin-bottom: 10px; }
.sk-line.w60 { width: 60%; } .sk-line.w90 { width: 90%; } .sk-line.w40 { width: 40%; margin-bottom: 0; }
@keyframes sk { 0% { background-position: 100% 0; } 100% { background-position: -100% 0; } }

/* ---- 偏好面板 ---- */
.mask {
  position: fixed; inset: 0; background: rgba(31, 29, 26, 0.42);
  display: flex; align-items: flex-end; justify-content: center; z-index: 120;
  padding: 0;
}
.sheet {
  background: #fff; width: 100%; max-width: 520px; border-radius: var(--r-lg) var(--r-lg) 0 0;
  padding: 20px; max-height: 88vh; overflow-y: auto;
  box-shadow: 0 -8px 40px rgba(31, 29, 26, 0.2);
}
.sheet-head { display: flex; align-items: center; justify-content: space-between; }
.sheet-head h3 { margin: 0; font-size: 17px; }
.icon-btn { border: none; background: var(--c-fill); width: 32px; height: 32px; border-radius: 50%; cursor: pointer; display: grid; place-items: center; color: var(--ink-2); }
.sheet-sub { font-size: 12px; color: var(--c-text-mute); margin: 6px 0 16px; line-height: 1.6; }

.f-label { display: block; font-size: 12.5px; color: var(--ink-2); margin: 14px 0 6px; font-weight: 500; }
.f-input, .f-select {
  width: 100%; height: 44px; padding: 0 12px; border-radius: var(--r-sm);
  border: 1px solid var(--c-line); background: #fff; font-size: 14px;
}
.f-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.sheet-actions { display: flex; gap: 10px; margin-top: 22px; }
.sheet-actions .btn { flex: 1; }

.btn-sm { height: 34px; min-height: 34px; padding: 0 14px; font-size: 13px; }

@media (max-width: 720px) {
  .cards { grid-template-columns: 1fr; }
  .page-title { font-size: 22px; }
  .head-stats { gap: var(--sp-3); }
  .hs b { font-size: 19px; }
  /* 窄屏：三个数字 + 我发布的 + 发需求按钮挤在一行时，
     "条在对接"这类标签会被压成两行、数字串在一起。改成两段：
     上排统计铺满，下排左「我发布的」右「我要发需求」。 */
  .head-side { width: 100%; flex-direction: column; align-items: stretch; gap: 10px; }
  .head-side .head-stats { justify-content: space-between; }
  .head-side .hs { align-items: flex-start; }
  .head-actions { justify-content: space-between; }
  .publish-btn { flex: none; }
  .dc-org { max-width: none; }
  .dc-go { margin-left: 0; }
  .sheet { border-radius: var(--r-lg) var(--r-lg) 0 0; }

  /* 引导条：文案已经压到一行，窄屏也必须保持一行——
     换成两行（图标隐藏、按钮铺满）就白省了那 60px 首屏高度 */
  .match-hint { flex-wrap: nowrap; }
  .match-hint > svg { display: block; }
  .match-hint p { flex: 1 1 auto; min-width: 0; }
  .match-bar { flex-wrap: wrap; }
  .match-bar .mb-text { flex: 1 1 100%; }

  /* 底部凸起发布钮会压住最后一张卡片，留出它的高度 */
  .page { padding-bottom: 112px; }
  /* 类型 chips 横向滚动时右侧渐隐，暗示"还能往右划" */
  .type-chips {
    -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 26px), transparent);
    mask-image: linear-gradient(90deg, #000 calc(100% - 26px), transparent);
  }
  .dc-foot { flex-wrap: wrap; }
  .dc-go { margin-left: auto; }
}
</style>
