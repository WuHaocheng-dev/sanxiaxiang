<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { Image as ImageIcon } from 'lucide-vue-next'
import api from '../../services/api.js'
import Lightbox from './components/Lightbox.vue'
import { useReloadCurrent } from '../../utils/useReloadCurrent.js'

const all = ref([])
const categories = ref([])
const category = ref('')
const loading = ref(true)
const lbIndex = ref(-1)

// ---------- 数据加载 ----------
async function load() {
  loading.value = true
  const [list, cats] = await Promise.all([api.getGallery(), api.getGalleryCategories()])
  all.value = Array.isArray(list) ? list : []
  categories.value = Array.isArray(cats) ? cats : []
  loading.value = false
}
useReloadCurrent(load)
onMounted(load)

const filtered = computed(() =>
  category.value ? all.value.filter((i) => i.category === category.value) : all.value
)

function setCategory(c) {
  category.value = category.value === c ? '' : c
}
function openLightbox(i) {
  lbIndex.value = i
}

// ---------- 分档图变体：逻辑收口到 utils/image-variants.js，全站共用 ----------
import { thumbSrc as listSrcOf, thumbSrcset as listSrcsetOf, fullSrc as lightboxSrcOf } from '../../utils/image-variants.js'
function listSrc(item) {
  return listSrcOf(item.image, item.thumb || item.image)
}
function listSrcset(item) {
  return listSrcsetOf(item.image)
}
function lightboxSrc(item) {
  return lightboxSrcOf(item.image)
}
function onImgLoad(e) {
  const img = e.target
  img.classList.add('loaded')
  /* 横幅/全景图（如“群服务中”合影）按 4:3 居中裁会把顶部横幅切掉，
     焦点放到上沿，优先保住横幅与人物头部。1.75 是常见手机横幅的起点。 */
  if (img.naturalWidth > img.naturalHeight * 1.75) img.classList.add('is-pano')
}
function onImgError(e) {
  e.target.classList.add('is-broken')
}

// ---------- IntersectionObserver：卡片进入视口淡入 ----------
const cardEls = ref([])
let io = null
onMounted(() => {
  io = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add('in')
          io.unobserve(e.target)
        }
      })
    },
    { rootMargin: '0px 0px -40px 0px' }
  )
})
onUnmounted(() => io && io.disconnect())
function bindCard(el) {
  if (el && io) io.observe(el)
}

// ---------- 下拉刷新（触控阈值 80px） ----------
const pull = ref(0)
const pulling = ref(false)
let startY = 0
function onTouchStart(e) {
  if (window.scrollY <= 0) {
    startY = e.touches[0].clientY
    pulling.value = true
  }
}
function onTouchMove(e) {
  if (!pulling.value) return
  const dy = e.touches[0].clientY - startY
  if (dy > 0 && window.scrollY <= 0) pull.value = Math.min(dy * 0.5, 90)
}
async function onTouchEnd() {
  if (pull.value >= 80) {
    pull.value = 40
    await load()
  }
  pull.value = 0
  pulling.value = false
}
</script>

<template>
  <div class="gallery-page" @touchstart="onTouchStart" @touchmove="onTouchMove" @touchend="onTouchEnd">
    <!-- 下拉刷新指示器 -->
    <div class="ptr" :style="{ height: pull + 'px' }">
      <span v-if="pull > 0">{{ pull >= 80 ? '松开刷新…' : '下拉刷新…' }}</span>
    </div>

    <!-- 沉浸式头部 -->
    <header class="hero">
      <div class="container hero-inner">
        <h1 class="hero-title">成果展厅</h1>
        <p class="hero-sub">镜头里的三下乡：界石铺的红、苹果园的绿、志愿队伍的暖</p>
        <div class="hero-stats">
          <div class="hs"><b>{{ all.length }}</b><span>幅影像</span></div>
          <div class="hs-divider"></div>
          <div class="hs"><b>{{ categories.length }}</b><span>个分类</span></div>
        </div>
      </div>
    </header>

    <div class="container body">
      <!-- 分类筛选（触控区 ≥44px） -->
      <div class="chips">
        <button class="chip" :class="{ on: category === '' }" @click="setCategory('')">全部</button>
        <button
          v-for="c in categories"
          :key="c"
          class="chip"
          :class="{ on: category === c }"
          @click="setCategory(c)"
        >{{ c }}</button>
      </div>

      <p v-if="loading" class="card state">展厅加载中…</p>
      <p v-else-if="filtered.length === 0" class="card state">
        展厅内容整理中，敬请期待。（图片可下拉刷新重试）
      </p>

      <!-- 信息流卡片网格：移动单列，桌面多列 -->
      <div v-else class="grid">
        <button
          v-for="(item, i) in filtered"
          :key="item.id"
          :ref="bindCard"
          class="card cell fade"
          @click="openLightbox(i)"
        >
          <div class="cover">
            <!-- 占位层常驻：图片没到/加载失败时露出来的是“待补图”，
                 而不是一块让人以为坏掉的纯绿。 -->
            <div class="cover-ph" aria-hidden="true">
              <ImageIcon :size="38" :stroke-width="1.1" />
            </div>
            <img
              v-if="item.thumb || item.image"
              :src="listSrc(item)"
              :srcset="listSrcset(item)"
              sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
              :alt="item.title"
              loading="lazy"
              @load="onImgLoad"
              @error="onImgError"
            />
          </div>
          <div class="cell-body">
            <div class="cell-meta">
              <span class="tag">{{ item.category || '影像' }}</span>
              <span class="cell-date">{{ item.date }}</span>
            </div>
            <h2 class="cell-title">{{ item.title }}</h2>
            <p v-if="item.caption" class="cell-cap">{{ item.caption }}</p>
          </div>
        </button>
      </div>
    </div>

    <Lightbox v-model:index="lbIndex" :list="filtered" :src-of="lightboxSrc" />
  </div>
</template>

<style scoped>
.gallery-page { min-height: 60vh; }
.ptr {
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  color: var(--c-text-soft);
}
/* 原来的红→绿对角渐变是这一页最"土"的地方：红绿在暗部混成脏褐，
   而且大面积高饱和红会压掉页面上所有其它颜色。
   改成同色相深酒红 + 顶部柔光 + 45° 细纹，读起来像印刷卡纸而不是塑料渐变。 */
.hero {
  position: relative;
  overflow: hidden;
  isolation: isolate;
  color: #fff;
  padding: 52px 0 58px;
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
.hero::after {
  content: '';
  position: absolute;
  left: 0; right: 0; bottom: 0;
  height: 1px;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.22), transparent);
}
.hero-inner { position: relative; z-index: 1; }
/* 中文标题字距一松就散，3px 是"横幅标语"的排法，不是界面的排法 */
.hero-title { font-size: 27px; margin: 0 0 10px; letter-spacing: 0.5px; font-weight: 600; }
.hero-sub { font-size: 14px; opacity: 0.88; margin: 0 0 22px; }
.hero-stats {
  display: inline-flex;
  align-items: center;
  gap: 18px;
  background: rgba(255, 255, 255, 0.12);
  border-radius: 999px;
  padding: 8px 24px;
}
.hs { display: flex; align-items: baseline; gap: 6px; font-size: 13px; }
.hs b { font-size: 22px; color: var(--c-gold); }
.hs-divider { width: 1px; height: 18px; background: rgba(255, 255, 255, 0.35); }

.body { padding-top: 20px; }
.chips { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 18px; }
.chip {
  min-height: 44px;
  border: 1px solid var(--c-line);
  background: var(--c-card);
  border-radius: 999px;
  padding: 8px 18px;
  cursor: pointer;
  color: var(--c-text-soft);
  font-size: 14px;
}
.chip.on { background: var(--c-red); border-color: var(--c-red); color: #fff; }

.state { text-align: center; color: var(--c-text-soft); }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(var(--grid-min, 240px), 1fr)); gap: 14px; }

/* 整卡可点：重置 button 样式 */
.cell {
  text-align: left;
  cursor: pointer;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--c-line);
}
.cell:hover { border-color: var(--c-red); }
.cover {
  aspect-ratio: 4 / 3;
  position: relative;
  overflow: hidden;
  isolation: isolate;
  /* 红→绿对角渐变在中式配色里很容易显土，改成同色相的三段绿：落点更沉，
     和白卡片的对比也更稳。占位状态下再叠细斜纹与图标，读作"待补图"而不是"出错"。 */
  background: linear-gradient(150deg, #2B5340 0%, #3A6A50 52%, #4F7C60 100%);
}
.cover img {
  position: absolute;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  opacity: 0;
  transition: opacity 0.4s;
}
.cover img.loaded { opacity: 1; }
.cover img.is-pano { object-position: center top; }
.cover img.is-broken { display: none; }
.cover-ph {
  position: absolute;
  inset: 0;
  display: flex; align-items: center; justify-content: center;
  overflow: hidden;
  color: rgba(255, 255, 255, 0.45);
  background-image:
    /* 极淡的等高线：读作“梯田/山野”，不是一块报错的绿幕 */
    repeating-radial-gradient(120% 90% at 50% 118%, transparent 0 17px, rgba(255, 255, 255, 0.055) 17px 18px),
    repeating-linear-gradient(45deg, rgba(255, 255, 255, 0.04) 0 1px, transparent 1px 9px);
}
.cell-body { padding: 14px 16px 16px; }
.cell-meta { display: flex; align-items: center; justify-content: space-between; }
.cell-date { font-size: 12px; color: var(--c-text-soft); }
.cell-title { font-size: 16px; margin: 8px 0 4px; color: var(--c-text); }
.cell-cap { font-size: 13px; color: var(--c-text-soft); margin: 0; }

.fade { opacity: 0; transform: translateY(14px); transition: opacity 0.45s, transform 0.45s; }
.fade.in { opacity: 1; transform: none; }
</style>
