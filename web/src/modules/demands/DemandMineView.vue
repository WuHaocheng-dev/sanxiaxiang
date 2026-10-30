<script setup>
/**
 * 我发布的需求。
 *
 * 为什么必须有这一页：发布需求是"我给出了承诺"的行为，给出承诺的人需要一个能
 * 回来看状态、能主动下线的地方。缺了它，需求只能发布不能收回——村里招满了人、
 * 活动取消了，页面上那条需求还会一直挂着，白让队伍买票。
 */
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowLeft, ClipboardList, MapPin, CalendarDays, Users, Inbox, BadgeCheck, ShieldCheck, Loader
} from 'lucide-vue-next'
import api from '../../services/api.js'
import bus from '../../utils/bus.js'
import { fmtRange, orgLabel } from './meta.js'

const router = useRouter()
const items = ref([])
const loading = ref(true)
const closing = ref('')       // 正在下线的 id
const confirmId = ref('')     // 二次确认中的 id（防止误触把需求关掉）

onMounted(async () => {
  try {
    items.value = await api.getMyDemands()
  } finally {
    loading.value = false
  }
})

const open = computed(() => items.value.filter((d) => d.status === 'open'))
const closed = computed(() => items.value.filter((d) => d.status !== 'open'))

function askClose(id) {
  if (confirmId.value === id) return
  confirmId.value = id
  // 5 秒内不再点就撤回确认态，避免"点了一次忘了"导致后面误关
  setTimeout(() => {
    if (confirmId.value === id) confirmId.value = ''
  }, 5000)
}

async function doClose(id) {
  closing.value = id
  const res = await api.closeDemand(id)
  closing.value = ''
  confirmId.value = ''
  if (!res.ok) {
    bus.emit('notify', res.message || '下线失败，请稍后重试')
    return
  }
  const row = items.value.find((d) => String(d.id) === String(id))
  if (row) row.status = 'closed'
  bus.emit('notify', '已下线，队伍不会再看到这条需求')
}

const verifyText = (s) =>
  s === 'verified' ? '已核实' : s === 'pending' ? '待核实' : s === 'rejected' ? '未通过核实' : '未提供佐证'

const verifyIcon = (s) => (s === 'verified' ? BadgeCheck : ShieldCheck)
</script>

<template>
  <div class="container page">
    <router-link to="/demands" class="back"><ArrowLeft :size="15" /> 返回需求广场</router-link>

    <header class="head">
      <h1 class="title">我发布的需求</h1>
      <p class="sub">
        招满了、活动变了，请在这里下线——队伍看到的是你最后写下的承诺。
      </p>
    </header>

    <p v-if="loading" class="card state-line"><Loader :size="15" class="spin" />正在读取…</p>

    <div v-else-if="!items.length" class="card empty">
      <Inbox :size="38" :stroke-width="1.2" class="empty-ic" />
      <h2>还没有发布过需求</h2>
      <p>如果你所在的村、学校或合作社需要人，把要办的事写清楚，队伍会主动来对接。</p>
      <router-link to="/demands/new" class="btn btn-sm">发布一条需求</router-link>
    </div>

    <template v-else>
      <div class="summary">
        <span><b>{{ open.length }}</b> 条对接中</span>
        <span class="dot" />
        <span><b>{{ closed.length }}</b> 条已结束</span>
      </div>

      <div class="list">
        <article
          v-for="d in items"
          :key="d.id"
          class="card row"
          :class="{ off: d.status !== 'open' }"
        >
          <div class="row-main">
            <div class="row-top">
              <span class="status" :class="'s-' + d.status">{{ d.status === 'open' ? '对接中' : '已结束' }}</span>
              <span class="vf" :class="d.verifyStatus">
                <component :is="verifyIcon(d.verifyStatus)" :size="12" />{{ verifyText(d.verifyStatus) }}
              </span>
              <span class="org">{{ d.org }}<i>·</i>{{ orgLabel(d.orgType) }}</span>
            </div>

            <h2 class="row-title">
              <router-link :to="`/demands/${d.id}`">{{ d.title }}</router-link>
            </h2>

            <div class="row-meta">
              <span><MapPin :size="13" />{{ d.province }} · {{ d.city }}<template v-if="d.county"> · {{ d.county }}</template></span>
              <span><CalendarDays :size="13" />{{ fmtRange(d.startDate, d.endDate) }}</span>
              <span><Users :size="13" />{{ d.slots }} 人</span>
              <span class="claims" :class="{ hot: d.claims > 0 }">
                {{ d.claims > 0 ? `已有 ${d.claims} 支队伍申请` : '还没有队伍申请' }}
              </span>
            </div>
          </div>

          <div class="row-act">
            <router-link :to="`/demands/${d.id}`" class="btn btn-ghost btn-sm">查看</router-link>
            <template v-if="d.status === 'open'">
              <button
                v-if="confirmId !== String(d.id)"
                class="btn btn-quiet btn-sm"
                @click="askClose(d.id)"
              >下线</button>
              <button
                v-else
                class="btn btn-sm danger"
                :disabled="closing === String(d.id)"
                @click="doClose(d.id)"
              >{{ closing === String(d.id) ? '处理中…' : '确认下线' }}</button>
            </template>
          </div>
        </article>
      </div>

      <p class="foot-note">
        下线不会删除数据：已经提交申请的队伍仍能看到自己申请过的那条记录，
        但不会再出现在需求广场里。
      </p>
    </template>
  </div>
</template>

<style scoped>
.page { padding-top: 18px; padding-bottom: 56px; max-width: 820px; }
.back { display: inline-flex; align-items: center; gap: 5px; font-size: 13.5px; color: var(--c-text-soft); }
.back:hover { color: var(--c-green); }

.head { margin: 14px 0 16px; }
.title { font-size: 23px; margin: 0 0 7px; letter-spacing: -0.01em; }
.sub { font-size: 13.5px; color: var(--c-text-soft); margin: 0; line-height: 1.7; max-width: 40em; }

.state-line { display: flex; align-items: center; gap: 6px; padding: 18px; font-size: 13.5px; color: var(--c-text-soft); }
.spin { animation: sp 1s linear infinite; }
@keyframes sp { to { transform: rotate(360deg); } }

.empty { text-align: center; padding: 40px 22px; }
.empty-ic { color: var(--ink-5); }
.empty h2 { font-size: 16px; margin: 10px 0 8px; }
.empty p { font-size: 13.5px; color: var(--c-text-soft); line-height: 1.7; margin: 0 auto 18px; max-width: 30em; }

.summary {
  display: flex; align-items: center; gap: 10px;
  font-size: 12.8px; color: var(--ink-3); margin-bottom: 12px;
}
.summary b { font-size: 16px; color: var(--c-green); font-variant-numeric: tabular-nums; margin-right: 3px; }
.summary .dot { width: 3px; height: 3px; border-radius: 50%; background: var(--ink-5); }

.list { display: flex; flex-direction: column; gap: 10px; }
.row { display: flex; align-items: flex-start; gap: 12px; padding: 15px 16px; }
.row.off { opacity: 0.74; }
.row-main { min-width: 0; flex: 1; }

.row-top { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin-bottom: 6px; }
.status { font-size: 11.5px; padding: 1px 7px; border-radius: var(--r-xs); font-weight: 500; }
.status.s-open { color: var(--c-green); background: rgba(46, 90, 67, 0.09); }
.status.s-closed { color: var(--ink-4); background: var(--c-fill); }
.status.s-matched { color: #946B23; background: rgba(200, 135, 58, 0.12); }
.vf {
  display: inline-flex; align-items: center; gap: 3px;
  font-size: 11.5px; padding: 1px 6px; border-radius: var(--r-xs);
  color: var(--ink-3); background: var(--c-fill);
}
.vf.verified { color: var(--c-green); background: rgba(46, 90, 67, 0.08); }
.vf.pending { color: #946B23; background: rgba(200, 135, 58, 0.11); }
.vf.rejected { color: var(--c-red); background: rgba(200, 16, 46, 0.07); }
.org { font-size: 11.5px; color: var(--ink-4); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.org i { font-style: normal; margin: 0 4px; color: var(--ink-5); }

.row-title { font-size: 15.5px; margin: 0 0 8px; line-height: 1.45; }
.row-title a { color: inherit; }
.row-meta { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 12px; color: var(--ink-3); }
.row-meta span { display: inline-flex; align-items: center; gap: 4px; }
.row-meta .claims { color: var(--ink-4); }
.row-meta .claims.hot { color: var(--c-green); }

.row-act { display: flex; flex-direction: column; gap: 6px; flex: none; }
.row-act .btn-sm { height: 32px; min-height: 32px; padding: 0 12px; font-size: 12.5px; white-space: nowrap; }
.btn-sm.danger { background: var(--c-red); color: #fff; border-color: var(--c-red); }
.btn-sm.danger:disabled { opacity: 0.6; }

.foot-note { font-size: 12px; color: var(--c-text-mute); line-height: 1.7; margin: 16px 2px 0; }

@media (max-width: 560px) {
  .row { flex-direction: column; gap: 10px; }
  .row-act { flex-direction: row; width: 100%; }
  .row-act .btn { flex: 1; justify-content: center; }
}
</style>
