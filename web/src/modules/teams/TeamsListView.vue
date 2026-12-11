<script setup>
import { ref, computed, onMounted } from 'vue'
import { CalendarDays, Pin, Check, Plus, FolderOpen, Hourglass, SlidersHorizontal, X, MapPin } from 'lucide-vue-next'
import api from '../../services/api.js'
import * as rec from '../../services/domains/recommend.js'
import { PROVINCES, citiesOfProvince } from '../../data/cities.js'

const all = ref([])
const loading = ref(true)
const theme = ref('')
const province = ref('')
const season = ref('')
const skill = ref('')
const onlyOpen = ref(false)
const joinedIds = ref([])
const pendingIds = ref([])
const joiningId = ref(null)
const toastMsg = ref('')

/* 组队阶段的「就近」= 我手动选的城市，不采集经纬度。 */
const myCity = ref(rec.getHomeCity())
const cityGroups = PROVINCES
  .map(([code, name]) => ({ code, name, cities: citiesOfProvince(code) }))
  .filter((g) => g.cities.length)

const themes = computed(() => [...new Set(all.value.flatMap((t) => t.themes || []))])
const provinces = computed(() =>
  [...new Set(all.value.map((t) => t.provinceName || t.province).filter(Boolean))]
)
const seasons = computed(() => [...new Set(all.value.map((t) => t.season).filter(Boolean))])
const skills = computed(() => [...new Set(all.value.flatMap((t) => t.skillNeeds || []))])

// 状态归一化：真实数据 status='active' 视同招募中；契约种子的四种状态原样展示
const statusLabel = (t) => (t.status === 'active' ? '招募中' : t.status)
const displayRegion = (t) =>
  `${t.provinceName || t.province || ''} ${t.cityName || t.practiceCityName || t.city || ''}`.trim()

const isSameCity = (t) =>
  Boolean(myCity.value) &&
  (t.practiceCityCode === myCity.value.code || t.homeCityCode === myCity.value.code)
/* 学校与地区都可能为空，直接拼 ' · ' 会留下一个孤零零的分隔符 */
const schoolLine = (t) => [t.school, displayRegion(t)].filter(Boolean).join(' · ')

const list = computed(() => {
  let rows = all.value.slice()
  if (theme.value) rows = rows.filter((t) => (t.themes || []).includes(theme.value))
  if (province.value) rows = rows.filter((t) => (t.provinceName || t.province) === province.value)
  if (season.value) rows = rows.filter((t) => t.season === season.value)
  if (skill.value) rows = rows.filter((t) => (t.skillNeeds || []).includes(skill.value))
  if (onlyOpen.value) rows = rows.filter((t) => t.status === '招募中' || t.status === 'active')

  // 选了我所在的城市：同城 > 同省 > 邻省；未选时退回置顶优先
  if (myCity.value) {
    return rec.nearbyTeams(rows, { cityCode: myCity.value.code }).items
  }
  rows.sort(
    (a, b) =>
      (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) ||
      (a.status === '求助中' ? -1 : 0) - (b.status === '求助中' ? -1 : 0)
  )
  return rows
})

function pickCity(code) {
  if (!code) {
    rec.clearHomeCity()
    myCity.value = null
    return
  }
  myCity.value = rec.setHomeCity(code)
}

onMounted(async () => {
  all.value = await api.getTeams()
  joinedIds.value = await api.getMyTeamIds()
  loading.value = false
})

function resetFilters() {
  theme.value = ''
  province.value = ''
  season.value = ''
  skill.value = ''
  onlyOpen.value = false
}

/* ---------- 筛选抽屉的状态 ---------- */
const filterOpen = ref(false)

/* 计数只算「抽屉里的条件」：主题已经在外面用 chip 表达，再算进去会重复 */
const activeCount = computed(
  () => [province.value, season.value, skill.value].filter(Boolean).length + (onlyOpen.value ? 1 : 0)
)

/* 已生效条件回显：用户关了抽屉后必须还能看见"我筛了什么"，
   否则会出现"怎么只剩两支队伍"的困惑。 */
const activeChips = computed(() => {
  const out = []
  if (province.value) out.push({ key: 'province', label: province.value })
  if (season.value) out.push({ key: 'season', label: season.value })
  if (skill.value) out.push({ key: 'skill', label: `缺 ${skill.value}` })
  if (onlyOpen.value) out.push({ key: 'open', label: '招募中' })
  return out
})

function clearOne(key) {
  if (key === 'province') province.value = ''
  else if (key === 'season') season.value = ''
  else if (key === 'skill') skill.value = ''
  else if (key === 'open') onlyOpen.value = false
}

async function join(team) {
  if (joinedIds.value.includes(String(team.id)) || pendingIds.value.includes(String(team.id)) || joiningId.value) return
  joiningId.value = team.id
  const res = await api.joinTeam(team.id)
  joiningId.value = null
  if (!res?.ok) {
    toastMsg.value = res?.message || '加入失败，请稍后重试'
    setTimeout(() => (toastMsg.value = ''), 3600)
    return
  }
  if (res.status === 'applied') pendingIds.value.push(String(team.id))
  else joinedIds.value.push(String(team.id))
  toastMsg.value = res.message
  setTimeout(() => (toastMsg.value = ''), 2800)
}

function isJoined(team) {
  return joinedIds.value.includes(String(team.id))
}
function isPending(team) {
  return pendingIds.value.includes(String(team.id))
}

const STATUS_STYLE = {
  招募中: 'st-open',
  求助中: 'st-help',
  已满员: 'st-full',
  已结项: 'st-done'
}
</script>

<template>
  <div class="container page">
    <div class="page-head">
      <h1 class="page-title">组队大厅</h1>
      <div class="head-actions">
        <router-link to="/teams/mine" class="mine-link"><FolderOpen :size="14" />我的队伍</router-link>
        <router-link to="/teams/new" class="create-link"><Plus :size="14" />创建队伍</router-link>
        <router-link to="/teams/calendar" class="cal-link"><CalendarDays :size="14" class="inline-ic" />活动日历</router-link>
      </div>
    </div>
    <p class="page-sub">找队友、找队伍、找过来人。建队之后把链接发到班群，同学点开就能加入。</p>

    <!-- 同城优先：只选城市，不采集经纬度。 -->
    <div class="near-row">
      <MapPin :size="15" class="near-ic" />
      <span class="near-label">我在</span>
      <select class="near-select" :value="myCity?.code || ''" aria-label="选择我所在的城市" @change="pickCity($event.target.value)">
        <option value="">选择城市（同城优先）</option>
        <optgroup v-for="p in cityGroups" :key="p.code" :label="p.name">
          <option v-for="c in p.cities" :key="c.code" :value="c.code">{{ c.name }}</option>
        </optgroup>
      </select>
      <span v-if="myCity" class="near-on">{{ myCity.short }} · 同城置顶</span>
      <button v-if="myCity" class="near-clear" @click="pickCity('')"><X :size="12" />清除</button>
    </div>

    <!-- 筛选区：移动端不能把半屏让给筛选。
         结构改成「一行可横滑的主题 chip + 一个筛选入口」，省份/季节/技能
         这些低频条件收进抽屉——首屏要立刻看到队伍，而不是看到控件。 -->
    <div class="filter-bar">
      <div class="chip-rail-wrap">
        <div class="chip-rail">
        <button class="chip" :class="{ on: theme === '' }" @click="theme = ''">全部</button>
        <button
          v-for="t in themes"
          :key="t"
          class="chip"
          :class="{ on: theme === t }"
          @click="theme = theme === t ? '' : t"
        >{{ t }}</button>
        </div>
      </div>
      <button class="filter-btn" :class="{ on: activeCount > 0 }" @click="filterOpen = true">
        <SlidersHorizontal :size="15" />
        <span>筛选</span>
        <i v-if="activeCount" class="fb-count">{{ activeCount }}</i>
      </button>
    </div>

    <!-- 已生效的低频条件：用可点的胶囊回显，点一下即取消 -->
    <div v-if="activeChips.length" class="active-chips">
      <button v-for="c in activeChips" :key="c.key" class="active-chip" @click="clearOne(c.key)">
        {{ c.label }}<X :size="12" />
      </button>
      <button class="active-clear" @click="resetFilters">全部清空</button>
    </div>

    <Teleport to="body">
      <Transition name="sheet">
        <div v-if="filterOpen" class="sheet-mask" @click.self="filterOpen = false">
          <div class="sheet" role="dialog" aria-modal="true" aria-label="筛选队伍">
            <header class="sheet-head">
              <h2>筛选</h2>
              <button class="sheet-x" aria-label="关闭" @click="filterOpen = false"><X :size="18" /></button>
            </header>

            <div class="sheet-body">
              <div v-if="skills.length" class="sheet-group">
                <span class="sheet-label">缺什么人</span>
                <div class="chips">
                  <button class="chip sm" :class="{ on: skill === '' }" @click="skill = ''">不限</button>
                  <button
                    v-for="s in skills"
                    :key="s"
                    class="chip sm"
                    :class="{ on: skill === s }"
                    @click="skill = skill === s ? '' : s"
                  >{{ s }}</button>
                </div>
              </div>

              <div class="sheet-group two">
                <label class="field">
                  <span class="sheet-label">省份</span>
                  <select v-model="province" class="big-select">
                    <option value="">全部省份</option>
                    <option v-for="p in provinces" :key="p" :value="p">{{ p }}</option>
                  </select>
                </label>
                <label class="field">
                  <span class="sheet-label">季节</span>
                  <select v-model="season" class="big-select">
                    <option value="">全部季节</option>
                    <option v-for="s in seasons" :key="s" :value="s">{{ s }}</option>
                  </select>
                </label>
              </div>

              <button class="sheet-toggle" :class="{ on: onlyOpen }" @click="onlyOpen = !onlyOpen">
                <span class="st-box"><Check v-if="onlyOpen" :size="13" :stroke-width="3" /></span>
                只看还在招募的队伍
              </button>
            </div>

            <footer class="sheet-foot">
              <button class="btn btn-quiet sheet-reset" @click="resetFilters">清空</button>
              <button class="btn sheet-ok" @click="filterOpen = false">
                查看 {{ list.length }} 支队伍
              </button>
            </footer>
          </div>
        </div>
      </Transition>
    </Teleport>

    <p v-if="loading" class="card state-line">加载中…</p>
    <p v-else-if="list.length === 0" class="card state-line">
      暂无符合条件的队伍。<router-link to="/teams/new" class="inline-link">自己建一支 →</router-link>
    </p>

    <!-- 队伍卡片列表 -->
    <div v-else class="team-grid">
      <article v-for="t in list" :key="t.id" class="card team-card">
        <div class="card-top">
          <span class="status-tag" :class="STATUS_STYLE[statusLabel(t)] || 'st-open'">{{ statusLabel(t) }}</span>
          <span v-if="isSameCity(t)" class="same-tag">同城</span>
          <span v-if="t.pinned" class="pin-tag"><Pin :size="11" />置顶</span>
          <span v-if="t.isDemo" class="seal demo-flag" title="示例数据，用于展示卡片样式">示例</span>
        </div>
        <h2 class="team-name">
          <router-link :to="`/teams/${t.id}`">{{ t.name }}</router-link>
        </h2>
        <p class="team-school">{{ schoolLine(t) }}</p>
        <div class="themes">
          <template v-for="th in t.themes" :key="th">
            <span v-if="th" class="tag">{{ th }}</span>
          </template>
          <span v-if="t.season" class="tag season-tag">{{ t.season }}</span>
        </div>
        <p class="team-intro">{{ t.intro }}</p>
        <div v-if="t.skillNeeds?.length" class="needs">
          <span class="needs-label">缺</span>
          <span v-for="s in t.skillNeeds" :key="s" class="need-chip">{{ s }}</span>
        </div>
        <div class="card-foot">
          <span class="members">
            {{ t.memberCount ?? t.members.length }} 人<template v-if="t.maxMembers"> / {{ t.maxMembers }}</template> · 队长 {{ t.leader }}
          </span>
          <button
            v-if="isJoined(t)"
            class="btn joined-btn"
            disabled
          ><Check :size="14" />已在队里</button>
          <button
            v-else-if="isPending(t)"
            class="btn pending-btn"
            disabled
          ><Hourglass :size="14" />等待队长确认</button>
          <button
            v-else
            class="btn join-btn"
            :disabled="joiningId === t.id || t.status === '已满员' || t.status === '已结项'"
            @click="join(t)"
          >{{ joiningId === t.id ? '发送中…' : (t.joinPolicy === 'approval' ? '申请加入' : '加入队伍') }}</button>
        </div>
      </article>
    </div>

    <transition name="fade">
      <div v-if="toastMsg" class="toast">{{ toastMsg }}</div>
    </transition>
  </div>
</template>

<style scoped>
.page { padding-top: 24px; padding-bottom: 104px; }
/* 390px 宽时标题 + 三个按钮放不下一行：让按钮整组换行，而不是把标题压成两行 */
.page-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.page-title { font-size: 24px; margin: 0; white-space: nowrap; flex: none; }
.cal-link {
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 13.5px; white-space: nowrap; padding: 8px 14px;
  border: 1px solid var(--c-line); border-radius: 999px;
  color: var(--ink-2); background: #fff;
  transition: border-color 0.16s ease, color 0.16s ease;
}
.cal-link:hover { border-color: var(--ink-5); color: var(--ink-1); text-decoration: none; }
.head-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-left: auto; }
.mine-link {
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 13.5px; white-space: nowrap; padding: 8px 14px;
  border: 1px solid var(--c-line); border-radius: 999px;
  color: var(--ink-2); background: #fff;
}
.mine-link:hover { border-color: var(--ink-5); color: var(--ink-1); text-decoration: none; }
.mine-link svg { color: var(--c-red); }
.create-link {
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 13.5px; white-space: nowrap; padding: 8px 14px;
  border-radius: 999px; background: var(--c-red); color: #fff;
  transition: background 0.16s ease;
}
.create-link:hover { background: var(--c-red-dark); color: #fff; text-decoration: none; }
.inline-link { color: var(--c-red); }
.cal-link svg { color: var(--ink-4); }
.page-sub { font-size: 13px; color: var(--c-text-soft); margin: 8px 0 16px; }

/* 同城优先：一行放下，移动端自动换行；只存城市码，不碰经纬度 */
.near-row {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  padding: 10px 12px; margin: 0 0 14px;
  border: 1px solid var(--c-line); border-radius: 10px; background: var(--c-card);
}
.near-ic { color: var(--c-red); flex: none; }
.near-label { font-size: 13px; color: var(--ink-2); }
.near-select {
  flex: 1; min-width: 170px; min-height: 38px; padding: 0 8px;
  border: 1px solid var(--c-line); border-radius: 8px;
  background: var(--c-bg); color: var(--c-text); font-size: 13.5px;
}
.near-on {
  font-size: 12px; color: var(--c-red); background: var(--c-red-soft);
  border-radius: 999px; padding: 3px 9px; white-space: nowrap;
}
.near-clear {
  display: inline-flex; align-items: center; gap: 3px;
  border: none; background: none; color: var(--ink-4); font-size: 12px; cursor: pointer;
}
.near-clear:hover { color: var(--c-red); }

/* ---------- 筛选条：一行 chip + 一个入口，把竖向空间还给队伍卡片 ---------- */
.filter-bar { display: flex; align-items: center; gap: 10px; margin: 0 0 14px; }
.chip-rail-wrap { position: relative; flex: 1; min-width: 0; }
/* 右端柔化：用背景色渐变"盖住"还露出一半的标签，
   比 mask 硬裁更像"这里还有内容"，而不是"字没渲染完" */
.chip-rail-wrap::after {
  content: '';
  position: absolute; top: 0; bottom: 0; right: 0; width: 26px;
  background: linear-gradient(90deg, rgba(247, 243, 234, 0), var(--c-bg) 74%);
  pointer-events: none;
}
.chip-rail {
  display: flex; gap: 8px; min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
  padding: 2px 0;
  /* 右缘渐隐：暗示这里还能往右滑。
     淡出区间要给够长度（82%→100%），只在最后 10% 收，会把"助农"
     两个字切成半个，看起来像渲染坏了而不是可滑动。 */
  padding-right: 22px;
}
.chip-rail::-webkit-scrollbar { display: none; }
.chips { display: flex; flex-wrap: wrap; gap: 8px; }
/* ≥44px 触控区 */
.chip {
  flex: none;
  min-height: 40px; padding: 8px 16px; border-radius: 999px;
  border: 1px solid var(--c-line); background: var(--c-card);
  color: var(--c-text-soft); font-size: 14px; cursor: pointer;
  transition: border-color 0.18s ease, color 0.18s ease, background 0.18s ease;
}
.chip.on { background: var(--c-red); border-color: var(--c-red); color: #fff; }

/* 与「乡约」列表统一：顶部主题筛选改为下划线 Tab，抽屉里的多选仍保留胶囊 */
.chip-rail { gap: 16px; }
.chip-rail .chip {
  border: none; border-radius: 0; background: transparent;
  padding: 8px 2px; position: relative; color: var(--c-text-soft);
}
.chip-rail .chip.on { background: transparent; color: var(--c-red); font-weight: 600; }
.chip-rail .chip.on::after {
  content: ''; position: absolute; left: 0; right: 0; bottom: 0;
  height: 2px; border-radius: 2px; background: var(--c-red);
}
.big-select {
  width: 100%; min-height: 44px; padding: 0 10px; font-size: 16px;
  border: 1px solid var(--c-line); border-radius: 8px; background: var(--c-card);
}

.filter-btn {
  flex: none; display: inline-flex; align-items: center; gap: 5px;
  height: 40px; padding: 0 14px; border-radius: 999px;
  border: 1px solid var(--c-line); background: var(--c-card);
  font-size: 13.5px; color: var(--ink-2); cursor: pointer;
  transition: border-color 0.18s ease, color 0.18s ease, background 0.18s ease;
}
.filter-btn.on { border-color: rgba(200, 16, 46, 0.32); color: var(--c-red); background: var(--c-red-soft); }
.fb-count {
  font-style: normal; min-width: 16px; height: 16px; padding: 0 4px;
  border-radius: 8px; background: var(--c-red); color: #fff;
  font-size: 11.5px; line-height: 16px; text-align: center;
}

/* 已生效条件回显：抽屉关掉后，用户仍要知道"我筛了什么" */
.active-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: -2px 0 14px; }
.active-chip {
  display: inline-flex; align-items: center; gap: 3px;
  padding: 4px 6px 4px 9px; border-radius: var(--r-xs);
  border: 1px solid rgba(28, 26, 23, 0.09); background: var(--c-fill);
  font-size: 12px; color: var(--ink-2); cursor: pointer;
}
.active-chip:hover { border-color: rgba(28, 26, 23, 0.2); }
.active-clear {
  background: none; border: none; padding: 4px 2px;
  font-size: 12px; color: var(--ink-4); cursor: pointer;
}
.active-clear:hover { color: var(--c-red); }

/* ---------- 筛选抽屉：移动端从底部升起，桌面居中浮层 ---------- */
.sheet-mask {
  position: fixed; inset: 0; z-index: 220;
  display: flex; align-items: flex-end; justify-content: center;
  background: rgba(28, 26, 23, 0.44);
  backdrop-filter: blur(2px);
}
.sheet {
  width: 100%; max-width: 520px;
  max-height: 86vh;
  display: flex; flex-direction: column;
  background: var(--c-card);
  border-radius: 20px 20px 0 0;
  box-shadow: 0 -12px 44px rgba(28, 26, 23, 0.22);
  padding-bottom: calc(10px + env(safe-area-inset-bottom));
}
.sheet-head {
  display: flex; align-items: center; justify-content: space-between;
  padding: 16px 20px 10px;
}
.sheet-head h2 { font-family: var(--font-sans); font-size: 17px; font-weight: 600; letter-spacing: 0; }
.sheet-x {
  width: 36px; height: 36px; display: grid; place-items: center;
  border: none; border-radius: 50%; background: var(--c-fill);
  color: var(--ink-3); cursor: pointer;
}
.sheet-body { overflow-y: auto; padding: 4px 20px 10px; }
.sheet-group { margin-bottom: 20px; }
.sheet-group.two { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.sheet-label { display: block; font-size: 12.5px; color: var(--c-text-soft); margin-bottom: 8px; }
.sheet-toggle {
  display: flex; align-items: center; gap: 10px;
  width: 100%; min-height: 48px; padding: 0 14px;
  border-radius: 10px; border: 1px solid var(--c-line);
  background: var(--c-card); font-size: 14.5px; color: var(--ink-1);
  cursor: pointer; transition: border-color 0.18s ease, background 0.18s ease;
}
.sheet-toggle.on { border-color: rgba(200, 16, 46, 0.4); background: var(--c-red-soft); }
.st-box {
  width: 20px; height: 20px; flex: none;
  display: grid; place-items: center;
  border: 1.5px solid var(--c-line); border-radius: 5px;
  color: #fff; transition: background 0.16s ease, border-color 0.16s ease;
}
.sheet-toggle.on .st-box { background: var(--c-red); border-color: var(--c-red); }
.sheet-foot {
  display: flex; gap: 10px;
  padding: 12px 20px 4px;
  border-top: 1px solid var(--c-line-soft);
}
.sheet-reset { flex: 0 0 auto; }
.sheet-ok { flex: 1; }

.sheet-enter-active, .sheet-leave-active { transition: opacity 0.22s ease; }
.sheet-enter-active .sheet, .sheet-leave-active .sheet {
  transition: transform 0.28s cubic-bezier(0.16, 1, 0.3, 1);
}
.sheet-enter-from, .sheet-leave-to { opacity: 0; }
.sheet-enter-from .sheet, .sheet-leave-to .sheet { transform: translateY(100%); }

@media (min-width: 768px) {
  .sheet-mask { align-items: center; }
  .sheet { border-radius: var(--r-lg); max-height: 78vh; }
  .sheet-enter-from .sheet, .sheet-leave-to .sheet { transform: translateY(10px) scale(0.98); }
}

.state-line { text-align: center; color: var(--c-text-soft); }

.team-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(var(--grid-min, 240px), 1fr)); gap: 14px; }
.team-card { display: flex; flex-direction: column; }
.card-top { display: flex; gap: 8px; align-items: center; }
/* 来源标记靠右：它是一条"免责说明"，不该和状态标签抢左边的主位。
   形制复用全站印章（.seal），红边淡底，像盖在卡片角上的一枚小印。 */
.demo-flag {
  margin-left: auto;
  flex: none;
  font-size: 11.5px;
}
.status-tag { font-size: 12px; padding: 3px 10px; border-radius: 4px; }
.st-open { color: #fff; background: var(--c-green); }
.st-help { color: #fff; background: var(--c-gold); }
.st-full { color: var(--c-text-soft); background: var(--c-line); }
.st-done { color: var(--c-green); border: 1px solid var(--c-green); background: transparent; }
.same-tag {
  font-size: 11.5px; color: #8A5F1B;
  border: 1px solid rgba(200, 135, 58, .45); border-radius: 4px; padding: 1px 6px;
}
.pin-tag {
  display: inline-flex; align-items: center; gap: 3px;
  font-size: 11.5px; font-weight: 500; color: #8A5F1B;
  background: rgba(200, 135, 58, 0.14);
  padding: 1px 7px 1px 5px; border-radius: 5px;
}
.team-name { font-size: 18.5px; margin: 10px 0 5px; letter-spacing: 0.012em; }
/* 队名不跟链接的红色走：一屏里五个红标题，主次全没了。
   墨色标题 + hover 转红，才是"可以点"的正确表达。 */
.team-name a { color: var(--ink-1); }
.team-name a:hover { color: var(--c-red); text-decoration: none; }
.team-school { font-size: 13px; color: var(--c-text-soft); margin: 0 0 8px; }
.themes { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.season-tag { color: var(--c-gold); background: rgba(232, 163, 61, 0.12); }
.team-intro { font-size: 14px; color: var(--c-text-soft); margin: 0 0 12px; flex: 1; }
.needs { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin: 0 0 12px; }
.needs-label { font-size: 11.5px; color: var(--c-red); font-weight: 700; }
.need-chip {
  font-size: 11.5px; color: var(--c-red); background: var(--c-red-soft);
  border-radius: 999px; padding: 1px 8px;
}
.chip.sm { min-height: 34px; padding: 6px 12px; font-size: 13px; }
.pending-btn { background: var(--c-gold); }
.pending-btn:disabled, .joined-btn:disabled { opacity: 1; }
.card-foot {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  border-top: 1px solid var(--c-line); padding-top: 12px;
}
.members { font-size: 12px; color: var(--c-text-soft); flex: 1; min-width: 0; }
/* 按钮不参与 flex 收缩、不换行：卡片变窄时“加入队伍/申请加入”不应被挤成两行 */
.card-foot .btn { flex: none; white-space: nowrap; }
.join-btn, .joined-btn { min-height: 40px; padding: 9px 18px; font-size: 14.5px; border-radius: 9px; }
.joined-btn { background: var(--c-green); }
.btn:disabled { opacity: 0.55; cursor: not-allowed; }

.toast {
  position: fixed; left: 50%; bottom: 88px; transform: translateX(-50%);
  background: var(--c-text); color: #fff; padding: 10px 18px; border-radius: 999px;
  font-size: 14px; z-index: 200; max-width: 86vw; text-align: center;
}
.fade-enter-active, .fade-leave-active { transition: opacity 0.25s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

@media (min-width: 1024px) {
  .filter-row.two { grid-template-columns: 220px 220px; }
}
</style>
