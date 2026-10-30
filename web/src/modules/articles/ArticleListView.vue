<script setup>
import { ref, computed, onMounted, onUnmounted, nextTick, watch } from 'vue'
import { Inbox } from 'lucide-vue-next'
import api from '../../services/api.js'
import bus from '../../utils/bus.js'
import Skeleton from '../../components/Skeleton.vue'
import { midSrc, thumbSrcset } from '../../utils/image-variants.js'
import { useReloadCurrent } from '../../utils/useReloadCurrent.js'

const list = ref([])
const total = ref(0)
const page = ref(1)
const size = 6
const loading = ref(true)
const loadingMore = ref(false)
const category = ref('')
const keyword = ref('')
const keywordInput = ref('')

// 移动端（<1024px）触底自动加载；桌面宽屏保留分页按钮
const isNarrow = ref(false)
const sentinel = ref(null)
let observer = null

// 分类从数据动态聚合；数据缺失/请求失败时回退静态兜底列表
const categories = ref(['调研纪实', '志愿服务', '成果转化'])

async function loadCategories() {
  try {
    const res = await api.getArticles({ page: 1, size: 100 })
    const set = [...new Set((res.list || []).map((a) => a.category).filter(Boolean))]
    if (set.length) categories.value = set
  } catch {
    /* 保留兜底列表 */
  }
}

/** 拉取第 p 页；append=false 重置列表（首屏/筛选/搜索），append=true 追加（无限滚动） */
async function fetchPage(p, append = false) {
  if (append) loadingMore.value = true
  else loading.value = true
  try {
    const res = await api.getArticles({
      page: p,
      size,
      category: category.value,
      keyword: keyword.value
    })
    list.value = append ? list.value.concat(res.list) : res.list
    total.value = res.total
    page.value = p
  } catch {
    // 此前没有 catch：断网/接口异常时 loading 永卡 true，整页死在骨架屏
    bus.emit('notify', '加载失败，请检查网络后重试')
  } finally {
    loading.value = false
    loadingMore.value = false
  }
}

function setCategory(c) {
  category.value = category.value === c ? '' : c
  fetchPage(1)
}

function search() {
  keyword.value = keywordInput.value.trim()
  fetchPage(1)
}

function prevPage() {
  if (page.value > 1) fetchPage(page.value - 1)
}
function nextPage() {
  if (page.value * size < total.value) fetchPage(page.value + 1)
}

const hasMore = computed(() => page.value * size < total.value)

function setupObserver() {
  if (!('IntersectionObserver' in window)) return
  observer = new IntersectionObserver((entries) => {
    if (!entries[0].isIntersecting) return
    if (!isNarrow.value) return
    if (loading.value || loadingMore.value) return
    if (!hasMore.value) return
    fetchPage(page.value + 1, true)
  }, { rootMargin: '240px' })
  if (sentinel.value) observer.observe(sentinel.value)
}

// sentinel 受 v-if(hasMore) 控制会被销毁重建（如筛选后结果集变化）；
// observer 仍盯着已 detach 的旧元素会导致触底加载永久失效——跟随 ref 重新 observe
watch(sentinel, (el, old) => {
  if (!observer) return
  if (old) observer.unobserve(old)
  if (el) observer.observe(el)
})

/** 「有新内容」气泡与筛选共用的重载入口：回到第一页 */
function load() {
  page.value = 1
  return fetchPage(1)
}
useReloadCurrent(load)
onMounted(async () => {
  isNarrow.value = window.innerWidth < 1024
  await loadCategories()
  await fetchPage(1)
  await nextTick()
  setupObserver()
})
onUnmounted(() => { if (observer) observer.disconnect() })
</script>

<template>
  <div class="container page">
    <h1 class="page-title">实践动态</h1>

    <!-- 筛选与搜索 -->
    <div class="toolbar">
      <div class="cats">
        <button
          class="cat-btn"
          :class="{ on: category === '' }"
          @click="setCategory('')"
        >全部</button>
        <button
          v-for="c in categories"
          :key="c"
          class="cat-btn"
          :class="{ on: category === c }"
          @click="setCategory(c)"
        >{{ c }}</button>
      </div>
      <div class="search">
        <input v-model="keywordInput" placeholder="搜索标题 / 摘要…" @keyup.enter="search" />
        <button class="btn" @click="search">搜索</button>
      </div>
    </div>

    <div v-if="loading" class="article-list" aria-hidden="true">
      <div v-for="i in 3" :key="i" class="card article-skel">
        <div class="cover"><Skeleton height="100%" radius="0" /></div>
        <div class="meta">
          <Skeleton height="12px" width="90px" />
          <Skeleton height="12px" width="60px" />
        </div>
        <Skeleton height="18px" style="margin: 10px 0" />
        <Skeleton :rows="2" height="12px" />
      </div>
    </div>
    <div v-else-if="list.length === 0" class="card empty-state">
      <Inbox :size="44" :stroke-width="1.2" class="empty-icon" />
      <h2>暂无符合条件的实践动态</h2>
      <p>换个分类或关键词试试，也欢迎到「交流社区」分享你的实践。</p>
    </div>

    <div v-else class="article-list">
      <router-link
        v-for="a in list"
        :key="a.id"
        :to="`/articles/${a.id}`"
        class="card article-item"
      >
        <!-- 封面：有首图则显示缩略图，无图留分类标签 -->
        <div class="cover">
          <!-- 分档图：工具层按 cover 解析 400w/800w 档并给 srcset；非画廊图自动回退原图 -->
          <img
            v-if="a.cover"
            :src="midSrc(a.cover)"
            :srcset="thumbSrcset(a.cover)"
            sizes="(max-width: 720px) 92vw, 360px"
            :alt="a.title"
            loading="lazy"
            decoding="async"
          />
          <span v-else>{{ a.category }}</span>
        </div>
        <div class="meta">
          <span class="date">{{ a.date }}</span>
          <span class="tag">{{ a.category }}</span>
        </div>
        <h2 class="title">{{ a.title }}</h2>
        <p class="summary">{{ a.summary }}</p>
        <div class="foot">
          <span class="author">{{ a.author }}</span>
          <span v-for="t in a.tags.slice(0, 3)" :key="t" class="tag">#{{ t }}</span>
        </div>
      </router-link>
    </div>

    <!-- 无限滚动哨兵（窄屏触底自动加载下一批；桌面宽屏走下方分页按钮） -->
    <div v-if="!loading && hasMore && isNarrow" ref="sentinel" class="sentinel" aria-hidden="true"></div>
    <p v-if="loadingMore" class="loading-more">正在加载更多…</p>

    <!-- 分页（桌面宽屏保留；窄屏隐藏，改由 IntersectionObserver 自动加载） -->
    <div v-if="total > size" class="pager">
      <button class="btn btn-ghost" :disabled="page === 1" @click="prevPage">上一页</button>
      <span class="pager-info">第 {{ page }} 页 / 共 {{ Math.ceil(total / size) }} 页</span>
      <button
        class="btn btn-ghost"
        :disabled="page * size >= total"
        @click="nextPage"
      >下一页</button>
    </div>
  </div>
</template>

<style scoped>
.page { padding-top: 28px; }
.page-title { font-size: var(--fs-display); font-weight: 800; margin: 0 0 var(--sp-4); letter-spacing: 1px; }
.toolbar {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 18px;
}
.cats { display: flex; flex-wrap: wrap; gap: 8px; }
.cat-btn {
  border: 1px solid var(--c-line);
  background: var(--c-card);
  border-radius: 999px;
  padding: 5px 14px;
  cursor: pointer;
  color: var(--c-text-soft);
}
.cat-btn.on { background: var(--c-red); border-color: var(--c-red); color: #fff; }
.search { display: flex; gap: 8px; }
.search input {
  flex: 1;
  padding: 9px 12px;
  border: 1px solid var(--c-line);
  border-radius: 8px;
  font-size: 14px;
}
.article-list { display: grid; grid-template-columns: 1fr; gap: 14px; }
.article-item {
  color: var(--c-text); display: block; padding: 0; overflow: hidden;
  transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
}
.article-item:hover {
  text-decoration: none;
  border-color: var(--c-red);
  transform: translateY(-2px);
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.10);
}
.cover {
  height: 160px;
  display: flex; align-items: center; justify-content: center;
  font-size: 14px; color: #fff; letter-spacing: 2px;
  background: var(--c-green);
  overflow: hidden;
}
.cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
.article-item .meta, .article-item .title, .article-item .summary, .article-item .foot { margin-left: 16px; margin-right: 16px; }
@media (min-width: 1024px) {
  .article-list { grid-template-columns: repeat(3, 1fr); }
}
.meta { display: flex; align-items: center; gap: 10px; }
.date { font-size: 12px; color: var(--c-text-soft); }
.title { font-size: 18px; margin: 8px 0; }
.summary { font-size: 14px; color: var(--c-text-soft); margin: 0 0 10px; }
.foot { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.author { font-size: 12px; color: var(--c-text-soft); margin-right: 6px; }
.pager {
  display: none;
  align-items: center;
  justify-content: center;
  gap: 14px;
  margin: 24px 0;
}
.pager-info { font-size: 13px; color: var(--c-text-soft); }
@media (min-width: 1024px) {
  .pager { display: flex; }
}
.sentinel { height: 1px; }
.loading-more { text-align: center; font-size: 13px; color: var(--c-text-soft); padding: 12px 0 24px; }
</style>
