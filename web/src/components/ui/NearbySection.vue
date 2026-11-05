<script setup>
/**
 * 「你附近正在发生」——地理定位推荐区块
 *
 * 隐私三原则（写进组件，防后人改歪）：
 *   1. 经纬度永不出设备：只在本地换算成省级代码，服务端拿到的最多是「省份」这一个标签
 *   2. 用户拒绝定位 → 提供「手动选省」，同样体验降级不消失
 *   3. 定位来源透明展示：来自 GPS 还是手动选择，用户心里有数
 *
 * 为什么用最近质心近似而不是逆地理 API：
 *   逆地理 API（高德/腾讯地图）需要把经纬度发给第三方服务器——隐私红线。
 *   省级粒度对「三下乡地区推荐」已经足够，县城级反而是过度收集。
 */
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import api from '../../services/api.js'
import * as rec from '../../services/domains/recommend.js'
import { Navigation, X, ChevronRight } from 'lucide-vue-next'

const router = useRouter()
const items = ref([])
const geo = ref(rec.getGeo())
const asking = ref(false)
const showPicker = ref(false)

// 手动选省的省份清单：从省质心表取，不下发/上传任何位置信息
const provinces = [
  '北京', '天津', '河北', '山西', '内蒙古', '辽宁', '吉林', '黑龙江',
  '上海', '江苏', '浙江', '安徽', '福建', '江西', '山东', '河南',
  '湖北', '湖南', '广东', '广西', '海南', '重庆', '四川', '贵州',
  '云南', '西藏', '陕西', '甘肃', '青海', '宁夏', '新疆'
]
const PROVINCE_CODES = {
  北京: '110000', 天津: '120000', 河北: '130000', 山西: '140000', 内蒙古: '150000',
  辽宁: '210000', 吉林: '220000', 黑龙江: '230000', 上海: '310000', 江苏: '320000',
  浙江: '330000', 安徽: '340000', 福建: '350000', 江西: '360000', 山东: '370000',
  河南: '410000', 湖北: '420000', 湖南: '430000', 广东: '440000', 广西: '450000',
  海南: '460000', 重庆: '500000', 四川: '510000', 贵州: '520000', 云南: '530000',
  西藏: '540000', 陕西: '610000', 甘肃: '620000', 青海: '630000', 宁夏: '640000',
  新疆: '650000'
}

onMounted(async () => {
  const ps = await api.getPractices({}).catch(() => [])
  items.value = Array.isArray(ps) ? ps : []
})

const near = computed(() => rec.nearby(items.value, { limit: 4 }))

async function askGeo(force = false) {
  asking.value = true
  const g = await rec.requestGeo(3000, { force })
  asking.value = false
  if (g) {
    geo.value = g
    showPicker.value = false
  } else {
    // 拒绝/超时 → 引导手动选省，而不是报错
    showPicker.value = true
  }
}

function pickProvince(name) {
  geo.value = rec.setManualProvince(PROVINCE_CODES[name], name)
  showPicker.value = false
}

function clearGeo() {
  rec.clearGeo()
  geo.value = null
}

function openItem(p) {
  rec.learn('view', { theme: p.theme, province: p.province_code || p.province, school: p.school })
  router.push(`/practices/${p.id}`)
}

function seeAll() {
  // 传 2 位省级码而不是中文名：远端 practices 表的文本 province 列是空的，按名字匹配不到
  const code = geo.value?.province || ''
  router.push(code ? `/practices?province=${encodeURIComponent(code)}` : '/practices')
}
</script>

<template>
  <section class="nearby card">
    <header class="nearby-head">
      <h3 class="nearby-title">
        <Navigation :size="14" class="ic" />
        你附近正在发生
        <span v-if="geo" class="nearby-src">{{ geo.source === 'gps' ? 'GPS 定位' : geo.source === 'network' ? '网络定位' : '手动选择' }}</span>
      </h3>
      <!-- 判错省的人必须有自救入口：运营商出口 IP 常落在上海/北京，
           网络判定天生会漂，「改一下」永远挂在标题栏，不藏进空状态里。 -->
      <div class="head-ops">
        <button v-if="geo" class="op-link" @click="showPicker = !showPicker">
          {{ showPicker ? '收起' : '不是这里？改一下' }}
        </button>
        <button v-if="geo && geo.source !== 'manual'" class="op-link dim" :disabled="asking" @click="askGeo(true)">
          {{ asking ? '定位中…' : '重新定位' }}
        </button>
        <button v-if="near" class="nearby-more" @click="seeAll">
          查看全部 <ChevronRight :size="13" />
        </button>
      </div>
    </header>

    <!-- 改省份：定位成功/失败任何时候都能打开，选中即写入并置顶展示 -->
    <div v-if="geo && showPicker" class="province-picker">
      <button
        v-for="p in provinces"
        :key="p"
        class="province-chip"
        :class="{ on: p === geo.provinceName }"
        @click="pickProvince(p)"
      >{{ p }}</button>
    </div>

    <!-- 未授权：引导开启或手动选省 -->
    <div v-if="!geo" class="nearby-guide">
      <p class="guide-text">
        开一次定位，先看你所在省份正在发生什么。
        <br /><b>只识别到省，不记具体在哪</b>，随时可以关掉。
      </p>
      <div class="guide-actions">
        <button class="btn-mini-solid" :disabled="asking" @click="askGeo">
          {{ asking ? '定位中…' : '开启定位' }}
        </button>
        <button class="btn-mini-line" @click="showPicker = !showPicker">手动选择省份</button>
      </div>
      <div v-if="showPicker" class="province-picker">
        <button
          v-for="p in provinces"
          :key="p"
          class="province-chip"
          @click="pickProvince(p)"
        >{{ p }}</button>
      </div>
    </div>

    <!-- 有定位：附近内容横滑列表 -->
    <template v-else>
      <div v-if="near && near.items.length" class="nearby-rail">
        <article v-for="p in near.items" :key="p.id" class="nearby-card" @click="openItem(p)">
          <span class="n-theme">{{ p.theme || '实践' }}</span>
          <h4 class="n-title">{{ p.title }}</h4>
          <p class="n-meta">{{ p.school || p.teamName || '实践团队' }}</p>
          <span class="n-why">{{ p._reason }}</span>
        </article>
      </div>
      <div v-else class="nearby-empty">
        <p>{{ geo.provinceName }} 还没有实践档案</p>
        <p class="sub">成为全国第一个记录者，让经验从这里开始</p>
        <button class="btn-mini-solid" @click="router.push('/practices/new')">上传实践档案</button>
        <button class="btn-mini-line" @click="clearGeo">
          <X :size="12" /> 清除地区
        </button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.nearby { padding: 16px; }
.nearby-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.nearby-title { display: flex; align-items: center; gap: 6px; font-size: 15px; margin: 0; }
.nearby-title .ic { color: var(--c-red); }
.nearby-src {
  font-size: 10px; font-weight: 500; color: var(--c-text-soft);
  border: 1px solid var(--c-line); border-radius: 999px; padding: 1px 6px;
}
.nearby-more {
  display: inline-flex; align-items: center; gap: 2px;
  font-size: 12px; color: var(--c-red); background: none; border: none; cursor: pointer;
}
/* 标题右侧的操作区：改省份 / 重新定位 / 查看全部，窄屏自动换行不挤成一团 */
.head-ops { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: flex-end; }
.op-link {
  font-size: 11.5px; color: var(--c-text-soft); background: none; border: 0;
  cursor: pointer; padding: 0; white-space: nowrap;
}
.op-link:hover { color: var(--c-red); }
.op-link.dim { color: var(--c-text-mute); }
.op-link:disabled { opacity: .6; cursor: default; }

.nearby-guide .guide-text { font-size: 13px; color: var(--c-text-soft); margin: 0 0 10px; line-height: 1.6; }
.guide-actions { display: flex; gap: 10px; margin-bottom: 4px; }
.btn-mini-solid {
  border: none; background: var(--c-red); color: #fff; border-radius: 999px;
  padding: 8px 16px; font-size: 13px; font-weight: 600; cursor: pointer;
}
.btn-mini-line {
  border: 1px solid var(--c-line); background: var(--c-card); color: var(--c-text);
  border-radius: 999px; padding: 8px 16px; font-size: 13px; cursor: pointer;
  display: inline-flex; align-items: center; gap: 4px;
}

.province-picker {
  display: flex; flex-wrap: wrap; gap: 6px;
  max-height: 160px; overflow-y: auto;
  margin-top: 10px; padding-top: 10px; border-top: 1px dashed var(--c-line);
}
.province-chip {
  border: 1px solid var(--c-line); background: var(--c-bg); color: var(--c-text);
  border-radius: 999px; padding: 5px 12px; font-size: 12px; cursor: pointer;
}
.province-chip:hover { border-color: var(--c-red); color: var(--c-red); }
.province-chip.on { border-color: var(--c-red); background: var(--c-red-soft); color: var(--c-red); font-weight: 600; }

.nearby-rail {
  display: flex; gap: 10px; overflow-x: auto;
  scroll-snap-type: x mandatory; -webkit-overflow-scrolling: touch;
  padding-bottom: 4px;
}
.nearby-card {
  flex: 0 0 200px; scroll-snap-align: start;
  background: var(--c-bg); border: 1px solid var(--c-line); border-radius: 10px;
  padding: 10px 12px; cursor: pointer;
  transition: border-color var(--dur-1) var(--ease-standard), transform var(--dur-1) var(--ease-standard);
}
.nearby-card:hover { border-color: var(--c-red); transform: translateY(-2px); }
.n-theme {
  font-size: 10px; color: var(--c-gold); border: 1px solid var(--c-gold);
  border-radius: 4px; padding: 0 5px;
}
.n-title {
  font-size: 13px; margin: 6px 0 4px; color: var(--c-text); line-height: 1.4;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.n-meta { font-size: 11px; color: var(--c-text-soft); margin: 0; }
.n-why { font-size: 10px; color: var(--c-gold); display: block; margin-top: 6px; }

.nearby-empty { text-align: center; padding: 14px 0 6px; }
.nearby-empty p { margin: 0 0 4px; font-size: 14px; }
.nearby-empty .sub { font-size: 12px; color: var(--c-text-soft); margin-bottom: 12px; }
.nearby-empty .btn-mini-line { margin-left: 8px; }
</style>
