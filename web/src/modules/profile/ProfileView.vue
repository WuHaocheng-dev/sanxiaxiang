<script setup>
/**
 * 个人中心（微信/小红书式）：
 *  - 头部：静宁实拍封面 + 圆形头像压边 + 昵称 + 角色标签 + 团队名
 *  - 数据栏：真实投稿统计（待审/已发/档案），不造假
 *  - 我的内容：两个入口卡片 + 内嵌投稿列表（状态筛选 chips）
 *  - 功能菜单：成熟设置页样式（icon + 标题 + 右箭头）
 */
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import {
  User, ChevronRight, Bell, Images, Shield, FileText, ShieldCheck,
  LogOut, PencilLine, FileBarChart2, Inbox, Check, ClipboardList,
  MessageCircle, UserPlus, UserCheck, Lock, Settings2, Trash2, Mail,
  Compass, Sparkles
} from 'lucide-vue-next'
import api from '../../services/api.js'
import { APP_VERSION } from '../../services/version.js'
import { isRemoteMode } from '../../services/internal.js'
import { useAuthStore } from '../../stores/auth.js'
import bus from '../../utils/bus.js'
import AuthPanel from '../../components/AuthPanel.vue'
import ChangelogSheet from '../../components/ui/ChangelogSheet.vue'
import {
  checkSchoolEmailConfig, isSchoolEmailFormat,
  sendSchoolEmailCode, confirmSchoolEmailCode, mySchoolEmail
} from '../../services/domains/schoolEmail.js'

const router = useRouter()
const auth = useAuthStore()

// 与首页共用同一张分档图，避免个人中心再拉一份原图
const COVER = '/content/gallery/hero-autumn-800w.jpg'
const LS_TEAM = 'teamName'
const LS_ADMIN_GATE = 'profile:admin-gate'

const items = ref([])
const loading = ref(false)
const showAuth = ref(false)
const showMore = ref(false)
const showTeamSheet = ref(false)
const teamInput = ref(localStorage.getItem(LS_TEAM) || '')
const teamName = ref(localStorage.getItem(LS_TEAM) || '')

/* 账号安全：设置/修改登录密码（远端模式且已登录时可用） */
const showPwSheet = ref(false)
const pwNew = ref('')
const pwConfirm = ref('')
const pwErr = ref('')
const pwBusy = ref(false)
async function savePassword() {
  pwErr.value = ''
  if (pwNew.value.length < 8) { pwErr.value = '密码至少 8 位'; return }
  if (pwNew.value !== pwConfirm.value) { pwErr.value = '两次输入的密码不一致'; return }
  pwBusy.value = true
  try {
    await auth.updatePassword(pwNew.value)
    showPwSheet.value = false
    pwNew.value = ''; pwConfirm.value = ''
  } catch (e) {
    pwErr.value = e?.message || '保存失败，请重试'
  } finally {
    pwBusy.value = false
  }
}
const chip = ref('all')

const chips = [
  { key: 'all', label: '全部' },
  { key: 'pending', label: '待审核' },
  { key: 'published', label: '已发布' },
  { key: 'rejected', label: '未通过' }
]

const normStatus = (s) => {
  if (s === 'published' || s === 'open') return 'published'
  if (s === 'rejected' || s === 'closed') return 'rejected'
  return 'pending'
}
const statusBadge = (s) => {
  const n = normStatus(s)
  if (n === 'published') return { text: '已发布', cls: 'ok' }
  if (n === 'rejected') return { text: '未通过', cls: 'bad' }
  return { text: '待审核', cls: 'wait' }
}

/* 管理后台入口：以真实角色为准。
   此前这里只看 sessionStorage 里「输过口令」的标记，于是用管理员账号登录的人
   在自己的个人中心里根本看不到入口 —— 后台功能都在，只是找不到门。
   现在角色（auth.canReview）或口令标记任一成立就显示。 */
const isAdmin = computed(
  () => auth.canReview || sessionStorage.getItem(LS_ADMIN_GATE) === '1'
)

/* 身份认证状态：个人中心是用户唯一必然会来的地方，认证状态必须一眼可见。
   v1.7.0 起认证不再是发帖门票，所以文案从「解锁发帖」改成「免人工审核」。
   管理员免认证（后端 is_verified 已放行），这里也统一按「已认证」呈现 ——
   否则头像旁写「已认证」、下面卡片写「未认证」，自己都看着别扭。 */
const verifyStatus = computed(
  () => (auth.canReview ? 'verified' : auth.profile?.verifyStatus || 'none')
)
const verifyLabel = computed(
  () => ({ verified: '已认证', pending: '审核中', rejected: '未通过' }[verifyStatus.value] || '未认证')
)
const verifyClass = computed(() => `v-${verifyStatus.value}`)
const verifySub = computed(() => {
  if (!auth.isAuthed) return '登录后可认证在校身份'
  if (verifyStatus.value === 'verified') return `${auth.profile?.school || '在校学生'} · 发帖免人工审核`
  if (verifyStatus.value === 'pending') return '材料已提交，通常 1 个工作日出结果'
  if (verifyStatus.value === 'rejected') return '上次未通过，补充材料后可重新提交'
  return '现在也能发帖，认证后免人工审核，队友也更信你'
})

/* 学校邮箱认证（自动通道）：填 *.edu.cn 邮箱 → 收码 → 回填即认证。
   后端 + Pages Function 早已就绪（见 FEATURE-STATUS 第三节），这里是此前缺失的前端入口。
   邮件服务（Resend/SendGrid/自建 webhook）没配时 configured=false，入口自动隐藏，用户仍走人工认证。 */
const seOpen = ref(false)
const seConfigured = ref(false)
const seVerified = ref(null) // my_school_email 返回值：{ email, masked, domain, school, verified_at }
const seEmail = ref('')
const seCode = ref('')
const seState = ref('idle') // idle | sending | sent | confirming | done | error
const seMsg = ref('')
const seMasked = ref('')
const seCooldown = ref(0)
let seTimer = null

async function loadSchoolEmail() {
  if (!auth.isAuthed) return
  seConfigured.value = await checkSchoolEmailConfig().catch(() => false)
  if (seConfigured.value) seVerified.value = await mySchoolEmail().catch(() => null)
}

function startSeCooldown() {
  seCooldown.value = 60
  seTimer = setInterval(() => {
    seCooldown.value -= 1
    if (seCooldown.value <= 0) clearInterval(seTimer)
  }, 1000)
}
onBeforeUnmount(() => seTimer && clearInterval(seTimer))

async function sendSeCode() {
  seMsg.value = ''
  if (!isSchoolEmailFormat(seEmail.value)) {
    seMsg.value = '请填写以 .edu.cn 结尾的学校邮箱'
    return
  }
  seState.value = 'sending'
  try {
    const r = await sendSchoolEmailCode(seEmail.value)
    seMasked.value = r.masked
    seState.value = 'sent'
    startSeCooldown()
  } catch (e) {
    seMsg.value = e?.message || '发送失败，请稍后重试'
    seState.value = 'error'
  }
}

async function confirmSe() {
  seMsg.value = ''
  if (!/^\d{6}$/.test(seCode.value.trim())) {
    seMsg.value = '请输入 6 位验证码'
    return
  }
  seState.value = 'confirming'
  try {
    await confirmSchoolEmailCode(seEmail.value, seCode.value)
    seVerified.value = await mySchoolEmail().catch(() => null)
    await auth.fetchProfile() // 刷新 verifyStatus → 'verified'
    seState.value = 'done'
  } catch (e) {
    seMsg.value = e?.message || '验证失败，请重试'
    seState.value = 'error'
  }
}

/* 头像旁那枚小标签：优先说「身份」，而不是「普通成员」这种无信息量的词。
   全站 16/17 的用户都是「普通成员」，把这四个字挂在名字旁边等于没说。

   管理员在这里不许露出「版主 / 管理员」字样 —— 这个账号要和普通同学一样发帖、报名、
   在队伍里当普通成员，一旦名字旁边挂着管理身份，别人就不敢正常说话了。
   他本来就免认证，所以对外统一说「已认证」，语义没错，也不扎眼。 */
const roleLabel = computed(() => {
  if (!auth.isAuthed) return '访客'
  if (auth.canReview) return '已认证'
  if (verifyStatus.value === 'verified') return '已认证'
  if (verifyStatus.value === 'pending') return '认证中'
  return '未认证'
})
const roleCls = computed(() => {
  if (!auth.isAuthed) return 'role-guest'
  if (auth.canReview) return 'role-ok'
  if (verifyStatus.value === 'verified') return 'role-ok'
  if (verifyStatus.value === 'pending') return 'role-wait'
  return 'role-normal'
})
/* 昵称展示优先级：资料里的 nickname → 邮箱前缀 → 兜底。
   曾经这里硬编码成 auth.user.email，导致用户改完昵称回到个人页看到的还是
   一长串邮箱地址（audit1793668323890@sx-test.local），反馈成「改不了昵称」。
   个人中心是用户确认「我改成功了没」的唯一地方，必须以 profiles 为准。 */
const nickname = computed(() => {
  if (!auth.isAuthed) return '未登录'
  const n = String(auth.profile?.nickname || '').trim()
  if (n) return n
  const prefix = String(auth.user?.email || '').split('@')[0]
  return prefix || '萤火队员'
})

/* 默认昵称（注册时生成的「同学_xxxx」）：还停在系统代号上的人，
   大多不知道名字是可以改的——把「编辑资料」换成一句更直接的邀请，
   改过之后自动还原成普通按钮，不再打扰。 */
const DEFAULT_NICK = /^同学[_-][0-9a-z]{3,}$/i
const isDefaultNick = computed(() => DEFAULT_NICK.test(String(auth.profile?.nickname || '').trim()))

/* 身份认证状态（定义已上移到 roleLabel 之前，避免 TDZ） */

/* 新手引导重播：引导组件常驻 App 根部，事件过去它自己会浮出 */
function replayTour() {
  window.dispatchEvent(new Event('sx:show-welcome'))
}
const changelogRef = ref(null)

/* 头像占位字母：取昵称首字（中文取第一个汉字，比邮箱首字母 A 有意义得多） */
const avatarLetter = computed(() => {
  const n = String(auth.profile?.nickname || '').trim()
  if (n) return [...n][0]
  const e = auth.user?.email || ''
  return e ? e.trim()[0].toUpperCase() : ''
})

/* 昵称下面那行：学校 · 身份 · 团队名。
   以前只显示「团队名」或什么都不显示，用户看不出这是谁、哪个学校的。 */
const schoolLine = computed(() => {
  const p = auth.profile || {}
  const parts = [p.school, p.identity, teamName.value].map((x) => String(x || '').trim()).filter(Boolean)
  return parts.length ? parts.join(' · ') : '还没填学校，点右上角补一下'
})

const postsCount = computed(() => items.value.filter((i) => i.kind === 'post').length)
const pracCount = computed(() => items.value.filter((i) => i.kind === 'practice').length)
const pendingCount = computed(() => items.value.filter((i) => normStatus(i.status) === 'pending').length)
const publishedCount = computed(() => items.value.filter((i) => normStatus(i.status) === 'published').length)

/* 队伍概况：只给一句能让人行动的话，不做数字仪表盘 */
const teamStat = ref({ leading: 0, staffing: 0, joined: 0, pending: 0 })
const teamSummary = computed(() => {
  const s = teamStat.value
  const total = s.leading + s.staffing + s.joined + s.pending
  if (!total) return '还没加入队伍，去组队大厅看看'
  const parts = []
  if (s.leading) parts.push(`队长 ${s.leading}`)
  if (s.staffing) parts.push(`副队 ${s.staffing}`)
  if (s.joined) parts.push(`队员 ${s.joined}`)
  if (s.pending) parts.push(`待审 ${s.pending}`)
  return parts.join(' · ')
})

const filtered = computed(() => {
  if (chip.value === 'all') return items.value
  return items.value.filter((i) => normStatus(i.status) === chip.value)
})

async function loadItems() {
  if (!auth.isAuthed) return
  loading.value = true
  try {
    items.value = await api.getMySubmissions()
  } catch (e) {
    items.value = []
  } finally {
    loading.value = false
  }
}

/* 实践里程：立项 → 对接 → 执行 → 归档。
   访客也展示（本地数据本来就在自己浏览器里），但每个未完成项写的是"下一步做什么"，
   不写"尚未解锁"——前者是邀请，后者是门禁。 */
const milestones = ref([])
const doneCount = computed(() => milestones.value.filter((m) => m.done).length)
const firstUndone = computed(() => milestones.value.findIndex((m) => !m.done))

/* ---------- 关注与私信 ---------- */
const follows = ref([])
const dmUnread = ref(0)
async function loadSocial() {
  follows.value = await api.listFollows().catch(() => [])
  dmUnread.value = await api.totalUnread().catch(() => 0)
}
async function unfollow(f) {
  await api.toggleFollow(f)
  follows.value = follows.value.filter((x) => x.key !== f.key)
}

onMounted(async () => {
  await auth.waitReady()
  await loadItems()
  milestones.value = await api.getMilestones().catch(() => [])
  loadSocial()
  loadSchoolEmail()
  if (auth.isAuthed) {
    api.getMyTeams()
      .then((g) => {
        teamStat.value = {
          leading: g.leading.length,
          staffing: g.staffing.length,
          joined: g.joined.length,
          pending: g.pending.length
        }
      })
      .catch(() => {})
  }
})

function openAuth() {
  showAuth.value = true
}
function onAuthDone() {
  showAuth.value = false
  loadItems()
}
function saveTeam() {
  const v = teamInput.value.trim()
  if (v) localStorage.setItem(LS_TEAM, v)
  else localStorage.removeItem(LS_TEAM)
  teamName.value = localStorage.getItem(LS_TEAM) || ''
  showTeamSheet.value = false
}
async function onLogout() {
  await auth.signOut()
  items.value = []
  router.push('/')
}

/* 注销账号。
   隐私政策里写了「注销后删除账号与全部个人数据」，那就必须有一个真能点到的入口，
   否则这句话是空头承诺。这里做两道确认：
     ① 打开说明面板，把「会删什么、不能恢复」讲清楚；
     ② 手输「注销」两个字才能点红色按钮。
   单靠一次 confirm() 误触率太高，而账号删掉没有撤销。 */
const showDeleteSheet = ref(false)
const delInput = ref('')
const delErr = ref('')
const delBusy = ref(false)

function openDelete() {
  delInput.value = ''
  delErr.value = ''
  showDeleteSheet.value = true
}

async function confirmDelete() {
  delErr.value = ''
  if (delInput.value.trim() !== '注销') {
    delErr.value = '请完整输入「注销」两个字'
    return
  }
  delBusy.value = true
  try {
    await api.deleteAccount()
    showDeleteSheet.value = false
    // 账号已经删了，signOut 失败也无所谓，本地状态清干净就行
    await auth.signOut().catch(() => {})
    items.value = []
    await router.replace('/')
    bus.emit('notify', '账号已注销，相关数据已删除')
  } catch (e) {
    delErr.value = e?.message || '注销失败，请稍后重试'
  } finally {
    delBusy.value = false
  }
}
function go(path) {
  router.push(path)
}
</script>

<template>
  <div class="page">
    <!-- 头部身份区 -->
    <div class="hero">
      <div
        class="cover"
        :class="{ 'is-guest': !auth.isAuthed }"
        :style="auth.isAuthed ? { backgroundImage: `url(${COVER})` } : null"
      >
        <div class="cover-shade"></div>
      </div>
      <div class="id-row">
        <div class="avatar">
          <img v-if="auth.isAuthed && auth.profile?.avatar_url" :src="auth.profile.avatar_url" :alt="nickname" />
          <span v-else-if="!auth.isAuthed" class="avatar-icon"><User :size="30" /></span>
          <span v-else class="avatar-letter">{{ avatarLetter }}</span>
        </div>
        <div class="id-main">
          <div class="name-line">
            <h1 class="nickname">{{ nickname }}</h1>
            <span class="role-badge" :class="roleCls" @click="auth.isAuthed && go('/verify')">{{ roleLabel }}</span>
          </div>
          <p v-if="auth.isAuthed" class="team-line">{{ schoolLine }}</p>
          <p v-else class="team-line dim">登录后可发帖、建队</p>
        </div>
        <button v-if="!auth.isAuthed" class="btn login-btn" @click="openAuth">登录 / 注册</button>
        <button v-else-if="isDefaultNick" class="btn edit-btn name-hint" @click="go('/profile/edit')">起个名字<i class="nh-dot"></i></button>
        <button v-else class="btn edit-btn" @click="go('/profile/edit')">编辑资料</button>
      </div>
    </div>

    <!-- 学生未认证：顶部红牌逼着做学籍认证，否则发不了帖（防止非学生冒充进来） -->
    <div
      v-if="auth.isAuthed && auth.isStudent && verifyStatus !== 'verified'"
      class="stu-gate"
      @click="go('/verify?kind=student')"
    >
      <ShieldCheck :size="16" class="sg-ic" />
      <span v-if="auth.profile?.verifyStatus === 'pending'">学籍认证审核中，通过后即可发帖</span>
      <span v-else>完成<b>学籍认证</b>后即可发帖，让同路的伙伴知道你的身份。有学校邮箱 30 秒，或传学生证 1 天</span>
      <ChevronRight :size="16" class="sg-arrow" />
    </div>

    <!-- 数据栏：真实统计。未登录时整块不出现——
         "0 帖子 / 0 待审 / 0 已发布 / 0 档案" 对一个刚来的人毫无信息量，
         只会让他觉得这里没人。 -->
    <div v-if="auth.isAuthed" class="stats">
      <div class="stat-cell" @click="go('/forum')">
        <b class="stat-num">{{ postsCount }}</b>
        <span class="stat-label">我的帖子</span>
      </div>
      <div class="stat-cell" @click="go('/profile/my-posts')">
        <b class="stat-num num-wait">{{ pendingCount }}</b>
        <span class="stat-label">待审核</span>
      </div>
      <div class="stat-cell" @click="go('/profile/my-posts')">
        <b class="stat-num num-ok">{{ publishedCount }}</b>
        <span class="stat-label">已发布</span>
      </div>
      <div class="stat-cell" @click="go('/profile/my-posts')">
        <b class="stat-num">{{ pracCount }}</b>
        <span class="stat-label">实践档案</span>
      </div>
    </div>

    <!-- 实践里程：四段真实进度，替代原来那六枚永远锁着的假徽章 -->
    <div v-if="milestones.length" class="card mile-card">
      <div class="mile-head">
        <div>
          <h2 class="mile-title">实践里程</h2>
          <p class="mile-sub">立项 → 对接 → 执行 → 归档。每段都由真实记录点亮，不做排名。</p>
        </div>
        <span class="mile-count"><b>{{ doneCount }}</b>/{{ milestones.length }}</span>
      </div>
      <ol class="mile-track">
        <li
          v-for="(m, i) in milestones"
          :key="m.key"
          class="mile"
          :class="{ done: m.done, cur: i === firstUndone }"
        >
          <span class="mile-dot">
            <Check v-if="m.done" :size="12" :stroke-width="2.6" />
            <i v-else>{{ i + 1 }}</i>
          </span>
          <div class="mile-body">
            <b>{{ m.name }}</b>
            <span class="mile-desc">{{ m.done ? (m.evidence || m.desc) : m.next }}</span>
          </div>
        </li>
      </ol>
    </div>

    <!-- 我的内容 -->
    <div class="block-title">我的内容</div>
    <div class="entries">
      <!-- 认证：已认证就不再占一行，顶部徽章已经说清楚了 -->
      <div v-if="auth.isAuthed && verifyStatus !== 'verified'" class="entry-card verify-entry" @click="go('/verify?kind=' + (auth.isStudent ? 'student' : auth.isVillager ? 'villager' : 'teacher'))">
        <div class="entry-main">
          <b>
            身份认证
            <span class="vbadge" :class="verifyClass">{{ verifyLabel }}</span>
          </b>
          <span class="entry-sub">{{ verifySub }}</span>
        </div>
        <ChevronRight :size="18" class="entry-arrow" />
      </div>
      <!-- 学校邮箱认证（自动通道）：邮件服务配好后露出；已认证则直接显示，无需展开 -->
      <div
        v-if="auth.isAuthed && seConfigured"
        class="entry-card se-entry"
        :class="{ 'is-verified': seVerified }"
        @click="!seVerified && (seOpen = !seOpen)"
      >
        <div class="entry-main">
          <b>
            学校邮箱认证
            <span v-if="seVerified" class="vbadge v-verified">已验证</span>
          </b>
          <span class="entry-sub">
            <template v-if="seVerified">{{ seVerified.masked }}<template v-if="seVerified.school"> · {{ seVerified.school }}</template></template>
            <template v-else>填学校邮箱，收个码就认证，队友更信你</template>
          </span>
        </div>
        <ChevronRight v-if="!seVerified" :size="18" class="entry-arrow" :class="{ flip: seOpen }" />
      </div>
      <!-- 学校邮箱认证：内嵌表单（未认证且已展开时显示） -->
      <div v-if="auth.isAuthed && seConfigured && !seVerified && seOpen" class="card se-panel">
        <template v-if="seState !== 'sent' && seState !== 'confirming'">
          <label class="se-fld">
            <Mail :size="16" class="se-ic" />
            <input v-model="seEmail" class="se-input" type="email" inputmode="email"
              placeholder="学校邮箱，如 name@xxx.edu.cn" @keyup.enter="sendSeCode" />
          </label>
          <button class="btn se-btn" :disabled="seState === 'sending'" @click="sendSeCode">
            {{ seState === 'sending' ? '发送中…' : '发送验证码' }}
          </button>
        </template>
        <template v-else>
          <p class="se-hint">验证码已发送至 <b>{{ seMasked }}</b>，15 分钟内有效（也看看垃圾邮件）。</p>
          <input v-model="seCode" class="se-input se-code" type="text" inputmode="numeric"
            maxlength="6" placeholder="6 位验证码" @keyup.enter="confirmSe" />
          <div class="se-actions">
            <button class="btn se-btn" :disabled="seState === 'confirming'" @click="confirmSe">
              {{ seState === 'confirming' ? '验证中…' : '验证并认证' }}
            </button>
            <button class="link-btn" :disabled="seCooldown > 0 || seState === 'sending'" @click="sendSeCode">
              {{ seCooldown > 0 ? `${seCooldown}s 后重发` : '重新发送' }}
            </button>
          </div>
        </template>
        <p v-if="seMsg" class="se-msg">{{ seMsg }}</p>
      </div>
      <div class="entry-card" @click="go('/teams/mine')">
        <div class="entry-main">
          <b>我的队伍</b>
          <span class="entry-sub">{{ teamSummary }}</span>
        </div>
        <ChevronRight :size="18" class="entry-arrow" />
      </div>
      <div class="entry-card" @click="go('/profile/my-posts')">
        <div class="entry-main">
          <b>我的帖子与档案</b>
          <span class="entry-sub">
            {{ postsCount }} 篇帖子 · {{ pracCount }} 份档案 · {{ pendingCount }} 条待审
          </span>
        </div>
        <ChevronRight :size="18" class="entry-arrow" />
      </div>
    </div>

    <!-- 我的关注：抖音式关注关系的"管理页"。能看、能取关，关注才不是单向丢出去的动作 -->
    <template v-if="follows.length">
      <div class="block-title">我的关注</div>
      <div class="card">
        <div v-for="f in follows" :key="f.key" class="follow-row">
          <div class="follow-info">
            <b>{{ f.name }}</b>
            <small v-if="f.school">{{ f.school }}</small>
          </div>
          <div class="follow-actions">
            <button class="fbtn" @click="go('/practices')">看档案</button>
            <button class="fbtn" @click="go({ path: '/messages', query: { team: f.name } })">私信</button>
            <button class="fbtn ghost" @click="unfollow(f)">取关</button>
          </div>
        </div>
      </div>
    </template>

    <!-- 内嵌投稿列表（登录后） -->
    <div v-if="auth.isAuthed" class="card list-card">
      <div class="chips">
        <button
          v-for="c in chips"
          :key="c.key"
          class="chip"
          :class="{ on: chip === c.key }"
          @click="chip = c.key"
        >{{ c.label }}</button>
      </div>
      <p v-if="loading" class="state-line">加载中…</p>
      <template v-else-if="filtered.length">
        <div v-for="it in filtered" :key="it.kind + '-' + it.id" class="sub-row">
          <div class="sub-head">
            <span class="kind-tag">{{ it.kindLabel }}</span>
            <span class="badge" :class="statusBadge(it.status).cls">{{ statusBadge(it.status).text }}</span>
            <span class="sub-date">{{ it.date }}</span>
          </div>
          <p class="sub-title">{{ it.title }}</p>
        </div>
      </template>
      <p v-else class="state-line empty">
        <Inbox :size="26" />
        这里还空着，去社区发第一条帖子吧。
      </p>
    </div>
    <div v-else class="card login-hint">
      <p>登录后在这里看到你的投稿进度与审核状态。</p>
      <button class="btn login-btn" @click="openAuth">登录 / 注册</button>
    </div>

    <!-- 功能菜单 -->
    <div class="block-title">设置</div>
    <div class="card menu">
      <!-- 管理后台：设置区第一行，不塞进「更多设置」。
           这是管理员每天要用的入口，藏两层等于没有 —— 此前它就埋在折叠里，
           结果认证申请堆了三天没人处理。 -->
      <div v-if="isAdmin" class="menu-row admin-row" @click="go('/profile/admin')">
        <ShieldCheck :size="19" class="menu-icon" />
        <span class="menu-text">管理后台</span>
        <span class="menu-value">审核 · 认证</span>
        <ChevronRight :size="18" class="menu-arrow" />
      </div>
      <div v-if="auth.isAuthed" class="menu-row" @click="showTeamSheet = true">
        <PencilLine :size="19" class="menu-icon" />
        <span class="menu-text">编辑团队名</span>
        <span v-if="teamName" class="menu-value">{{ teamName }}</span>
        <ChevronRight :size="18" class="menu-arrow" />
      </div>
      <div class="menu-row" @click="go('/demands/mine')">
        <ClipboardList :size="19" class="menu-icon" />
        <span class="menu-text">我发布的需求</span>
        <ChevronRight :size="18" class="menu-arrow" />
      </div>
      <div class="menu-row" @click="go('/messages')">
        <MessageCircle :size="19" class="menu-icon" />
        <span class="menu-text">私信</span>
        <span v-if="dmUnread" class="menu-value" style="color: var(--c-red)">{{ dmUnread }} 条未读</span>
        <ChevronRight :size="18" class="menu-arrow" />
      </div>
      <div class="menu-row" @click="go('/notifications')">
        <Bell :size="19" class="menu-icon" />
        <span class="menu-text">消息通知</span>
        <ChevronRight :size="18" class="menu-arrow" />
      </div>
      <div class="menu-row" @click="go('/profile/my-posts')">
        <Images :size="19" class="menu-icon" />
        <span class="menu-text">我的图片与附件</span>
        <ChevronRight :size="18" class="menu-arrow" />
      </div>
      <div class="menu-row" @click="go('/profile/report')">
        <FileBarChart2 :size="19" class="menu-icon" />
        <span class="menu-text">一键生成实践报告</span>
        <ChevronRight :size="18" class="menu-arrow" />
      </div>
      <!-- 新手引导可随时重看：第一次自动弹过，不等于用户都看懂了 -->
      <div class="menu-row" @click="replayTour">
        <Compass :size="19" class="menu-icon" />
        <span class="menu-text">新手引导</span>
        <span class="menu-value">三屏看懂平台怎么用</span>
        <ChevronRight :size="18" class="menu-arrow" />
      </div>
      <!-- 更新日志：每次发版写了什么，随时可回看 -->
      <div class="menu-row" @click="changelogRef?.show()">
        <Sparkles :size="19" class="menu-icon" />
        <span class="menu-text">更新日志</span>
        <ChevronRight :size="18" class="menu-arrow" />
      </div>
      <div v-if="auth.isAuthed && isRemoteMode" class="menu-row" @click="showPwSheet = true">
        <Lock :size="19" class="menu-icon" />
        <span class="menu-text">设置登录密码</span>
        <span class="menu-value">邮箱 + 密码登录，不用收邮件</span>
        <ChevronRight :size="18" class="menu-arrow" />
      </div>

      <!-- 隐私、协议、版号这些一年点不到一次的东西收进折叠，
           否则设置区有 10 行，用户要滑两屏才能摸到「退出登录」。 -->
      <div class="menu-row more-row" @click="showMore = !showMore">
        <Settings2 :size="19" class="menu-icon" />
        <span class="menu-text">更多设置</span>
        <ChevronRight :size="18" class="menu-arrow" :class="{ open: showMore }" />
      </div>
      <template v-if="showMore">
        <div class="menu-row" @click="go('/privacy')">
          <Shield :size="19" class="menu-icon" />
          <span class="menu-text">隐私政策</span>
          <ChevronRight :size="18" class="menu-arrow" />
        </div>
        <div class="menu-row" @click="go('/agreement')">
          <FileText :size="19" class="menu-icon" />
          <span class="menu-text">用户协议</span>
          <ChevronRight :size="18" class="menu-arrow" />
        </div>
        <!-- 版本号常驻可见：用户能自己确认装的是哪一版，比"关于我们"里藏三层强。
             点它直接翻更新日志——想看"这版改了啥"是版本号旁最常见的下一个动作。 -->
        <div class="menu-row version-row" @click="changelogRef?.show()">
          <FileText :size="19" class="menu-icon" />
          <span class="menu-text">当前版本</span>
          <span class="menu-value">v{{ APP_VERSION }}</span>
        </div>
        <!-- 注销：隐私政策承诺了「注销即删除」，入口必须在用户能翻到的地方。
             放在折叠区最后一行，与「退出登录」拉开距离，避免手滑点错。 -->
        <div v-if="auth.isAuthed" class="menu-row danger-row" @click="openDelete">
          <Trash2 :size="19" class="menu-icon" />
          <span class="menu-text">注销账号</span>
          <ChevronRight :size="18" class="menu-arrow" />
        </div>
      </template>
      <div v-if="auth.isAuthed" class="menu-row logout" @click="onLogout">
        <LogOut :size="19" class="menu-icon" />
        <span class="menu-text">退出登录</span>
        <ChevronRight :size="18" class="menu-arrow" />
      </div>
    </div>

    <!-- 登录弹窗（底部 sheet） -->
    <div v-if="showAuth" class="mask" @click.self="showAuth = false">
      <div class="sheet">
        <div class="sheet-grabber"></div>
        <AuthPanel @done="onAuthDone" />
      </div>
    </div>

    <!-- 团队名编辑 sheet -->
    <div v-if="showTeamSheet" class="mask" @click.self="showTeamSheet = false">
      <div class="sheet">
        <div class="sheet-grabber"></div>
        <h3 class="sheet-title">编辑团队名</h3>
        <input v-model="teamInput" class="sheet-input" placeholder="如：静宁苹果产业调研团" maxlength="30" />
        <button class="btn login-btn" @click="saveTeam">保存</button>
      </div>
    </div>

    <!-- 注销确认 sheet：把后果写清楚，再要用户手输「注销」 -->
    <div v-if="showDeleteSheet" class="mask" @click.self="showDeleteSheet = false">
      <div class="sheet">
        <div class="sheet-grabber"></div>
        <h3 class="sheet-title del-title"><Trash2 :size="17" /> 注销账号</h3>
        <div class="del-body">
          <p>注销后，下面这些内容会被<b>永久删除，无法恢复</b>：</p>
          <ul>
            <li>个人资料：昵称、学校、年级、头像、简介</li>
            <li>你发过的帖子、回复、点赞与收藏</li>
            <li>你创建的队伍，以及你在各队里的成员记录</li>
            <li>实践档案、私信记录、认证申请</li>
          </ul>
          <p class="del-note">只是想暂时离开？用「退出登录」就够了，数据会保留。</p>
        </div>
        <label class="del-field">
          <span>确认请手输「注销」两个字</span>
          <input v-model="delInput" placeholder="注销" maxlength="4" />
        </label>
        <p v-if="delErr" class="del-err">{{ delErr }}</p>
        <button class="btn del-btn" :disabled="delBusy" @click="confirmDelete">
          {{ delBusy ? '正在删除…' : '永久删除我的账号' }}
        </button>
        <button class="btn ghost-btn" :disabled="delBusy" @click="showDeleteSheet = false">取消</button>
      </div>
    </div>

    <!-- 设置登录密码 sheet -->
    <div v-if="showPwSheet" class="mask" @click.self="showPwSheet = false">
      <div class="sheet">
        <div class="sheet-grabber"></div>
        <h3 class="sheet-title">设置登录密码</h3>
        <p class="pw-note">设好密码后，登录直接输邮箱+密码，不再需要收验证码邮件。</p>
        <input v-model="pwNew" class="sheet-input" type="password" autocomplete="new-password" placeholder="新密码（至少 8 位）" />
        <input v-model="pwConfirm" class="sheet-input" type="password" autocomplete="new-password" placeholder="再输一遍新密码" @keyup.enter="savePassword" />
        <p v-if="pwErr" class="pw-err">{{ pwErr }}</p>
        <button class="btn login-btn" :disabled="pwBusy" @click="savePassword">{{ pwBusy ? '保存中…' : '保存密码' }}</button>
      </div>
    </div>

    <!-- 更新日志抽屉 -->
    <ChangelogSheet ref="changelogRef" />
  </div>
</template>

<style scoped>
.page {
  padding: 0 0 40px;
  display: flex; flex-direction: column; gap: 14px;
  max-width: 720px; margin: 0 auto;
}

/* 头部 */
.hero { background: var(--c-card); border-radius: 16px; overflow: hidden; }
.cover { position: relative; height: 120px; background-size: cover; background-position: center; }
/* 未登录：不铺别人的照片。
   这张封面是"某支队伍的背影"，和一个还没登录的人没有任何关系，
   铺上去反而让人以为是自己误传的封面。换成品牌色渐变 + 一层山形线稿，
   既说清"这里是什么地方"，也不会假装成你的相册。 */
.cover.is-guest {
  height: 92px;
  background-image:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 92' preserveAspectRatio='none'%3E%3Cpath d='M0 92 L80 52 L140 72 L208 44 L282 76 L400 56 L400 92 Z' fill='%23fff' opacity='.06'/%3E%3Cpath d='M0 92 L118 70 L198 82 L298 66 L400 78 L400 92 Z' fill='%23fff' opacity='.045'/%3E%3C/svg%3E"),
    radial-gradient(120% 90% at 18% 130%, rgba(200, 16, 46, 0.34), transparent 62%),
    linear-gradient(158deg, #35664C 0%, #22452F 62%, #1B3826 100%);
  background-size: 100% 100%, 100% 100%, 100% 100%;
  background-repeat: no-repeat;
}
.cover.is-guest .cover-shade {
  background: linear-gradient(180deg, rgba(12, 20, 15, 0) 46%, rgba(12, 20, 15, 0.38) 100%);
}
.cover-shade {
  position: absolute; inset: 0;
  background: linear-gradient(180deg, rgba(158, 11, 35, 0.15) 0%, rgba(158, 11, 35, 0.55) 100%);
}
.id-row {
  display: flex; align-items: flex-end; gap: 14px;
  padding: 0 18px 16px; margin-top: -34px;
}
.id-main { padding-top: 30px; }
.avatar {
  width: 72px; height: 72px; border-radius: 50%;
  background: var(--c-card); border: 3px solid var(--c-card);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.15);
  display: flex; align-items: center; justify-content: center;
  color: var(--c-text-soft); flex-shrink: 0;
}
.avatar img { width: 100%; height: 100%; object-fit: cover; border-radius: 50%; }
.edit-btn { flex-shrink: 0; font-size: 13px; padding: 7px 14px; border-radius: 999px; }
/* 默认昵称引导：让按钮自己开口说「来起个名字」，比角落里放一行说明更容易被看见 */
.name-hint {
  display: inline-flex; align-items: center; gap: 6px;
  background: var(--c-red); color: #fff; border-color: var(--c-red);
}
.nh-dot {
  width: 6px; height: 6px; border-radius: 50%; background: #fff;
  animation: nh-blink 1.6s ease-in-out infinite;
}
@keyframes nh-blink { 0%, 100% { opacity: 1; } 50% { opacity: .25; } }
.avatar-letter {
  font-size: 28px; font-weight: 700; color: var(--c-red);
}
.id-main { flex: 1; padding-bottom: 4px; min-width: 0; }
.name-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.nickname { font-size: 21px; margin: 0; line-height: 1.3; }
.role-badge { font-size: 12px; padding: 2px 9px; border-radius: 999px; }
.role-mod { color: #fff; background: var(--c-red); }
.role-ok { color: var(--c-green); background: rgba(46, 107, 79, 0.12); }
.role-wait { color: #8A6212; background: rgba(180, 130, 40, 0.14); }
.role-normal { color: var(--c-text-soft); background: rgba(107, 107, 107, 0.1); cursor: pointer; }
.role-guest { color: var(--c-text-soft); background: rgba(107, 107, 107, 0.12); }
.team-line { font-size: 13px; color: var(--c-text-soft); margin: 4px 0 0; }
.team-line.dim { color: var(--c-text-soft); }
.login-btn { min-height: 44px; padding: 0 18px; flex-shrink: 0; }

/* 数据栏：四个数字并排时，最怕"四个 0 用大红字喊出来"。
   这里把容器降为一块连续面板 + 发丝分隔，数字用正文色，只有"待审核"才允许用红色提醒。 */
.stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  background: var(--c-card);
  border: 1px solid var(--c-line-soft);
  border-radius: var(--r-md);
  overflow: hidden;
}

/* ---- 实践里程 ---- */
.mile-card { margin-top: var(--sp-3); padding: 16px 16px 6px; }
.mile-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.mile-title { font-size: 15px; margin: 0 0 4px; }
.mile-sub { font-size: 11.8px; color: var(--c-text-mute); margin: 0; line-height: 1.6; max-width: 32em; }
.mile-count {
  flex: none; font-size: 12px; color: var(--c-text-mute);
  font-variant-numeric: tabular-nums; padding-top: 2px;
}
.mile-count b { font-size: 17px; color: var(--c-green); }

/* 四段横排：靠一条 1px 的连接线把"这是一段路"讲清，
   完成段填绿、当前段描边、未到的段保持灰。 */
.mile-track {
  list-style: none; margin: 16px 0 10px; padding: 0;
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0; position: relative;
}
.mile {
  position: relative; padding: 0 8px 0 0; min-width: 0;
}
.mile::after {
  content: ''; position: absolute; left: 22px; right: 6px; top: 11px;
  height: 1px; background: var(--c-line); z-index: 0;
}
.mile:last-child::after { display: none; }
.mile.done::after { background: rgba(46, 90, 67, 0.35); }
.mile-dot {
  position: relative; z-index: 1;
  width: 22px; height: 22px; border-radius: 50%;
  display: grid; place-items: center;
  background: var(--c-card); border: 1px solid var(--c-line);
  color: var(--c-text-mute); font-size: 11.5px; font-style: normal;
}
.mile-dot i { font-style: normal; }
.mile.done .mile-dot {
  background: var(--c-green); border-color: var(--c-green); color: #fff;
}
.mile.cur .mile-dot {
  border-color: rgba(46, 90, 67, 0.55); color: var(--c-green);
  box-shadow: 0 0 0 3px rgba(46, 90, 67, 0.08);
}
.mile-body { display: block; margin-top: 7px; padding-right: 4px; }
.mile-body b { display: block; font-size: 13px; font-weight: 600; color: var(--ink-2); }
.mile.done .mile-body b { color: var(--c-green); }
.mile-desc {
  display: block; font-size: 11.5px; line-height: 1.55; margin-top: 2px;
  color: var(--c-text-mute);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.mile.cur .mile-desc { color: var(--ink-3); }
.stat-cell {
  padding: 14px 6px;
  display: flex; flex-direction: column; align-items: center; gap: 3px;
  cursor: pointer;
  transition: background 0.16s ease;
}
.stat-cell + .stat-cell { border-left: 1px solid var(--c-line-soft); }
.stat-cell:hover { background: var(--c-fill); }
.stat-num {
  font-size: 20px; font-weight: 600; line-height: 1.15;
  color: var(--ink-1);
  font-variant-numeric: tabular-nums;
}
.stat-num.num-wait { color: var(--c-red); }
.stat-num.num-ok { color: var(--c-green); }
.stat-label { font-size: 11.5px; color: var(--ink-4); }

/* 区块标题 */
.block-title { font-size: 15px; font-weight: 600; margin: 6px 4px 0; }

/* 内容入口 */
.entries { display: flex; flex-direction: column; gap: 10px; }
.vbadge {
  display: inline-block; margin-left: 6px; padding: 1px 7px;
  border-radius: 999px; font-size: 11.5px; font-weight: 500; vertical-align: 1px;
}
.vbadge.v-verified { background: rgba(46, 90, 67, .12); color: var(--c-green); }
.vbadge.v-pending { background: rgba(180, 130, 40, .14); color: #8A6212; }
.vbadge.v-rejected, .vbadge.v-none { background: var(--c-red-soft); color: var(--c-red); }
.verify-entry { border-color: rgba(46, 90, 67, .22); }
/* 学生未认证红牌：比普通入口更醒目，逼着去学籍认证（防止非学生冒充进来发帖） */
.stu-gate {
  display: flex; align-items: center; gap: 8px; margin: 12px 0 0;
  background: var(--c-red-soft); color: var(--c-red);
  border: 1px solid rgba(200, 16, 46, .25); border-radius: 12px;
  padding: 11px 13px; font-size: 13px; line-height: 1.5; cursor: pointer;
}
.stu-gate b { font-weight: 700; }
.sg-ic { flex: none; }
.sg-arrow { flex: none; margin-left: auto; }
.stu-gate span { flex: 1; }
.se-entry { cursor: pointer; }
.se-entry .entry-arrow.flip { transform: rotate(90deg); }
.se-entry.is-verified { cursor: default; }
.se-panel { display: flex; flex-direction: column; gap: 10px; }
.se-fld { position: relative; display: block; }
.se-ic { position: absolute; left: 12px; top: 50%; transform: translateY(-50%); color: var(--c-text-mute); pointer-events: none; }
.se-input {
  width: 100%; min-height: 46px; padding: 0 12px; font-size: 15px;
  border: 1px solid var(--c-line); border-radius: 8px; background: var(--c-bg); box-sizing: border-box;
}
.se-fld .se-input { padding-left: 36px; }
.se-code { letter-spacing: 0.3em; text-align: center; font-weight: 600; font-size: 18px; }
.se-btn { width: 100%; min-height: 46px; }
.se-actions { display: flex; align-items: center; gap: 10px; }
.se-actions .se-btn { flex: 1; }
.se-hint { font-size: 13px; color: var(--c-text-soft); line-height: 1.7; margin: 0; }
.se-hint b { color: var(--c-text); }
.se-msg { font-size: 13px; color: var(--c-red); margin: 0; }
.se-ok { font-size: 13px; color: var(--c-green, #2E6B4F); margin: 0; }

.entry-card {
  background: var(--c-card); border-radius: 12px; padding: 16px;
  display: flex; align-items: center; cursor: pointer;
}
.entry-main { flex: 1; display: flex; flex-direction: column; gap: 4px; font-size: 15px; }
.entry-sub { font-size: 12px; color: var(--c-text-soft); }
.entry-arrow { color: var(--c-line); }

/* 内嵌列表 */
.card { background: var(--c-card); border-radius: 12px; padding: 14px 16px; }
.chips { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
.chip {
  min-height: 32px; padding: 4px 14px; border-radius: 999px; font-size: 13px;
  border: 1px solid var(--c-line); background: none; color: var(--c-text-soft); cursor: pointer;
}
.chip.on { background: var(--c-red); border-color: var(--c-red); color: #fff; }
.sub-row { padding: 12px 0; border-bottom: 1px solid var(--c-line); }
.sub-row:last-child { border-bottom: none; }
.sub-head { display: flex; align-items: center; gap: 8px; }
.kind-tag { font-size: 12px; color: var(--c-green); background: rgba(46, 90, 67, 0.08); padding: 2px 8px; border-radius: 4px; }
.badge { font-size: 12px; padding: 2px 9px; border-radius: 999px; }
.badge.wait { color: #8a5a12; background: rgba(232, 163, 61, 0.16); }
.badge.ok { color: var(--c-green); background: rgba(46, 90, 67, 0.1); }
.badge.bad { color: var(--c-red); background: rgba(200, 16, 46, 0.08); }
.sub-date { margin-left: auto; font-size: 12px; color: var(--c-text-soft); }
.sub-title { font-size: 14px; font-weight: 600; margin: 6px 0 0; }
.state-line { text-align: center; color: var(--c-text-soft); font-size: 13px; padding: 16px 0; margin: 0; }
.state-line.empty { display: flex; flex-direction: column; align-items: center; gap: 8px; }
.login-hint { display: flex; flex-direction: column; gap: 12px; align-items: center; text-align: center; color: var(--c-text-soft); font-size: 14px; }
.login-hint p { margin: 0; }

/* 菜单 */
.menu { padding: 4px 16px; }
.menu-row {
  display: flex; align-items: center; gap: 12px; min-height: 52px;
  border-bottom: 1px solid var(--c-line); cursor: pointer; border-radius: 6px;
}
.menu-row:last-child { border-bottom: none; }
/* 管理后台入口：只给管理员自己看，给一层极淡的红底把「这不是普通设置项」说出来。
   不给整块红——个人中心是日常刷的页面，太跳会让人以为出事了。 */
.menu-row.admin-row { background: rgba(200, 16, 46, 0.045); }
.menu-row.admin-row .menu-icon { color: var(--c-red); }
.menu-row.admin-row .menu-text { font-weight: 600; }
.menu-row:not(.disabled):hover { background: rgba(107, 107, 107, 0.06); }
.menu-icon { color: var(--c-text-soft); flex-shrink: 0; }
.menu-text { flex: 1; font-size: 15px; }
.menu-value { font-size: 12px; color: var(--c-text-soft); max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.menu-arrow { color: var(--c-line); transition: transform .2s var(--ease-standard, ease); }
.menu-arrow.open { transform: rotate(90deg); }
.menu-row.disabled { cursor: default; opacity: 0.55; }
.soon { font-size: 12px; color: var(--c-gold); }
.logout .menu-text { color: var(--c-red); }

/* 注销：比退出登录更"重"，所以整行都染红，并加一条分隔线 */
.danger-row { border-top: 1px solid var(--c-line); margin-top: 4px; }
.danger-row .menu-text,
.danger-row .menu-icon { color: var(--c-red); }

/* 注销确认面板 */
.del-title { display: flex; align-items: center; gap: 6px; color: var(--c-red); }
.del-body { font-size: 13px; line-height: 1.7; color: var(--c-text-soft); }
.del-body p { margin: 0 0 8px; }
.del-body b { color: var(--c-text); }
.del-body ul { margin: 0 0 10px; padding-left: 18px; }
.del-body li { margin-bottom: 3px; }
.del-note {
  background: var(--c-fill); border-radius: 8px; padding: 8px 10px;
  font-size: 12.5px; margin: 0;
}
.del-field { display: flex; flex-direction: column; gap: 6px; font-size: 13px; }
.del-field span { color: var(--c-text-soft); }
.del-field input {
  min-height: 44px; padding: 0 12px; border: 1px solid var(--c-line);
  border-radius: 10px; background: var(--c-card); color: var(--c-text); font-size: 15px;
}
.del-err { color: var(--c-red); font-size: 13px; margin: 0; }
.del-btn {
  min-height: 46px; border: 0; border-radius: 10px; cursor: pointer;
  background: var(--c-red); color: #fff; font-size: 15px; font-weight: 500;
}
.del-btn:disabled { opacity: 0.6; cursor: default; }
.ghost-btn {
  min-height: 44px; border: 1px solid var(--c-line); border-radius: 10px;
  background: transparent; color: var(--c-text-soft); font-size: 14px; cursor: pointer;
}

/* 弹窗 */
.mask {
  position: fixed; inset: 0; background: rgba(0, 0, 0, 0.4); z-index: 300;
  display: flex; align-items: flex-end; justify-content: center;
}
.sheet {
  background: var(--c-card); width: 100%; max-width: 560px;
  border-radius: 16px 16px 0 0; padding: 12px 20px calc(20px + env(safe-area-inset-bottom));
  display: flex; flex-direction: column; gap: 12px;
}
.sheet-grabber { width: 40px; height: 4px; border-radius: 2px; background: var(--c-line); margin: 0 auto; }
.sheet-title { font-size: 16px; margin: 0; }
.pw-note { font-size: 13px; color: var(--c-text-soft); line-height: 1.6; margin: -4px 0 0; }
.pw-err { color: var(--c-red); font-size: 13px; margin: 0; }
.sheet-input {
  min-height: 46px; padding: 0 12px; font-size: 15px;
  border: 1px solid var(--c-line); border-radius: 8px; background: var(--c-bg);
}

@media (min-width: 1024px) {
  .page { max-width: 720px; }
  .stats { grid-template-columns: repeat(4, 1fr); }
  .mask { align-items: center; }
  .sheet { border-radius: 16px; max-width: 480px; }
}
@media (max-width: 640px) {
  .page { padding: 0 12px 40px; }
  .stats { grid-template-columns: repeat(4, 1fr); gap: 8px; }
  .id-row { flex-wrap: wrap; }
  /* 窄屏上按钮会自然换到第二行，但不要铺满整行——
     一条整宽的大红条会把"登录"变成推销横幅，用户反而想划走。
     靠右、自适应宽度，像一句邀请而不是一个广告位。 */
  .id-row .login-btn { width: auto; margin: 2px 0 0 auto; }

  /* 四段横排到窄屏只剩 85px 一列，"下一步做什么"会被截成半句，
     恰恰把这段设计的重点截掉了。改成 2×2，去掉连接线。 */
  .mile-track { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 14px; }
  .mile::after { display: none; }
  .mile { padding-right: 10px; }
  .mile-desc { -webkit-line-clamp: 3; }
}

/* ---------- 我的关注 ---------- */
.follow-row {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 10px 0; border-bottom: 1px solid var(--c-line);
}
.follow-row:last-child { border-bottom: none; }
.follow-info { min-width: 0; }
.follow-info b { font-size: 14px; display: block; }
.follow-info small { color: var(--c-text-soft); }
.follow-actions { display: flex; gap: 6px; flex: none; }
.fbtn {
  border: 1px solid var(--c-line); background: var(--c-card); color: var(--c-text);
  border-radius: 8px; padding: 5px 10px; font-size: 12px; cursor: pointer;
}
.fbtn:hover { border-color: var(--c-green); color: var(--c-green); }
.fbtn.ghost { border-style: dashed; color: var(--c-text-soft); }
</style>
