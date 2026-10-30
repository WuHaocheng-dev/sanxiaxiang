<script setup>
/**
 * 资料库 + 模板库：分类标签页 + 关键词搜索 + type 徽章 + 下载卡片。
 * 无真实文件时显示「联系管理员获取」占位；实践类资料附季节标注。
 * 移动端单列信息流卡片，>=1024px 三列网格。
 */
import { Leaf } from 'lucide-vue-next'
import { ref, computed, onMounted } from 'vue'
import api from '../../services/api.js'

const categories = ref([])
const list = ref([])
const loading = ref(true)
const activeCat = ref('全部')
const keyword = ref('')
const keywordInput = ref('')
const season = ref('')

async function load() {
  loading.value = true
  const [cats, rows] = await Promise.all([
    api.getResourceCategories(),
    api.getResources()
  ])
  categories.value = ['全部', ...(Array.isArray(cats) ? cats.map((c) => c.name) : [])]
  list.value = Array.isArray(rows) ? rows : []
  season.value = api.seasonLabel()
  loading.value = false
}
onMounted(load)

/** 当前关键词过滤 + 分类过滤后的卡片 */
const filtered = computed(() => {
  const kw = keyword.value.trim()
  return list.value.filter((item) => {
    const cat = api.categorizeResource(item)
    if (activeCat.value !== '全部' && cat !== activeCat.value) return false
    if (!kw) return true
    const hay = [item.title, item.desc, item.type, ...(item.tags || [])].filter(Boolean).join(' ')
    return hay.includes(kw)
  })
})

function badgeOf(item) {
  return api.TYPE_BADGE[item.type] || '资料'
}
function search() {
  keyword.value = keywordInput.value
}
/** 是否属于实践类资料（用于季节标注） */
function isPractice(item) {
  const hay = [item.title, item.desc, ...(item.tags || [])].join(' ')
  return /实践|调研|访谈|安全|申报/.test(hay)
}
</script>

<template>
  <div class="container page">
    <h1 class="page-title">资料库</h1>
    <p class="sub">申报模板 · 推文模板 · 新闻稿模板 · 调研报告 · 安全方案，各团队直接取用。</p>

    <!-- 分类标签页 -->
    <div class="tabs">
      <button
        v-for="c in categories"
        :key="c"
        class="tab"
        :class="{ on: activeCat === c }"
        @click="activeCat = c"
      >{{ c }}</button>
    </div>

    <!-- 搜索 -->
    <div class="search">
      <input v-model="keywordInput" placeholder="搜索资料标题 / 标签…" @keyup.enter="search" />
      <button class="btn" @click="search">搜索</button>
    </div>

    <p v-if="loading" class="card state">加载中…</p>
    <p v-else-if="filtered.length === 0" class="card state">暂无符合条件的资料。</p>

    <!-- 资料卡片网格 -->
    <div v-else class="grid">
      <div v-for="item in filtered" :key="item.id" class="card res-card">
        <div class="badges">
          <span class="b b-type">{{ badgeOf(item) }}</span>
          <span v-if="isPractice(item)" class="b b-season"><Leaf :size="11" />{{ season }}</span>
        </div>
        <h2 class="title">{{ item.title }}</h2>
        <p class="desc">{{ item.desc || '暂无简介。' }}</p>
        <div class="tags">
          <span v-for="t in (item.tags || [])" :key="t" class="tag">{{ t }}</span>
        </div>
        <div class="foot">
          <span class="size">{{ item.size || '' }}</span>
          <a
            v-if="item.download"
            class="btn dl"
            :href="item.download"
            :download="item.file || true"
          >下载</a>
          <span v-else class="contact">联系管理员获取</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.page { padding-top: 24px; padding-bottom: 48px; }
.page-title { font-size: 24px; margin: 0 0 6px; }
.sub { font-size: 14px; color: var(--c-text-soft); margin: 0 0 16px; }

.tabs { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
.tab {
  border: 1px solid var(--c-line);
  background: var(--c-card);
  border-radius: 999px;
  padding: 8px 16px;
  min-height: 44px;
  cursor: pointer;
  color: var(--c-text-soft);
  font-size: 14px;
}
.tab.on { background: var(--c-green); border-color: var(--c-green); color: #fff; }

.search { display: flex; gap: 8px; margin-bottom: 18px; }
.search input {
  flex: 1;
  min-height: 44px;
  padding: 9px 14px;
  border: 1px solid var(--c-line);
  border-radius: 8px;
  font-size: 14px;
  background: var(--c-card);
}

.state { color: var(--c-text-soft); text-align: center; padding: 28px 16px; }

.grid { display: grid; gap: 14px; grid-template-columns: 1fr; }
.res-card { padding: 18px; display: flex; flex-direction: column; }
.badges { display: flex; gap: 6px; margin-bottom: 10px; flex-wrap: wrap; }
.b { display: inline-flex; align-items: center; gap: 3px; font-size: 11.5px; padding: 2px 8px; border-radius: 4px; font-weight: 500; }
.b-type { color: #fff; background: var(--c-green); }
.b-season { color: #8a5a12; background: rgba(232, 163, 61, 0.18); }
.title { font-size: 17px; margin: 0 0 8px; line-height: 1.4; }
.desc { font-size: 14px; color: var(--c-text-soft); margin: 0 0 12px; flex: 1; }
.tags { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 12px; }
.foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.size { font-size: 12px; color: var(--c-text-soft); }
.dl { padding: 8px 20px; min-height: 40px; font-size: 14px; }
.contact { font-size: 13px; color: var(--c-text-soft); border: 1px dashed var(--c-line); border-radius: 999px; padding: 6px 14px; }

@media (min-width: 768px) {
  .grid { grid-template-columns: 1fr 1fr; }
}
@media (min-width: 1024px) {
  .grid { grid-template-columns: 1fr 1fr 1fr; }
}
</style>
