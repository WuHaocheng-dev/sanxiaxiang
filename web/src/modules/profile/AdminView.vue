<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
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
const demoConfigured = api.demoTokenConfigured()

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

const auditLogs = ref([])
const verifyPending = ref(0)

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

async function toggleErrLogs() {
  showErrLogs.value = !showErrLogs.value
  if (showErrLogs.value && !errRows.value.length) await loadErrLogs()
}

async function loadErrLogs() {
  errLoading.value = true
  errError.value = ''
  try {
    errRows.value = await api.listErrorLogs(80)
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
}

onMounted(async () => {
  /* 进后台的两条路：
     ① 账号角色 —— 管理员用自己的邮箱密码登录，进来就该直接看到队列。
        数据接口（get_review_queue / review_decide / verify_*）都是 RPC，
        服务端自己会再判一次 is_reviewer，所以前端这道门只是体验层，
        放开它不会降低安全性。
     ② 共享口令 —— 给暂时没有账号的运营同学留的后门，保留不动。 */
  try {
    await auth.waitReady()
  } catch { /* pinia 未就绪时按未登录处理 */ }

  if (auth.canReview) {
    mode.value = 'role'
    roleLabel.value = auth.profile?.role === 'admin' ? '管理员' : '版主'
    unlocked.value = true
    await load()
    checking.value = false
    window.addEventListener('keydown', onKey)
    return
  }

  const s = await api.adminCheckSession()
  mode.value = s.mode
  if (s.authed) {
    roleLabel.value = s.role
    unlocked.value = true
    await load()
  }
  checking.value = false
  window.addEventListener('keydown', onKey)
})

onUnmounted(() => window.removeEventListener('keydown', onKey))

// 键盘快捷键：↑↓ 切换条目、A 通过、R 驳回、Enter 确认驳回、Esc 关闭弹层
function onKey(e) {
  if (e.key === 'Escape') {
    if (lightboxSrc.value) { lightboxSrc.value = ''; return }
    if (rejectingKey.value) { rejectingKey.value = ''; reason.value = ''; return }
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
  if (!activeKey.value && items.value.length) activeKey.value = rowKey(items.value[0])
  // 认证待审数：后台首页要能一眼看到「还有几个人在等认证」，
  // 否则学籍审核这种低频队列很容易被忘在角落（有人等了三天没人处理）。
  try {
    const q = await api.queue('pending')
    verifyPending.value = q.ok ? q.items.length : 0
  } catch {
    verifyPending.value = 0
  }
}

async function approve(item) {
  const key = rowKey(item)
  if (doneMap.value[key]) return
  const res = await api.reviewItem(item.kind, item.id, 'approve', '', roleLabel.value)
  if (res.ok) {
    doneMap.value = { ...doneMap.value, [key]: 'published' }
    bus.emit('notify', `《${item.title}》已发布`)
    auditLogs.value = await api.getAuditLogs()
  } else {
    // 此前失败静默：审核员以为已通过，条目却还在队列里
    bus.emit('notify', res.message || '审核操作失败，请重试')
  }
}

function startReject(item) {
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

async function batchApprove() {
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
  <div class="container page">
    <router-link to="/profile" class="back">← 返回个人中心</router-link>

    <!-- 演示模式横幅 -->
    <div v-if="mode === 'demo' && !unlocked" class="demo-banner">演示模式 · 无真实数据（后端接口暂不可用，本地演示口令登录）</div>

    <!-- 门禁 -->
    <div v-if="!unlocked && !checking" class="card gate-card">
      <h1 class="gate-title">管理后台 · 登录</h1>
      <p class="gate-note">请输入管理员访问口令。口令由部署环境配置，忘记请联系运维。</p>
      <label class="big-field">
        <span class="field-label">访问口令</span>
        <input
          v-model="pwd"
          class="big-input gate-input"
          type="password"
          placeholder="请输入"
          :disabled="mode === 'demo' && !demoConfigured"
          @keyup.enter="login"
        />
      </label>
      <button class="btn gate-btn" :disabled="mode === 'demo' && !demoConfigured" @click="login">登录</button>
      <p v-if="mode === 'demo' && !demoConfigured" class="gate-msg">未配置演示口令。</p>
      <p v-if="gateMsg" class="gate-msg">{{ gateMsg }}</p>
    </div>

    <!-- 审核工作台 -->
    <template v-else>
      <div v-if="mode === 'demo'" class="demo-banner">演示模式 · 无真实数据</div>
      <div class="queue-head">
        <h1 class="page-title">内容审核工作台</h1>
        <div class="head-right">
          <span class="count-chip">待审核 {{ items.filter((i) => !doneMap[rowKey(i)]).length }}</span>
          <button class="btn btn-ghost" @click="router.push('/profile/admin/verify')">
            认证审核<span v-if="verifyPending" class="verify-dot">{{ verifyPending }}</span>
          </button>
          <button class="btn btn-ghost verify-entry" @click="goVerify">需求核实</button>
          <button class="btn btn-ghost logout" @click="logout">退出</button>
        </div>
      </div>
      <p class="queue-note">先审后发：帖子 / 实践档案通过后方可公开展示。正式报备、审核、立项仍以官方「创青春」流程为准。</p>

      <!-- 小队录入链接：把「收材料」这件事变成一条可转发的链接 -->
      <section class="intake-box">
        <button class="intake-toggle" @click="toggleIntake">
          <span class="intake-title">小队资料录入链接</span>
          <span class="intake-sub">发到微信群，小队自己填；免注册、进审核队列</span>
          <span class="intake-chev" :class="{ on: showIntake }">›</span>
        </button>

        <div v-if="showIntake" class="intake-body">
          <p v-if="intakeLoading" class="intake-state">读取中…</p>
          <p v-else-if="intakeError" class="intake-state err">{{ intakeError }}</p>
          <div v-for="row in intakeRows" :key="row.teamId" class="intake-row">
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
        </div>
      </section>

      <!-- 导师入驻申请：核实教工身份，通过后由运营开通指导教师视角 -->
      <section class="intake-box">
        <button class="intake-toggle" @click="toggleMentor">
          <span class="intake-title">导师入驻申请</span>
          <span class="intake-sub">师者同行老师端；先电话核实身份，再开通指导教师视角</span>
          <span class="intake-chev" :class="{ on: showMentor }">›</span>
        </button>

        <div v-if="showMentor" class="intake-body">
          <p v-if="mentorLoading" class="intake-state">读取中…</p>
          <p v-else-if="mentorError" class="intake-state err">{{ mentorError }}</p>
          <div v-for="row in mentorRows" :key="row.id" class="intake-row mentor-row">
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
          <p v-if="!mentorLoading && !mentorError && !mentorRows.length" class="intake-state">
            暂无待核实的入驻申请。
          </p>
        </div>
      </section>

      <!-- 线上错误日志：用户不会说「我白屏了」，这里是我们唯一能主动发现故障的地方 -->
      <section class="intake-box">
        <button class="intake-toggle" @click="toggleErrLogs">
          <span class="intake-title">线上错误日志</span>
          <span class="intake-sub">前端异常自动上报；用户不吭声的时候，这里能看出他们卡在哪一步</span>
          <span class="intake-chev" :class="{ on: showErrLogs }">›</span>
        </button>

        <div v-if="showErrLogs" class="intake-body">
          <p v-if="errLoading" class="intake-state">读取中…</p>
          <p v-else-if="errError" class="intake-state err">{{ errError }}</p>
          <div v-for="row in errRows" :key="row.id" class="intake-row err-row">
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
          <p v-if="!errLoading && !errError && !errRows.length" class="intake-state">
            最近没有前端报错。
          </p>
        </div>
      </section>

      <!-- 顶栏：搜索 + 状态筛选 + 类型筛选 + 批量 -->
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
        <span class="kbd-hint">快捷键 ↑↓ 切换 · A 通过 · R 驳回 · Enter 确认</span>
      </div>

      <!-- 双栏工作台（桌面）/ 单列堆叠（移动） -->
      <div class="workbench">
        <!-- 左：审核列表 -->
        <div class="review-list">
          <p v-if="loading" class="card state-line">加载中…</p>
          <p v-else-if="filtered.length === 0" class="card state-line">没有匹配的条目。</p>
          <div
            v-for="item in filtered"
            :key="rowKey(item)"
            class="card queue-row"
            :class="{ active: rowKey(item) === activeKey, done: !!doneMap[rowKey(item)] }"
            @click="setActive(item)"
          >
            <label class="row-check" @click.stop>
              <input type="checkbox" :checked="selected.has(rowKey(item))" @change="toggleSelect(rowKey(item))" />
            </label>
            <span class="kind-tag" :class="{ practice: item.kind === 'practice' }">{{ item.kindLabel }}</span>
            <div class="row-body">
              <b class="row-title">{{ item.title }}</b>
              <p class="row-summary">{{ item.summary }}</p>
              <div v-if="hits(item).length" class="hit-row">
                <span v-for="h in hits(item)" :key="h" class="hit-tag">敏感词 · {{ h }}</span>
              </div>
              <span class="row-meta">{{ item.author }} · {{ item.date }}</span>
              <span v-if="item.source === 'intake'" class="src-tag">小队自填</span>
            </div>
            <div class="row-actions">
              <template v-if="!doneMap[rowKey(item)]">
                <button class="btn approve-btn" @click.stop="approve(item)">通过</button>
                <button class="btn btn-ghost reject-btn" @click.stop="startReject(item)">驳回</button>
              </template>
              <span v-else class="done-chip" :class="{ rejected: doneMap[rowKey(item)] === 'rejected' }">
                {{ doneMap[rowKey(item)] === 'published' ? '已发布' : '已驳回' }}
              </span>
            </div>
          </div>
        </div>

        <!-- 右：全文预览 -->
        <aside v-if="activeItem" class="card preview-pane">
          <span class="kind-tag" :class="{ practice: activeItem.kind === 'practice' }">{{ activeItem.kindLabel }}</span>
          <h2 class="preview-title">{{ activeItem.title }}</h2>
          <p class="preview-meta">提交人：{{ activeItem.author }} · {{ activeItem.date }}</p>
          <p class="preview-meta">联系方式：{{ activeItem.contact || '未提供' }} · 地区：{{ activeItem.region || '未提供' }}</p>
          <p class="preview-body">{{ activeItem.summary }}</p>
          <div v-if="activeItem.images && activeItem.images.length" class="preview-pics">
            <img
              v-for="(src, i) in activeItem.images"
              :key="i"
              :src="src"
              class="preview-pic"
              alt="投稿附图"
              loading="lazy"
              @click="lightboxSrc = src"
            />
          </div>

          <!-- 驳回理由（必填，写入 review_note） -->
          <div v-if="rejectingKey === rowKey(activeItem)" class="reason-box">
            <textarea
              v-model="reason"
              class="big-input reason-input"
              rows="3"
              placeholder="请填写驳回理由（必填，将写入 review_note 展示给投稿人）"
            />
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

      <!-- 审计日志 -->
      <div v-if="auditLogs.length > 0" class="card audit">
        <h2 class="audit-title">审核记录</h2>
        <ul class="audit-list">
          <li v-for="(l, i) in auditLogs" :key="i" class="audit-row">
            <span class="a-act" :class="{ rej: l.action === '驳回' }">{{ l.action }}</span>
            <span class="a-target">《{{ l.title }}》（{{ l.objectKind }}）</span>
            <span v-if="l.reason" class="a-reason">理由：{{ l.reason }}</span>
            <span class="a-meta">{{ l.operator }} · {{ new Date(l.at).toLocaleString('zh-CN') }}</span>
          </li>
        </ul>
      </div>
    </template>

    <!-- lightbox -->
    <div v-if="lightboxSrc" class="lightbox" @click="lightboxSrc = ''">
      <img :src="lightboxSrc" alt="放大查看" />
    </div>
  </div>
</template>

<style scoped>
.page { padding-top: 20px; padding-bottom: 32px; }
.back { font-size: 14px; }

.demo-banner {
  background: var(--c-gold); color: #fff; font-size: 13px;
  border-radius: 8px; padding: 10px 14px; margin-top: 12px; text-align: center;
}

/* 门禁 */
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

/* 头部 */
.queue-head { display: flex; align-items: baseline; justify-content: space-between; margin-top: 14px; }
.page-title { font-size: 24px; margin: 0; }
.head-right { display: flex; align-items: center; gap: 10px; }
.count-chip { font-size: 13px; color: var(--c-red); border: 1px solid var(--c-red); border-radius: 999px; padding: 4px 12px; }
/* 认证待审数：缩在按钮里的一枚小角标，不抢主按钮的位置，但能让人看见「有事要做」 */
.verify-dot {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 18px; height: 18px; margin-left: 6px; padding: 0 5px;
  font-size: 11px; font-weight: 700; line-height: 1;
  color: #fff; background: var(--c-red); border-radius: 999px;
}
.logout { min-height: 40px; padding: 6px 14px; font-size: 13px; }
.queue-note { font-size: 13px; color: var(--c-text-soft); margin: 8px 0 16px; }

/* 顶栏 */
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

/* 工作台：移动单列堆叠 */
.workbench { display: flex; flex-direction: column; gap: 14px; align-items: flex-start; }
.review-list { width: 100%; display: flex; flex-direction: column; gap: 12px; }

.queue-row { display: flex; gap: 10px; align-items: flex-start; cursor: pointer; }
.queue-row.active { outline: 2px solid var(--c-red); outline-offset: 0; }
.row-check { flex-shrink: 0; padding-top: 4px; }
.row-check input { width: 18px; height: 18px; cursor: pointer; }
.kind-tag {
  flex-shrink: 0; font-size: 12px; padding: 3px 10px; border-radius: 4px;
  color: var(--c-green); background: rgba(46, 90, 67, 0.08);
}
.kind-tag.practice { color: #8a5a12; background: rgba(232, 163, 61, 0.15); }
.row-body { flex: 1; min-width: 0; }
.row-title { font-size: 15px; }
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
  font-size: 11px;
  padding: 1px 6px;
  margin-left: 6px;
  border-radius: 999px;
  background: rgba(46, 90, 67, .1);
  color: var(--c-green);
  vertical-align: middle;
}

/* 小队录入链接面板 */
.intake-box {
  border: 1px solid var(--c-line);
  border-radius: var(--r-md);
  background: var(--c-card);
  margin: 0 0 14px;
  overflow: hidden;
}
.intake-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  background: none;
  border: none;
  cursor: pointer;
  text-align: left;
  font: inherit;
}
.intake-title { font-size: 14px; font-weight: 600; color: var(--c-text); }
.intake-sub { font-size: 12px; color: var(--c-text-mute); flex: 1; }
.intake-chev { color: var(--c-text-mute); transition: transform .18s; }
.intake-chev.on { transform: rotate(90deg); }
.intake-body { border-top: 1px solid var(--c-line-soft); padding: 8px 14px 12px; }
.intake-state { font-size: 13px; color: var(--c-text-mute); margin: 8px 0; }
.intake-state.err { color: var(--c-red-dark); }
.intake-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 0;
  border-bottom: 1px dashed var(--c-line-soft);
  flex-wrap: wrap;
}
.intake-row:last-child { border-bottom: none; }
.ir-main { flex: 1; min-width: 160px; display: flex; flex-direction: column; }
.ir-main b { font-size: 13px; color: var(--c-text); font-weight: 600; }
.ir-main small { font-size: 12px; color: var(--c-text-mute); }
.ir-stat { font-size: 12px; color: var(--c-text-soft); }
.ir-acts { display: flex; gap: 6px; }
.demo-tag {
  font-size: 11px;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--c-fill);
  color: var(--c-text-soft);
  font-weight: 400;
}
/* 导师申请：内容比录入链接多两行，允许换行堆叠 */
.mentor-row { align-items: flex-start; }
.mentor-row .ir-main small { line-height: 1.7; }
.role-tag {
  font-size: 11px;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--c-brand-weak, var(--c-fill));
  color: var(--c-brand, var(--c-text-soft));
  font-weight: 400;
}
.btn.sm { padding: 4px 10px; font-size: 12px; min-height: 30px; }

/* 错误日志 */
.err-row b { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.err-level {
  font-size: 11px; padding: 1px 6px; border-radius: 999px;
  background: var(--c-fill); color: var(--c-text-soft); font-weight: 500; flex-shrink: 0;
}
.err-level.error { background: rgba(200, 16, 46, 0.1); color: var(--c-red); }
.err-more { color: var(--c-red); cursor: pointer; }
.err-stack {
  margin: 6px 0 0; padding: 8px 10px; border-radius: 8px;
  background: var(--c-fill); color: var(--c-text-soft);
  font-size: 11px; line-height: 1.5; white-space: pre-wrap;
  word-break: break-all; max-height: 180px; overflow: auto; cursor: pointer;
}
.row-actions { display: flex; gap: 10px; align-items: center; flex-shrink: 0; }
.approve-btn, .reject-btn { min-height: 44px; padding: 8px 18px; }
.approve-btn:disabled, .reject-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.done-chip { font-size: 13px; color: var(--c-green); font-weight: 600; }
.done-chip.rejected { color: var(--c-text-soft); }

/* 预览栏 */
.preview-pane { width: 100%; }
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

.audit { margin-top: 18px; }
.audit-title { font-size: 16px; margin: 0 0 10px; }
.audit-list { list-style: none; margin: 0; padding: 0; }
.audit-row {
  display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline;
  padding: 8px 0; border-bottom: 1px solid var(--c-line); font-size: 13px;
}
.audit-row:last-child { border-bottom: none; }
.a-act { font-weight: 700; color: var(--c-green); }
.a-act.rej { color: var(--c-red); }
.a-target { color: var(--c-text); }
.a-reason { color: var(--c-text-soft); width: 100%; }
.a-meta { color: var(--c-text-soft); font-size: 12px; margin-left: auto; }

.state-line { text-align: center; color: var(--c-text-soft); padding: 20px 0; width: 100%; }

.lightbox {
  position: fixed; inset: 0; background: rgba(0, 0, 0, 0.82); z-index: 999;
  display: flex; align-items: center; justify-content: center; cursor: zoom-out;
}
.lightbox img { max-width: 92vw; max-height: 92vh; border-radius: 8px; }

/* PC 工作台：双栏 */
@media (min-width: 1024px) {
  .workbench { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); align-items: start; }
  .row-summary { -webkit-line-clamp: 1; }
  .row-actions { border-top: none; }
}
</style>
