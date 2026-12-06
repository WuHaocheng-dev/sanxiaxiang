<script setup>
/**
 * 校园认证审核台（/profile/admin/verify）
 *
 * 审核员在这里判断「这个人是不是真的在校学生」。三件事要同时看到：
 *  ① 填了什么（姓名/学校/学号/学院）
 *  ② 有没有凭证（学号 + 学生证照片，照片走私有桶签名地址，5 分钟过期）
 *  ③ 材料是否齐全（缺证件、缺学号、缺联系方式都会直接标出来）
 *
 * 安全：前端不构成边界。verify_queue / verify_review 在服务端都会再判 is_reviewer，
 *      非审核员调用返回 FORBIDDEN。
 */
import { ref, computed, nextTick, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowLeft, Loader2, BadgeCheck, XCircle, ShieldCheck, ExternalLink,
  Copy, RefreshCw, Clock3, Search, Inbox, FileWarning, ArrowUpRight
} from 'lucide-vue-next'
import api from '../../services/api.js'
import bus from '../../utils/bus.js'

const router = useRouter()

const loading = ref(true)
const tab = ref('pending')
const items = ref([])
const counts = ref({ pending: 0, approved: 0, rejected: 0 })
const error = ref('')
const busyId = ref(null)

const keyword = ref('')
const sortAsc = ref(true) // 默认最早提交优先：审核排队要对先来的人公平
const activeId = ref(null)

const rejecting = ref(null)
const rejectNote = ref('')
const rejectError = ref('')
const confirmRow = ref(null)
// 认证是权限开关：两项核对必须由审核员亲手勾上，避免「点一下就过」
const approveChecks = ref({ name: false, school: false })

const lightbox = ref('')
const lightboxPath = ref('')

const TABS = [
  { key: 'pending', label: '待审核' },
  { key: 'approved', label: '已通过' },
  { key: 'rejected', label: '已驳回' }
]

const pendingCount = computed(() => counts.value.pending)

const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  const list = items.value
    .filter((i) => {
      if (!kw) return true
      const hay = `${i.realName}${i.school}${i.college}${i.major}${i.studentNo}${i.schoolEmail}`
      return hay.toLowerCase().includes(kw)
    })
    .slice()
    .sort((a, b) => {
      const ta = String(a.createdAt || '')
      const tb = String(b.createdAt || '')
      return sortAsc.value ? ta.localeCompare(tb) : tb.localeCompare(ta)
    })
  return list
})

onMounted(async () => {
  await load()
  window.addEventListener('keydown', onKey)
})

onUnmounted(() => window.removeEventListener('keydown', onKey))

async function load() {
  error.value = ''
  loading.value = true
  const res = await api.queue(tab.value)
  loading.value = false
  if (!res.ok) {
    error.value = res.message || '读取失败'
    items.value = []
    return
  }
  items.value = res.items
  counts.value = { ...counts.value, [tab.value]: res.items.length }
  // 待审核徽标必须始终反映真实待办数：停在「已通过」页时也不能把待办数清零
  if (tab.value !== 'pending') {
    const p = await api.queue('pending')
    counts.value = { ...counts.value, pending: p.ok ? p.items.length : counts.value.pending }
  }
  if (!activeId.value && filtered.value.length) activeId.value = filtered.value[0].id
}

async function switchTab(k) {
  if (tab.value === k) return
  tab.value = k
  activeId.value = null
  await load()
}

const fmtTime = (t) => (t ? String(t).replace('T', ' ').slice(0, 16) : '')
const initial = (n) => String(n || '?').trim().slice(0, 1)

function waitDays(row) {
  if (!row.createdAt) return ''
  const ms = Date.now() - new Date(row.createdAt).getTime()
  if (Number.isNaN(ms) || ms < 0) return ''
  const d = Math.floor(ms / 86400000)
  return d <= 0 ? '今日提交' : `已等待 ${d} 天`
}

/** 材料完整度：三项硬凭证，缺一项就在卡片上标出来 */
function completeness(row) {
  const checks = [
    { key: 'doc', label: '学生证照片', ok: Boolean(row.docPath) },
    { key: 'no', label: '学号', ok: Boolean(row.studentNo) },
    { key: 'contact', label: '联系方式', ok: Boolean(row.contact || row.schoolEmail) }
  ]
  return { checks, missing: checks.filter((c) => !c.ok) }
}

async function openDoc(row) {
  const url = await api.docUrl(row.docPath)
  if (!url) {
    bus.emit('notify', '证件读取失败或已过期，请刷新后重试')
    return
  }
  lightboxPath.value = row.docPath
  lightbox.value = url
}

function askApprove(row) {
  confirmRow.value = row
  approveChecks.value = { name: false, school: false }
}

async function doApprove(row) {
  if (busyId.value) return
  if (!approveChecks.value.name || !approveChecks.value.school) {
    bus.emit('notify', '请先完成两项核对')
    return
  }
  busyId.value = row.id
  const res = await api.review(row.id, true, '')
  busyId.value = null
  if (!res.ok) { bus.emit('notify', res.message || '操作失败'); return }
  counts.value = {
    ...counts.value,
    pending: Math.max(0, counts.value.pending - (row.status === 'pending' ? 1 : 0)),
    approved: counts.value.approved + 1
  }
  items.value = items.value.filter((i) => i.id !== row.id)
  if (activeId.value === row.id) activeId.value = null
  bus.emit('notify', `已通过：${row.realName}`)
}

function startReject(row) {
  activeId.value = row.id
  rejecting.value = row
  rejectNote.value = ''
  rejectError.value = ''
}

async function confirmReject() {
  if (!rejecting.value) return
  rejectError.value = ''
  const note = rejectNote.value.trim()
  if (!note) {
    rejectError.value = '请写清缺什么，对方才知道怎么补。'
    return
  }
  busyId.value = rejecting.value.id
  const res = await api.review(rejecting.value.id, false, note)
  busyId.value = null
  if (!res.ok) { rejectError.value = res.message || '操作失败'; return }
  counts.value = {
    ...counts.value,
    pending: Math.max(0, counts.value.pending - (rejecting.value.status === 'pending' ? 1 : 0)),
    rejected: counts.value.rejected + 1
  }
  items.value = items.value.filter((i) => i.id !== rejecting.value.id)
  bus.emit('notify', `已驳回：${rejecting.value.realName}`)
  rejecting.value = null
  rejectNote.value = ''
}

const REJECT_PRESETS = [
  '学号与学校不匹配，请补充学生证照片',
  '学生证照片模糊、关键信息被遮挡',
  '姓名与学籍信息不一致',
  '缺少可核实的联系方式'
]

function onKey(e) {
  if (lightbox.value) {
    if (e.key === 'Escape') lightbox.value = ''
    return
  }
  if (confirmRow.value) {
    if (e.key === 'Escape') confirmRow.value = null
    return
  }
  if (rejecting.value) {
    if (e.key === 'Escape') { rejecting.value = null; rejectNote.value = '' }
    return
  }
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return
  if (!filtered.value.length) return

  const idx = filtered.value.findIndex((i) => i.id === activeId.value)
  const moveTo = (row) => {
    activeId.value = row.id
    // 键盘切换后如果目标在视口外，滚动到它就等于省略一次手动找
    nextTick(() => document.querySelector('.req.active')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    moveTo(filtered.value[(idx + 1 + filtered.value.length) % filtered.value.length])
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    moveTo(filtered.value[(idx - 1 + filtered.value.length) % filtered.value.length])
  } else if (e.key === 'a' || e.key === 'A') {
    const row = filtered.value.find((i) => i.id === activeId.value)
    if (row?.status === 'pending') askApprove(row)
  } else if (e.key === 'r' || e.key === 'R') {
    const row = filtered.value.find((i) => i.id === activeId.value)
    if (row?.status === 'pending') startReject(row)
  }
}

async function copyText(t) {
  if (!t) return
  try {
    await navigator.clipboard.writeText(t)
    bus.emit('notify', `已复制：${t}`)
  } catch {
    window.prompt('复制这段内容：', t)
  }
}

const statusMark = (s) => (s === 'approved' ? '已通过' : s === 'rejected' ? '已驳回' : '待审核')
const statusTone = (s) => (s === 'approved' ? 'success' : s === 'rejected' ? 'error' : 'pending')
</script>

<template>
  <div class="container page">
    <button class="back-link" @click="router.back()"><ArrowLeft :size="15" />返回</button>

    <header class="rv-head">
      <div class="rv-brand">
        <span class="rv-seal">验</span>
        <div>
          <h1 class="rv-title">校园认证审核</h1>
          <small class="rv-sub">先看材料齐不齐，再看姓名、学校、学号对不对得上</small>
          <p class="rv-desc">
            通过后该用户才能发帖、建队。没有证件不代表一定是假的，但需要更谨慎——
            优先看学号格式与学校邮箱域名是否一致。
          </p>
        </div>
      </div>
      <div class="rv-head-actions">
        <button class="btn btn-quiet btn-sm" :disabled="loading" @click="load">
          <RefreshCw :size="14" :class="{ spin: loading }" />刷新
        </button>
        <button class="btn btn-quiet btn-sm" @click="router.push('/profile/admin')">
          <ArrowLeft :size="14" />管理后台
        </button>
      </div>
    </header>

    <div class="rv-kpis three">
      <button class="rv-kpi" data-tone="pending" :class="{ 'is-active': tab === 'pending' }"
        @click="switchTab('pending')">
        <span class="rv-kpi-num" :data-zero="pendingCount ? '0' : '1'">{{ pendingCount }}</span>
        <span class="rv-kpi-lbl">待审核</span>
        <span class="rv-kpi-note">越早提交越靠前</span>
      </button>
      <button class="rv-kpi" data-tone="success" :class="{ 'is-active': tab === 'approved' }"
        @click="switchTab('approved')">
        <span class="rv-kpi-num" :data-zero="counts.approved ? '0' : '1'">{{ counts.approved }}</span>
        <span class="rv-kpi-lbl">已通过</span>
        <span class="rv-kpi-note">当前分类</span>
      </button>
      <button class="rv-kpi" data-tone="error" :class="{ 'is-active': tab === 'rejected' }"
        @click="switchTab('rejected')">
        <span class="rv-kpi-num" :data-zero="counts.rejected ? '0' : '1'">{{ counts.rejected }}</span>
        <span class="rv-kpi-lbl">已驳回</span>
        <span class="rv-kpi-note">可复查材料</span>
      </button>
    </div>

    <nav class="rv-tabs" role="tablist">
      <button v-for="t in TABS" :key="t.key" class="rv-tab" :class="{ on: tab === t.key }"
        @click="switchTab(t.key)">
        {{ t.label }}
        <span v-if="t.key === 'pending' && pendingCount" class="rv-badge" data-tone="pending">{{ pendingCount }}</span>
      </button>
    </nav>

    <div class="rv-toolbar">
      <input v-model="keyword" class="rv-search" type="search" placeholder="搜索姓名 / 学校 / 学号 / 邮箱…" />
      <button class="btn btn-quiet btn-sm" @click="sortAsc = !sortAsc">
        <Clock3 :size="14" />{{ sortAsc ? '最早优先' : '最新优先' }}
      </button>
      <span class="rv-hint">
        <kbd class="rv-kbd">↑</kbd><kbd class="rv-kbd">↓</kbd> 切换
        <kbd class="rv-kbd">A</kbd> 通过
        <kbd class="rv-kbd">R</kbd> 驳回
      </span>
    </div>

    <p v-if="loading" class="rv-state">
      <Loader2 :size="16" class="spin inline-ic" />正在读取…
    </p>

    <div v-else-if="error" class="err-bar"><XCircle :size="15" />{{ error }}</div>

    <div v-else-if="!filtered.length" class="rv-empty">
      <Inbox v-if="keyword.trim()" :size="34" :stroke-width="1.3" />
      <ShieldCheck v-else :size="34" :stroke-width="1.3" />
      <b>{{ keyword.trim() ? '没有匹配的申请' : tab === 'pending' ? '没有待审核的申请' : '这个分类还是空的' }}</b>
      <p>{{ keyword.trim() ? '换个关键词，或清空搜索框。' : tab === 'pending' ? '有人提交认证后会出现在这里。' : '' }}</p>
      <button v-if="keyword.trim()" class="btn btn-quiet btn-sm" @click="keyword = ''">清空搜索</button>
    </div>

    <ul v-else class="list">
      <li v-for="row in filtered" :key="row.id" class="req"
        :class="{ active: row.id === activeId, decided: row.status !== 'pending' }"
        @click="activeId = row.id">
        <div class="req-head">
          <span class="avatar">
            <img v-if="row.avatar" :src="row.avatar" :alt="row.realName" />
            <template v-else>{{ initial(row.realName) }}</template>
          </span>
          <div class="who">
            <b>{{ row.realName }}</b>
            <small>{{ row.school }}<template v-if="row.college"> · {{ row.college }}</template></small>
          </div>
          <span class="rv-mark" :data-tone="statusTone(row.status)">{{ statusMark(row.status) }}</span>
          <span class="time">
            <Clock3 :size="12" />{{ fmtTime(row.createdAt) }}
            <template v-if="row.status === 'pending' && waitDays(row)"> · {{ waitDays(row) }}</template>
          </span>
        </div>

        <!-- 材料自检：缺什么直接说，不让审核员自己去比对 -->
        <div class="proof-strip">
          <span v-for="c in completeness(row).checks" :key="c.key" class="proof-item"
            :class="{ missing: !c.ok }">
            {{ c.ok ? '✓' : '×' }} {{ c.label }}
          </span>
          <span v-if="completeness(row).missing.length" class="proof-warn">
            <FileWarning :size="12" />缺 {{ completeness(row).missing.length }} 项
          </span>
        </div>

        <dl class="kv">
          <div v-if="row.major"><dt>专业</dt><dd>{{ row.major }}</dd></div>
          <div v-if="row.grade"><dt>年级</dt><dd>{{ row.grade }}</dd></div>
          <div v-if="row.enrollYear"><dt>入学</dt><dd>{{ row.enrollYear }} 年</dd></div>
          <div v-if="row.studentNo">
            <dt>学号</dt>
            <dd>
              {{ row.studentNo }}
              <button class="mini" type="button" @click.stop="copyText(row.studentNo)" aria-label="复制学号">
                <Copy :size="12" />
              </button>
            </dd>
          </div>
          <div v-if="row.schoolEmail"><dt>邮箱</dt><dd>{{ row.schoolEmail }}</dd></div>
          <div v-if="row.contact">
            <dt>联系</dt>
            <dd>
              {{ row.contact }}
              <button class="mini" type="button" @click.stop="copyText(row.contact)" aria-label="复制联系方式">
                <Copy :size="12" />
              </button>
            </dd>
          </div>
          <div v-if="row.reviewNote"><dt>驳回理由</dt><dd class="note">{{ row.reviewNote }}</dd></div>
        </dl>

        <div class="req-foot">
          <button v-if="row.docPath" class="ghost" type="button" @click.stop="openDoc(row)">
            <ExternalLink :size="14" />查看证件
          </button>
          <span v-else class="no-doc">未传证件（仅学号）</span>

          <template v-if="row.status === 'pending'">
            <button class="ok-btn" :disabled="busyId === row.id" @click.stop="askApprove(row)">
              <BadgeCheck :size="15" />通过
            </button>
            <button class="no-btn" :disabled="busyId === row.id" @click.stop="startReject(row)">
              <XCircle :size="15" />驳回
            </button>
          </template>
          <span v-else class="decided" :class="row.status">
            {{ row.status === 'approved' ? '已通过' : '已驳回' }}
          </span>
        </div>
      </li>
    </ul>

    <!-- 通过确认：认证是权限开关，点一下不能就过 -->
    <div v-if="confirmRow" class="rv-modal-mask" @click.self="confirmRow = null">
      <div class="rv-modal" role="dialog" aria-modal="true">
        <h3>通过 {{ confirmRow.realName }} 的校园认证？</h3>
        <p>
          {{ confirmRow.school }}<template v-if="confirmRow.studentNo"> · 学号 {{ confirmRow.studentNo }}</template>。
          通过后对方将获得发帖与建队权限。
        </p>
        <div class="rv-check-list">
          <label class="rv-check">
            <input v-model="approveChecks.name" type="checkbox" />
            姓名与证件 / 学号对得上
          </label>
          <label class="rv-check">
            <input v-model="approveChecks.school" type="checkbox" />
            学校与院系信息完整
          </label>
        </div>
        <div class="rv-modal-actions">
          <button class="btn btn-quiet" @click="confirmRow = null">再核对一下</button>
          <button
            class="btn"
            :disabled="!approveChecks.name || !approveChecks.school"
            @click="doApprove(confirmRow); confirmRow = null"
          >确认通过</button>
        </div>
      </div>
    </div>

    <!-- 驳回理由 -->
    <div v-if="rejecting" class="rv-modal-mask" @click.self="rejecting = null">
      <div class="rv-modal" role="dialog" aria-modal="true">
        <h3>驳回 {{ rejecting.realName }} 的认证</h3>
        <p>理由会推送给对方，写清「缺什么」比写「不通过」有用。</p>
        <div class="rv-chips">
          <button v-for="r in REJECT_PRESETS" :key="r" type="button" class="rv-chip"
            @click="rejectNote = r">{{ r }}</button>
        </div>
        <textarea v-model="rejectNote" rows="3" maxlength="120"
          placeholder="例如：学号与学校不匹配，请补充学生证照片" />
        <p v-if="rejectError" class="rv-error">{{ rejectError }}</p>
        <div class="rv-modal-actions">
          <button class="btn btn-quiet" @click="rejecting = null">取消</button>
          <button class="no-btn" :disabled="busyId === rejecting.id" @click="confirmReject">确认驳回</button>
        </div>
      </div>
    </div>

    <!-- 证件大图 -->
    <div v-if="lightbox" class="rv-lightbox" @click="lightbox = ''">
      <img :src="lightbox" alt="证件照片" @click.stop />
      <div class="rv-lightbox-actions" @click.stop>
        <a :href="lightbox" target="_blank" rel="noopener">新窗口打开<ArrowUpRight :size="13" /></a>
        <button type="button" @click="lightbox = ''">关闭</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.page { padding-top: 18px; padding-bottom: 56px; max-width: 900px; }
.back-link {
  display: inline-flex; align-items: center; gap: 4px;
  background: none; border: 0; padding: 0 0 10px; cursor: pointer;
  color: var(--c-text-soft); font-size: 13px;
}
.back-link:hover { color: var(--c-red); }

.btn-sm { min-height: 34px; padding: 0 12px; font-size: 12.8px; gap: 5px; }

.list { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
.req {
  position: relative;
  background: var(--c-card); border: 1px solid var(--c-line);
  border-radius: var(--r-md); padding: 15px 16px 14px 19px;
  cursor: default;
  transition: border-color .15s ease, box-shadow .15s ease;
}
.req::before {
  content: ''; position: absolute; inset: 0 auto 0 0; width: 3px;
  border-radius: var(--r-md) 0 0 var(--r-md);
  background: var(--c-pending);
}
.req:hover { border-color: var(--ink-5); box-shadow: var(--shadow-sm); }
.req.active { border-color: var(--c-red); box-shadow: 0 0 0 2px rgba(200, 16, 46, 0.08); }
.req.active::before { background: var(--c-red); }
.req.decided::before { background: var(--c-line); }

.req-head { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; flex-wrap: wrap; }
.avatar {
  width: 38px; height: 38px; border-radius: 50%; flex: none;
  background: var(--c-red-soft); color: var(--c-red);
  display: inline-flex; align-items: center; justify-content: center;
  font-family: var(--font-display);
  font-size: 16px; font-weight: 600; overflow: hidden;
}
.avatar img { width: 100%; height: 100%; object-fit: cover; }
.who { min-width: 0; flex: 1; }
.who b { display: block; font-size: 15.5px; }
.who small { display: block; font-size: 12px; color: var(--c-text-soft); margin-top: 2px; }
.time {
  display: inline-flex; align-items: center; gap: 3px;
  font-size: 11.5px; color: var(--c-text-mute); flex: none;
  font-variant-numeric: tabular-nums;
}

.proof-strip {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
  padding: 7px 10px; margin-bottom: 10px;
  border-radius: var(--r-sm);
  background: var(--c-bg);
  font-size: 11.5px; color: var(--c-success);
}
.proof-item {
  padding: 1px 7px; border-radius: 999px;
  background: var(--bg-success);
}
.proof-item.missing { color: var(--c-error); background: var(--bg-error); }
.proof-warn {
  margin-left: auto; display: inline-flex; align-items: center; gap: 3px;
  color: var(--c-pending); font-weight: 600;
}

.kv { margin: 0 0 10px; display: grid; grid-template-columns: 1fr 1fr; gap: 4px 14px; }
.kv > div { display: flex; gap: 8px; font-size: 12.5px; }
.kv dt { color: var(--c-text-mute); min-width: 40px; margin: 0; flex: none; }
.kv dd { margin: 0; color: var(--c-text); display: inline-flex; align-items: center; gap: 4px; }
.kv dd.note { color: var(--c-red); }
.mini {
  border: 0; background: none; padding: 0; cursor: pointer;
  color: var(--c-text-mute); display: inline-flex;
}
.mini:hover { color: var(--c-red); }

.req-foot { display: flex; align-items: center; gap: 8px; padding-top: 10px; border-top: 1px solid var(--c-line); }
.ghost {
  display: inline-flex; align-items: center; gap: 5px;
  border: 1px solid var(--c-line); background: var(--c-card); color: var(--c-text-soft);
  border-radius: var(--r-sm); padding: 7px 12px; font-size: 12.5px; cursor: pointer;
}
.ghost:hover { border-color: var(--c-red); color: var(--c-red); }
.no-doc { font-size: 12px; color: var(--c-text-mute); }
.ok-btn, .no-btn {
  display: inline-flex; align-items: center; gap: 5px; margin-left: auto;
  border: 0; border-radius: var(--r-sm); padding: 8px 15px; font-size: 13px;
  font-weight: 600; cursor: pointer;
}
.ok-btn { background: var(--c-green); color: #fff; }
.ok-btn:hover { background: #264c38; }
.no-btn { background: var(--c-red-soft); color: var(--c-red); }
.no-btn:hover { background: rgba(200, 16, 46, 0.13); }
.ok-btn:disabled, .no-btn:disabled { opacity: .55; cursor: default; }
.no-btn + .ok-btn, .ok-btn + .no-btn { margin-left: 0; }
.decided {
  margin-left: auto; font-size: 12.5px; color: var(--c-text-mute);
}
.decided.approved { color: var(--c-success); }
.decided.rejected { color: var(--c-error); }

.err-bar {
  display: flex; align-items: center; gap: 6px;
  background: var(--c-red-soft); color: var(--c-red);
  border-radius: var(--r-sm); padding: 12px; font-size: 13px;
}
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

@media (max-width: 560px) {
  .page { padding-top: 14px; }
  .kv { grid-template-columns: 1fr; }
  .req-foot { flex-wrap: wrap; }
  .ok-btn { margin-left: auto; }
  .proof-warn { margin-left: 0; }
  .time { width: 100%; }
}

/* 触控目标：手机审核全靠拇指，证件与通过/驳回必须一拇指够得着 */
@media (max-width: 720px) {
  .back-link { min-height: 44px; align-items: center; }
  .btn-sm { min-height: 44px; }
  .ghost { min-height: 44px; padding: 8px 14px; font-size: 13px; }
  .ok-btn, .no-btn {
    min-height: 48px; padding: 10px 16px; font-size: 14px; justify-content: center;
  }
  .req-foot .ok-btn, .req-foot .no-btn { flex: 1; margin-left: 0; }
  .rv-modal-actions .no-btn { flex: 1; margin-left: 0; }
  .mini { padding: 8px; margin: -8px 0; }
}
</style>
