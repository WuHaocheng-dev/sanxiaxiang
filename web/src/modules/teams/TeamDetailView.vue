<script setup>
import { ref, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Lightbulb, Check, UserPlus, UserCheck, MessageCircle } from 'lucide-vue-next'
import api from '../../services/api.js'

const route = useRoute()
const router = useRouter()
const team = ref(null)
const loading = ref(true)
const joined = ref(false)
const joining = ref(false)
const consultText = ref('')
const consultTicket = ref('')
const following = ref(false)
const followPulse = ref(false)

onMounted(async () => {
  team.value = await api.getTeam(route.params.id)
  joined.value = api.isJoined(route.params.id)
  if (team.value) {
    following.value = await api.isFollowing({ name: team.value.name, school: team.value.school })
  }
  loading.value = false
})

async function toggleFollow() {
  const res = await api.toggleFollow({ name: team.value.name, school: team.value.school })
  following.value = res.following
  followPulse.value = true
  setTimeout(() => (followPulse.value = false), 350)
}

function dmLeader() {
  router.push({ path: '/messages', query: { team: team.value.name } })
}

const statusLabel = (t) => (t.status === 'active' ? '招募中' : t.status)
const displayRegion = (t) => `${t.provinceName || t.province || ''} ${t.cityName || t.city || ''}`.trim()

async function join() {
  if (joined.value || joining.value) return
  joining.value = true
  const res = await api.joinTeam(team.value.id)
  joining.value = false
  if (!res?.ok) {
    ticket.value = res?.message || '加入失败，请稍后重试'
    setTimeout(() => (ticket.value = ''), 3200)
    return
  }
  joined.value = true
  ticket.value = res.message
  setTimeout(() => (ticket.value = ''), 2600)
}
const ticket = ref('')

async function sendConsult() {
  if (!consultText.value.trim()) return
  const res = await api.consultTeam(team.value.id, consultText.value.trim())
  consultTicket.value = `已受理 · 单号 ${res.ticket}，队长/过来人会尽快回复你。`
  consultText.value = ''
}
</script>

<template>
  <div class="container page">
    <router-link to="/teams" class="back">← 返回组队大厅</router-link>

    <p v-if="loading" class="card state-line">加载中…</p>
    <div v-else-if="!team" class="card state-line">
      没有找到这支队伍，它可能已撤下。<br />
      <router-link to="/teams">回组队大厅看看 →</router-link>
    </div>

    <template v-else>
      <div class="card hero-card">
        <div class="hero-top">
          <h1 class="team-name">{{ team.name }}</h1>
          <span class="status-line">{{ statusLabel(team) }}</span>
        </div>
        <p class="meta">{{ team.school }} · {{ displayRegion(team) }} · {{ team.season }}</p>
        <div class="themes">
          <span v-for="th in team.themes" :key="th" class="tag">{{ th }}</span>
        </div>
        <p class="intro">{{ team.intro }}</p>
        <div class="hero-actions">
          <button
            class="follow-btn"
            :class="{ on: following, pulse: followPulse }"
            @click="toggleFollow"
          >
            <UserCheck v-if="following" :size="15" />
            <UserPlus v-else :size="15" />
            {{ following ? '已关注' : '关注' }}
          </button>
          <button class="dm-btn" @click="dmLeader">
            <MessageCircle :size="15" />私信队长
          </button>
        </div>
      </div>

      <!-- 过来人可咨询（已结项队伍专属状态位） -->
      <div v-if="team.status === '已结项'" class="card consult-card">
        <h2><Lightbulb :size="17" class="h-ic" />过来人可咨询</h2>
        <p class="consult-desc">这支队伍已结项，队员愿意以过来人的身份回答你的选题、调研方法问题。留言即可，平台不做审批。</p>
        <textarea
          v-model="consultText"
          class="big-textarea"
          rows="3"
          placeholder="例如：想请教你们皮影口述史的选题是怎么定的？"
        />
        <div class="consult-actions">
          <button class="btn btn-ghost" :disabled="!consultText.trim()" @click="sendConsult">发送咨询</button>
          <span v-if="consultTicket" class="ticket">{{ consultTicket }}</span>
        </div>
      </div>

      <div class="card">
        <h2 class="block-title">成员名单（{{ team.members.length }}）</h2>
        <ul class="member-list">
          <li v-for="(m, i) in team.members" :key="i">
            <span class="avatar">{{ m.name.slice(0, 1) }}</span>
            <span class="m-name">{{ m.name }}</span>
            <span class="m-role">{{ m.role }}</span>
          </li>
        </ul>
      </div>

      <!-- 移动端拇指热区：固定底部主操作 -->
      <div class="thumb-bar">
        <button
          class="btn thumb-btn"
          v-if="!joined"
          :disabled="joining || team.status === '已满员' || team.status === '已结项'"
          @click="join"
        >{{ joining ? '发送中…' : '申请加入这支队伍' }}</button>
        <button v-else class="btn thumb-btn" disabled><Check :size="14" />申请已发送</button>
      </div>
    </template>

    <transition name="fade">
      <div v-if="ticket" class="toast">{{ ticket }}</div>
    </transition>
  </div>
</template>

<style scoped>
.page { padding-top: 20px; padding-bottom: 96px; }
.back { font-size: 14px; }
.state-line { text-align: center; color: var(--c-text-soft); margin-top: 16px; line-height: 2; }

.hero-card { margin-top: 12px; }
.hero-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.team-name { font-size: 22px; margin: 0; }
.status-line {
  flex-shrink: 0; font-size: 12px; padding: 3px 10px; border-radius: 4px;
  color: #fff; background: var(--c-green);
}
.meta { font-size: 13px; color: var(--c-text-soft); margin: 8px 0; }
.themes { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.intro { font-size: 15px; margin: 0; }
/* 关注 / 私信：跟队关系的第一落点。关注按钮用描边转实底表达"已关注"，
   点一下有个短促回弹（pulse），比 toast 更轻。 */
.hero-actions { display: flex; gap: 10px; margin-top: 14px; }
.follow-btn, .dm-btn {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 8px 16px; border-radius: 10px; font-size: 14px; cursor: pointer;
  border: 1px solid var(--c-line); background: var(--c-card); color: var(--c-text);
}
.follow-btn { border-color: var(--c-green); color: var(--c-green); font-weight: 600; }
.follow-btn.on { background: var(--c-green); color: #fff; }
.follow-btn.pulse { animation: follow-pop 0.32s ease; }
@keyframes follow-pop { 45% { transform: scale(1.08); } }
.dm-btn:hover { border-color: var(--c-green); color: var(--c-green); }
@media (prefers-reduced-motion: reduce) { .follow-btn.pulse { animation: none; } }

.consult-card { margin-top: 14px; border-color: var(--c-gold); }
.consult-card h2 { font-size: 17px; margin: 0 0 6px; display: flex; align-items: center; gap: 6px; }
.consult-card h2 svg { color: var(--c-gold); flex: none; }
.consult-desc { font-size: 13px; color: var(--c-text-soft); margin: 0 0 12px; }
.big-textarea {
  width: 100%; font-size: 16px; padding: 10px 12px; min-height: 88px;
  border: 1px solid var(--c-line); border-radius: 8px; resize: vertical;
}
.consult-actions { display: flex; align-items: center; gap: 12px; margin-top: 10px; flex-wrap: wrap; }
.consult-actions .btn { min-height: 44px; }
.ticket { font-size: 13px; color: var(--c-green); }

.block-title { font-size: 17px; margin: 0 0 12px; }
.member-list { list-style: none; margin: 0; padding: 0; }
.member-list li {
  display: flex; align-items: center; gap: 10px; padding: 10px 0;
  border-bottom: 1px solid var(--c-line); min-height: 44px;
}
.member-list li:last-child { border-bottom: none; }
.avatar {
  width: 36px; height: 36px; border-radius: 50%; background: var(--c-bg);
  display: inline-flex; align-items: center; justify-content: center;
  color: var(--c-red); font-weight: 600;
}
.m-name { flex: 1; font-size: 15px; }
.m-role { font-size: 12px; color: var(--c-text-soft); }

/* 拇指热区：仅移动端固定底部 */
.thumb-bar {
  position: fixed; left: 0; right: 0; bottom: 0;
  background: var(--c-card); border-top: 1px solid var(--c-line);
  padding: 10px 16px calc(10px + env(safe-area-inset-bottom));
  display: block; z-index: 150;
}
.thumb-btn { width: 100%; min-height: 48px; font-size: 16px; }

.toast {
  position: fixed; left: 50%; bottom: 120px; transform: translateX(-50%);
  background: var(--c-text); color: #fff; padding: 10px 18px; border-radius: 999px;
  font-size: 14px; z-index: 200; max-width: 86vw; text-align: center;
}
.fade-enter-active, .fade-leave-active { transition: opacity 0.25s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

@media (min-width: 1024px) {
  .thumb-bar { position: static; margin-top: 16px; border: none; padding: 0; }
  .thumb-btn { width: auto; padding: 12px 32px; }
  .page { padding-bottom: 24px; }
}
</style>
