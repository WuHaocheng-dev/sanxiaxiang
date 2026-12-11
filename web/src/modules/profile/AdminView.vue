<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import {
  FileText, BadgeCheck, House, GraduationCap, Link2, TriangleAlert, ScrollText,
  RefreshCw, ArrowLeft, LogOut, Inbox, ArrowUpRight, Loader2, ShieldAlert,
  ChevronUp, ChevronDown, ChevronRight
} from 'lucide-vue-next'
import api from '../../services/api.js'
import bus from '../../utils/bus.js'
import { useAuthStore } from '../../stores/auth.js'

const router = useRouter()
const auth = useAuthStore()
/** 需求核实是另一套判断（核单位，不是核内容），单独一页，这里只做入口 */
function goVerify() {
  router.push('/profile/admin/demands')
}

// 路由守卫（体验层）：挂载先 GET /api/admin-me，未登录不渲染队列；
// 真实权限由服务端 Functions + RLS 兜底，前端守卫不构成安全边界。
const unlocked = ref(false)
const checking = ref(true)
const mode = ref('checking') // 'remote' | 'demo'
const roleLabel = ref('管理员')

const pwd = ref('')
const gateMsg = ref('')
const demoConfigured = ref(false)

const items = ref([])
const loading = ref(true)

// 顶栏筛选
const keyword = ref('')
const statusFilter = ref('pending') // pending | approved | rejected | all
const kindFilter = ref('all') // all | forum | practice

// 工作台状态
const activeKey = ref('')
const doneMap = ref({}) // key -> '通过' | '驳回'
const selected = ref(new Set())
const rejectingKey = ref('')
const reason = ref('')
const reasonError = ref('')
const lightboxSrc = ref('')

/* ---- 移动端「列表 → 详情抽屉」 ----
   手机上审核路径必须是一次点击之内完成：点条目 → 全屏看校样 → 底部动作。
   原来校样栏排在队列下面，点完条目要滚半屏去找按钮，等于没做移动端。 */
const isMobile = ref(false)
const mobileDetail = ref(false)
let mq = null
function syncMobile() {
  isMobile.value = !!mq?.matches
  if (!isMobile.value) mobileDetail.value = false
}
watch(mobileDetail, (v) => {
  // 抽屉打开时锁住底层滚动，否则拇指一滑两层一起动
  document.body.style.overflow = v ? 'hidden' : ''
})
const mobileIdx = computed(() => filtered.value.findIndex((i) => rowKey(i) === activeKey.value))
function mobileNav(dir) {
  const list = filtered.value
  if (list.length < 2) return
  const idx = mobileIdx.value < 0 ? 0 : mobileIdx.value
  activeKey.value = rowKey(list[(idx + dir + list.length) % list.length])
  rejectingKey.value = ''
  reason.value = ''
  reasonError.value = ''
}
/** 手机上处理完一条直接推进到下一条未处理的；队列清空就收回抽屉 */
function advanceMobile(fromKey) {
  if (!isMobile.value || !mobileDetail.value) return
  const list = filtered.value
  const idx = list.findIndex((i) => rowKey(i) === fromKey)
  const open = (it) => it && !doneMap.value[rowKey(it)]
  for (let k = idx + 1; k < list.length; k++) if (open(list[k])) { activeKey.value = rowKey(list[k]); return }
  for (let k = 0; k < idx; k++) if (open(list[k])) { activeKey.value = rowKey(list[k]); return }
  mobileDetail.value = false
}

const auditLogs = ref([])
const verifyPending = ref(0)
const mentorPending = ref(0)
const errCount = ref(0)
const demandPending = ref(0)
const lastRefreshAt = ref(null)
const nowTick = ref(Date.now())
let refreshTimer = null
let clockTimer = null

// 二次确认：批量通过、以及任何「不可撤回」的动作都走这里
const confirmState = ref(null)

/* ---- Tab 导航：持久化到 localStorage，管理员下次进来直接回到上次做的事 ---- */
const TABS = [
  { key: 'content',  label: '内容审核',  icon: FileText,      count: () => items.value.filter((i) => !doneMap.value[rowKey(i)]).length },
  { key: 'verify',   label: '身份认证',  icon: BadgeCheck,    count: () => verifyPending.value, link: '/profile/admin/verify', ext: true },
  { key: 'demands',  label: '需求核实',  icon: House,         count: () => demandPending.value, link: '/profile/admin/demands', ext: true },
  { key: 'mentor',   label: '导师入驻',  icon: GraduationCap, count: () => mentorPending.value },
  { key: 'intake',   label: '小队录入',  icon: Link2,         count: () => intakeRows.value.length },
  { key: 'errors',   label: '错误日志',  icon: TriangleAlert, count: () => errCount.value, tone: 'error' },
  { key: 'audit',    label: '审计记录',  icon: ScrollText,    count: () => auditLogs.value.length }
]
const LS_TAB = 'sx:admin-active-tab'
const activeTab = ref(localStorage.getItem(LS_TAB) || 'content')
watch(activeTab, (v) => localStorage.setItem(LS_TAB, v))

/* 「刚刚 N 秒前刷新」需要自己走时钟，模板里直接调 Date.now() 不会触发重渲染 */
const refreshAgo = computed(() => {
  if (!lastRefreshAt.value) return ''
  const s = Math.max(0, Math.round((nowTick.value - lastRefreshAt.value) / 1000))
  return s < 10 ? '刚刚刷新' : s < 60 ? `${s} 秒前刷新` : `${Math.round(s / 60)} 分钟前刷新`
})

/** 等待时长：审核台应该先处理等最久的，日期不能只是个装饰 */
function waitLabel(item) {
  const d = new Date(`${item.date}T00:00:00`)
  if (Number.isNaN(d.getTime())) return ''
  const days = Math.floor((Date.now() - d.getTime()) / 86400000)
  if (days <= 0) return '今日提交'
  return `已等待 ${days} 天`
}

/* ---- 小队录入链接（发到微信群让别的小队自己交材料）---- */
const showIntake = ref(false)
const intakeRows = ref([])
const intakeLoading = ref(false)
const intakeBusy = ref(0)
const intakeError = ref('')

const intakeLink = (row) => `${location.origin}/intake/${row.token}`

async function toggleIntake() {
  showIntake.value = !showIntake.value
  if (showIntake.value && !intakeRows.value.length) await loadIntake()
}

async function loadIntake() {
  intakeLoading.value = true
  intakeError.value = ''
  const res = await api.adminIntakeList()
  intakeLoading.value = false
  if (!res.ok) { intakeError.value = res.message || '读取失败'; return }
  intakeRows.value = res.items
}

async function copyIntake(row) {
  if (!row.token) { intakeError.value = '该队还没有录入链接，点「重置」生成一条'; return }
  const link = intakeLink(row)
  try {
    await navigator.clipboard.writeText(link)
    bus.emit('notify', `已复制：${row.name} 的录入链接`)
  } catch {
    window.prompt('复制这个链接发到群里：', link)
  }
}

/* ---- 导师入驻申请（师者同行老师端）----
   这一块单独做，不塞进上面的帖子/档案队列：
   核实的是「教工身份」，不是内容合规，处置方式也不同（要打电话核实再开通角色）。 */
const showMentor = ref(false)
const mentorRows = ref([])
const mentorLoading = ref(false)
const mentorError = ref('')
const mentorBusy = ref('')

async function toggleMentor() {
  showMentor.value = !showMentor.value
  if (showMentor.value && !mentorRows.value.length) await loadMentor()
}

async function loadMentor() {
  mentorLoading.value = true
  mentorError.value = ''
  try {
    mentorRows.value = await api.listApplications('pending')
  } catch (e) {
    mentorError.value = e?.message || '读取失败'
  } finally {
    mentorLoading.value = false
  }
}

async function reviewMentor(row, approve) {
  const tip = approve
    ? `通过「${row.name}」（${row.school}）的入驻申请？请确认已经电话核实过教工身份。`
    : `驳回「${row.name}」的申请？`
  if (!confirm(tip)) return
  mentorBusy.value = row.id
  const res = await api.reviewApplication(row.id, approve)
  mentorBusy.value = ''
  if (!res.ok) { bus.emit('notify', res.message || '操作失败'); return }
  mentorRows.value = mentorRows.value.filter((x) => x.id !== row.id)
  bus.emit('notify', approve ? '已通过，可通知老师登录使用' : '已驳回')
}

const MENTOR_ROLES = { advisor: '指导教师', youth: '校/院团委', func: '职能部门' }
const mentorRole = (r) => MENTOR_ROLES[r] || r || '未填'

/* ---- 线上错误日志 ----
   用户不会主动说「我这边白屏了」，他们只会不再来。
   这张表是唯一能主动发现线上故障的地方，所以放在审核台最显眼的一层。 */
const showErrLogs = ref(false)
const errRows = ref([])
const errLoading = ref(false)
const errError = ref('')
const errExpanded = ref('')

/* 近 24h 概览：列表之外先给一眼能判断“今天有没有变糟”的数字。
   指纹按 path + message 前 60 字归并，和告警工作流的口径保持一致。 */
const err24Rows = computed(() => {
  const since = Date.now() - 24 * 3600 * 1000
  return errRows.value.filter((r) => {
    const t = new Date(r.at || 0).getTime()
    return Number.isFinite(t) && t >= since
  })
})
const errFatal24 = computed(() => err24Rows.value.filter((r) => r.level === 'fatal').length)
const errTop = computed(() => {
  const map = new Map()
  for (const r of err24Rows.value) {
    const key = `${r.path || '/'}|${String(r.message || '').slice(0, 60)}`
    map.set(key, (map.get(key) || 0) + 1)
  }
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([key, count]) => ({ key, count }))
})

async function toggleErrLogs() {
  showErrLogs.value = !showErrLogs.value
  if (showErrLogs.value && !errRows.value.length) await loadErrLogs()
}

async function loadErrLogs() {
  errLoading.value = true
  errError.value = ''
  try {
    errRows.value = await api.listErrorLogs(200)
  } catch (e) {
    errError.value = e?.message || '读取失败'
  } finally {
    errLoading.value = false
  }
}

function errTime(t) {
  if (!t) return ''
  const d = new Date(t)
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

async function rotateIntake(row) {
  if (!confirm(`重置「${row.name}」的录入链接？旧链接会立刻失效，已经发出去的群消息需要重发。`)) return
  intakeBusy.value = row.teamId
  const res = await api.adminRotateIntake(row.teamId)
  intakeBusy.value = 0
  if (!res.ok) { bus.emit('notify', res.message || '重置失败'); return }
  row.token = res.token
  bus.emit('notify', '已重置，记得把新链接发到群里')
}


// 驳回高频理由：把「写清楚缺什么」变成点一下，再补一句话
const REJECT_PRESETS = [
  '正文信息不足，请补充时间、地点与参与人',
  '附图与正文不符，请重新上传现场照片',
  '疑似含联系方式或广告，请移除后再投',
  '内容与三下乡实践无关'
]

// 演示级敏感词命中（客户端启发式，正式版以服务端词库为准）
const SENSITIVE = ['微信', 'QQ', '加我', '手机', '兼职', '刷单', '红包', '代购', '二维码']
function hits(item) {
  const t = `${item.title || ''}${item.summary || ''}`
  return SENSITIVE.filter((w) => t.includes(w))
}

const rowKey = (i) => `${i.kind}:${i.id}`
// 数据源已含全状态（rpc 返回 pending/published/rejected），doneMap 仅覆盖本次会话的新操作
function effectiveStatus(item) {
  return doneMap.value[rowKey(item)] || item.status || 'pending'
}

const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  return items.value.filter((i) => {
    if (kindFilter.value !== 'all' && i.kind !== kindFilter.value) return false
    if (statusFilter.value !== 'all' && effectiveStatus(i) !== statusFilter.value) return false
    if (kw && !`${i.title || ''}${i.summary || ''}`.toLowerCase().includes(kw)) return false
    return true
  })
})

const activeItem = computed(() => items.value.find((i) => rowKey(i) === activeKey.value) || null)

function setActive(item) {
  activeKey.value = rowKey(item)
  // 手机上点条目 = 打开详情抽屉；桌面行为不变（右侧校样栏联动）
  if (isMobile.value) mobileDetail.value = true
}

onMounted(async () => {
  /* 进后台的两条路：
     ① 账号角色 —— 管理员用自己的邮箱密码登录，进来就该直接看到队列。
        数据接口（get_review_queue / review_decide / verify_*）都是 RPC，
        服务端自己会再判一次 is_reviewer，所以前端这道门只是体验层，
        放开它不会降低安全性。
     ② 共享口令 —— 只能打开后台页面本身。/api/moderation 已移除共享口令读队列
        分支：读队列会 403，裁决也必须用登录审核员身份（服务端按 auth.uid()
        落审计）。共享口令进来看到的是页面骨架，不是真实审核能力。 */
  try {
    await auth.waitReady()
  } catch { /* pinia 未就绪时按未登录处理 */ }

  // api 领域是懒加载的：setup 阶段直接读会拿到转发函数（恒为真），
  // 这里 await 一次，既兼容同步返回值，也等懒加载完成后再决定演示口令按钮。
  demoConfigured.value = Boolean(await api.demoTokenConfigured())

  // 顶栏刷新时间需要秒级跳字，否则「刚刚 300s 前刷新」会一直停在那儿
  clockTimer = setInterval(() => { nowTick.value = Date.now() }, 15000)

  // 移动端断点监听：与样式里的 720px 保持一致
  mq = window.matchMedia('(max-width: 720px)')
  syncMobile()
  if (mq.addEventListener) mq.addEventListener('change', syncMobile)
  else mq.addListener(syncMobile)

  if (auth.canReview) {
    mode.value = 'role'
    roleLabel.value = auth.profile?.role === 'admin' ? '管理员' : '版主'
    unlocked.value = true
    await load()
    checking.value = false
    window.addEventListener('keydown', onKey)
    // 60 秒自动刷新：审核台是轮询场景，别让管理员看到过期队列
    refreshTimer = setInterval(() => { if (document.visibilityState === 'visible') load() }, 60000)
    return
  }

  const s = await api.adminCheckSession()
  mode.value = s.mode
  if (s.authed) {
    roleLabel.value = s.role
    unlocked.value = true
    await load()
    refreshTimer = setInterval(() => { if (document.visibilityState === 'visible') load() }, 60000)
  }
  checking.value = false
  window.addEventListener('keydown', onKey)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKey)
  if (refreshTimer) { clearInterval(refreshTimer); refreshTimer = null }
  if (clockTimer) { clearInterval(clockTimer); clockTimer = null }
  if (mq) {
    if (mq.removeEventListener) mq.removeEventListener('change', syncMobile)
    else mq.removeListener(syncMobile)
  }
  document.body.style.overflow = ''
})

// 键盘快捷键：↑↓ 切换条目、A 通过、R 驳回、Enter 确认驳回、Esc 关闭弹层
function onKey(e) {
  if (confirmState.value) {
    if (e.key === 'Escape') { confirmState.value = null; return }
    if (e.key === 'Enter') {
      e.preventDefault()
      const fn = confirmState.value.onOk
      confirmState.value = null
      fn?.()
    }
    return
  }
  if (e.key === 'Escape') {
    if (lightboxSrc.value) { lightboxSrc.value = ''; return }
    if (rejectingKey.value) { rejectingKey.value = ''; reason.value = ''; return }
    if (mobileDetail.value) { mobileDetail.value = false; return }
    return
  }
  const tag = e.target.tagName
  const isTyping = tag === 'INPUT' || tag === 'TEXTAREA'
  if (e.key === 'Enter' && rejectingKey.value) {
    e.preventDefault()
    if (activeItem.value) confirmReject(activeItem.value)
    return
  }
  if (isTyping || !unlocked.value) return
  const list = filtered.value
  if (!list.length) return
  const idx = list.findIndex((i) => rowKey(i) === activeKey.value)
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    setActive(list[(idx + 1 + list.length) % list.length])
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    setActive(list[(idx - 1 + list.length) % list.length])
  } else if (e.key === 'a' || e.key === 'A') {
    const it = list.find((i) => rowKey(i) === activeKey.value)
    if (it) approve(it)
  } else if (e.key === 'r' || e.key === 'R') {
    const it = list.find((i) => rowKey(i) === activeKey.value)
    if (it) startReject(it)
  }
}

async function login() {
  gateMsg.value = ''
  const res = await api.adminLogin(pwd.value)
  if (res.ok) {
    mode.value = res.mode
    unlocked.value = true
    pwd.value = ''
    gateMsg.value = ''
    await load()
  } else {
    gateMsg.value = res.message
  }
}

async function logout() {
  // 角色登录的人没有服务端 cookie 可清，「退出后台」就是回个人中心
  if (mode.value === 'role') { router.push('/profile'); return }
  await api.adminLogout()
  unlocked.value = false
  items.value = []
  doneMap.value = {}
}

async function load() {
  loading.value = true
  items.value = await api.getPendingItems()
  auditLogs.value = await api.getAuditLogs()
  loading.value = false
  // 自动刷新后条目可能已被别人处理掉：选中项失效就落到第一条，别让右侧空白
  const stillThere = items.value.some((i) => rowKey(i) === activeKey.value)
  if ((!activeKey.value || !stillThere) && items.value.length) activeKey.value = rowKey(items.value[0])

  // 并行拉所有队列的待审数——仪表盘卡片要一眼看清「还有多少事要做」
  await Promise.allSettled([
    api.queue('pending').then((q) => { verifyPending.value = q.ok ? q.items.length : 0 }),
    api.listApplications('pending').then((rows) => { mentorPending.value = rows?.length || 0 }),
    api.listErrorLogs(1).then((rows) => { errCount.value = rows?.length || 0 }),
    // 需求核实待审数：从 demands 域取 verify_status='pending' 的 count
    api.getPendingDemandCount?.().then((n) => { demandPending.value = n || 0 }).catch(() => {})
  ])
  lastRefreshAt.value = Date.now()
}

async function refresh() {
  await load()
  // 刷新当前 tab 的子数据（mentor/intake/errors 可能还没加载过）
  if (activeTab.value === 'mentor' && mentorRows.value.length) await loadMentor()
  if (activeTab.value === 'intake' && intakeRows.value.length) await loadIntake()
  if (activeTab.value === 'errors' && errRows.value.length) await loadErrLogs()
  bus.emit('notify', '已刷新')
}

async function approve(item) {
  const key = rowKey(item)
  if (doneMap.value[key]) return
  const res = await api.reviewItem(item.kind, item.id, 'approve', '', roleLabel.value)
  if (res.ok) {
    doneMap.value = { ...doneMap.value, [key]: 'published' }
    bus.emit('notify', `《${item.title}》已发布`)
    auditLogs.value = await api.getAuditLogs()
    advanceMobile(key)
  } else {
    // 此前失败静默：审核员以为已通过，条目却还在队列里
    bus.emit('notify', res.message || '审核操作失败，请重试')
  }
}

function startReject(item) {
  // 点列表行的「驳回」时也必须把该条设为选中：理由框长在右侧校样栏里，
  // 不设选中就会出现「点了驳回却没有任何输入框」。
  setActive(item)
  rejectingKey.value = rowKey(item)
  reason.value = ''
  reasonError.value = ''
}

async function confirmReject(item) {
  reasonError.value = ''
  const why = reason.value.trim()
  if (!why) {
    reasonError.value = '驳回必须填写理由。'
    return
  }
  const res = await api.reviewItem(item.kind, item.id, 'reject', why, roleLabel.value)
  if (res.ok) {
    doneMap.value = { ...doneMap.value, [rowKey(item)]: 'rejected' }
    rejectingKey.value = ''
    reason.value = ''
    // 此前先清空 reason 再拼提示，审核员看到的永远是「已驳回：」后面空着
    bus.emit('notify', `《${item.title}》已驳回：${why}`)
    auditLogs.value = await api.getAuditLogs()
    advanceMobile(rowKey(item))
  } else {
    reasonError.value = res.message || '驳回失败，请重试'
  }
}

function toggleSelect(key) {
  const s = new Set(selected.value)
  if (s.has(key)) s.delete(key)
  else s.add(key)
  selected.value = s
}

function confirmOk() {
  const fn = confirmState.value?.onOk
  confirmState.value = null
  fn?.()
}

function batchApprove() {
  if (!selected.value.size) return
  confirmState.value = {
    title: `批量通过 ${selected.value.size} 条内容？`,
    desc: '通过后会立刻对全站可见，且无法在这里撤回。请确认已逐条看过正文与附图。',
    okText: '确认通过',
    danger: false,
    onOk: doBatchApprove
  }
}

async function doBatchApprove() {
  // 逐条调用并统计成败——此前复用 approve() 会静默吞掉单条失败，审核员无从知晓
  const targets = [...selected.value]
    .map((key) => items.value.find((i) => rowKey(i) === key))
    .filter((it) => it && !doneMap.value[rowKey(it)])
  if (!targets.length) { selected.value = new Set(); return }
  let okCount = 0
  for (const item of targets) {
    const res = await api.reviewItem(item.kind, item.id, 'approve', '', roleLabel.value)
    if (res.ok) {
      doneMap.value = { ...doneMap.value, [rowKey(item)]: 'published' }
      okCount++
    }
  }
  selected.value = new Set()
  bus.emit('notify', okCount === targets.length
    ? `批量通过完成（${okCount} 条）`
    : `批量通过：成功 ${okCount}/${targets.length}，失败条目请单独处理`)
  if (okCount) auditLogs.value = await api.getAuditLogs()
}
</script>

<template>
  <div class="container page admin-page">
    <!-- 门禁 -->
    <div v-if="!unlocked && !checking" class="card gate-card">
      <h1 class="gate-title">管理后台 · 登录</h1>
      <p class="gate-note">请输入管理员访问口令。口令由部署环境配置，忘记请联系运维。</p>
      <label class="big-field">
        <span class="field-label">访问口令</span>
        <input v-model="pwd" class="big-input gate-input" type="password" placeholder="请输入"
          :disabled="mode === 'demo' && !demoConfigured" @keyup.enter="login" />
      </label>
      <button class="btn gate-btn" :disabled="mode === 'demo' && !demoConfigured" @click="login">登录</button>
      <p v-if="mode === 'demo' && !demoConfigured" class="gate-msg">未配置演示口令。</p>
      <p v-if="gateMsg" class="gate-msg">{{ gateMsg }}</p>
    </div>

    <!-- 工作台 -->
    <template v-else>
      <!-- 顶栏：印章 + 角色 / 环境 / 刷新时间 + 动作 -->
      <header class="rv-head">
        <div class="rv-brand">
          <span class="rv-seal">审</span>
          <div>
            <h1 class="rv-title">管理后台</h1>
            <small class="rv-sub">
              {{ roleLabel }} · {{ mode === 'demo' ? '演示模式（无真实数据）' : '正式环境' }}
              <template v-if="refreshAgo"> · {{ refreshAgo }}</template>
            </small>
            <p class="rv-desc">
              三个队列分开判断：内容能不能让人看、身份是不是本校学生、需求方是不是真实单位。
            </p>
          </div>
        </div>
        <div class="rv-head-actions">
          <button class="btn btn-quiet btn-sm" :disabled="loading" @click="refresh">
            <RefreshCw :size="14" :class="{ spin: loading }" />刷新
          </button>
          <button class="btn btn-quiet btn-sm" @click="router.push('/profile')">
            <ArrowLeft :size="14" />个人中心
          </button>
          <button class="btn btn-quiet btn-sm logout" @click="logout">
            <LogOut :size="14" />退出
          </button>
        </div>
      </header>
      <div v-if="mode === 'demo'" class="demo-banner">演示模式 · 无真实数据</div>

      <!-- 数字条：一眼看到还有多少事要做 -->
      <div class="rv-kpis">
        <button class="rv-kpi" data-tone="pending" :class="{ 'is-active': activeTab === 'content' }"
          @click="activeTab = 'content'">
          <span class="rv-kpi-num" :data-zero="TABS[0].count() ? '0' : '1'">{{ TABS[0].count() }}</span>
          <span class="rv-kpi-lbl">内容待审</span>
          <span class="rv-kpi-note">帖子 · 实践档案</span>
        </button>
        <button class="rv-kpi" data-tone="pending" :class="{ 'is-active': activeTab === 'verify' }"
          @click="activeTab = 'verify'">
          <span class="rv-kpi-num" :data-zero="verifyPending ? '0' : '1'">{{ verifyPending }}</span>
          <span class="rv-kpi-lbl">认证待审</span>
          <span class="rv-kpi-note">学生证 · 学号</span>
        </button>
        <button class="rv-kpi" data-tone="pending" :class="{ 'is-active': activeTab === 'demands' }"
          @click="activeTab = 'demands'">
          <span class="rv-kpi-num" :data-zero="demandPending ? '0' : '1'">{{ demandPending }}</span>
          <span class="rv-kpi-lbl">需求核实</span>
          <span class="rv-kpi-note">单位 · 电话</span>
        </button>
        <button class="rv-kpi" data-tone="success" :class="{ 'is-active': activeTab === 'mentor' }"
          @click="activeTab = 'mentor'">
          <span class="rv-kpi-num" :data-zero="mentorPending ? '0' : '1'">{{ mentorPending }}</span>
          <span class="rv-kpi-lbl">导师入驻</span>
          <span class="rv-kpi-note">教工身份</span>
        </button>
      </div>

      <!-- Tab 导航 -->
      <nav class="rv-tabs" role="tablist">
        <button
          v-for="t in TABS"
          :key="t.key"
          class="rv-tab"
          :class="{ on: activeTab === t.key }"
          @click="t.link ? router.push(t.link) : (activeTab = t.key)"
        >
          <component :is="t.icon" :size="15" class="rv-tab-ic" />
          <span>{{ t.label }}</span>
          <span v-if="t.count()" class="rv-badge" :data-tone="t.tone">{{ t.count() }}</span>
          <ArrowUpRight v-if="t.ext" :size="12" class="ext-ic" />
        </button>
      </nav>

      <!-- Tab 内容：内容审核（保留完整双栏工作台） -->
      <section v-if="activeTab === 'content'" class="admin-tab-panel">
        <!-- 搜索 + 筛选 -->
        <div class="toolbar">
          <input v-model="keyword" class="search-input" type="search" placeholder="搜索标题 / 正文…" />
          <div class="status-tabs">
            <button class="status-btn" :class="{ on: statusFilter === 'pending' }" @click="statusFilter = 'pending'">待审核</button>
            <button class="status-btn" :class="{ on: statusFilter === 'published' }" @click="statusFilter = 'published'">已发布</button>
            <button class="status-btn" :class="{ on: statusFilter === 'rejected' }" @click="statusFilter = 'rejected'">已驳回</button>
            <button class="status-btn" :class="{ on: statusFilter === 'all' }" @click="statusFilter = 'all'">全部</button>
          </div>
          <div class="kind-tabs">
            <button class="kind-btn" :class="{ on: kindFilter === 'all' }" @click="kindFilter = 'all'">全部类型</button>
            <button class="kind-btn" :class="{ on: kindFilter === 'forum' }" @click="kindFilter = 'forum'">帖子</button>
            <button class="kind-btn" :class="{ on: kindFilter === 'practice' }" @click="kindFilter = 'practice'">实践档案</button>
          </div>
          <button class="btn btn-ghost batch-approve-btn" :disabled="!selected.size" @click="batchApprove">
            批量通过（{{ selected.size }}）
          </button>
          <span class="rv-hint">
            <kbd class="rv-kbd">↑</kbd><kbd class="rv-kbd">↓</kbd> 切换
            <kbd class="rv-kbd">A</kbd> 通过
            <kbd class="rv-kbd">R</kbd> 驳回
          </span>
        </div>

        <!-- 双栏工作台 -->
        <div class="workbench">
          <div class="review-list">
            <p v-if="loading" class="rv-state">
              <Loader2 :size="16" class="spin inline-ic" />正在读取队列…
            </p>
            <div v-else-if="filtered.length === 0" class="rv-empty">
              <Inbox :size="34" :stroke-width="1.3" />
              <b>{{ keyword.trim() ? '没有匹配的条目' : statusFilter === 'pending' ? '待审队列已清空' : '这个状态下还没有条目' }}</b>
              <p>{{ keyword.trim() ? '换个关键词，或把筛选切回「全部」。' : '新的投稿会出现在这里，页面每 60 秒自动刷新。' }}</p>
            </div>
            <div v-for="item in filtered" :key="rowKey(item)" class="card queue-row"
              :class="{ active: rowKey(item) === activeKey, done: !!doneMap[rowKey(item)] }"
              @click="setActive(item)">
              <div class="row-lead">
                <label class="row-check" @click.stop>
                  <input type="checkbox" :checked="selected.has(rowKey(item))" @change="toggleSelect(rowKey(item))" />
                </label>
                <div class="row-body">
                  <div class="row-topline">
                    <b class="row-title">{{ item.title }}</b>
                    <span class="kind-tag" :class="{ practice: item.kind === 'practice' }">{{ item.kindLabel }}</span>
                  </div>
                  <p class="row-summary">{{ item.summary }}</p>
                  <div v-if="hits(item).length" class="hit-row">
                    <span v-for="h in hits(item)" :key="h" class="hit-tag">敏感词 · {{ h }}</span>
                  </div>
                  <span class="row-meta">
                    {{ item.author }} · {{ item.date }}
                    <template v-if="!doneMap[rowKey(item)] && waitLabel(item)"> · <em class="wait-tag">{{ waitLabel(item) }}</em></template>
                  </span>
                  <span v-if="item.source === 'intake'" class="src-tag">小队自填</span>
                </div>
              </div>
              <div class="row-actions">
                <template v-if="!doneMap[rowKey(item)]">
                  <button class="btn approve-btn" @click.stop="approve(item)">通过</button>
                  <button class="btn btn-ghost reject-btn" @click.stop="startReject(item)">驳回</button>
                </template>
                <span v-else class="done-chip" :class="{ rejected: doneMap[rowKey(item)] === 'rejected' }">
                  {{ doneMap[rowKey(item)] === 'published' ? '已发布' : '已驳回' }}
                </span>
                <!-- 手机上的「点进来审」引导：桌面不显示 -->
                <ChevronRight :size="16" class="row-go" />
              </div>
            </div>
          </div>

          <aside v-if="activeItem" class="card preview-pane">
            <span class="kind-tag" :class="{ practice: activeItem.kind === 'practice' }">{{ activeItem.kindLabel }}</span>
            <h2 class="preview-title">{{ activeItem.title }}</h2>
            <p class="preview-meta">提交人：{{ activeItem.author }} · {{ activeItem.date }}</p>
            <p class="preview-meta">联系方式：{{ activeItem.contact || '未提供' }} · 地区：{{ activeItem.region || '未提供' }}</p>
            <p class="preview-body">{{ activeItem.summary }}</p>
            <div v-if="activeItem.images && activeItem.images.length" class="preview-pics">
              <img v-for="(src, i) in activeItem.images" :key="i" :src="src" class="preview-pic"
                alt="投稿附图" loading="lazy" @click="lightboxSrc = src" />
            </div>

            <div v-if="rejectingKey === rowKey(activeItem)" class="reason-box">
              <div class="rv-chips">
                <button v-for="r in REJECT_PRESETS" :key="r" type="button" class="rv-chip"
                  @click="reason = r">{{ r }}</button>
              </div>
              <textarea v-model="reason" class="big-input reason-input" rows="3"
                placeholder="请填写驳回理由（必填，将写入 review_note 展示给投稿人）" />
              <p v-if="reasonError" class="reason-error">{{ reasonError }}</p>
              <div class="reason-actions">
                <button class="btn btn-ghost" @click="rejectingKey = ''">取消</button>
                <button class="btn" @click="confirmReject(activeItem)">确认驳回</button>
              </div>
            </div>
            <div v-else class="pane-actions">
              <button class="btn approve-btn" :disabled="!!doneMap[rowKey(activeItem)]" @click="approve(activeItem)">通过</button>
              <button class="btn btn-ghost reject-btn" :disabled="!!doneMap[rowKey(activeItem)]" @click="startReject(activeItem)">驳回</button>
            </div>
          </aside>
        </div>
      </section>

      <!-- 身份认证：跳转专用页（有完整的文档预览 + 审批流） -->
      <section v-else-if="activeTab === 'verify'" class="admin-tab-panel">
        <div class="card shortcut-card">
          <div class="sc-icon">🪪</div>
          <div class="sc-body">
            <h2>校园身份认证审核</h2>
            <p class="sc-desc">审核同学提交的学生证/学籍材料，通过后解锁「已认证」徽章。待审核：<b>{{ verifyPending }}</b></p>
          </div>
          <button class="btn primary" @click="router.push('/profile/admin/verify')">进入审核台 →</button>
        </div>
      </section>

      <!-- 需求核实 -->
      <section v-else-if="activeTab === 'demands'" class="admin-tab-panel">
        <div class="card shortcut-card">
          <div class="sc-icon">🏘</div>
          <div class="sc-body">
            <h2>乡村需求核实</h2>
            <p class="sc-desc">审核村集体/乡镇提交的需求，核实主体身份与联系方式。待核实：<b>{{ demandPending }}</b></p>
          </div>
          <button class="btn primary" @click="router.push('/profile/admin/demands')">进入核实台 →</button>
        </div>
      </section>

      <!-- 导师入驻：直接在 Tab 内审核 -->
      <section v-else-if="activeTab === 'mentor'" class="admin-tab-panel">
        <div class="tab-section-head">
          <h2>导师入驻申请</h2>
          <button class="btn btn-ghost sm" @click="loadMentor">🔄 重新加载</button>
        </div>
        <p v-if="mentorLoading" class="intake-state">读取中…</p>
        <p v-else-if="mentorError" class="intake-state err">{{ mentorError }}</p>
        <div v-for="row in mentorRows" :key="row.id" class="card intake-row mentor-row">
          <div class="ir-main">
            <b>{{ row.name }}<span class="role-tag">{{ mentorRole(row.role) }}</span></b>
            <small>{{ row.school }}<template v-if="row.title"> · {{ row.title }}</template></small>
            <small>{{ row.phone }}<template v-if="row.email"> · {{ row.email }}</template></small>
            <small v-if="row.teamsText">带队/意向：{{ row.teamsText }}</small>
            <small v-if="row.note">诉求：{{ row.note }}</small>
          </div>
          <div class="ir-acts">
            <button class="btn btn-ghost sm" :disabled="mentorBusy === row.id" @click="reviewMentor(row, false)">驳回</button>
            <button class="btn primary sm" :disabled="mentorBusy === row.id" @click="reviewMentor(row, true)">通过</button>
          </div>
        </div>
        <p v-if="!mentorLoading && !mentorError && !mentorRows.length" class="intake-state">暂无待核实的入驻申请。</p>
      </section>

      <!-- 小队录入链接 -->
      <section v-else-if="activeTab === 'intake'" class="admin-tab-panel">
        <div class="tab-section-head">
          <h2>小队资料录入链接</h2>
          <button class="btn btn-ghost sm" @click="loadIntake">🔄 重新加载</button>
        </div>
        <p class="tab-section-note">发到微信群，小队自己填；免注册、进审核队列。</p>
        <p v-if="intakeLoading" class="intake-state">读取中…</p>
        <p v-else-if="intakeError" class="intake-state err">{{ intakeError }}</p>
        <div v-for="row in intakeRows" :key="row.teamId" class="card intake-row">
          <div class="ir-main">
            <b>{{ row.name }}<span v-if="row.isDemo" class="demo-tag">示例</span></b>
            <small>{{ row.school || '学校待补' }}<template v-if="row.region"> · {{ row.region }}</template></small>
          </div>
          <span class="ir-stat">收录 {{ row.total }} · 待审 {{ row.pending }}</span>
          <div class="ir-acts">
            <button class="btn btn-ghost sm" @click="copyIntake(row)">复制链接</button>
            <button class="btn btn-ghost sm" :disabled="intakeBusy === row.teamId" @click="rotateIntake(row)">
              {{ intakeBusy === row.teamId ? '重置中…' : '重置' }}
            </button>
          </div>
        </div>
        <p v-if="!intakeLoading && !intakeError && !intakeRows.length" class="intake-state">
          还没有队伍，先去「组队大厅」建一支，或让队伍负责人登记。
        </p>
      </section>

      <!-- 错误日志 -->
      <section v-else-if="activeTab === 'errors'" class="admin-tab-panel">
        <div class="tab-section-head">
          <h2>线上错误日志</h2>
          <button class="btn btn-ghost sm" @click="loadErrLogs">🔄 重新加载</button>
        </div>
        <p class="tab-section-note">前端异常自动上报；用户不吭声的时候，这里能看出他们卡在哪一步。</p>
        <div class="err-kpis">
          <div class="err-kpi">
            <b>{{ err24Rows.length }}</b>
            <span>近 24h 错误（≤200）</span>
          </div>
          <div class="err-kpi" :class="{ hot: errFatal24 > 0 }">
            <b>{{ errFatal24 }}</b>
            <span>fatal</span>
          </div>
          <div class="err-kpi">
            <b>{{ errTop[0]?.count || 0 }}</b>
            <span>最高重复</span>
          </div>
        </div>
        <div v-if="errTop.length" class="err-top">
          <p v-for="t in errTop" :key="t.key" class="err-top-row">
            <span class="err-top-count">{{ t.count }}×</span>
            <span class="err-top-key">{{ t.key }}</span>
          </p>
        </div>
        <p v-if="errLoading" class="intake-state">读取中…</p>
        <p v-else-if="errError" class="intake-state err">{{ errError }}</p>
        <div v-for="row in errRows" :key="row.id" class="card intake-row err-row">
          <div class="ir-main">
            <b>
              <span class="err-level" :class="row.level">{{ row.level === 'promise' ? '异步' : '异常' }}</span>
              {{ row.message }}
            </b>
            <small>
              <template v-if="row.path">{{ row.path }}</template>
              <template v-if="row.version"> · v{{ row.version }}</template>
              <template v-if="row.at"> · {{ errTime(row.at) }}</template>
            </small>
            <small v-if="row.stack && errExpanded !== row.id" class="err-more" @click="errExpanded = row.id">
              点击查看调用栈
            </small>
            <pre v-else-if="row.stack" class="err-stack" @click="errExpanded = ''">{{ row.stack }}</pre>
          </div>
        </div>
        <p v-if="!errLoading && !errError && !errRows.length" class="intake-state">最近没有前端报错。</p>
      </section>

      <!-- 审计记录 -->
      <section v-else-if="activeTab === 'audit'" class="admin-tab-panel">
        <div class="tab-section-head">
          <h2>审核记录</h2>
          <button class="btn btn-ghost sm" @click="load">🔄 重新加载</button>
        </div>
        <p v-if="!auditLogs.length" class="intake-state">还没有审核记录。</p>
        <div v-for="(l, i) in auditLogs" :key="i" class="card audit-row">
          <span class="a-act" :class="{ rej: l.action === '驳回' }">{{ l.action }}</span>
          <span class="a-target">《{{ l.title }}》（{{ l.objectKind }}）</span>
          <span v-if="l.reason" class="a-reason">理由：{{ l.reason }}</span>
          <span class="a-meta">{{ l.operator }} · {{ new Date(l.at).toLocaleString('zh-CN') }}</span>
        </div>
      </section>
    </template>

    <!-- 移动端详情抽屉：点列表项 → 全屏校样 → 底部固定动作（桌面不渲染） -->
    <div v-if="isMobile && mobileDetail && activeItem" class="m-drawer" role="dialog" aria-modal="true" aria-label="审核详情">
      <header class="m-bar">
        <button type="button" class="m-back" @click="mobileDetail = false">
          <ArrowLeft :size="17" /><span>队列</span>
        </button>
        <span class="m-pos">{{ mobileIdx + 1 }} / {{ filtered.length }}</span>
        <div class="m-nav">
          <button type="button" class="m-nav-btn" :disabled="filtered.length < 2" aria-label="上一条" @click="mobileNav(-1)">
            <ChevronUp :size="18" />
          </button>
          <button type="button" class="m-nav-btn" :disabled="filtered.length < 2" aria-label="下一条" @click="mobileNav(1)">
            <ChevronDown :size="18" />
          </button>
        </div>
      </header>

      <div class="m-scroll">
        <span class="kind-tag" :class="{ practice: activeItem.kind === 'practice' }">{{ activeItem.kindLabel }}</span>
        <h2 class="preview-title">{{ activeItem.title }}</h2>
        <p class="preview-meta">提交人：{{ activeItem.author }} · {{ activeItem.date }}</p>
        <p class="preview-meta">联系方式：{{ activeItem.contact || '未提供' }} · 地区：{{ activeItem.region || '未提供' }}</p>
        <div v-if="hits(activeItem).length" class="hit-row">
          <span v-for="h in hits(activeItem)" :key="h" class="hit-tag">敏感词 · {{ h }}</span>
        </div>
        <p class="preview-body">{{ activeItem.summary }}</p>
        <div v-if="activeItem.images && activeItem.images.length" class="preview-pics">
          <img v-for="(src, i) in activeItem.images" :key="i" :src="src" class="preview-pic"
            alt="投稿附图" loading="lazy" @click="lightboxSrc = src" />
        </div>
        <template v-if="rejectingKey === rowKey(activeItem)">
          <div class="rv-chips">
            <button v-for="r in REJECT_PRESETS" :key="r" type="button" class="rv-chip"
              @click="reason = r">{{ r }}</button>
          </div>
          <textarea v-model="reason" class="big-input reason-input" rows="4"
            placeholder="请填写驳回理由（必填，将写入 review_note 展示给投稿人）" />
          <p v-if="reasonError" class="reason-error">{{ reasonError }}</p>
        </template>
      </div>

      <footer class="m-actions">
        <template v-if="rejectingKey === rowKey(activeItem)">
          <button type="button" class="btn btn-ghost" @click="rejectingKey = ''; reason = ''; reasonError = ''">取消</button>
          <button type="button" class="btn" @click="confirmReject(activeItem)">确认驳回</button>
        </template>
        <template v-else-if="!doneMap[rowKey(activeItem)]">
          <button type="button" class="btn btn-ghost reject-btn" @click="startReject(activeItem)">驳回</button>
          <button type="button" class="btn approve-btn" @click="approve(activeItem)">通过</button>
        </template>
        <template v-else>
          <span class="m-done done-chip" :class="{ rejected: doneMap[rowKey(activeItem)] === 'rejected' }">
            {{ doneMap[rowKey(activeItem)] === 'published' ? '已发布' : '已驳回' }}
          </span>
          <button type="button" class="btn" @click="mobileNav(1)">下一条</button>
        </template>
      </footer>
    </div>

    <!-- 二次确认：批量通过 / 不可撤回的批量动作 -->
    <div v-if="confirmState" class="rv-modal-mask" @click.self="confirmState = null">
      <div class="rv-modal" role="dialog" aria-modal="true">
        <h3>{{ confirmState.title }}</h3>
        <p>{{ confirmState.desc }}</p>
        <div class="rv-modal-actions">
          <button class="btn btn-quiet" @click="confirmState = null">取消</button>
          <button class="btn" @click="confirmOk">{{ confirmState.okText }}</button>
        </div>
      </div>
    </div>

    <!-- lightbox -->
    <div v-if="lightboxSrc" class="lightbox" @click="lightboxSrc = ''">
      <img :src="lightboxSrc" alt="放大查看" />
    </div>
  </div>
</template>

<style scoped>
.page { padding-top: 20px; padding-bottom: 32px; }
.admin-page { max-width: 1120px; }

.demo-banner {
  background: var(--c-gold); color: #fff; font-size: 13px;
  border-radius: 8px; padding: 10px 14px; margin-top: 12px; text-align: center;
}

/* ========== 顶栏补充 ========== */
.btn-sm {
  min-height: 34px;
  padding: 0 12px;
  font-size: 12.8px;
  gap: 5px;
}
.logout { color: var(--c-text-mute) !important; border-color: transparent !important; }
.logout:hover { color: var(--c-red) !important; border-color: rgba(200, 16, 46, 0.3) !important; background: var(--c-red-soft) !important; }
.ext-ic { color: var(--c-text-mute); opacity: .7; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

/* ========== Tab 面板 ========== */
.admin-tab-panel { min-height: 320px; }
.tab-section-head {
  display: flex; align-items: center; justify-content: space-between;
  gap: 10px; margin-bottom: 10px;
}
.tab-section-head h2 { font-size: 16px; margin: 0; }
.tab-section-note {
  font-size: 13px; color: var(--c-text-soft); margin: 0 0 10px;
}

/* 快捷入口卡片（verify / demands 专用） */
.shortcut-card {
  display: flex; align-items: center; gap: 16px;
  padding: 20px 22px;
}
.sc-icon { font-size: 36px; line-height: 1; flex-shrink: 0; }
.sc-body { flex: 1; min-width: 0; }
.sc-body h2 { font-size: 16px; margin: 0 0 6px; }
.sc-desc { font-size: 13px; color: var(--c-text-soft); margin: 0; line-height: 1.6; }

/* ========== 门禁 ========== */
.gate-card { max-width: 420px; margin: 36px auto 0; padding: 28px 24px; }
.gate-title { font-size: 20px; margin: 0 0 8px; }
.gate-note { font-size: 13px; color: var(--c-text-soft); margin: 0 0 18px; line-height: 1.7; }
.big-field { display: block; margin-bottom: 14px; }
.field-label { display: block; font-size: 13px; color: var(--c-text-soft); margin-bottom: 6px; }
.big-input {
  width: 100%; min-height: 48px; padding: 0 12px; font-size: 16px;
  border: 1px solid var(--c-line); border-radius: 8px;
}
.gate-btn { min-height: 48px; width: 100%; }
.gate-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.gate-msg { font-size: 13px; color: var(--c-red); margin: 12px 0 0; }

/* ========== 顶栏筛选（内容审核 Tab 内） ========== */
.toolbar {
  display: flex; flex-wrap: wrap; align-items: center; gap: 10px;
  padding: 10px 0 14px; border-bottom: 1px solid var(--c-line); margin-bottom: 14px;
}
.search-input {
  flex: 1 1 220px; min-height: 44px; padding: 0 12px; font-size: 15px;
  border: 1px solid var(--c-line); border-radius: 8px; background: var(--c-card);
}
.status-tabs, .kind-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.status-btn, .kind-btn {
  min-height: 40px; padding: 6px 14px; border-radius: 999px; cursor: pointer; font-size: 13px;
  border: 1px solid var(--c-line); background: var(--c-card); color: var(--c-text-soft);
}
.status-btn.on { background: var(--c-text); border-color: var(--c-text); color: var(--c-bg); }
.kind-btn.on { background: var(--c-red); border-color: var(--c-red); color: #fff; }
.batch-approve-btn { min-height: 44px; }
.batch-approve-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.kbd-hint { font-size: 12px; color: var(--c-text-soft); margin-left: auto; }

/* ========== 工作台 ========== */
.workbench { display: flex; flex-direction: column; gap: 14px; align-items: flex-start; }
.review-list { width: 100%; display: flex; flex-direction: column; gap: 12px; }

.queue-row {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: start;
  gap: 10px 12px;
  cursor: pointer; padding-left: 18px;
  transition: border-color .15s ease, box-shadow .15s ease;
}
.row-lead { display: flex; gap: 10px; min-width: 0; }
.queue-row::before {
  content: '';
  position: absolute; inset: 0 auto 0 0; width: 3px;
  border-radius: 12px 0 0 12px;
  background: var(--c-pending);
}
.queue-row:hover { border-color: var(--ink-5); box-shadow: var(--shadow-sm); }
.queue-row.active { border-color: var(--c-red); box-shadow: 0 0 0 2px rgba(200, 16, 46, 0.08); }
.queue-row.active::before { background: var(--c-red); }
.queue-row.done::before { background: var(--c-line); }
.wait-tag { font-style: normal; color: var(--c-pending); font-weight: 500; }
.row-check { flex-shrink: 0; padding-top: 4px; }
.row-check input { width: 18px; height: 18px; cursor: pointer; }
.kind-tag {
  flex-shrink: 0; font-size: 12px; padding: 3px 10px; border-radius: 4px;
  color: var(--c-green); background: rgba(46, 90, 67, 0.08);
}
.kind-tag.practice { color: #8a5a12; background: rgba(232, 163, 61, 0.15); }
.row-body { flex: 1; min-width: 0; }
.row-topline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.row-title { font-size: 15px; min-width: 0; overflow-wrap: anywhere; }
.row-summary {
  font-size: 13px; color: var(--c-text-soft); margin: 4px 0; line-height: 1.6;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.hit-row { display: flex; gap: 6px; flex-wrap: wrap; margin: 4px 0; }
.hit-tag {
  font-size: 12px; padding: 2px 8px; border-radius: 4px;
  color: var(--c-red); background: rgba(200, 16, 46, 0.1); font-weight: 600;
}
.row-meta { font-size: 12px; color: var(--c-text-soft); }
.src-tag {
  font-size: 11.5px; padding: 1px 6px; margin-left: 6px; border-radius: 999px;
  background: rgba(46, 90, 67, .1); color: var(--c-green); vertical-align: middle;
}
.row-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; justify-content: flex-end; }
.approve-btn, .reject-btn { min-height: 38px; padding: 6px 13px; font-size: 13px; }
.approve-btn:disabled, .reject-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.done-chip { font-size: 13px; color: var(--c-green); font-weight: 600; }
.done-chip.rejected { color: var(--c-text-soft); }

/* ========== 录入/导师/错误行 ========== */
.intake-row {
  display: flex; align-items: center; gap: 12px;
  padding: 12px 14px; border-radius: var(--r-md);
  border: 1px solid var(--c-line); margin-bottom: 10px;
  flex-wrap: wrap;
}
.intake-row:last-child { margin-bottom: 0; }
.ir-main { flex: 1; min-width: 160px; display: flex; flex-direction: column; gap: 2px; }
.ir-main b { font-size: 14px; color: var(--c-text); font-weight: 600; }
.ir-main small { font-size: 12px; color: var(--c-text-mute); line-height: 1.5; }
.ir-stat { font-size: 12px; color: var(--c-text-soft); }
.ir-acts { display: flex; gap: 6px; flex-shrink: 0; }
.demo-tag {
  font-size: 11.5px; margin-left: 6px; padding: 1px 6px; border-radius: 999px;
  background: var(--c-fill); color: var(--c-text-soft); font-weight: 400;
}
.mentor-row { align-items: flex-start; }
.role-tag {
  font-size: 11.5px; margin-left: 6px; padding: 1px 6px; border-radius: 999px;
  background: var(--c-brand-weak, var(--c-fill)); color: var(--c-brand, var(--c-text-soft));
  font-weight: 400;
}
.btn.sm { padding: 4px 10px; font-size: 12px; min-height: 30px; }
.intake-state { font-size: 13px; color: var(--c-text-mute); margin: 12px 0; text-align: center; }
.intake-state.err { color: var(--c-red-dark); }

/* 错误日志 */
.err-kpis { display: flex; gap: 10px; flex-wrap: wrap; margin: 12px 0; }
.err-kpi {
  flex: 1 1 120px; padding: 10px 12px; border: 1px solid var(--c-line);
  border-radius: 10px; background: var(--c-card);
}
.err-kpi b { display: block; font-size: 22px; line-height: 1.15; font-variant-numeric: tabular-nums; }
.err-kpi span { font-size: 11.5px; color: var(--c-text-soft); }
.err-kpi.hot b { color: var(--c-red); }
.err-top { margin: 0 0 12px; padding: 10px 12px; border-radius: 10px; background: var(--c-fill); }
.err-top-row { display: flex; gap: 8px; margin: 0; font-size: 12px; line-height: 1.7; }
.err-top-count { flex: none; color: var(--c-red); font-variant-numeric: tabular-nums; }
.err-top-key { min-width: 0; color: var(--c-text-soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.err-row b { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.err-level {
  font-size: 11.5px; padding: 1px 6px; border-radius: 999px;
  background: var(--c-fill); color: var(--c-text-soft); font-weight: 500; flex-shrink: 0;
}
.err-level.error { background: rgba(200, 16, 46, 0.1); color: var(--c-red); }
.err-more { color: var(--c-red); cursor: pointer; font-size: 12px; margin-top: 2px; }
.err-stack {
  margin: 6px 0 0; padding: 8px 10px; border-radius: 8px;
  background: var(--c-fill); color: var(--c-text-soft);
  font-size: 11.5px; line-height: 1.5; white-space: pre-wrap;
  word-break: break-all; max-height: 180px; overflow: auto; cursor: pointer;
}

/* ========== 预览栏 ========== */
.preview-pane { width: 100%; }
@media (min-width: 1024px) {
  /* 校样栏跟随滚动：长队列往下翻时，右侧不能翻成空白 */
  .preview-pane { position: sticky; top: 16px; }
}
.preview-title { font-size: 18px; margin: 8px 0 6px; }
.preview-meta { font-size: 13px; color: var(--c-text-soft); margin: 2px 0; }
.preview-body {
  font-size: 14px; line-height: 1.9; color: var(--c-text);
  background: var(--c-bg); border-radius: 8px; padding: 12px; margin: 10px 0;
  white-space: pre-wrap;
}
.preview-pics { display: flex; flex-wrap: wrap; gap: 8px; }
.preview-pic {
  width: 96px; height: 96px; object-fit: cover; border-radius: 8px;
  border: 1px solid var(--c-line); cursor: zoom-in;
}
.reason-box { border-top: 1px dashed var(--c-line); padding-top: 10px; margin-top: 12px; }
.reason-input { min-height: 72px; padding: 10px 12px; resize: vertical; }
.reason-error { font-size: 13px; color: var(--c-red); margin: 6px 0; }
.reason-actions { display: flex; gap: 10px; margin-top: 8px; }
.reason-actions .btn { min-height: 44px; }
.pane-actions { display: flex; gap: 10px; margin-top: 12px; }

/* ========== 审计 ========== */
.audit-row {
  display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline;
  padding: 10px 14px; border: 1px solid var(--c-line); border-radius: var(--r-md);
  margin-bottom: 8px; font-size: 13px;
}
.audit-row:last-child { margin-bottom: 0; }
.a-act { font-weight: 700; color: var(--c-green); }
.a-act.rej { color: var(--c-red); }
.a-target { color: var(--c-text); }
.a-reason { color: var(--c-text-soft); width: 100%; font-size: 12px; }
.a-meta { color: var(--c-text-soft); font-size: 12px; margin-left: auto; }

.state-line { text-align: center; color: var(--c-text-soft); padding: 20px 0; width: 100%; }

.lightbox {
  position: fixed; inset: 0; background: rgba(0, 0, 0, 0.82); z-index: 999;
  display: flex; align-items: center; justify-content: center; cursor: zoom-out;
}
.lightbox img { max-width: 92vw; max-height: 92vh; border-radius: 8px; }

/* ========== 移动端详情抽屉 ========== */
.row-go { display: none; }
.m-drawer {
  position: fixed; inset: 0; z-index: 120;
  display: flex; flex-direction: column;
  background: var(--c-bg);
}
.m-bar {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 10px; border-bottom: 1px solid var(--c-line); background: var(--c-card);
}
.m-back {
  display: inline-flex; align-items: center; gap: 3px;
  min-height: 44px; padding: 0 8px; border: 0; background: none;
  color: var(--c-text); font: inherit; font-size: 14px; cursor: pointer;
}
.m-pos { margin-left: auto; font-size: 12.5px; color: var(--c-text-mute); font-variant-numeric: tabular-nums; }
.m-nav { display: flex; gap: 6px; }
.m-nav-btn {
  min-width: 44px; min-height: 44px; display: grid; place-items: center;
  border: 1px solid var(--c-line); border-radius: var(--r-sm);
  background: var(--c-card); color: var(--c-text); cursor: pointer;
}
.m-nav-btn:disabled { opacity: 0.4; }
.m-scroll { flex: 1; overflow: auto; padding: 14px 16px 18px; }
.m-scroll .preview-pic { width: 108px; height: 108px; }
.m-actions {
  display: flex; align-items: center; gap: 10px;
  padding: 10px 12px calc(10px + env(safe-area-inset-bottom));
  border-top: 1px solid var(--c-line); background: var(--c-card);
}
.m-actions .btn { flex: 1; min-height: 48px; font-size: 15px; }
.m-done { flex: 1; text-align: center; }

/* ========== 响应式 ========== */
@media (min-width: 1024px) {
  /* 队列比校样栏更吃宽度：标题和两个动作要在一行里放得下 */
  .workbench { display: grid; grid-template-columns: minmax(0, 6fr) minmax(0, 5fr); align-items: start; }
  .row-summary { -webkit-line-clamp: 1; }
}
@media (max-width: 720px) {
  .rv-head-actions .btn-sm { flex: 1 1 auto; min-height: 44px; }
  .queue-row { padding-left: 14px; }
  /* 手机上校样栏收进详情抽屉，列表行只留入口与完成态 */
  .preview-pane { display: none; }
  .row-actions .approve-btn, .row-actions .reject-btn { display: none; }
  .row-go { display: block; color: var(--ink-5); align-self: center; }
  /* 触控目标：手机审核全靠拇指 */
  .status-btn, .kind-btn { min-height: 44px; }
  .btn.sm { min-height: 44px; padding: 6px 12px; font-size: 13px; }
  .row-check { padding: 8px 6px 8px 0; }
  .row-check input { width: 22px; height: 22px; }
  .reason-actions .btn { min-height: 48px; }
}
</style>
