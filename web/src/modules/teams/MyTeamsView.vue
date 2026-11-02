<script setup>
/**
 * 我的队伍
 * ------------------------------------------------------------------
 * 存在理由：建完队/加入队伍后，「下次怎么回来」是实测里最容易被忽略的一环。
 * 组队大厅是市场，"我的队伍"是家。按管理关系分三段，比一锅粥的列表更快找到该管的事。
 */
import { ref, computed, onMounted } from 'vue'
import { Users, Plus, Crown, ShieldCheck, Hourglass, ArrowRight, Link2, Check } from 'lucide-vue-next'
import api from '../../services/api.js'
import { useAuthStore } from '../../stores/auth.js'

const auth = useAuthStore()
const loading = ref(true)
const groups = ref({ leading: [], staffing: [], joined: [], pending: [] })
const copiedId = ref('')

const total = computed(() =>
  groups.value.leading.length + groups.value.staffing.length +
  groups.value.joined.length + groups.value.pending.length
)
const todoCount = computed(() =>
  groups.value.leading.length + groups.value.staffing.length
)

onMounted(async () => {
  await auth.waitReady?.()
  if (auth.isAuthed) {
    groups.value = await api.getMyTeams().catch(() => ({ leading: [], staffing: [], joined: [], pending: [] }))
  }
  loading.value = false
})

async function copyInvite(t) {
  const text = `来加入我们队「${t.name}」：${location.origin}/teams/${t.id}`
  try {
    await navigator.clipboard.writeText(text)
    copiedId.value = String(t.id)
    setTimeout(() => (copiedId.value = ''), 2000)
  } catch {
    window.prompt('复制这段发给同学：', text)
  }
}

const roleOf = (t) => (groups.value.leading.includes(t) ? 'leader' : groups.value.staffing.includes(t) ? 'co_leader' : 'member')
</script>

<template>
  <div class="container page">
    <div class="head">
      <h1 class="page-title">我的队伍</h1>
      <router-link to="/teams/new" class="new-btn"><Plus :size="15" />建一支</router-link>
    </div>
    <p class="sub">你参与的队伍都在这里。队长和副队长能看到入队申请与队伍设置。</p>

    <p v-if="!auth.isAuthed" class="card empty-card">
      登录后才能看到你加入的队伍。<router-link to="/login?redirect=/teams/mine">去登录 →</router-link>
    </p>
    <p v-else-if="loading" class="card empty-card">加载中…</p>
    <p v-else-if="!total" class="card empty-card">
      你还没有加入任何队伍。<br />
      <router-link to="/teams">去组队大厅看看</router-link>，或者
      <router-link to="/teams/new">自己建一支</router-link>。
    </p>

    <template v-else>
      <p v-if="todoCount" class="todo-hint">
        你是 {{ todoCount }} 支队伍的管理成员，记得看看有没有待审申请、公告要不要更新。
      </p>

      <section v-if="groups.leading.length" class="group">
        <h2 class="g-title"><Crown :size="15" />我当队长的（{{ groups.leading.length }}）</h2>
        <router-link v-for="t in groups.leading" :key="t.id" :to="`/teams/${t.id}`" class="tcard">
          <div class="t-main">
            <b>{{ t.name }}</b>
            <small>{{ t.school }} · {{ t.memberCount }}/{{ t.maxMembers }} 人 · {{ t.status }}</small>
          </div>
          <button class="inv" @click.prevent="copyInvite(t)">
            <Check v-if="copiedId === String(t.id)" :size="13" />
            <Link2 v-else :size="13" />
            {{ copiedId === String(t.id) ? '已复制' : '邀请' }}
          </button>
          <ArrowRight :size="15" class="arrow" />
        </router-link>
      </section>

      <section v-if="groups.staffing.length" class="group">
        <h2 class="g-title"><ShieldCheck :size="15" />我当副队长的（{{ groups.staffing.length }}）</h2>
        <router-link v-for="t in groups.staffing" :key="t.id" :to="`/teams/${t.id}`" class="tcard">
          <div class="t-main">
            <b>{{ t.name }}</b>
            <small>{{ t.school }} · {{ t.memberCount }}/{{ t.maxMembers }} 人 · {{ t.status }}</small>
          </div>
          <ArrowRight :size="15" class="arrow" />
        </router-link>
      </section>

      <section v-if="groups.joined.length" class="group">
        <h2 class="g-title"><Users :size="15" />我在队里（{{ groups.joined.length }}）</h2>
        <router-link v-for="t in groups.joined" :key="t.id" :to="`/teams/${t.id}`" class="tcard">
          <div class="t-main">
            <b>{{ t.name }}</b>
            <small>{{ t.school }} · 队长 {{ t.leader }} · {{ t.status }}</small>
          </div>
          <ArrowRight :size="15" class="arrow" />
        </router-link>
      </section>

      <section v-if="groups.pending.length" class="group">
        <h2 class="g-title"><Hourglass :size="15" />等待确认（{{ groups.pending.length }}）</h2>
        <router-link v-for="t in groups.pending" :key="t.id" :to="`/teams/${t.id}`" class="tcard muted">
          <div class="t-main">
            <b>{{ t.name }}</b>
            <small>已提交申请，队长确认后可进队</small>
          </div>
          <ArrowRight :size="15" class="arrow" />
        </router-link>
      </section>
    </template>
  </div>
</template>

<style scoped>
.page { padding-top: 24px; padding-bottom: 40px; max-width: 760px; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.page-title { font-size: 24px; margin: 0; }
.new-btn {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 8px 14px; border-radius: 999px; background: var(--c-red); color: #fff; font-size: 13.5px;
}
.new-btn:hover { background: var(--c-red-dark); color: #fff; text-decoration: none; }
.sub { font-size: 13px; color: var(--c-text-soft); margin: 8px 0 16px; line-height: 1.6; }
.empty-card { text-align: center; color: var(--c-text-soft); line-height: 2; font-size: 14px; }
.todo-hint {
  font-size: 12.5px; color: #8A5F1B; background: rgba(200,135,58,.12);
  border-radius: 8px; padding: 9px 12px; margin: 0 0 14px; line-height: 1.6;
}
.group { margin-bottom: 20px; }
.g-title {
  display: flex; align-items: center; gap: 6px;
  font-size: 13.5px; color: var(--c-text-soft); font-weight: 600;
  margin: 0 0 8px; letter-spacing: .02em;
}
.g-title svg { color: var(--c-red); }
.tcard {
  display: flex; align-items: center; gap: 10px;
  background: var(--c-card); border: 1px solid var(--c-line); border-radius: 12px;
  padding: 13px 14px; margin-bottom: 8px; color: var(--c-text);
  transition: border-color .16s, transform .16s;
}
.tcard:hover { border-color: var(--ink-5); text-decoration: none; }
.tcard:active { transform: scale(.995); }
.tcard.muted { background: var(--c-bg); }
.t-main { flex: 1; min-width: 0; }
.t-main b { display: block; font-size: 15px; }
.t-main small { display: block; font-size: 12px; color: var(--c-text-soft); margin-top: 3px; }
.inv {
  display: inline-flex; align-items: center; gap: 3px; flex: none;
  font-size: 12px; padding: 5px 9px; border-radius: 7px;
  border: 1px solid var(--c-line); background: var(--c-card); color: var(--c-text-soft); cursor: pointer;
}
.arrow { color: var(--ink-4); flex: none; }
</style>
