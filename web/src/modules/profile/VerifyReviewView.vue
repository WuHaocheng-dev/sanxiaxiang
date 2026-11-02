<script setup>
/**
 * 校园认证审核台（/profile/admin/verify）
 *
 * 审核员在这里判断「这个人是不是真的在校学生」。三件事要同时看到：
 *  ① 填了什么（姓名/学校/学号/学院）
 *  ② 有没有凭证（学号 + 学生证照片，照片走私有桶签名地址，5 分钟过期）
 *  ③ 这个人过往有没有产出（发过帖/建过队的，可信度天然更高）
 *
 * 安全：前端不构成边界。verify_queue / verify_review 在服务端都会再判 is_reviewer，
 *      非审核员调用返回 FORBIDDEN。
 */
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowLeft, Loader2, BadgeCheck, XCircle, ShieldCheck, ExternalLink,
  Copy, RefreshCw, Clock3, UserCheck
} from 'lucide-vue-next'
import api from '../../services/api.js'
import { useAuthStore } from '../../stores/auth.js'
import bus from '../../utils/bus.js'

const router = useRouter()
const auth = useAuthStore()

const loading = ref(true)
const tab = ref('pending')
const items = ref([])
const error = ref('')
const busyId = ref(null)
const rejecting = ref(null)
const rejectNote = ref('')
const lightbox = ref('')

const TABS = [
  { key: 'pending', label: '待审核' },
  { key: 'approved', label: '已通过' },
  { key: 'rejected', label: '已驳回' }
]

const pendingCount = computed(() =>
  tab.value === 'pending' ? items.value.length : items.value.filter((i) => i.status === 'pending').length
)

onMounted(async () => {
  await auth.waitReady()
  await load()
  loading.value = false
})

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
}

async function switchTab(k) {
  if (tab.value === k) return
  tab.value = k
  await load()
}

async function openDoc(row) {
  const url = await api.docUrl(row.docPath)
  if (!url) {
    bus.emit('notify', '证件读取失败或已过期，请刷新后重试')
    return
  }
  lightbox.value = url
}

async function approve(row) {
  if (busyId.value) return
  busyId.value = row.id
  const res = await api.review(row.id, true, '')
  busyId.value = null
  if (!res.ok) { bus.emit('notify', res.message || '操作失败'); return }
  bus.emit('notify', `已通过：${row.realName}`)
  items.value = items.value.filter((i) => i.id !== row.id)
}

function startReject(row) {
  rejecting.value = row
  rejectNote.value = ''
}

async function confirmReject() {
  if (!rejecting.value) return
  busyId.value = rejecting.value.id
  const res = await api.review(rejecting.value.id, false, rejectNote.value.trim() || '材料无法核实')
  busyId.value = null
  if (!res.ok) { bus.emit('notify', res.message || '操作失败'); return }
  bus.emit('notify', `已驳回：${rejecting.value.realName}`)
  items.value = items.value.filter((i) => i.id !== rejecting.value.id)
  rejecting.value = null
  rejectNote.value = ''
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

const fmtTime = (t) => (t ? String(t).replace('T', ' ').slice(0, 16) : '')
const initial = (n) => String(n || '?').trim().slice(0, 1)
</script>

<template>
  <div class="container page narrow">
    <button class="back-link" @click="router.back()"><ArrowLeft :size="15" />返回</button>

    <header class="head">
      <h1 class="page-title">校园认证审核</h1>
      <p class="page-sub">核对姓名、学校与学号/学生证是否一致。通过后该用户才能发帖、建队。</p>
    </header>

    <div class="tabs">
      <button
        v-for="t in TABS"
        :key="t.key"
        class="tab"
        :class="{ on: tab === t.key }"
        @click="switchTab(t.key)"
      >
        {{ t.label }}<i v-if="t.key === 'pending' && pendingCount">{{ pendingCount }}</i>
      </button>
      <button class="refresh" :disabled="loading" @click="load">
        <RefreshCw :size="14" :class="{ spin: loading }" />
      </button>
    </div>

    <div v-if="loading" class="state-box"><Loader2 :size="18" class="spin" />正在读取…</div>

    <div v-else-if="error" class="err-bar"><XCircle :size="15" />{{ error }}</div>

    <div v-else-if="!items.length" class="empty">
      <ShieldCheck :size="30" />
      <b>{{ tab === 'pending' ? '没有待审核的申请' : '这个分类还是空的' }}</b>
      <p>{{ tab === 'pending' ? '有人提交认证后会出现在这里。' : '' }}</p>
    </div>

    <ul v-else class="list">
      <li v-for="row in items" :key="row.id" class="req">
        <div class="req-head">
          <span class="avatar">
            <img v-if="row.avatar" :src="row.avatar" :alt="row.realName" />
            <template v-else>{{ initial(row.realName) }}</template>
          </span>
          <div class="who">
            <b>{{ row.realName }}</b>
            <small>{{ row.school }}<template v-if="row.college"> · {{ row.college }}</template></small>
          </div>
          <span class="time"><Clock3 :size="12" />{{ fmtTime(row.createdAt) }}</span>
        </div>

        <dl class="kv">
          <div v-if="row.major"><dt>专业</dt><dd>{{ row.major }}</dd></div>
          <div v-if="row.grade"><dt>年级</dt><dd>{{ row.grade }}</dd></div>
          <div v-if="row.enrollYear"><dt>入学</dt><dd>{{ row.enrollYear }} 年</dd></div>
          <div v-if="row.studentNo">
            <dt>学号</dt>
            <dd>
              {{ row.studentNo }}
              <button class="mini" type="button" @click="copyText(row.studentNo)"><Copy :size="12" /></button>
            </dd>
          </div>
          <div v-if="row.schoolEmail"><dt>邮箱</dt><dd>{{ row.schoolEmail }}</dd></div>
          <div v-if="row.contact">
            <dt>联系</dt>
            <dd>
              {{ row.contact }}
              <button class="mini" type="button" @click="copyText(row.contact)"><Copy :size="12" /></button>
            </dd>
          </div>
          <div v-if="row.reviewNote"><dt>驳回理由</dt><dd class="note">{{ row.reviewNote }}</dd></div>
        </dl>

        <div class="req-foot">
          <button v-if="row.docPath" class="ghost" type="button" @click="openDoc(row)">
            <ExternalLink :size="14" />查看证件
          </button>
          <span v-else class="no-doc">未传证件（仅学号）</span>

          <template v-if="row.status === 'pending'">
            <button class="ok-btn" :disabled="busyId === row.id" @click="approve(row)">
              <BadgeCheck :size="15" />通过
            </button>
            <button class="no-btn" :disabled="busyId === row.id" @click="startReject(row)">
              <XCircle :size="15" />驳回
            </button>
          </template>
          <span v-else class="decided" :class="row.status">
            <UserCheck :size="13" />{{ row.status === 'approved' ? '已通过' : '已驳回' }}
          </span>
        </div>
      </li>
    </ul>

    <!-- 驳回理由 -->
    <div v-if="rejecting" class="modal-mask" @click.self="rejecting = null">
      <div class="modal">
        <h3>驳回 {{ rejecting.realName }} 的认证</h3>
        <p class="modal-sub">理由会推送给对方，写清「缺什么」比写「不通过」有用。</p>
        <textarea v-model="rejectNote" rows="3" maxlength="120" placeholder="例如：学号与学校不匹配，请补充学生证照片" />
        <div class="modal-actions">
          <button class="ghost" @click="rejecting = null">取消</button>
          <button class="no-btn" :disabled="busyId === rejecting.id" @click="confirmReject">确认驳回</button>
        </div>
      </div>
    </div>

    <!-- 证件大图 -->
    <div v-if="lightbox" class="lightbox" @click="lightbox = ''">
      <img :src="lightbox" alt="证件照片" />
      <button class="lb-close" type="button">×</button>
    </div>
  </div>
</template>

<style scoped>
.page.narrow { max-width: 760px; padding-bottom: 56px; }
.back-link {
  display: inline-flex; align-items: center; gap: 4px;
  background: none; border: 0; padding: 0 0 10px; cursor: pointer;
  color: var(--c-text-soft); font-size: 13px;
}
.head { margin-bottom: 14px; }
.page-title { font-size: 24px; margin: 0 0 6px; }
.page-sub { font-size: 13px; color: var(--c-text-soft); margin: 0; line-height: 1.6; }

.tabs { display: flex; align-items: center; gap: 8px; margin-bottom: 14px; }
.tab {
  display: inline-flex; align-items: center; gap: 5px;
  border: 1px solid var(--c-line); background: var(--c-card); color: var(--c-text-soft);
  border-radius: 999px; padding: 7px 14px; font-size: 13px; cursor: pointer;
}
.tab i {
  font-style: normal; background: var(--c-red); color: #fff;
  border-radius: 999px; padding: 0 5px; font-size: 11px; line-height: 16px;
}
.tab.on { border-color: var(--c-red); color: var(--c-red); background: var(--c-red-soft); }
.refresh {
  margin-left: auto; display: inline-flex; align-items: center; justify-content: center;
  width: 32px; height: 32px; border-radius: 9px; border: 1px solid var(--c-line);
  background: var(--c-card); color: var(--c-text-soft); cursor: pointer;
}

.list { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
.req {
  background: var(--c-card); border: 1px solid var(--c-line);
  border-radius: 14px; padding: 14px 15px;
}
.req-head { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
.avatar {
  width: 36px; height: 36px; border-radius: 50%; flex: none;
  background: var(--c-red-soft); color: var(--c-red);
  display: inline-flex; align-items: center; justify-content: center;
  font-size: 14px; font-weight: 600; overflow: hidden;
}
.avatar img { width: 100%; height: 100%; object-fit: cover; }
.who { min-width: 0; }
.who b { display: block; font-size: 15px; }
.who small { display: block; font-size: 12px; color: var(--c-text-soft); margin-top: 2px; }
.time {
  margin-left: auto; display: inline-flex; align-items: center; gap: 3px;
  font-size: 11.5px; color: var(--c-text-mute); flex: none;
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
  border-radius: 9px; padding: 7px 12px; font-size: 12.5px; cursor: pointer;
}
.ghost:hover { border-color: var(--c-red); color: var(--c-red); }
.no-doc { font-size: 12px; color: var(--c-text-mute); }
.ok-btn, .no-btn {
  display: inline-flex; align-items: center; gap: 5px; margin-left: auto;
  border: 0; border-radius: 9px; padding: 8px 14px; font-size: 13px;
  font-weight: 600; cursor: pointer;
}
.ok-btn { background: var(--c-green); color: #fff; }
.no-btn { background: var(--c-red-soft); color: var(--c-red); }
.ok-btn:disabled, .no-btn:disabled { opacity: .55; cursor: default; }
.no-btn + .ok-btn, .ok-btn + .no-btn { margin-left: 0; }
.decided {
  margin-left: auto; display: inline-flex; align-items: center; gap: 4px;
  font-size: 12.5px; color: var(--c-text-mute);
}
.decided.approved { color: var(--c-green); }
.decided.rejected { color: var(--c-red); }

.state-box, .empty {
  display: flex; align-items: center; gap: 8px;
  background: var(--c-fill); border-radius: 12px; padding: 20px;
  color: var(--c-text-soft); font-size: 14px;
}
.empty { flex-direction: column; gap: 6px; padding: 40px 20px; text-align: center; }
.empty b { color: var(--c-text); font-size: 15px; }
.empty p { margin: 0; font-size: 12.5px; color: var(--c-text-mute); }
.err-bar {
  display: flex; align-items: center; gap: 6px;
  background: var(--c-red-soft); color: var(--c-red);
  border-radius: 10px; padding: 12px; font-size: 13px;
}

.modal-mask {
  position: fixed; inset: 0; background: rgba(0, 0, 0, .45);
  display: flex; align-items: center; justify-content: center; padding: 20px; z-index: 60;
}
.modal {
  background: var(--c-card); border-radius: 16px; padding: 20px;
  width: 100%; max-width: 420px;
}
.modal h3 { margin: 0 0 6px; font-size: 16px; }
.modal-sub { margin: 0 0 12px; font-size: 12.5px; color: var(--c-text-soft); line-height: 1.6; }
.modal textarea {
  width: 100%; box-sizing: border-box; border: 1px solid var(--c-line);
  border-radius: 10px; padding: 10px 12px; font-size: 14px; font-family: inherit;
  background: var(--c-card); color: var(--c-text); resize: vertical;
}
.modal textarea:focus { outline: none; border-color: var(--c-red); }
.modal-actions { display: flex; gap: 10px; justify-content: flex-end; margin-top: 14px; }
.modal-actions .no-btn { margin-left: 0; }

.lightbox {
  position: fixed; inset: 0; background: rgba(0, 0, 0, .88);
  display: flex; align-items: center; justify-content: center; z-index: 80; padding: 16px;
}
.lightbox img { max-width: 100%; max-height: 100%; border-radius: 8px; }
.lb-close {
  position: absolute; top: 16px; right: 20px;
  background: none; border: 0; color: #fff; font-size: 30px; cursor: pointer; line-height: 1;
}

.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

@media (max-width: 560px) {
  .kv { grid-template-columns: 1fr; }
  .req-foot { flex-wrap: wrap; }
  .ok-btn { margin-left: auto; }
}
</style>
