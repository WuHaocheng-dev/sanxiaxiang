<script setup>
/**
 * 桌面右信息栏（仅 lg/xl 显示）
 *
 * 定位：**只放算法位与状态位，不放主内容**。主内容永远在中间栏按时间倒序，
 * 这样用户能清楚分辨「这是编辑排的」还是「这是算法推的」——不做黑箱信息流。
 *
 * 三个区块：
 *   ① 你附近：地理定位推荐（未授权 → 给「开启定位 / 手动选省」引导，绝不编造地区）
 *   ② 为你推荐：地区 + 主题 + 时效 + 热度打分，每条带可解释 reason
 *   ③ 全国热榜：纯热度排序，作为冷启动兜底
 */
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import api from '../../services/api.js'
import * as rec from '../../services/domains/recommend.js'
import { useNavStore } from '../../stores/nav.js'
import { provinceList, citiesInProvince, provinceNameOf } from '../../services/domains/geo.js'
import { MapPin, Flame, Sparkles, Navigation, Users } from 'lucide-vue-next'

const router = useRouter()
const route = useRoute()
const nav = useNavStore()
const items = ref([])
const teams = ref([])
const teamsLoaded = ref(false)
const geo = ref(rec.getGeo())
const geoAsking = ref(false)
const geoError = ref('')
const online = ref(0)

/* 右栏不该全站一个样：在档案页推同类档案、论坛页推热帖、组队页推缺人队伍。
   任务页（登录/新建/个人中心）仍由 App.vue 的 noRail 整栏隐藏。 */
const scope = computed(() => {
  const p = String(route.path || '')
  if (p.startsWith('/forum')) return 'forum'
  if (p.startsWith('/practices')) return 'practice'
  if (p.startsWith('/teams')) return 'team'
  return 'all'
})
const scopedItems = computed(() => {
  if (scope.value === 'forum') return items.value.filter((i) => i.kind === 'post')
  if (scope.value === 'practice') return items.value.filter((i) => i.kind === 'practice')
  return items.value
})
const forYouTitle = computed(() =>
  scope.value === 'practice' ? '同类档案' : scope.value === 'forum' ? '社区热议' : '为你推荐'
)
const hotTitle = computed(() =>
  scope.value === 'practice' ? '往届热门' : scope.value === 'forum' ? '论坛热榜' : '全国热榜'
)
const showGeo = computed(() => scope.value === 'all' || scope.value === 'practice')

let loadSeq = 0
async function load() {
  const seq = ++loadSeq
  try {
    // 按当前页只取需要的池子：组队页只要队伍；论坛页不要实践档案；
    // 档案页不要帖子。之前三张表全量并发，等于每页多打两次无用请求。
    const needPractice = scope.value !== 'forum' && scope.value !== 'team'
    const needPosts = scope.value !== 'practice' && scope.value !== 'team'
    const [ps, posts, ts] = await Promise.all([
      needPractice ? api.getPractices({}).catch(() => []) : Promise.resolve([]),
      needPosts ? api.getForumPosts({}).catch(() => []) : Promise.resolve([]),
      scope.value === 'team' ? api.getTeams().catch(() => []) : Promise.resolve([])
    ])
    if (seq !== loadSeq) return
    const rows = [
      ...(Array.isArray(ps) ? ps : []).map((p) => ({
        ...p,
        kind: 'practice',
        to: `/practices/${p.id}`
      })),
      ...(Array.isArray(posts) ? posts : []).map((p) => ({
        ...p,
        kind: 'post',
        to: `/forum/${p.id}`
      }))
    ]
    items.value = rows
    teams.value = Array.isArray(ts) ? ts : []
    teamsLoaded.value = true
  } catch {
    items.value = []
    teams.value = []
    teamsLoaded.value = true
  }
}

// 右栏跨页常驻：从组队页切到乡约/论坛时，按新 scope 重新取池子
watch(scope, () => {
  items.value = []
  teams.value = []
  teamsLoaded.value = false
  load()
})

/* 三个区块共用一个池子，必须互相去重：
   同一批种子内容在「为你推荐」和「全国热榜」出现两遍，用户第一反应是「这栏没做好」。
   去重按标题而不是 id —— 同一篇实践档案在 practice / forum 两张表里各有一条，
   id 不同但用户看到的是一模一样的一句话。 */
const keyOf = (it) => String(it.title || '').trim() || `${it.kind}:${it.id}`
const near = computed(() => rec.nearby(scopedItems.value, { limit: 4 }))
const nearKeys = computed(() => new Set((near.value?.items || []).map(keyOf)))
const forYou = computed(() =>
  rec.rank(scopedItems.value.filter((i) => !nearKeys.value.has(keyOf(i))), { limit: 4 })
)
const forYouKeys = computed(() => new Set(forYou.value.map(keyOf)))
const hot = computed(() => {
  const rest = scopedItems.value.filter((i) => !nearKeys.value.has(keyOf(i)) && !forYouKeys.value.has(keyOf(i)))
  return rec.trending(rest, { limit: 5 })
})

/* 组队页的右栏：只推“还在招人”的队伍，优先有明确缺口的。
   队伍数据量小，跟内容一起拉一次，避免切页时再闪一次骨架。 */
const openTeams = computed(() => {
  const open = teams.value.filter(
    (t) => t.status === '招募中' || t.status === 'active' || t.status === 'forming'
  )
  return open
    .slice()
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
    .slice(0, 5)
})

/** 同标题的近重复：推荐列表内部也去一次重（同一篇内容两张表各一份） */
const forYouUnique = computed(() => {
  const seen = new Set()
  return forYou.value.filter((it) => {
    const k = keyOf(it)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
})
const hotUnique = computed(() => {
  const seen = new Set()
  return hot.value.filter((it) => {
    const k = keyOf(it)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
})

/** 元信息不显示 0：冷启动阶段「0 浏览 · 0 赞」比不写更伤。
    真实数据为空时依次回落到 学校 / 团队 / 省份 / 日期，保证这一行永远有内容。 */
function metaLine(it) {
  const parts = []
  if (Number(it.views) > 0) parts.push(`${it.views} 浏览`)
  if (Number(it.likes) > 0) parts.push(`${it.likes} 赞`)
  if (!parts.length) {
    const fallback = it.school || it.teamName || it.provinceName || it.date
    if (fallback) parts.push(fallback)
  }
  return parts.join(' · ')
}

async function askGeo() {
  geoAsking.value = true
  geoError.value = ''
  const g = await rec.requestGeo()
  geoAsking.value = false
  geo.value = g || rec.getGeo()
  if (g) {
    // 传 2 位省级码：档案行只稳定存 province_code，中文名在远端库里匹配不到
    router.push(`/practices?province=${encodeURIComponent(g.province || g.provinceName)}`)
  } else {
    geoError.value = '定位未成功（可能未授权或当前网络不支持），可到实践档案页手动选择省份'
  }
}

/* ---------- 切换地区：省 → 市 两级 ----------
   旧实现只有一个「切换地区」按钮，点完直接清空定位——用户想改地区，
   结果地区没了，还得重新走一遍定位流程，还是可能定不准。
   现在两级选择：选到市就定死，且不会自动定位再覆盖。 */
const showPicker = ref(false)
const pickedProvince = ref('')
const provinces = computed(() =>
  provinceList().filter((p) => p.code !== '710000' && p.code !== '810000' && p.code !== '820000')
)
const cities = computed(() => (pickedProvince.value ? citiesInProvince(pickedProvince.value) : []))

function togglePicker() {
  showPicker.value = !showPicker.value
  if (!showPicker.value) pickedProvince.value = ''
}
function pickProvince(code) {
  pickedProvince.value = code
  geo.value = rec.setManualProvince(code, provinceNameOf(code))
}
function pickCity(city) {
  geo.value = rec.setManualCity(city.code)
  pickedProvince.value = ''
  showPicker.value = false
}
function forgetGeo() {
  rec.clearGeo()
  geo.value = null
  showPicker.value = false
}

function go(to) {
  router.push(to)
}

let offOnline = null
onMounted(() => {
  load()
  // Presence 在线人数由 useRealtime 统一写入 nav store；此处只读，不重复订阅通道
  offOnline = nav.$subscribe?.((_m, s) => { online.value = s?.online || 0 })
  online.value = nav.online || 0
})
onUnmounted(() => offOnline?.())
</script>

<template>
  <aside class="rail" aria-label="推荐与动态">
    <!-- ① 你附近：只在地理相关的首页/档案页出现；论坛与组队页不拿定位凑内容 -->
    <section v-if="showGeo" class="rail-card">
      <h3 class="rail-title">
        <span><MapPin :size="13" style="vertical-align: -2px" /> 你附近</span>
        <span v-if="near" class="more">
          {{ near.cityName || near.provinceName }}
          <!-- 判错省时能改：定位漂到别的省（运营商出口 IP 常见）时，
                没有这个按钮用户就只能一直看错的地方 -->
          <button class="more-btn" @click="togglePicker">
            {{ showPicker ? '收起' : '切换地区' }}
          </button>
        </span>
      </h3>

      <!-- 切换地区：省 → 市 两级，选到市即定死 -->
      <div v-if="showPicker" class="rail-picker">
        <p class="rail-picker-hint">先选省份，再选城市</p>
        <button
          v-for="p in provinces"
          :key="p.code"
          class="rail-chip"
          :class="{ on: p.code === (pickedProvince || near?.province) }"
          @click="pickProvince(p.code)"
        >{{ p.name }}</button>
        <div v-if="cities.length" class="rail-city-list">
          <p class="rail-picker-hint">{{ provinceNameOf(pickedProvince) }} · 选一个城市</p>
          <button
            v-for="c in cities"
            :key="c.code"
            class="rail-chip"
            :class="{ on: c.code === geo?.cityCode }"
            @click="pickCity(c)"
          >{{ c.name }}</button>
        </div>
      </div>

      <div v-if="!near" class="rail-geo">
        <span class="rail-geo-text"><Navigation :size="14" />开启定位，优先看到你所在省份的实践动态</span>
        <button class="btn-mini" :disabled="geoAsking" @click="askGeo">
          {{ geoAsking ? '定位中…' : '开启定位' }}
        </button>
      </div>
      <div v-else-if="!near.items.length" class="rail-geo">
        <span class="rail-geo-text">{{ near.cityName || near.provinceName }} 暂无档案，先看看全国动态</span>
        <button class="btn-mini" @click="togglePicker">切换地区</button>
      </div>
      <div v-else class="rail-list">
        <a
          v-for="(it, i) in near.items"
          :key="it.id"
          class="rail-item"
          href="javascript:void(0)"
          @click.prevent="go(it.to)"
        >
          <span class="rail-rank">{{ i + 1 }}</span>
          <span class="rail-body">
            <span class="rail-item-title">{{ it.title }}</span>
            <span class="rail-meta">{{ it.school || it.teamName || '实践团队' }}</span>
          </span>
        </a>
      </div>
      <p v-if="geoError" class="rail-geo-err" role="status">{{ geoError }}</p>
    </section>

    <!-- 组队页专属：缺人队伍 -->
    <section v-if="scope === 'team'" class="rail-card">
      <h3 class="rail-title">
        <span><Users :size="13" style="vertical-align: -2px" /> 缺人队伍</span>
        <button class="more" style="border: none; background: none; cursor: pointer" @click="go('/teams')">
          去组队大厅
        </button>
      </h3>
      <div v-if="!teamsLoaded" class="rail-geo">
        <span class="rail-geo-text">正在读取招募中的队伍…</span>
      </div>
      <div v-else-if="!openTeams.length" class="rail-geo">
        <span class="rail-geo-text">当前没有公开招募的队伍，先建一支把链接发到班群</span>
        <button class="btn-mini" @click="go('/teams/new')">创建队伍</button>
      </div>
      <div v-else class="rail-list">
        <a
          v-for="(t, i) in openTeams"
          :key="t.id"
          class="rail-item"
          href="javascript:void(0)"
          @click.prevent="go(`/teams/${t.id}`)"
        >
          <span class="rail-rank">{{ i + 1 }}</span>
          <span class="rail-body">
            <span class="rail-item-title">{{ t.name }}</span>
            <span class="rail-meta">{{ [t.school, t.season].filter(Boolean).join(' · ') || '招募中' }}</span>
          </span>
        </a>
      </div>
    </section>

    <section v-if="scope === 'team'" class="rail-card">
      <h3 class="rail-title"><span>组队提示</span></h3>
      <div class="rail-tips">
        <p><b>先写清缺口。</b>专业、技能、到岗时间，比“招任何人”更容易收到申请。</p>
        <p><b>用校园认证。</b>认证队伍的联系方式只对通过申请的人展示。</p>
        <p><b>链接发班群。</b>队伍页可直接分享，同学点开就能申请加入。</p>
      </div>
    </section>

    <!-- ② 为你推荐 / 同类档案 / 社区热议 -->
    <section v-if="scope !== 'team' && forYouUnique.length" class="rail-card">
      <h3 class="rail-title">
        <span><Sparkles :size="13" style="vertical-align: -2px" /> {{ forYouTitle }}</span>
        <button class="more" style="border: none; background: none; cursor: pointer" @click="rec.forgetMe(); load()">
          清除偏好
        </button>
      </h3>
      <div class="rail-list">
        <a
          v-for="(it, i) in forYouUnique"
          :key="it.id"
          class="rail-item"
          href="javascript:void(0)"
          @click.prevent="go(it.to)"
        >
          <span class="rail-rank">{{ i + 1 }}</span>
          <span class="rail-body">
            <span class="rail-item-title">{{ it.title }}</span>
            <span class="rail-meta">{{ metaLine(it) }}</span>
          </span>
        </a>
      </div>
    </section>

    <!-- ③ 全国热榜 / 往届热门 / 论坛热榜（排除前两栏已出现的条目，避免三栏内容雷同） -->
    <section v-if="scope !== 'team' && hotUnique.length" class="rail-card">
      <h3 class="rail-title">
        <span><Flame :size="13" style="vertical-align: -2px" /> {{ hotTitle }}</span>
        <span v-if="online > 1" class="more">{{ online }} 人在线</span>
      </h3>
      <div class="rail-list">
        <a
          v-for="(it, i) in hotUnique"
          :key="it.id"
          class="rail-item"
          href="javascript:void(0)"
          @click.prevent="go(it.to)"
        >
          <span class="rail-rank">{{ i + 1 }}</span>
          <span class="rail-body">
            <span class="rail-item-title">{{ it.title }}</span>
            <span class="rail-meta">{{ metaLine(it) }}</span>
          </span>
        </a>
      </div>
    </section>
  </aside>
</template>

<style scoped>
/* 组队页的静态提示：只做解释，不抢“缺人队伍”的列表位 */
.rail-tips { display: flex; flex-direction: column; gap: 8px; }
.rail-tips p { margin: 0; font-size: 12.5px; line-height: 1.65; color: var(--c-text-soft); }
.rail-tips b { color: var(--ink-1); font-weight: 600; }
</style>
