<script setup>
/**
 * 需求核实台（/profile/admin/demands）
 *
 * 为什么要单独一个页面：
 *   需求发布时要填「单位佐证」，但佐证得有人去核。没有这一页，
 *   所有需求会永远停在「待核实」——一个永远不会变成「已核实」的标签，
 *   比没有标签更伤信任。
 *
 * 为什么不做进内容审核工作台：
 *   内容审核的对象是"要不要让人看"，核实需求的对象是"这家单位在不在"，
 *   判断依据、动作、后果都不同，混在一个队列里会让审核员按同一套肌肉记忆操作。
 *
 * 权限：与内容审核同一道门（角色登录 / 共享口令），
 *       真正的写权限在 demand_verify() 里自查 moderator/admin。
 */
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import {
  ShieldCheck, ArrowLeft, Phone, Building2, MapPin, CalendarDays,
  Users, CircleCheck, CircleX, Inbox, KeyRound, Search, RefreshCw,
  Copy, FileWarning, Loader2
} from 'lucide-vue-next'
import api from '../../services/api.js'
import bus from '../../utils/bus.js'
import { useAuthStore } from '../../stores/auth.js'
import { fmtRange, orgLabel } from './meta.js'

const router = useRouter()
const auth = useAuthStore()

const unlocked = ref(false)
const checking = ref(true)
const mode = ref('demo')
const pwd = ref('')
const gateMsg = ref('')
const demoConfigured = ref(false)

const queue = ref([])
const loading = ref(false)
const busy = ref('')
const keyword = ref('')

const approveRow = ref(null)
const approveChecks = ref({ called: false, proof: false })
const rejecting = ref(null)
const rejectNote = ref('')
const rejectError = ref('')

const count = computed(() => queue.value.length)
const phoneCount = computed(() => queue.value.filter((d) => d.phone).length)
const proofCount = computed(() => queue.value.filter((d) => d.proofValue).length)
const missingCount = computed(() => queue.value.length - proofCount.value)

const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  if (!kw) return queue.value
  return queue.value.filter((d) =>
    `${d.title}${d.org}${d.regionText}${d.contactName}${d.phone}${d.proofValue}`.toLowerCase().includes(kw)
  )
})

async function load() {
  loading.value = true
  try {
    queue.value = await api.getPendingDemands()
  } catch (e) {
    bus.emit('notify', e?.message || '读取待核实队列失败')
    queue.value = []
  } finally {
    loading.value = false
  }
}

function onKey(e) {
  if (e.key !== 'Escape') return
  if (approveRow.value) { approveRow.value = null; return }
  if (rejecting.value) { rejecting.value = null; rejectNote.value = '' }
}

onUnmounted(() => window.removeEventListener('keydown', onKey))

onMounted(async () => {
  window.addEventListener('keydown', onKey)
  // 角色登录的管理员直接进工作台——本页此前又弹一次口令门禁，
  // 从管理后台点进来的人被自己的后台挡在门外。
  await auth.waitReady()
  // 领域服务懒加载：等一次再判断演示口令是否配置，避免把转发函数当成 true。
  demoConfigured.value = Boolean(await api.demoTokenConfigured())
  if (auth.canReview) {
    mode.value = 'role'
    unlocked.value = true
    await load()
    checking.value = false
    return
  }

  const s = await api.adminCheckSession()
  mode.value = s.mode
  if (s.authed) {
    unlocked.value = true
    await load()
  }
  checking.value = false
})

async function login() {
  gateMsg.value = ''
  const res = await api.adminLogin(pwd.value)
  if (res.ok) {
    unlocked.value = true
    pwd.value = ''
    await load()
    return
  }
  gateMsg.value = res.message || '登录失败'
}

function startApprove(d) {
  approveRow.value = d
  approveChecks.value = { called: false, proof: false }
}

async function confirmApprove() {
  const d = approveRow.value
  if (!d) return
  if (!approveChecks.value.called || !approveChecks.value.proof) {
    bus.emit('notify', '请先完成两项核对再通过')
    return
  }
  if (!d.phone || !d.proofValue) {
    bus.emit('notify', '缺电话或单位佐证，请驳回并要求补充材料')
    return
  }
  busy.value = d.id
  const res = await api.verifyDemand(d.id, 'verified', '电话与单位佐证已核对')
  busy.value = ''
  if (!res.ok) { bus.emit('notify', res.message || '操作失败'); return }
  queue.value = queue.value.filter((x) => String(x.id) !== String(d.id))
  approveRow.value = null
  bus.emit('notify', '已核实，队伍会看到标记')
}

function startReject(d) {
  rejecting.value = d
  rejectNote.value = ''
  rejectError.value = ''
}

async function confirmReject() {
  if (!rejecting.value) return
  rejectError.value = ''
  const note = rejectNote.value.trim()
  if (!note) {
    rejectError.value = '写清哪一项对不上，发布方才知道怎么补。'
    return
  }
  busy.value = rejecting.value.id
  const res = await api.verifyDemand(rejecting.value.id, 'rejected', note)
  busy.value = ''
  if (!res.ok) { rejectError.value = res.message || '操作失败'; return }
  queue.value = queue.value.filter((x) => String(x.id) !== String(rejecting.value.id))
  bus.emit('notify', '已标记为未通过核实')
  rejecting.value = null
  rejectNote.value = ''
}

const REJECT_PRESETS = [
  '电话无人接听，无法核实联系人',
  '单位名称与统一社会信用代码不符',
  '佐证材料过期或指向其他单位',
  '疑似虚假需求，请补充单位盖章证明'
]

const PROOF_LABEL = { credit: '统一社会信用代码', office: '单位公开电话', site: '单位官网 / 公众号' }

/** published_at 是完整时间戳，队列里只需日期 */
const fmtPublished = (t) => (t ? String(t).slice(0, 10) : '')

async function copyText(t) {
  if (!t) return
  try {
    await navigator.clipboard.writeText(t)
    bus.emit('notify', `已复制：${t}`)
  } catch {
    window.prompt('复制这段内容：', t)
  }
}
</script>

<template>
  <div class="container page">
    <button class="back-link" @click="router.push('/profile/admin')">
      <ArrowLeft :size="15" />管理后台
    </button>

    <!-- 门禁：仅在既没有角色、也没有共享口令会话时出现 -->
    <div v-if="!unlocked && !checking" class="card gate">
      <KeyRound :size="26" :stroke-width="1.5" class="gate-ic" />
      <h1 class="gate-title">需求核实台</h1>
      <p class="gate-note">
        核实发布方的单位信息后，需求才会显示「已核实」。
        口令由部署环境配置；演示模式下使用本地口令。
      </p>
      <input
        v-model="pwd"
        class="gate-input"
        type="password"
        placeholder="访问口令"
        :disabled="mode === 'demo' && !demoConfigured"
        @keyup.enter="login"
      />
      <button class="btn gate-btn" :disabled="mode === 'demo' && !demoConfigured" @click="login">进入</button>
      <p v-if="mode === 'demo' && !demoConfigured" class="gate-msg">未配置演示口令。</p>
      <p v-if="gateMsg" class="gate-msg">{{ gateMsg }}</p>
    </div>

    <template v-else-if="unlocked">
      <header class="rv-head">
        <div class="rv-brand">
          <span class="rv-seal">核</span>
          <div>
            <h1 class="rv-title">需求核实</h1>
            <small class="rv-sub">核对联系人、可回拨电话、单位佐证三项是否对得上</small>
            <p class="rv-desc">
              通过后队伍会看到「已核实」；对不上就标记未通过，需求不再展示。
              先回拨电话，再看佐证——两项都勾上才能通过。
            </p>
          </div>
        </div>
        <div class="rv-head-actions">
          <button class="btn btn-quiet btn-sm" :disabled="loading" @click="load">
            <RefreshCw :size="14" :class="{ spin: loading }" />刷新
          </button>
        </div>
      </header>

      <div class="rv-kpis">
        <div class="rv-kpi" data-tone="pending" role="status">
          <span class="rv-kpi-num" :data-zero="count ? '0' : '1'">{{ count }}</span>
          <span class="rv-kpi-lbl">待核实</span>
          <span class="rv-kpi-note">全部队列</span>
        </div>
        <div class="rv-kpi" data-tone="success">
          <span class="rv-kpi-num" :data-zero="phoneCount ? '0' : '1'">{{ phoneCount }}</span>
          <span class="rv-kpi-lbl">留有电话</span>
          <span class="rv-kpi-note">可直接回拨</span>
        </div>
        <div class="rv-kpi" data-tone="success">
          <span class="rv-kpi-num" :data-zero="proofCount ? '0' : '1'">{{ proofCount }}</span>
          <span class="rv-kpi-lbl">有单位佐证</span>
          <span class="rv-kpi-note">信用代码 / 官网</span>
        </div>
        <div class="rv-kpi" data-tone="error">
          <span class="rv-kpi-num" :data-zero="missingCount ? '0' : '1'">{{ missingCount }}</span>
          <span class="rv-kpi-lbl">缺佐证</span>
          <span class="rv-kpi-note">需补材料</span>
        </div>
      </div>

      <div class="rv-toolbar">
        <input v-model="keyword" class="rv-search" type="search" placeholder="搜索单位 / 标题 / 地区 / 电话…" />
        <span class="rv-hint">待核实队列按发布时间倒序</span>
      </div>

      <p v-if="loading" class="rv-state">
        <Loader2 :size="16" class="spin inline-ic" />正在读取队列…
      </p>

      <div v-else-if="!filtered.length" class="rv-empty">
        <Inbox v-if="keyword.trim()" :size="34" :stroke-width="1.3" />
        <ShieldCheck v-else :size="34" :stroke-width="1.3" />
        <b>{{ keyword.trim() ? '没有匹配的需求' : '队列已清空' }}</b>
        <p>{{ keyword.trim() ? '换个关键词，或清空搜索框。' : '没有待核实的需求。新发布的需求会出现在这里。' }}</p>
        <button class="btn btn-quiet btn-sm" @click="keyword.trim() ? keyword = '' : load()">
          {{ keyword.trim() ? '清空搜索' : '重新读取' }}
        </button>
      </div>

      <div v-else class="list">
        <article v-for="d in filtered" :key="d.id" class="card item">
          <div class="item-head">
            <span class="org"><Building2 :size="14" />{{ d.org }}</span>
            <span class="org-type">{{ orgLabel(d.orgType) }}</span>
            <span class="date">{{ fmtPublished(d.publishedAt) }}</span>
          </div>

          <h2 class="item-title">
            <router-link :to="`/demands/${d.id}`">{{ d.title }}</router-link>
          </h2>

          <div class="meta">
            <span><MapPin :size="13" />{{ d.regionText }}</span>
            <span><CalendarDays :size="13" />{{ fmtRange(d.startDate, d.endDate) }}</span>
            <span><Users :size="13" />{{ d.slots }} 人</span>
            <span v-if="!d.proofValue" class="meta-warn"><FileWarning :size="12" />缺单位佐证</span>
          </div>

          <!-- 核对三项：一屏内并排，审核员不必点开详情 -->
          <dl class="proof">
            <div>
              <dt>联系人</dt>
              <dd>{{ d.contactName || '未填写' }}</dd>
            </div>
            <div>
              <dt><Phone :size="12" />可回拨电话</dt>
              <dd>
                <template v-if="d.phone">
                  <a :href="`tel:${d.phone}`">{{ d.phone }}</a>
                  <button class="mini" type="button" @click="copyText(d.phone)" aria-label="复制电话">
                    <Copy :size="12" />
                  </button>
                </template>
                <em v-else>未填写</em>
              </dd>
            </div>
            <div class="wide">
              <dt><ShieldCheck :size="12" />{{ PROOF_LABEL[d.proofType] || '单位佐证' }}</dt>
              <dd class="proof-value">{{ d.proofValue || '未提供' }}</dd>
            </div>
          </dl>

          <div class="actions">
            <button
              class="btn btn-sm ok"
              :disabled="busy === d.id"
              data-test="verify-pass"
              @click="startApprove(d)"
            ><CircleCheck :size="14" />核实通过</button>
            <button
              class="btn btn-sm bad"
              :disabled="busy === d.id"
              data-test="verify-fail"
              @click="startReject(d)"
            ><CircleX :size="14" />信息对不上</button>
            <router-link :to="`/demands/${d.id}`" class="link">看详情</router-link>
          </div>
        </article>
      </div>
    </template>

    <!-- 通过前的两项核对 -->
    <div v-if="approveRow" class="rv-modal-mask" @click.self="approveRow = null">
      <div class="rv-modal" role="dialog" aria-modal="true">
        <h3>确认「{{ approveRow.org }}」的需求信息？</h3>
        <p>
          需求：{{ approveRow.title }}。通过后队伍会看到「已核实」。
        </p>
        <div class="rv-check-list">
          <label class="rv-check">
            <input v-model="approveChecks.called" type="checkbox" />
            已回拨 {{ approveRow.phone || '（未留电话）' }}，确认是该单位的人
          </label>
          <label class="rv-check">
            <input v-model="approveChecks.proof" type="checkbox" />
            已核对佐证：{{ approveRow.proofValue || '（未提供）' }}
          </label>
        </div>
        <p v-if="!approveRow.phone || !approveRow.proofValue" class="rv-error">
          该项材料不全，建议先驳回并要求补充。
        </p>
        <div class="rv-modal-actions">
          <button class="btn btn-quiet" @click="approveRow = null">取消</button>
          <button
            class="btn"
            :disabled="!approveChecks.called || !approveChecks.proof || !approveRow.phone || !approveRow.proofValue"
            @click="confirmApprove"
          >确认通过</button>
        </div>
      </div>
    </div>

    <!-- 驳回理由 -->
    <div v-if="rejecting" class="rv-modal-mask" @click.self="rejecting = null">
      <div class="rv-modal" role="dialog" aria-modal="true">
        <h3>信息对不上：{{ rejecting.org }}</h3>
        <p>理由会写进核实记录，发布方可据此补充材料后重新提交。</p>
        <div class="rv-chips">
          <button v-for="r in REJECT_PRESETS" :key="r" type="button" class="rv-chip"
            @click="rejectNote = r">{{ r }}</button>
        </div>
        <textarea v-model="rejectNote" rows="3" maxlength="120" placeholder="例如：电话无人接听，单位名称与信用代码不符" />
        <p v-if="rejectError" class="rv-error">{{ rejectError }}</p>
        <div class="rv-modal-actions">
          <button class="btn btn-quiet" @click="rejecting = null">取消</button>
          <button class="btn btn-danger" :disabled="busy === rejecting.id" @click="confirmReject">确认未通过</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.page { padding-top: 18px; padding-bottom: 48px; max-width: 900px; }
.back-link {
  display: inline-flex; align-items: center; gap: 4px;
  background: none; border: 0; padding: 0 0 10px; cursor: pointer;
  color: var(--c-text-soft); font-size: 13px;
}
.back-link:hover { color: var(--c-red); }

.gate { max-width: 420px; margin: 40px auto 0; padding: 26px 22px; text-align: center; }
.gate-ic { color: var(--c-red); margin-bottom: 6px; }
.gate-title { font-size: 19px; margin: 4px 0 8px; }
.gate-note { font-size: 13px; color: var(--c-text-soft); line-height: 1.7; margin: 0 0 16px; }
.gate-input {
  width: 100%; height: 46px; padding: 0 12px; margin-bottom: 10px;
  border: 1px solid var(--c-line); border-radius: var(--r-sm); font-size: 15px; background: var(--c-card);
}
.gate-btn { width: 100%; height: 46px; }
.gate-msg { font-size: 12.5px; color: var(--c-red); margin: 10px 0 0; }

.btn-sm { min-height: 34px; padding: 0 12px; font-size: 12.8px; gap: 5px; }
.btn-danger { background: var(--c-red); color: #fff; border-color: var(--c-red); }
.btn-danger:disabled { opacity: .55; cursor: default; }

.list { display: flex; flex-direction: column; gap: 10px; }
.item { padding: 15px 16px; border-left: 3px solid var(--c-pending); }
.item-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--ink-3); }
.item-head .org { display: inline-flex; align-items: center; gap: 4px; color: var(--ink-2); font-weight: 500; }
.org-type { font-size: 11.5px; color: var(--ink-4); background: var(--c-fill); padding: 1px 6px; border-radius: var(--r-xs); }
.date { margin-left: auto; color: var(--ink-4); font-variant-numeric: tabular-nums; }
.item-title { font-size: 15.5px; margin: 8px 0; line-height: 1.45; }
.item-title a { color: inherit; }
.item-title a:hover { color: var(--c-red); }
.meta { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 12px; color: var(--ink-3); margin-bottom: 12px; }
.meta span { display: inline-flex; align-items: center; gap: 4px; }
.meta-warn { color: var(--c-pending); font-weight: 600; }

.proof {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1px;
  background: var(--c-line-soft); border: 1px solid var(--c-line-soft);
  border-radius: var(--r-sm); overflow: hidden; margin: 0 0 12px;
}
.proof > div { background: var(--c-card); padding: 9px 11px; }
.proof .wide { grid-column: 1 / -1; }
.proof dt {
  display: flex; align-items: center; gap: 4px;
  font-size: 11.5px; color: var(--c-text-mute); margin-bottom: 3px;
}
.proof dd { margin: 0; font-size: 13px; color: var(--ink); word-break: break-all; display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.proof dd a { color: var(--c-success); }
.proof dd em { color: var(--ink-5); font-style: normal; }
.proof-value { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; }
.mini { border: 0; background: none; padding: 0; cursor: pointer; color: var(--c-text-mute); display: inline-flex; }
.mini:hover { color: var(--c-red); }

.actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.actions .btn-sm.ok { background: var(--c-green); border-color: var(--c-green); color: #fff; }
.actions .btn-sm.ok:hover { background: #264c38; border-color: #264c38; }
.actions .btn-sm.bad { background: #fff; border-color: rgba(200, 16, 46, 0.4); color: var(--c-red); }
.actions .btn-sm.bad:hover { background: var(--c-red-soft); }
.actions .link { font-size: 12.5px; color: var(--c-text-soft); text-decoration: underline; text-underline-offset: 3px; }

.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

@media (max-width: 560px) {
  .actions .link { margin-left: auto; }
}
@media (min-width: 640px) {
  .proof { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .proof .wide { grid-column: auto; }
}

/* 触控目标：回拨电话与核实动作是手机上最高频的两下点击 */
@media (max-width: 720px) {
  .back-link { min-height: 44px; align-items: center; }
  .btn-sm { min-height: 44px; }
  .actions .btn-sm { flex: 1; min-height: 48px; font-size: 14px; justify-content: center; }
  .actions .link {
    display: inline-flex; align-items: center; min-height: 44px;
    padding: 0 6px; margin-left: auto;
  }
  .proof dd a { padding: 6px 0; font-size: 14px; }
  .mini { padding: 8px; margin: -8px 0; }
}
</style>
