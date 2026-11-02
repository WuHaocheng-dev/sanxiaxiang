<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Lightbulb, Check, UserPlus, UserCheck, MessageCircle, Link2, Crown, UserMinus, Loader2 } from 'lucide-vue-next'
import api from '../../services/api.js'
import { useAuthStore } from '../../stores/auth.js'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const team = ref(null)
const loading = ref(true)
const joined = ref(false)
const joining = ref(false)
const myRole = ref(null)
const busyMember = ref('')
const consultText = ref('')
const consultTicket = ref('')
const following = ref(false)
const followPulse = ref(false)
const inviteCopied = ref(false)

const isLeader = computed(() => myRole.value === 'leader')
const isMember = computed(() => Boolean(myRole.value))
const inviteLink = computed(() =>
  typeof location !== 'undefined' ? `${location.origin}/teams/${route.params.id}` : ''
)
const roleLabel = (r) => ({ leader: '队长', co_leader: '副队长', member: '队员' }[r] || '队员')

onMounted(async () => {
  await load()
  loading.value = false
})

async function load() {
  team.value = await api.getTeam(route.params.id)
  if (!team.value) return
  myRole.value = await api.myRoleIn(route.params.id).catch(() => null)
  joined.value = Boolean(myRole.value) || api.isJoined(route.params.id)
  following.value = await api.isFollowing({ name: team.value.name, school: team.value.school })
}

async function copyInvite() {
  const text = `来加入我们队「${team.value.name}」：${inviteLink.value}`
  try {
    await navigator.clipboard.writeText(text)
    inviteCopied.value = true
    setTimeout(() => (inviteCopied.value = false), 2200)
  } catch {
    // 非安全上下文 / 拒绝授权时退回手动复制
    window.prompt('复制这段发给同学：', text)
  }
}

async function changeRole(member, role) {
  if (busyMember.value) return
  busyMember.value = member.userId
  const res = await api.setMemberRole(team.value.id, member.userId, role)
  busyMember.value = ''
  if (!res?.ok) {
    ticket.value = res?.message || '操作失败'
    setTimeout(() => (ticket.value = ''), 3000)
    return
  }
  await load()
}

async function removeMember(member) {
  if (busyMember.value) return
  if (!window.confirm(`把「${member.name}」移出队伍？`)) return
  busyMember.value = member.userId
  const res = await api.removeMember(team.value.id, member.userId)
  busyMember.value = ''
  if (!res?.ok) {
    ticket.value = res?.message || '操作失败'
    setTimeout(() => (ticket.value = ''), 3000)
    return
  }
  await load()
}

async function leave() {
  if (!window.confirm('确认退出这支队伍？')) return
  const res = await api.leaveTeam(team.value.id)
  if (!res?.ok) {
    ticket.value = res?.message || '退出失败'
    setTimeout(() => (ticket.value = ''), 3200)
    return
  }
  joined.value = false
  myRole.value = null
  await load()
  ticket.value = '已退出队伍'
  setTimeout(() => (ticket.value = ''), 2600)
}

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
  myRole.value = 'member'
  ticket.value = res.message
  setTimeout(() => (ticket.value = ''), 2600)
  load()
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

      <!-- 队长专属：邀请队友。同队的人「聚不到一起」多半是不知道入口，
           把链接直接做成可复制的按钮，比让他们自己找队伍页更有效。 -->
      <div v-if="isLeader" class="card invite-card">
        <h2 class="block-title"><Link2 :size="16" class="h-ic" />邀请队友</h2>
        <p class="invite-tip">把链接发到班群或宿舍群，同学点进来就能看到队伍信息并加入，不用你手动拉人。</p>
        <div class="invite-row">
          <input class="invite-input" :value="inviteLink" readonly @focus="$event.target.select()" />
          <button class="btn invite-btn" @click="copyInvite">
            <Check v-if="inviteCopied" :size="14" />{{ inviteCopied ? '已复制' : '复制' }}
          </button>
        </div>
      </div>

      <div class="card">
        <h2 class="block-title">成员名单（{{ team.members.length }}<template v-if="team.maxMembers"> / 限 {{ team.maxMembers }} 人</template>）</h2>
        <ul class="member-list">
          <li v-for="m in team.members" :key="m.userId || m.name">
            <span class="avatar">
              <img v-if="m.avatar" :src="m.avatar" alt="" />
              <template v-else>{{ m.name.slice(0, 1) }}</template>
            </span>
            <span class="m-name">{{ m.name }}</span>
            <span class="m-role" :class="{ 'm-leader': m.rawRole === 'leader' }">
              <Crown v-if="m.rawRole === 'leader'" :size="12" />{{ m.role }}
            </span>
            <span v-if="isLeader && m.rawRole !== 'leader'" class="m-ops">
              <button
                class="mini-btn"
                :disabled="busyMember === m.userId"
                @click="changeRole(m, m.rawRole === 'co_leader' ? 'member' : 'co_leader')"
              >{{ m.rawRole === 'co_leader' ? '取消副队' : '设为副队' }}</button>
              <button class="mini-btn danger" :disabled="busyMember === m.userId" @click="removeMember(m)">
                <UserMinus :size="12" />移出
              </button>
            </span>
          </li>
        </ul>
        <p v-if="!team.members.length" class="empty-members">还没有队员，把上面的邀请链接发出去吧。</p>
      </div>

      <!-- 移动端拇指热区：固定底部主操作 -->
      <div class="thumb-bar">
        <template v-if="isLeader">
          <button class="btn thumb-btn" @click="copyInvite">
            <Link2 :size="14" />{{ inviteCopied ? '链接已复制' : '邀请队友' }}
          </button>
        </template>
        <template v-else-if="isMember">
          <button class="btn thumb-btn ghost" @click="leave"><UserMinus :size="14" />退出队伍</button>
        </template>
        <template v-else>
          <button
            class="btn thumb-btn"
            :disabled="joining || team.status === '已满员' || team.status === '已结项'"
            @click="join"
          >{{ joining ? '发送中…' : '加入这支队伍' }}</button>
        </template>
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
.invite-card { border: 1px dashed var(--c-red); }
.invite-tip { font-size: 13px; color: var(--c-text-soft); margin: 0 0 10px; line-height: 1.6; }
.invite-row { display: flex; gap: 8px; }
.invite-input {
  flex: 1; min-width: 0; border: 1px solid var(--c-line); border-radius: 8px;
  padding: 9px 10px; font-size: 12.5px; color: var(--c-text-soft); background: var(--c-fill);
}
.invite-btn { flex-shrink: 0; display: inline-flex; align-items: center; gap: 4px; }
.m-leader { color: var(--c-red); font-weight: 600; }
.m-ops { margin-left: auto; display: flex; gap: 6px; }
.mini-btn {
  display: inline-flex; align-items: center; gap: 3px;
  font-size: 12px; padding: 4px 8px; border-radius: 6px;
  border: 1px solid var(--c-line); background: var(--c-card); color: var(--c-text-soft); cursor: pointer;
}
.mini-btn.danger { color: var(--c-red); border-color: var(--c-red-soft); }
.empty-members { font-size: 13px; color: var(--c-text-mute); margin: 8px 0 0; }
.thumb-btn.ghost { background: var(--c-card); color: var(--c-text-soft); border: 1px solid var(--c-line); }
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
