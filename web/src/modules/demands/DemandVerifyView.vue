<script setup>
/**
 * 需求核实台（/review/demands）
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
 * 权限：与内容审核同一道门（adminCheckSession + 演示口令），
 *       真正的写权限在 demand_verify() 里自查 moderator/admin。
 */
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import {
  ShieldCheck, ArrowLeft, Phone, Building2, MapPin, CalendarDays,
  Users, CircleCheck, CircleX, Inbox, KeyRound
} from 'lucide-vue-next'
import api from '../../services/api.js'
import bus from '../../utils/bus.js'
import { fmtRange, orgLabel } from './meta.js'

const router = useRouter()

const unlocked = ref(false)
const checking = ref(true)
const mode = ref('demo')
const pwd = ref('')
const gateMsg = ref('')
const demoConfigured = api.demoTokenConfigured()

const queue = ref([])
const loading = ref(false)
const busy = ref('')

const count = computed(() => queue.value.length)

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

onMounted(async () => {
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

async function decide(d, status) {
  busy.value = d.id
  const res = await api.verifyDemand(d.id, status)
  busy.value = ''
  if (!res.ok) {
    bus.emit('notify', res.message || '操作失败')
    return
  }
  queue.value = queue.value.filter((x) => String(x.id) !== String(d.id))
  bus.emit('notify', status === 'rejected' ? '已标记为未通过核实' : '已核实，队伍会看到标记')
}

const PROOF_LABEL = { credit: '统一社会信用代码', office: '单位公开电话', site: '单位官网 / 公众号' }
</script>

<template>
  <div class="container page">
    <router-link to="/profile" class="back"><ArrowLeft :size="15" /> 返回个人中心</router-link>

    <!-- 门禁：与内容审核同一套演示口令 -->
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
      <header class="head">
        <div>
          <h1 class="title">需求核实</h1>
          <p class="sub">
            核对「联系人 / 可回拨电话 / 单位佐证」三项是否对得上。
            通过后队伍会看到「已核实」；对不上就标记未通过，需求不再展示。
          </p>
        </div>
        <span class="count">待核实 <b>{{ count }}</b></span>
      </header>

      <p v-if="loading" class="card state-line">正在读取队列…</p>

      <div v-else-if="!queue.length" class="card empty">
        <Inbox :size="36" :stroke-width="1.2" class="empty-ic" />
        <h2>队列已清空</h2>
        <p>没有待核实的需求。新发布的需求会出现在这里。</p>
        <button class="btn btn-ghost btn-sm" @click="load">重新读取</button>
      </div>

      <div v-else class="list">
        <article v-for="d in queue" :key="d.id" class="card item">
          <div class="item-head">
            <span class="org"><Building2 :size="14" />{{ d.org }}</span>
            <span class="org-type">{{ orgLabel(d.orgType) }}</span>
            <span class="date">{{ d.publishedAt }}</span>
          </div>

          <h2 class="item-title">
            <router-link :to="`/demands/${d.id}`">{{ d.title }}</router-link>
          </h2>

          <div class="meta">
            <span><MapPin :size="13" />{{ d.regionText }}</span>
            <span><CalendarDays :size="13" />{{ fmtRange(d.startDate, d.endDate) }}</span>
            <span><Users :size="13" />{{ d.slots }} 人</span>
          </div>

          <!-- 核对三项：一屏内并排，审核员不必点开详情 -->
          <dl class="proof">
            <div>
              <dt>联系人</dt>
              <dd>{{ d.contactName || '未填写' }}</dd>
            </div>
            <div>
              <dt><Phone :size="12" />可回拨电话</dt>
              <dd><a v-if="d.phone" :href="`tel:${d.phone}`">{{ d.phone }}</a><em v-else>未填写</em></dd>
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
              @click="decide(d, 'verified')"
            ><CircleCheck :size="14" />核实通过</button>
            <button
              class="btn btn-sm bad"
              :disabled="busy === d.id"
              data-test="verify-fail"
              @click="decide(d, 'rejected')"
            ><CircleX :size="14" />信息对不上</button>
            <router-link :to="`/demands/${d.id}`" class="link">看详情</router-link>
          </div>
        </article>
      </div>
    </template>
  </div>
</template>

<style scoped>
.page { padding-top: 18px; padding-bottom: 48px; max-width: 860px; }
.back { display: inline-flex; align-items: center; gap: 5px; font-size: 13.5px; color: var(--c-text-soft); }
.back:hover { color: var(--c-green); }

.gate { max-width: 420px; margin: 40px auto 0; padding: 26px 22px; text-align: center; }
.gate-ic { color: var(--c-green); margin-bottom: 6px; }
.gate-title { font-size: 19px; margin: 4px 0 8px; }
.gate-note { font-size: 13px; color: var(--c-text-soft); line-height: 1.7; margin: 0 0 16px; }
.gate-input {
  width: 100%; height: 46px; padding: 0 12px; margin-bottom: 10px;
  border: 1px solid var(--c-line); border-radius: 9px; font-size: 15px; background: var(--c-card);
}
.gate-btn { width: 100%; height: 46px; }
.gate-msg { font-size: 12.5px; color: var(--c-red); margin: 10px 0 0; }

.head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; margin: 14px 0 16px; }
.title { font-size: 23px; margin: 0 0 6px; }
.sub { font-size: 13px; color: var(--c-text-soft); line-height: 1.7; margin: 0; max-width: 40em; }
.count { flex: none; font-size: 12px; color: var(--c-text-mute); white-space: nowrap; }
.count b { font-size: 18px; color: var(--c-red); font-variant-numeric: tabular-nums; }

.state-line { padding: 18px; font-size: 13.5px; color: var(--c-text-soft); }
.empty { text-align: center; padding: 40px 22px; }
.empty-ic { color: var(--ink-5); }
.empty h2 { font-size: 16px; margin: 10px 0 8px; }
.empty p { font-size: 13px; color: var(--c-text-soft); margin: 0 0 16px; }

.list { display: flex; flex-direction: column; gap: 10px; }
.item { padding: 15px 16px; }
.item-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--ink-3); }
.item-head .org { display: inline-flex; align-items: center; gap: 4px; color: var(--ink-2); }
.org-type { font-size: 11px; color: var(--ink-4); background: var(--c-fill); padding: 1px 6px; border-radius: var(--r-xs); }
.date { margin-left: auto; color: var(--ink-4); font-variant-numeric: tabular-nums; }
.item-title { font-size: 15.5px; margin: 8px 0 8px; line-height: 1.45; }
/* 标题保持正文色：整页最吵的元素应该是「核实通过」按钮，不是标题 */
.item-title a { color: inherit; }
.item-title a:hover { color: var(--c-green); }
.meta { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 12px; color: var(--ink-3); margin-bottom: 12px; }
.meta span { display: inline-flex; align-items: center; gap: 4px; }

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
.proof dd { margin: 0; font-size: 13px; color: var(--ink); word-break: break-all; }
.proof dd a { color: var(--c-green); }
.proof dd em { color: var(--ink-5); font-style: normal; }
.proof-value { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12.5px; }

.actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.actions .btn-sm { height: 34px; min-height: 34px; padding: 0 13px; font-size: 12.8px; display: inline-flex; align-items: center; gap: 5px; }
.btn-sm.ok { background: var(--c-green); border-color: var(--c-green); color: #fff; }
.btn-sm.bad { background: #fff; border-color: rgba(200, 16, 46, 0.4); color: var(--c-red); }
.actions .link { font-size: 12.5px; color: var(--c-text-soft); text-decoration: underline; text-underline-offset: 3px; }

@media (min-width: 640px) {
  .proof { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .proof .wide { grid-column: auto; }
}
</style>
