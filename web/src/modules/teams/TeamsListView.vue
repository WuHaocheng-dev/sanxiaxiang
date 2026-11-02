<script setup>
import { ref, computed, onMounted } from 'vue'
import { CalendarDays, Pin, Check, Plus, FolderOpen, Hourglass } from 'lucide-vue-next'
import api from '../../services/api.js'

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

const themes = computed(() => [...new Set(all.value.flatMap((t) => t.themes || []))])
const provinces = computed(() =>
  [...new Set(all.value.map((t) => t.provinceName || t.province).filter(Boolean))]
)
const seasons = computed(() => [...new Set(all.value.map((t) => t.season).filter(Boolean))])
const skills = computed(() => [...new Set(all.value.flatMap((t) => t.skillNeeds || []))])

// 状态归一化：真实数据 status='active' 视同招募中；契约种子的四种状态原样展示
const statusLabel = (t) => (t.status === 'active' ? '招募中' : t.status)
const displayRegion = (t) => `${t.provinceName || t.province || ''} ${t.cityName || t.city || ''}`.trim()
/* 学校与地区都可能为空，直接拼 ' · ' 会留下一个孤零零的分隔符 */
const schoolLine = (t) => [t.school, displayRegion(t)].filter(Boolean).join(' · ')

const list = computed(() => {
  let rows = all.value.slice()
  if (theme.value) rows = rows.filter((t) => (t.themes || []).includes(theme.value))
  if (province.value) rows = rows.filter((t) => (t.provinceName || t.province) === province.value)
  if (season.value) rows = rows.filter((t) => t.season === season.value)
  if (skill.value) rows = rows.filter((t) => (t.skillNeeds || []).includes(skill.value))
  if (onlyOpen.value) rows = rows.filter((t) => t.status === '招募中' || t.status === 'active')
  // 置顶优先，求助标签次之
  rows.sort(
    (a, b) =>
      (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) ||
      (a.status === '求助中' ? -1 : 0) - (b.status === '求助中' ? -1 : 0)
  )
  return rows
})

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

    <!-- 筛选区（移动原生：大触控 chip / 下拉） -->
    <div class="card filters">
      <div class="filter-row">
        <span class="filter-label">主题</span>
        <div class="chips">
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
      <div class="filter-row two">
        <label class="field">
          <span class="filter-label">省份</span>
          <select v-model="province" class="big-select">
            <option value="">全部省份</option>
            <option v-for="p in provinces" :key="p" :value="p">{{ p }}</option>
          </select>
        </label>
        <label class="field">
          <span class="filter-label">季节</span>
          <select v-model="season" class="big-select">
            <option value="">全部季节</option>
            <option v-for="s in seasons" :key="s" :value="s">{{ s }}</option>
          </select>
        </label>
      </div>
      <div v-if="skills.length" class="filter-row">
        <span class="filter-label">缺什么人</span>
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
      <div class="filter-row">
        <button class="toggle" :class="{ on: onlyOpen }" @click="onlyOpen = !onlyOpen">
          <span class="dot" /> 只看招募中
        </button>
        <button class="reset" @click="resetFilters">清空筛选</button>
      </div>
    </div>

    <p v-if="loading" class="card state-line">加载中…</p>
    <p v-else-if="list.length === 0" class="card state-line">
      暂无符合条件的队伍。<router-link to="/teams/new" class="inline-link">自己建一支 →</router-link>
    </p>

    <!-- 队伍卡片列表 -->
    <div v-else class="team-grid">
      <article v-for="t in list" :key="t.id" class="card team-card">
        <div class="card-top">
          <span class="status-tag" :class="STATUS_STYLE[statusLabel(t)] || 'st-open'">{{ statusLabel(t) }}</span>
          <span v-if="t.pinned" class="pin-tag"><Pin :size="11" />置顶</span>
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

.filters { padding: 14px; margin-bottom: 18px; }
.filter-row { display: flex; flex-direction: column; gap: 8px; padding: 6px 0; }
.filter-row.two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.filter-label { font-size: 12px; color: var(--c-text-soft); }
.chips { display: flex; flex-wrap: wrap; gap: 8px; }
/* ≥44px 触控区 */
.chip {
  min-height: 40px; padding: 8px 16px; border-radius: 999px;
  border: 1px solid var(--c-line); background: var(--c-card);
  color: var(--c-text-soft); font-size: 14px; cursor: pointer;
}
.chip.on { background: var(--c-red); border-color: var(--c-red); color: #fff; }
.big-select {
  width: 100%; min-height: 44px; padding: 0 10px; font-size: 16px;
  border: 1px solid var(--c-line); border-radius: 8px; background: var(--c-card);
}
.toggle {
  display: inline-flex; align-items: center; gap: 8px; min-height: 44px;
  background: none; border: none; font-size: 15px; color: var(--c-text); cursor: pointer;
}
.toggle .dot {
  width: 22px; height: 22px; border-radius: 50%; border: 2px solid var(--c-line);
  background: var(--c-card); transition: all 0.2s;
}
.toggle.on .dot { background: var(--c-red); border-color: var(--c-red); }
.reset { background: none; border: none; color: var(--c-text-soft); font-size: 13px; cursor: pointer; align-self: flex-start; padding: 10px 0; }

.state-line { text-align: center; color: var(--c-text-soft); }

.team-grid { display: grid; grid-template-columns: 1fr; gap: 14px; }
.team-card { display: flex; flex-direction: column; }
.card-top { display: flex; gap: 8px; align-items: center; }
.status-tag { font-size: 12px; padding: 3px 10px; border-radius: 4px; }
.st-open { color: #fff; background: var(--c-green); }
.st-help { color: #fff; background: var(--c-gold); }
.st-full { color: var(--c-text-soft); background: var(--c-line); }
.st-done { color: var(--c-green); border: 1px solid var(--c-green); background: transparent; }
.pin-tag {
  display: inline-flex; align-items: center; gap: 3px;
  font-size: 11.5px; font-weight: 500; color: #8A5F1B;
  background: rgba(200, 135, 58, 0.14);
  padding: 1px 7px 1px 5px; border-radius: 5px;
}
.team-name { font-size: 18px; margin: 10px 0 4px; }
.team-school { font-size: 13px; color: var(--c-text-soft); margin: 0 0 8px; }
.themes { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.season-tag { color: var(--c-gold); background: rgba(232, 163, 61, 0.12); }
.team-intro { font-size: 14px; color: var(--c-text-soft); margin: 0 0 12px; flex: 1; }
.needs { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin: 0 0 12px; }
.needs-label { font-size: 11px; color: var(--c-red); font-weight: 700; }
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
.members { font-size: 12px; color: var(--c-text-soft); }
.join-btn, .joined-btn { min-height: 44px; padding: 10px 20px; font-size: 15px; }
.joined-btn { background: var(--c-green); }
.btn:disabled { opacity: 0.55; cursor: not-allowed; }

.toast {
  position: fixed; left: 50%; bottom: 88px; transform: translateX(-50%);
  background: var(--c-text); color: #fff; padding: 10px 18px; border-radius: 999px;
  font-size: 14px; z-index: 200; max-width: 86vw; text-align: center;
}
.fade-enter-active, .fade-leave-active { transition: opacity 0.25s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

@media (min-width: 768px) {
  .team-grid { grid-template-columns: repeat(2, 1fr); }
}
@media (min-width: 1024px) {
  .team-grid { grid-template-columns: repeat(3, 1fr); }
  .filter-row.two { grid-template-columns: 220px 220px; }
}
</style>
