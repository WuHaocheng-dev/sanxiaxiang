<script setup>
import { ref, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import api from '../../services/api.js'
import Skeleton from '../../components/Skeleton.vue'

const route = useRoute()
const article = ref(null)
const notFound = ref(false)

async function load(id) {
  article.value = await api.getArticle(id)
  notFound.value = !article.value
}

onMounted(() => load(route.params.id))
watch(() => route.params.id, (id) => load(id))
</script>

<template>
  <div class="container page">
    <router-link to="/articles" class="back">← 返回实践动态</router-link>

    <div v-if="notFound" class="card">
      <h2>未找到该动态</h2>
      <p>它可能已被删除，或链接有误。</p>
    </div>

    <article v-else-if="article" class="card detail">
      <h1 class="title">{{ article.title }}</h1>
      <div class="meta">
        <span>{{ article.date }}</span>
        <span>作者：{{ article.author }}</span>
        <span class="tag">{{ article.category }}</span>
      </div>
      <div class="tags">
        <span v-for="t in article.tags" :key="t" class="tag">#{{ t }}</span>
      </div>
      <div class="content">
        <p v-for="(para, i) in article.content.split('\n')" :key="i">{{ para }}</p>
      </div>
      <p class="source">来源：{{ article.source }}</p>
    </article>

    <div v-else class="card detail">
      <Skeleton height="28px" width="70%" style="margin-bottom: 16px" />
      <Skeleton height="14px" width="40%" style="margin-bottom: 20px" />
      <Skeleton :rows="6" height="15px" gap="14px" />
    </div>
  </div>
</template>

<style scoped>
.page { padding-top: 28px; max-width: 820px; }
.back { font-size: 14px; }
.detail { margin-top: 14px; padding: 28px; }
.title { font-size: 24px; margin: 0 0 12px; }
.meta { font-size: 13px; color: var(--c-text-soft); display: flex; gap: 14px; flex-wrap: wrap; align-items: center; }
.tags { margin: 10px 0 4px; }
.content { margin-top: 16px; font-size: 15px; }
.source { margin-top: 24px; font-size: 12px; color: var(--c-text-soft); border-top: 1px solid var(--c-line); padding-top: 12px; }
</style>
