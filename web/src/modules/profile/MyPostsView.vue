<script setup>
/**
 * 我的投稿：帖子 + 实践档案的提交记录与审核状态。
 * - 未登录：展示登录面板
 * - 状态徽章：待审核（金）/ 已发布（绿）/ 未通过（红，展示驳回理由）
 */
import { ref, onMounted } from 'vue'
import api from '../../services/api.js'
import { useAuthStore } from '../../stores/auth.js'
import AuthPanel from '../../components/AuthPanel.vue'
import bus from '../../utils/bus.js'

const auth = useAuthStore()
const items = ref([])
const loading = ref(true)
const errMsg = ref('')

const badge = (s) => {
  if (s === 'published' || s === 'open') return { text: '已发布', cls: 'ok' }
  if (s === 'rejected' || s === 'closed') return { text: '未通过', cls: 'bad' }
  return { text: '待审核', cls: 'wait' }
}

async function load() {
  loading.value = true
  errMsg.value = ''
  try {
    items.value = await api.getMySubmissions()
  } catch (e) {
    errMsg.value = e?.message || '加载失败，请稍后重试'
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  // 等待首次会话探测完成（auth.ready 是布尔状态不是 Promise，直接 await 会立即返回）
  await auth.waitReady()
  if (auth.isAuthed) await load()
  else loading.value = false
})
</script>

<template>
  <div class="container page">
    <router-link to="/profile" class="back">← 返回个人中心</router-link>
    <h1 class="page-title">我的投稿</h1>
    <p class="page-note">社区动态发布后立即公开；实践档案提交后进入审核队列，通常 24 小时内处理，驳回会给出理由，修改后可重新提交。</p>

    <div v-if="!auth.isAuthed" class="card login-card">
      <AuthPanel @done="load" />
    </div>

    <template v-else>
      <p v-if="loading" class="card state-line">加载中…</p>
      <p v-else-if="errMsg" class="card state-line">{{ errMsg }}</p>
      <p v-else-if="items.length === 0" class="card state-line">
        还没有投稿。<router-link to="/forum/new" class="go-link">去发第一篇 →</router-link>
      </p>

      <div v-else class="list">
        <div v-for="it in items" :key="it.kind + '-' + it.id" class="card item">
          <div class="item-head">
            <span class="kind-tag">{{ it.kindLabel }}</span>
            <span class="badge" :class="badge(it.status).cls">{{ badge(it.status).text }}</span>
            <span class="date">{{ it.date }}</span>
          </div>
          <p class="item-title">{{ it.title }}</p>
          <!-- 实践档案新列：字段缺失则整行不渲染，不报错 -->
          <div v-if="it.kind === 'practice'" class="practice-fields">
            <p v-if="it.teamName" class="pf-line">团队：{{ it.teamName }}</p>
            <p v-if="it.summary" class="pf-line">摘要：{{ it.summary }}</p>
            <p v-if="it.region || it.startDate || it.endDate" class="pf-line">
              地区：{{ it.region || '—' }} · {{ it.startDate || '—' }} ~ {{ it.endDate || '—' }}
            </p>
            <p v-if="it.duration || it.headcount" class="pf-line">时长：{{ it.duration || '—' }} · 人数：{{ it.headcount || '—' }}</p>
            <p v-if="Array.isArray(it.outputs) && it.outputs.length" class="pf-line">成果：{{ it.outputs.join('、') }}</p>
            <p v-if="Array.isArray(it.pitfalls) && it.pitfalls.length" class="pf-line">踩坑：{{ it.pitfalls.join('、') }}</p>
            <p v-if="it.contact" class="pf-line">联系方式：{{ it.contact }}</p>
          </div>
          <div v-if="it.images && it.images.length" class="pics">
            <img v-for="(src, i) in it.images.slice(0, 3)" :key="i" :src="src" alt="" loading="lazy" />
            <span v-if="it.images.length > 3" class="more">+{{ it.images.length - 3 }}</span>
          </div>
          <p v-if="badge(it.status).cls === 'bad' && it.reviewNote" class="reject-note">
            驳回理由：{{ it.reviewNote }}
          </p>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.page { padding-top: 20px; padding-bottom: 32px; }
.back { font-size: 14px; }
.page-title { font-size: 24px; margin: 10px 0 6px; }
.page-note { font-size: 13px; color: var(--c-text-soft); line-height: 1.7; margin: 0 0 16px; }
.login-card { padding: 20px; }
.state-line { text-align: center; color: var(--c-text-soft); padding: 24px 0; }
.go-link { color: var(--c-red); font-weight: 600; }

.list { display: flex; flex-direction: column; gap: 12px; }
.item { padding: 16px 18px; }
.item-head { display: flex; align-items: center; gap: 8px; }
.kind-tag {
  font-size: 12px; padding: 3px 10px; border-radius: 4px;
  color: var(--c-green); background: rgba(46, 90, 67, 0.08);
}
.badge { font-size: 12px; padding: 3px 10px; border-radius: 999px; }
.badge.wait { color: #8a5a12; background: rgba(232, 163, 61, 0.16); }
.badge.ok { color: var(--c-green); background: rgba(46, 90, 67, 0.1); }
.badge.bad { color: var(--c-red); background: rgba(200, 16, 46, 0.08); }
.date { margin-left: auto; font-size: 12px; color: var(--c-text-soft); }
.item-title { font-size: 15px; font-weight: 600; margin: 8px 0 4px; }
.pics { display: flex; gap: 6px; align-items: center; margin-top: 6px; }
.pics img {
  width: 64px; height: 64px; object-fit: cover; border-radius: 6px; border: 1px solid var(--c-line);
}
.more { font-size: 13px; color: var(--c-text-soft); }
.reject-note {
  font-size: 13px; color: var(--c-red); background: rgba(200, 16, 46, 0.06);
  border-radius: 6px; padding: 8px 10px; margin: 8px 0 0; line-height: 1.6;
}
.practice-fields { margin: 6px 0 0; }
.pf-line { font-size: 13px; color: var(--c-text-soft); margin: 2px 0; line-height: 1.6; }
</style>
