<script setup>
/**
 * 通知中心：被回复 / 被点赞 / @提及 / 举报处理结果。
 * 进入即加载并全部标记已读（红点由列表页加载时统计）。
 */
import { ref, onMounted } from 'vue'
import { MessageCircle, ThumbsUp, AtSign, ShieldCheck, Bell } from 'lucide-vue-next'
import api from '../../services/api.js'
import ToastHost from './components/ToastHost.vue'

const list = ref([])
const loading = ref(true)

// 通知类型 → lucide 线性图标组件
const ICONS = { reply: MessageCircle, like: ThumbsUp, mention: AtSign, report: ShieldCheck }

async function load() {
  loading.value = true
  const rows = await api.getNotifications()
  list.value = Array.isArray(rows) ? rows : []
  await api.markNotificationsRead()
  loading.value = false
}
onMounted(load)
</script>

<template>
  <div class="container page">
    <router-link to="/forum" class="back">← 返回社区</router-link>
    <h1 class="page-title">通知中心</h1>

    <p v-if="loading" class="card state">加载中…</p>
    <p v-else-if="list.length === 0" class="card state">暂无通知。有人回复、点赞或提到你时，会出现在这里。</p>

    <div v-else class="notif-list">
      <div v-for="n in list" :key="n.id" class="card notif">
        <span class="icon">
          <component :is="ICONS[n.type] || Bell" :size="18" :stroke-width="1.5" />
        </span>
        <div class="body">
          <p class="text">{{ n.text }}</p>
          <span class="date">{{ n.date }}</span>
        </div>
        <span v-if="!n.read" class="dot" aria-label="未读"></span>
      </div>
    </div>
    <ToastHost />
  </div>
</template>

<style scoped>
.page { padding-top: 24px; padding-bottom: 48px; max-width: 720px; }
.back { font-size: 14px; }
.page-title { font-size: 22px; margin: 10px 0 16px; }
.state { color: var(--c-text-soft); text-align: center; padding: 28px 16px; }
.notif-list { display: flex; flex-direction: column; gap: 10px; }
.notif { display: flex; align-items: flex-start; gap: 12px; padding: 14px 16px; }
.icon {
  width: 38px; height: 38px; flex: none;
  display: flex; align-items: center; justify-content: center;
  background: rgba(46, 90, 67, 0.08);
  border-radius: 50%;
  font-size: 16px;
}
.body { flex: 1; }
.text { margin: 0; font-size: 14px; line-height: 1.6; }
.date { font-size: 12px; color: var(--c-text-soft); }
.dot {
  width: 9px; height: 9px; border-radius: 50%;
  background: var(--c-red); margin-top: 8px; flex: none;
}
</style>
