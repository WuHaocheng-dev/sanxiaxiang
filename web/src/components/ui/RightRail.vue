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
import { ref, onMounted, onUnmounted, computed } from 'vue'
import { useRouter } from 'vue-router'
import api from '../../services/api.js'
import * as rec from '../../services/domains/recommend.js'
import { useNavStore } from '../../stores/nav.js'
import { provinceList, citiesInProvince, provinceNameOf } from '../../services/domains/geo.js'
import { MapPin, Flame, Sparkles, Navigation } from 'lucide-vue-next'

const router = useRouter()
const nav = useNavStore()
const items = ref([])
const geo = ref(rec.getGeo())
const geoAsking = ref(false)
const geoError = ref('')
const online = ref(0)

async function load() {
  try {
    const [ps, posts] = await Promise.all([
      api.getPractices({}).catch(() => []),
      api.getForumPosts({}).catch(() => [])
    ])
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
  } catch {
    items.value = []
  }
}

/* 三个区块共用一个池子，必须互相去重：
   同一批种子内容在「为你推荐」和「全国热榜」出现两遍，用户第一反应是「这栏没做好」。
   去重按标题而不是 id —— 同一篇实践档案在 practice / forum 两张表里各有一条，
   id 不同但用户看到的是一模一样的一句话。 */
const keyOf = (it) => String(it.title || '').trim() || `${it.kind}:${it.id}`
const near = computed(() => rec.nearby(items.value, { limit: 4 }))
const nearKeys = computed(() => new Set((near.value?.items || []).map(keyOf)))
const forYou = computed(() =>
  rec.rank(items.value.filter((i) => !nearKeys.value.has(keyOf(i))), { limit: 4 })
)
const forYouKeys = computed(() => new Set(forYou.value.map(keyOf)))
const hot = computed(() => {
  const rest = items.value.filter((i) => !nearKeys.value.has(keyOf(i)) && !forYouKeys.value.has(keyOf(i)))
  return rec.trending(rest, { limit: 5 })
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
    <!-- ① 你附近 -->
    <section class="rail-card">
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

    <!-- ② 为你推荐 -->
    <section v-if="forYouUnique.length" class="rail-card">
      <h3 class="rail-title">
        <span><Sparkles :size="13" style="vertical-align: -2px" /> 为你推荐</span>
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

    <!-- ③ 全国热榜（排除前两栏已出现的条目，避免三栏内容雷同） -->
    <section v-if="hotUnique.length" class="rail-card">
      <h3 class="rail-title">
        <span><Flame :size="13" style="vertical-align: -2px" /> 全国热榜</span>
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
