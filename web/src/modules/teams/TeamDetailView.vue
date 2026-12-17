<script setup>
/**
 * 队伍详情 / 队内管理页
 * ------------------------------------------------------------------
 * 权限可见性是本页第一原则：队员看不到「移出」「转让」按钮，
 * 不是靠点了才报错。所有写操作仍由数据库 RPC 二次校验（前端隐藏只是体验）。
 *
 * 角色：leader（队长，唯一）> co_leader（副队长）> member（队员）> pending（待审）
 * 队长能做的 6 件事，都在本页有明确入口：
 *   邀请队友 / 审批入队 / 设副队长 / 移出成员 / 转让队长 / 解散队伍
 * 副队长：审批入队、移出普通队员、发布公告
 * 队员：看公告、看队友、退出
 */
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Lightbulb, Check, UserPlus, UserCheck, MessageCircle, Link2, Crown, UserMinus,
  Settings2, Megaphone, ShieldCheck, AlertTriangle, Trash2, ArrowLeft, Clock,
  Share2, ChevronDown, Pencil, Sparkles
} from 'lucide-vue-next'
import api from '../../services/api.js'
import { useAuthStore } from '../../stores/auth.js'
import haptics from '../../utils/haptics.js'
import { track } from '../../utils/track.js'
import UserCard from '../../components/UserCard.vue'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const team = ref(null)
const loading = ref(true)
const joining = ref(false)
const myRole = ref(null)
const busy = ref('')
const toast = ref('')
const openMember = ref('')
const following = ref(false)
const followPulse = ref(false)
const inviteCopied = ref(false)

/* 用户卡片：点头像/昵称看队友是谁、联系方式（@click.stop 防止触发成员行的展开操作） */
const ucOpen = ref(false)
const ucUser = ref({})
function openMemberCard(m) {
  ucUser.value = {
    userId: m.userId || '',
    name: nameOf(m),
    team: team.value?.name || '',
    avatar: m.avatar || ''
  }
  ucOpen.value = true
}

/* 加入申请：走审批的队伍需要写一句「我是谁、能做什么」 */
const joinSheet = ref(false)
const joinNote = ref('')

/* 设置区 */
const settingsOpen = ref(false)
const editOpen = ref(false)
const editForm = ref({ name: '', intro: '', announcement: '', maxMembers: 12, contact: '', joinPolicy: 'open' })
const disbandOpen = ref(false)
const disbandText = ref('')

const isLeader = computed(() => myRole.value === 'leader')
const isStaff = computed(() => myRole.value === 'leader' || myRole.value === 'co_leader')
const isPending = computed(() => myRole.value === 'pending')
const isMember = computed(() => ['leader', 'co_leader', 'member'].includes(myRole.value))
const myId = computed(() => auth.user?.id || null)
const inviteLink = computed(() =>
  typeof location !== 'undefined'
    ? `${location.origin}/teams/${route.params.id}?ref=team-${route.params.id}`
    : ''
)
const roleLabel = (r) => ({ leader: '队长', co_leader: '副队长', member: '队员' }[r] || '队员')
const shareText = computed(() =>
  team.value ? `【${team.value.name}】正在招人：${team.value.school} · ${team.value.themes.join(' / ')}\n${inviteLink.value}` : ''
)
const canJoin = computed(() =>
  !isMember.value && !isPending.value && team.value &&
  team.value.status !== '已满员' && team.value.status !== '已结项' &&
  team.value.memberCount < team.value.maxMembers
)

onMounted(async () => {
  await load()
  loading.value = false
})

async function load() {
  team.value = await api.getTeam(route.params.id)
  if (!team.value) return
  myRole.value = await api.myRoleIn(route.params.id).catch(() => null)
  following.value = await api.isFollowing({ name: team.value.name, school: team.value.school }).catch(() => false)
  editForm.value = {
    name: team.value.name,
    intro: team.value.intro,
    announcement: team.value.announcement || '',
    maxMembers: team.value.maxMembers,
    contact: team.value.contact || '',
    joinPolicy: team.value.joinPolicy
  }
}

function say(msg, ms = 2800) {
  toast.value = msg
  setTimeout(() => { if (toast.value === msg) toast.value = '' }, ms)
}

/* ---------------- 邀请与分享 ---------------- */
async function copyInvite() {
  const text = shareText.value
  try {
    await navigator.clipboard.writeText(text)
    inviteCopied.value = true
    haptics.tap()
    track('team_share', { teamId: route.params.id, share: 'copy' })
    setTimeout(() => (inviteCopied.value = false), 2200)
  } catch {
    window.prompt('复制这段发给同学：', text)
  }
}
/** 系统分享（微信/QQ 内置浏览器会直接拉起分享面板），不支持时退回复制 */
async function shareNative() {
  if (navigator.share) {
    try {
      await navigator.share({ title: team.value.name, text: shareText.value, url: inviteLink.value })
      track('team_share', { teamId: route.params.id, share: 'native' })
      return
    } catch { /* 用户取消或平台不允许，走复制 */ }
  }
  copyInvite()
}

/* ---------------- 加入 ---------------- */
async function startJoin() {
  if (team.value.joinPolicy === 'approval') {
    joinSheet.value = true
    return
  }
  await doJoin()
}
async function doJoin() {
  if (joining.value) return
  joining.value = true
  const res = await api.joinTeam(team.value.id, joinNote.value)
  joining.value = false
  joinSheet.value = false
  if (!res?.ok) {
    say(res?.message || '加入失败，请稍后重试', 3600)
    return
  }
  joinNote.value = ''
  track('team_join_apply', { teamId: team.value.id, type: team.value.joinPolicy })
  await load()
  say(res.message || '已提交')
}

/* ---------------- 成员操作 ---------------- */
function toggleMember(m) {
  if (!isStaff.value || m.rawRole === 'leader' || m.userId === myId.value) return
  openMember.value = openMember.value === String(m.userId) ? '' : String(m.userId)
}

async function changeRole(m, role) {
  if (busy.value) return
  busy.value = m.userId
  const res = await api.setMemberRole(team.value.id, m.userId, role)
  busy.value = ''
  openMember.value = ''
  if (!res?.ok) return say(res?.message || '操作失败', 3600)
  await load()
  say(res.message)
}

async function removeMember(m) {
  if (busy.value) return
  if (!window.confirm(`把「${m.name}」移出队伍？他会收到结果，但历史贡献不会保留在成员名单里。`)) return
  busy.value = m.userId
  const res = await api.removeMember(team.value.id, m.userId)
  busy.value = ''
  openMember.value = ''
  if (!res?.ok) return say(res?.message || '操作失败', 3600)
  await load()
  say(res.message)
}

/* ---------------- 转让队长 ---------------- */
async function transferTo(m) {
  if (!isLeader.value || busy.value) return
  const ok = window.confirm(
    `把队长转给「${m.name}」？\n\n转让后：\n· 他将拥有审批入队、任免副队长、解散队伍的权限\n· 你会变成普通队员，不能再管理这支队伍\n· 此操作在页面上不可撤销，只能请新队长再转回给你`
  )
  if (!ok) return
  busy.value = m.userId
  const res = await api.transferLeader(team.value.id, m.userId)
  busy.value = ''
  openMember.value = ''
  if (!res?.ok) return say(res?.message || '转让失败', 3600)
  await load()
  say(res.message, 3600)
}

/* ---------------- 审批 ---------------- */
async function review(m, approve) {
  if (busy.value) return
  busy.value = String(m.id)
  const res = await api.reviewJoin(m.id, approve)
  busy.value = ''
  if (!res?.ok) return say(res?.message || '操作失败', 3600)
  await load()
  say(res.message)
}

/* ---------------- 设置 ---------------- */
async function saveInfo() {
  const patch = { ...editForm.value }
  if (!String(patch.name).trim()) return say('队名不能为空')
  busy.value = 'save'
  const res = await api.updateTeamInfo(team.value.id, patch)
  busy.value = ''
  if (!res?.ok) return say(res?.message || '保存失败', 3600)
  editOpen.value = false
  await load()
  say('已保存')
}
async function setJoinPolicy(v) {
  const res = await api.updateTeamInfo(team.value.id, { joinPolicy: v })
  if (!res?.ok) return say(res?.message || '修改失败', 3600)
  await load()
  say(v === 'approval' ? '已改为「申请制」：新人需你确认才能进队' : '已改为「直接加入」')
}
async function disband() {
  if (disbandText.value.trim() !== team.value.name.trim()) {
    return say('队名不一致，已取消')
  }
  busy.value = 'disband'
  const res = await api.disbandTeam(team.value.id)
  busy.value = ''
  if (!res?.ok) return say(res?.message || '解散失败', 3600)
  router.replace('/teams')
}

async function leave() {
  if (!window.confirm('确认退出这支队伍？退出后重新加入需要队长再次确认。')) return
  const res = await api.leaveTeam(team.value.id)
  if (!res?.ok) return say(res?.message || '退出失败', 3600)
  await load()
  say(res.message)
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

/**
 * 联系队长（分流减压）：主路径是弹队长卡片 → 换微信/QQ 去站外聊；
 * 卡片里也保留「站内私信」作为次要方式。找不到队长（旧数据）或自己就是队长时，
 * 退回原来的私信路径，不让按钮失效。
 */
function contactLeader() {
  const leader = (team.value?.members || []).find((m) => m.rawRole === 'leader')
  if (!leader || !leader.userId || leader.userId === myId.value) {
    dmLeader()
    return
  }
  openMemberCard(leader)
}

/* 过来人咨询 */
const consultText = ref('')
const consultTicket = ref('')
async function sendConsult() {
  if (!consultText.value.trim()) return
  const res = await api.consultTeam(team.value.id, consultText.value.trim())
  consultTicket.value = `已受理 · 单号 ${res.ticket}，队长/过来人会尽快回复你。`
  consultText.value = ''
}

const statusLabel = (t) => (t.status === 'active' ? '招募中' : t.status)
const displayRegion = (t) => `${t.provinceName || t.province || ''} ${t.cityName || t.city || ''}`.trim()
/* 三项都可能为空，逐一过滤后拼接，避免页面上出现孤零零的 "· ·" */
const metaLine = computed(() =>
  [team.value?.school, displayRegion(team.value || {}), team.value?.season].filter(Boolean).join(' · ')
)
const initial = (n) => String(n || '队').slice(0, 1)
/* 名单里的名字统一做过脱敏，本人那一行要还原成自己的昵称，否则会以为自己被改名了 */
const nameOf = (m) =>
  m.userId && m.userId === myId.value ? (auth.profile?.nickname || m.name) : m.name
</script>

<template>
  <div class="container page">
    <button class="back-link" @click="router.back()"><ArrowLeft :size="15" />返回组队大厅</button>

    <p v-if="loading" class="card state-line">加载中…</p>
    <div v-else-if="!team" class="card state-line">
      没有找到这支队伍，它可能已解散。<br />
      <router-link to="/teams">回组队大厅看看 →</router-link>
    </div>

    <template v-else>
      <!-- ============ 队伍名片 ============ -->
      <section class="card hero-card">
        <div class="hero-top">
          <h1 class="team-name">
            {{ team.name }}
            <span v-if="team.isDemo" class="seal team-demo" title="示例数据，用于展示队伍档案样式">示例</span>
          </h1>
          <span class="status-pill" :class="{ full: team.status === '已满员', done: team.status === '已结项' }">
            {{ statusLabel(team) }}
          </span>
        </div>
        <p v-if="metaLine" class="meta">{{ metaLine }}</p>
        <div class="themes">
          <template v-for="th in team.themes" :key="th">
            <span v-if="th" class="tag">{{ th }}</span>
          </template>
        </div>
        <p class="intro">{{ team.intro }}</p>

        <!-- 招人缺口：写清「缺什么人」，比「欢迎加入」有用一百倍 -->
        <div v-if="team.skillNeeds?.length" class="needs">
          <span class="needs-label">缺</span>
          <span v-for="s in team.skillNeeds" :key="s" class="need-chip">{{ s }}</span>
        </div>

        <div class="hero-actions">
          <button class="ghost-btn" :class="{ on: following, pulse: followPulse }" @click="toggleFollow">
            <UserCheck v-if="following" :size="15" />
            <UserPlus v-else :size="15" />
            {{ following ? '已关注' : '关注' }}
          </button>
          <button class="ghost-btn" @click="contactLeader"><MessageCircle :size="15" />联系队长</button>
          <button class="ghost-btn" @click="shareNative"><Share2 :size="15" />分享</button>
        </div>
      </section>

      <!-- ============ 队内公告 ============ -->
      <section v-if="team.announcement" class="card notice-card">
        <h2 class="block-title"><Megaphone :size="16" class="ic-red" />队内公告</h2>
        <p class="notice-body">{{ team.announcement }}</p>
        <button v-if="isStaff" class="mini-link" @click="editOpen = true; settingsOpen = true">
          <Pencil :size="12" />修改公告
        </button>
      </section>

      <!-- ============ 待审申请（仅管理者可见） ============ -->
      <section v-if="isStaff && team.pendingMembers.length" class="card pending-card">
        <h2 class="block-title">
          <Clock :size="16" class="ic-gold" />入队申请
          <span class="count-dot">{{ team.pendingMembers.length }}</span>
        </h2>
        <p class="pending-tip">通过后对方立即能看到队内公告与队友联系方式。</p>
        <ul class="member-list">
          <li v-for="m in team.pendingMembers" :key="m.id" class="pending-item">
            <button class="avatar as-btn" :aria-label="`查看 ${nameOf(m)} 的资料`" @click="openMemberCard(m)">
              <img v-if="m.avatar" :src="m.avatar" alt="" />
              <template v-else>{{ initial(nameOf(m)) }}</template>
            </button>
            <div class="p-body">
              <b class="m-name clickable" @click="openMemberCard(m)">{{ nameOf(m) }}</b>
              <small v-if="m.note" class="p-note">{{ m.note }}</small>
              <small v-else class="p-note mute">没有留言 · {{ m.joinedAt }} 申请</small>
            </div>
            <div class="p-ops">
              <button class="mini-btn ok" :disabled="busy === String(m.id)" @click="review(m, true)">
                <Check :size="12" />通过
              </button>
              <button class="mini-btn" :disabled="busy === String(m.id)" @click="review(m, false)">拒绝</button>
            </div>
          </li>
        </ul>
      </section>

      <!-- ============ 等待队长的状态条 ============ -->
      <section v-if="isPending" class="card wait-card">
        <Clock :size="18" />
        <div>
          <b>申请已提交，等队长确认</b>
          <p>你可以先把这支队伍分享给同去的同学，或者私信队长补充你的情况。</p>
        </div>
      </section>

      <!-- ============ 邀请队友 ============ -->
      <section v-if="isStaff" class="card invite-card">
        <h2 class="block-title"><Link2 :size="16" class="ic-red" />邀请队友</h2>
        <p class="invite-tip">
          发给班群或宿舍群，同学点开就能看到队伍信息。
          <template v-if="team.joinPolicy === 'approval'">现在加入需要你确认。</template>
        </p>
        <div class="invite-row">
          <input class="invite-input" :value="inviteLink" readonly @focus="$event.target.select()" />
          <button class="btn invite-btn" @click="copyInvite">
            <Check v-if="inviteCopied" :size="14" />{{ inviteCopied ? '已复制' : '复制' }}
          </button>
        </div>
        <button class="share-wide" @click="shareNative"><Share2 :size="15" />分享到微信 / QQ</button>
      </section>

      <!-- ============ 成员名单 ============ -->
      <section class="card">
        <h2 class="block-title">
          队伍成员
          <span class="m-count">{{ team.memberCount }}<template v-if="team.maxMembers"> / {{ team.maxMembers }}</template></span>
        </h2>
        <ul class="member-list">
          <li
            v-for="m in team.members"
            :key="m.userId || m.name"
            :class="{ expandable: isStaff && m.rawRole !== 'leader' && m.userId !== myId }"
            @click="toggleMember(m)"
          >
            <div class="m-row">
              <button class="avatar as-btn" :class="{ lead: m.rawRole === 'leader' }" :aria-label="`查看 ${nameOf(m)} 的资料`" @click.stop="openMemberCard(m)">
                <img v-if="m.avatar" :src="m.avatar" alt="" />
                <template v-else>{{ initial(nameOf(m)) }}</template>
              </button>
              <span class="m-name clickable" @click.stop="openMemberCard(m)">
                {{ nameOf(m) }}<i v-if="m.userId === myId" class="me">我</i>
              </span>
              <span class="m-role" :class="{ 'm-leader': m.rawRole === 'leader', 'm-co': m.rawRole === 'co_leader' }">
                <Crown v-if="m.rawRole === 'leader'" :size="12" />
                <ShieldCheck v-else-if="m.rawRole === 'co_leader'" :size="12" />
                {{ m.role }}
              </span>
              <ChevronDown
                v-if="isStaff && m.rawRole !== 'leader' && m.userId !== myId"
                :size="15"
                class="chev"
                :class="{ up: openMember === String(m.userId) }"
              />
            </div>

            <!-- 展开的操作区：一次只开一个，避免误点 -->
            <transition name="fold">
              <div v-if="openMember === String(m.userId)" class="m-ops">
                <template v-if="isLeader">
                  <button
                    class="op-btn"
                    :disabled="busy === m.userId"
                    @click.stop="changeRole(m, m.rawRole === 'co_leader' ? 'member' : 'co_leader')"
                  >
                    {{ m.rawRole === 'co_leader' ? '取消副队长' : '设为副队长' }}
                  </button>
                  <button class="op-btn danger" :disabled="busy === m.userId" @click.stop="removeMember(m)">
                    <UserMinus :size="13" />移出队伍
                  </button>
                  <button class="op-btn warn" :disabled="busy === m.userId" @click.stop="transferTo(m)">
                    <Crown :size="13" />转让队长
                  </button>
                </template>
                <template v-else>
                  <button
                    v-if="m.rawRole !== 'co_leader'"
                    class="op-btn danger"
                    :disabled="busy === m.userId"
                    @click.stop="removeMember(m)"
                  >
                    <UserMinus :size="13" />移出队伍
                  </button>
                  <span v-else class="op-hint">副队长只能由队长调整</span>
                </template>
              </div>
            </transition>
          </li>
        </ul>
        <p v-if="!team.members.length" class="empty-members">还没有队员，把上面的邀请链接发出去吧。</p>
        <p v-if="isStaff" class="role-legend">
          队长 = 你 · 副队长可审批入队、移出队员 · 队员可看公告与队友
        </p>
      </section>

      <!-- ============ 队伍设置（队长/副队长） ============ -->
      <section v-if="isStaff" class="card settings-card">
        <button class="settings-head" @click="settingsOpen = !settingsOpen">
          <Settings2 :size="16" />
          <span>队伍设置</span>
          <ChevronDown :size="16" class="chev" :class="{ up: settingsOpen }" />
        </button>

        <div v-if="settingsOpen" class="settings-body">
          <!-- 加入方式 -->
          <div class="set-row">
            <div class="set-text">
              <b>加入方式</b>
              <p>申请制适合要和陌生人协作的队伍；直接加入适合班级/社团内部组队。</p>
            </div>
            <div class="seg">
              <button :class="{ on: team.joinPolicy === 'open' }" @click="setJoinPolicy('open')">直接加入</button>
              <button :class="{ on: team.joinPolicy === 'approval' }" @click="setJoinPolicy('approval')">申请制</button>
            </div>
          </div>

          <!-- 编辑资料 -->
          <button class="wide-btn" @click="editOpen = !editOpen">
            <Pencil :size="14" />{{ editOpen ? '收起编辑' : '编辑队伍资料 / 公告' }}
          </button>

          <div v-if="editOpen" class="edit-form">
            <label class="field">
              <span class="label">队伍名称</span>
              <input v-model="editForm.name" maxlength="40" :disabled="!isLeader" />
              <small v-if="!isLeader" class="hint">只有队长能改队名</small>
            </label>
            <label class="field">
              <span class="label">队伍简介</span>
              <textarea v-model="editForm.intro" rows="4" maxlength="600" :disabled="!isLeader"></textarea>
            </label>
            <label v-if="isLeader" class="field">
              <span class="label">招募人数上限</span>
              <input v-model.number="editForm.maxMembers" type="number" min="1" max="60" />
            </label>
            <label v-if="isLeader" class="field">
              <span class="label">联系方式 <small>（队员可见）</small></span>
              <input v-model="editForm.contact" maxlength="40" placeholder="微信号 / QQ / 手机任一" />
            </label>
            <label class="field">
              <span class="label">队内公告 <small>（所有人可见）</small></span>
              <textarea
                v-model="editForm.announcement"
                rows="3"
                maxlength="500"
                placeholder="集合时间、装备清单、分工安排——写在这里，换个人也不会断档。"
              ></textarea>
            </label>
            <button class="save-btn" :disabled="busy === 'save'" @click="saveInfo">
              {{ busy === 'save' ? '保存中…' : '保存修改' }}
            </button>
          </div>

          <!-- 危险区 -->
          <div v-if="isLeader" class="danger-zone">
            <button v-if="!disbandOpen" class="wide-btn danger" @click="disbandOpen = true">
              <Trash2 :size="14" />解散这支队伍
            </button>
            <div v-else class="disband-box">
              <p class="danger-tip">
                <AlertTriangle :size="14" />
                解散后队伍信息与成员关系会全部删除，<b>无法恢复</b>。已发布的实践档案不受影响。
              </p>
              <label class="field">
                <span class="label">输入队名 <b>{{ team.name }}</b> 确认</span>
                <input v-model="disbandText" :placeholder="team.name" />
              </label>
              <div class="disband-ops">
                <button class="wide-btn" @click="disbandOpen = false; disbandText = ''">取消</button>
                <button class="wide-btn danger-solid" :disabled="busy === 'disband'" @click="disband">
                  {{ busy === 'disband' ? '解散中…' : '确认解散' }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- ============ 过来人咨询 ============ -->
      <section v-if="team.status === '已结项'" class="card consult-card">
        <h2><Lightbulb :size="17" class="h-ic" />过来人可咨询</h2>
        <p class="consult-desc">这支队伍已结项，队员愿意以过来人的身份回答你的选题、调研方法问题。留言即可，平台不做审批。</p>
        <textarea v-model="consultText" class="big-textarea" rows="3" placeholder="例如：想请教你们皮影口述史的选题是怎么定的？" />
        <div class="consult-actions">
          <button class="btn btn-ghost" :disabled="!consultText.trim()" @click="sendConsult">发送咨询</button>
          <span v-if="consultTicket" class="ticket">{{ consultTicket }}</span>
        </div>
      </section>

      <!-- ============ 底部拇指热区 ============ -->
      <div class="thumb-bar">
        <template v-if="isLeader">
          <button class="btn thumb-btn" @click="copyInvite">
            <Link2 :size="15" />{{ inviteCopied ? '链接已复制' : '邀请队友' }}
          </button>
        </template>
        <template v-else-if="isMember">
          <button class="btn thumb-btn ghost" @click="leave"><UserMinus :size="15" />退出队伍</button>
        </template>
        <template v-else-if="isPending">
          <button class="btn thumb-btn ghost" disabled><Clock :size="15" />等待队长确认</button>
        </template>
        <template v-else>
          <button class="btn thumb-btn" :disabled="joining || !canJoin" @click="startJoin">
            <Sparkles :size="15" />
            {{ joining ? '发送中…' : (canJoin ? (team.joinPolicy === 'approval' ? '申请加入' : '加入这支队伍') : '暂不可加入') }}
          </button>
        </template>
      </div>
    </template>

    <!-- 申请留言弹层 -->
    <transition name="fade">
      <div v-if="joinSheet" class="sheet-mask" @click.self="joinSheet = false">
        <div class="sheet">
          <h3>申请加入「{{ team.name }}」</h3>
          <p class="sheet-tip">队长会看到这段话。写清你的专业、能做什么、什么时候能到，通过率会高很多。</p>
          <textarea
            v-model="joinNote"
            rows="3"
            maxlength="120"
            placeholder="例：新闻专业大二，会拍会剪，7 月 10 日后可全程参与。"
          ></textarea>
          <div class="sheet-ops">
            <button class="wide-btn" @click="joinSheet = false">取消</button>
            <button class="wide-btn primary" :disabled="joining" @click="doJoin">
              {{ joining ? '提交中…' : '提交申请' }}
            </button>
          </div>
        </div>
      </div>
    </transition>

    <transition name="fade">
      <div v-if="toast" class="toast">{{ toast }}</div>
    </transition>

    <!-- 用户卡片：点头像/昵称弹出，看队友资料、换微信/QQ 联系 -->
    <UserCard
      v-model:open="ucOpen"
      :user-id="ucUser.userId"
      :name="ucUser.name"
      :team="ucUser.team"
      :avatar="ucUser.avatar"
    />
  </div>
</template>

<style scoped>
.page { padding-top: 16px; padding-bottom: 112px; }
.back-link {
  display: inline-flex; align-items: center; gap: 4px;
  background: none; border: 0; padding: 0 0 10px; cursor: pointer;
  color: var(--c-text-soft); font-size: 13px;
}
.back-link:hover { color: var(--c-text); }
.state-line { text-align: center; color: var(--c-text-soft); margin-top: 16px; line-height: 2; }

/* ---------- 名片 ---------- */
.hero-card { margin-top: 4px; }
.hero-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.team-name { font-size: 22px; margin: 0; line-height: 1.35; }
.team-demo { margin-left: 6px; vertical-align: 4px; font-size: 11.5px; }
.status-pill {
  flex-shrink: 0; font-size: 12px; padding: 3px 10px; border-radius: 999px;
  color: #fff; background: var(--c-green);
}
.status-pill.full { background: var(--c-gold); }
.status-pill.done { background: var(--ink-4); }
.meta { font-size: 13px; color: var(--c-text-soft); margin: 8px 0; }
.themes { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.intro { font-size: 15px; margin: 0; line-height: 1.75; }

.needs {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
  margin-top: 12px; padding: 10px 12px; border-radius: 10px;
  background: var(--c-red-soft);
}
.needs-label { font-size: 11.5px; color: var(--c-red); font-weight: 700; letter-spacing: .06em; }
.need-chip {
  font-size: 12.5px; color: var(--c-red); background: #fff;
  border: 1px solid rgba(200, 16, 46, .18); border-radius: 999px; padding: 2px 9px;
}

.hero-actions { display: flex; gap: 8px; margin-top: 14px; flex-wrap: wrap; }
.ghost-btn {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 8px 13px; border-radius: 10px; font-size: 13.5px; cursor: pointer;
  border: 1px solid var(--c-line); background: var(--c-card); color: var(--c-text-soft);
  min-height: 40px;
}
.ghost-btn:hover { border-color: var(--c-red); color: var(--c-red); }
.ghost-btn.on { border-color: var(--c-green); color: var(--c-green); font-weight: 600; }
.ghost-btn.pulse { animation: follow-pop .32s ease; }
@keyframes follow-pop { 45% { transform: scale(1.06); } }

.block-title { font-size: 16.5px; margin: 0 0 12px; display: flex; align-items: center; gap: 6px; }
.ic-red { color: var(--c-red); }
.ic-gold { color: var(--c-gold); }
.count-dot {
  min-width: 18px; height: 18px; border-radius: 9px; padding: 0 5px;
  background: var(--c-red); color: #fff; font-size: 11.5px; line-height: 18px; text-align: center;
}

/* ---------- 公告 ---------- */
.notice-card { border-left: 3px solid var(--c-red); }
.notice-body { font-size: 14.5px; line-height: 1.8; margin: 0; white-space: pre-wrap; color: var(--ink-2); }
.mini-link {
  display: inline-flex; align-items: center; gap: 4px; margin-top: 10px;
  background: none; border: 0; padding: 0; cursor: pointer;
  font-size: 12.5px; color: var(--c-text-mute);
}
.mini-link:hover { color: var(--c-red); }

/* ---------- 待审 ---------- */
.pending-card { border: 1px dashed var(--c-gold); background: #FFFCF6; }
.pending-tip { font-size: 12.5px; color: var(--c-text-soft); margin: 0 0 8px; }
.pending-item { display: flex; align-items: center; gap: 10px; }
.p-body { flex: 1; min-width: 0; }
.p-note { display: block; font-size: 12px; color: var(--c-text-soft); margin-top: 2px; line-height: 1.5; }
.p-note.mute { color: var(--c-text-mute); }
.p-ops { display: flex; gap: 6px; flex: none; }

.wait-card { display: flex; gap: 10px; align-items: flex-start; border: 1px solid var(--c-gold); background: #FFFCF6; }
.wait-card svg { color: var(--c-gold); flex: none; margin-top: 2px; }
.wait-card b { font-size: 14px; }
.wait-card p { font-size: 13px; color: var(--c-text-soft); margin: 4px 0 0; line-height: 1.6; }

/* ---------- 邀请 ---------- */
.invite-card { border: 1px dashed var(--c-red); }
.invite-tip { font-size: 13px; color: var(--c-text-soft); margin: 0 0 10px; line-height: 1.6; }
.invite-row { display: flex; gap: 8px; }
.invite-input {
  flex: 1; min-width: 0; border: 1px solid var(--c-line); border-radius: 8px;
  padding: 9px 10px; font-size: 12.5px; color: var(--c-text-soft); background: var(--c-fill);
}
.invite-btn { flex-shrink: 0; display: inline-flex; align-items: center; gap: 4px; }
.share-wide {
  width: 100%; margin-top: 10px; min-height: 44px;
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  border: 1px solid var(--c-green); color: var(--c-green); background: transparent;
  border-radius: 10px; font-size: 14px; cursor: pointer;
}

/* ---------- 成员 ---------- */
.m-count { font-size: 13px; color: var(--c-text-mute); font-weight: 400; }
.member-list { list-style: none; margin: 0; padding: 0; }
.member-list li { border-bottom: 1px solid var(--c-line); }
.member-list li:last-child { border-bottom: none; }
.m-row { display: flex; align-items: center; gap: 10px; padding: 10px 0; min-height: 52px; }
.avatar {
  width: 38px; height: 38px; border-radius: 50%; background: var(--c-fill); flex: none;
  display: inline-flex; align-items: center; justify-content: center;
  color: var(--c-text-soft); font-weight: 600; overflow: hidden;
}
.avatar img { width: 100%; height: 100%; object-fit: cover; }
.avatar.lead { background: var(--c-red-soft); color: var(--c-red); }
/* 头像改为可点按钮后的样式重置（成员/待审列表共用） */
.avatar.as-btn {
  border: 0; padding: 0; cursor: pointer; font: inherit; color: inherit;
  background: var(--c-fill);
}
.avatar.as-btn.lead { background: var(--c-red-soft); color: var(--c-red); }
.m-name.clickable { cursor: pointer; }
.m-name.clickable:hover { text-decoration: underline; }
.m-name { flex: 1; font-size: 15px; min-width: 0; }
.me {
  font-style: normal; font-size: 11.5px; color: var(--c-text-mute);
  border: 1px solid var(--c-line); border-radius: 4px; padding: 0 4px; margin-left: 6px;
}
.m-role {
  font-size: 12px; color: var(--c-text-soft);
  display: inline-flex; align-items: center; gap: 3px; flex: none;
}
.m-leader { color: var(--c-red); font-weight: 600; }
.m-co { color: var(--c-gold); }
.chev { color: var(--ink-4); transition: transform .2s; flex: none; }
.chev.up { transform: rotate(180deg); }
.expandable { cursor: pointer; }

.m-ops {
  display: flex; flex-wrap: wrap; gap: 8px;
  padding: 0 0 12px 48px; overflow: hidden;
}
.op-btn {
  display: inline-flex; align-items: center; gap: 4px;
  font-size: 12.5px; padding: 7px 12px; border-radius: 8px;
  border: 1px solid var(--c-line); background: var(--c-card); color: var(--c-text-soft);
  cursor: pointer; min-height: 36px;
}
.op-btn:hover { border-color: var(--ink-4); color: var(--c-text); }
.op-btn.danger { color: var(--c-red); border-color: rgba(200,16,46,.25); }
.op-btn.warn { color: var(--c-gold); border-color: rgba(200,135,58,.35); }
.op-hint { font-size: 12px; color: var(--c-text-mute); }
.role-legend { font-size: 11.5px; color: var(--c-text-mute); margin: 10px 0 0; line-height: 1.6; }
.empty-members { font-size: 13px; color: var(--c-text-mute); margin: 8px 0 0; }

.mini-btn {
  display: inline-flex; align-items: center; gap: 3px;
  font-size: 12px; padding: 5px 9px; border-radius: 6px;
  border: 1px solid var(--c-line); background: var(--c-card); color: var(--c-text-soft); cursor: pointer;
}
.mini-btn.ok { color: var(--c-green); border-color: rgba(46,90,67,.3); }
.mini-btn:disabled { opacity: .55; }

/* ---------- 设置 ---------- */
.settings-card { padding-top: 4px; }
.settings-head {
  width: 100%; display: flex; align-items: center; gap: 8px;
  background: none; border: 0; padding: 14px 0; cursor: pointer;
  font-size: 15px; color: var(--c-text); font-weight: 600;
}
.settings-head .chev { margin-left: auto; }
.settings-body { padding-bottom: 6px; }
.set-row { display: flex; align-items: flex-start; gap: 12px; padding: 4px 0 14px; border-bottom: 1px solid var(--c-line-soft); }
.set-text { flex: 1; min-width: 0; }
.set-text b { font-size: 14px; }
.set-text p { font-size: 12.5px; color: var(--c-text-soft); margin: 4px 0 0; line-height: 1.6; }
.seg { display: flex; flex: none; border: 1px solid var(--c-line); border-radius: 8px; overflow: hidden; }
.seg button {
  border: 0; background: var(--c-card); padding: 7px 10px; font-size: 12.5px;
  color: var(--c-text-soft); cursor: pointer;
}
.seg button.on { background: var(--c-red); color: #fff; }
.wide-btn {
  width: 100%; margin-top: 12px; min-height: 42px;
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  border: 1px solid var(--c-line); border-radius: 10px; background: var(--c-card);
  color: var(--c-text); font-size: 14px; cursor: pointer;
}
.wide-btn.danger { color: var(--c-red); border-color: rgba(200,16,46,.25); }
.wide-btn.danger-solid { background: var(--c-red); color: #fff; border-color: var(--c-red); }
.wide-btn.primary { background: var(--c-red); color: #fff; border-color: var(--c-red); }
.edit-form { margin-top: 14px; }
.field { display: block; margin-bottom: 12px; }
.label { display: block; font-size: 12.5px; color: var(--c-text-soft); margin-bottom: 5px; }
.label b { color: var(--c-red); }
.field input, .field textarea {
  width: 100%; box-sizing: border-box; border: 1px solid var(--c-line); border-radius: 9px;
  padding: 10px 12px; font-size: 14px; font-family: inherit; background: var(--c-card); color: var(--c-text);
}
.field input:focus, .field textarea:focus { outline: none; border-color: var(--c-red); }
.field input:disabled, .field textarea:disabled { background: var(--c-fill); color: var(--c-text-mute); }
.hint { display: block; font-size: 11.5px; color: var(--c-text-mute); margin-top: 4px; }
.save-btn {
  width: 100%; min-height: 44px; border: 0; border-radius: 10px;
  background: var(--c-green); color: #fff; font-size: 14.5px; font-weight: 600; cursor: pointer;
}
.danger-zone { margin-top: 18px; padding-top: 14px; border-top: 1px dashed var(--c-line); }
.danger-tip {
  display: flex; gap: 6px; align-items: flex-start;
  font-size: 12.5px; color: var(--c-red); background: var(--c-red-soft);
  border-radius: 8px; padding: 10px; line-height: 1.6; margin: 0 0 12px;
}
.danger-tip svg { flex: none; margin-top: 2px; }
.disband-ops { display: flex; gap: 8px; }

/* ---------- 咨询 ---------- */
.consult-card { border-color: var(--c-gold); }
.consult-card h2 { font-size: 17px; margin: 0 0 6px; display: flex; align-items: center; gap: 6px; }
.consult-card h2 svg { color: var(--c-gold); flex: none; }
.consult-desc { font-size: 13px; color: var(--c-text-soft); margin: 0 0 12px; }
.big-textarea {
  width: 100%; font-size: 16px; padding: 10px 12px; min-height: 88px;
  border: 1px solid var(--c-line); border-radius: 8px; resize: vertical; font-family: inherit;
}
.consult-actions { display: flex; align-items: center; gap: 12px; margin-top: 10px; flex-wrap: wrap; }
.consult-actions .btn { min-height: 44px; }
.ticket { font-size: 13px; color: var(--c-green); }

/* ---------- 底部 ---------- */
.thumb-bar {
  position: fixed; left: 0; right: 0; bottom: 0;
  background: color-mix(in srgb, var(--c-card) 92%, transparent);
  backdrop-filter: blur(12px);
  border-top: 1px solid var(--c-line);
  padding: 10px 16px calc(10px + env(safe-area-inset-bottom));
  z-index: 150;
}
.thumb-btn { width: 100%; min-height: 48px; font-size: 15.5px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
.thumb-btn.ghost { background: var(--c-card); color: var(--c-text-soft); border: 1px solid var(--c-line); }
.thumb-btn:disabled { opacity: .6; }

/* ---------- 弹层 ---------- */
.sheet-mask {
  position: fixed; inset: 0; z-index: 300; background: rgba(31,29,26,.45);
  display: flex; align-items: flex-end; padding: 0 10px calc(10px + env(safe-area-inset-bottom));
}
.sheet {
  width: 100%; max-width: 520px; margin: 0 auto; background: var(--c-card);
  border-radius: 18px; padding: 18px 16px 14px;
  animation: sheet-up 220ms cubic-bezier(.22,1,.36,1) both;
}
@keyframes sheet-up { from { transform: translateY(20px); opacity: 0; } to { transform: none; opacity: 1; } }
.sheet h3 { margin: 0 0 8px; font-size: 17px; }
.sheet-tip { font-size: 12.5px; color: var(--c-text-soft); margin: 0 0 10px; line-height: 1.6; }
.sheet textarea {
  width: 100%; box-sizing: border-box; border: 1px solid var(--c-line); border-radius: 10px;
  padding: 10px 12px; font-size: 14.5px; font-family: inherit; resize: vertical;
}
.sheet textarea:focus { outline: none; border-color: var(--c-red); }
.sheet-ops { display: flex; gap: 8px; margin-top: 12px; }

.toast {
  position: fixed; left: 50%; bottom: 120px; transform: translateX(-50%);
  background: var(--c-text); color: #fff; padding: 10px 18px; border-radius: 999px;
  font-size: 14px; z-index: 400; max-width: 86vw; text-align: center; line-height: 1.5;
}
.fade-enter-active, .fade-leave-active { transition: opacity .25s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
.fold-enter-active, .fold-leave-active { transition: opacity .18s, max-height .22s; max-height: 80px; }
.fold-enter-from, .fold-leave-to { opacity: 0; max-height: 0; }

@media (min-width: 1024px) {
  .thumb-bar { position: static; margin-top: 16px; border: none; padding: 0; background: none; backdrop-filter: none; }
  .thumb-btn { width: auto; padding: 12px 32px; }
  .page { padding-bottom: 24px; }
}
@media (prefers-reduced-motion: reduce) {
  .ghost-btn.pulse, .sheet { animation: none; }
}
</style>
