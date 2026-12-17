<script setup>
/**
 * 需求详情。
 *
 * 页面结构理由：需求方在现实里说的就是三件事——"我们这儿什么情况""想让你产出什么""来了要注意啥"。
 * 所以正文强制拆成这三段（顺序固定），不让发布方写成一篇抒情散文。
 * 学生扫一眼"期望产出"就知道这活自己干不干得了，这是决策成本最低的读法。
 *
 * 隐私：联系方式在提交对接申请后才由发布方确认，页面不直接放号码。
 */
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  ArrowLeft, MapPin, CalendarDays, Users, Building2, Sparkles,
  ShieldCheck, CheckCircle2, ChevronRight, X, Package, AlertTriangle, Inbox, UserRound
} from 'lucide-vue-next'
import api from '../../services/api.js'
import bus from '../../utils/bus.js'
import DomainIcon from '../../components/icons/DomainIcon.vue'
import UserCard from '../../components/UserCard.vue'
import { PenLine } from 'lucide-vue-next'
import { useAuthStore } from '../../stores/auth.js'
import { track } from '../../utils/track.js'
import {
  typeMeta, orgLabel, statusMeta, fmtRange, matchScore, matchTone, daysUntil, etaLabel, PROVISIONS
} from './meta.js'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const d = ref(null)
const loading = ref(true)
const related = ref([])
const prefs = ref(null)
const myClaim = ref(null)
const contact = ref(null)
const sheetOpen = ref(false)
const submitting = ref(false)
const form = ref({ teamName: '', plan: '', contact: '' })
const formError = ref('')

/* 发布人卡片：申请对接前先看看对方是谁（哪个村、认证过没有），
   与论坛/队伍页同一套 UserCard，点「发布人」弹出。 */
const ucOpen = ref(false)

onMounted(async () => {
  prefs.value = await api.getPrefs()
  const item = await api.getDemand(route.params.id)
  d.value = item
  loading.value = false
  if (!item) return

  myClaim.value = await api.getMyClaim(item.id)
  if (myClaim.value) contact.value = await api.getDemandContact(item.id)
  // 表单预填：已登录用昵称当队伍名占位参考，联系方式用邮箱
  form.value.teamName = auth.profile?.nickname ? `${auth.profile.nickname}的队伍` : ''
  form.value.contact = auth.user?.email || ''

  // 相关需求：同省优先，再按类型重叠数
  const list = await api.getDemands({})
  related.value = list
    .filter((x) => String(x.id) !== String(item.id))
    .map((x) => {
      const sameProvince = x.province === item.province ? 2 : 0
      const overlap = (x.types || []).filter((t) => (item.types || []).includes(t)).length
      return { ...x, rel: sameProvince + overlap }
    })
    .filter((x) => x.rel > 0)
    .sort((a, b) => b.rel - a.rel)
    .slice(0, 2)
})

const match = computed(() => (d.value ? matchScore(d.value, prefs.value) : null))
const left = computed(() => (d.value ? daysUntil(d.value.startDate) : null))
const openable = computed(() => d.value && d.value.status === 'open')
const claimed = computed(() => Boolean(myClaim.value))
const claimAccepted = computed(() => myClaim.value?.status === 'accepted')
const claimDeclined = computed(() => myClaim.value?.status === 'declined')
const claimLabel = computed(() => {
  if (claimAccepted.value) return '发布方已接受，建议尽快联系'
  if (claimDeclined.value) return '这次未匹配上'
  return '已提交，等待发布方处理'
})

const toneClass = (s) => `mt-${matchTone(s)}`

function openSheet() {
  if (!openable.value) return
  if (claimed.value) {
    bus.emit('notify', '你已经提交过申请了')
    return
  }
  formError.value = ''
  sheetOpen.value = true
}

/** 认领后带着需求信息去建档：县名、时间窗、发布方都由新建页预填 */
function goStart() {
  if (!d.value) return
  router.push(`/practices/new?demand=${d.value.id}`)
}

async function submit() {
  if (submitting.value) return
  formError.value = ''
  if (!form.value.teamName.trim()) {
    formError.value = '请填写你的队伍或团队名称'
    return
  }
  submitting.value = true
  const res = await api.claimDemand(d.value.id, {
    teamName: form.value.teamName.trim(),
    plan: form.value.plan.trim(),
    contact: form.value.contact.trim()
  })
  submitting.value = false

  if (!res.ok) {
    if (res.needAuth) {
      sheetOpen.value = false
      bus.emit('notify', '登录后再提交对接申请')
      router.push({ path: '/login', query: { redirect: route.fullPath } })
      return
    }
    formError.value = res.message
    return
  }

  myClaim.value = (await api.getMyClaim(d.value.id)) || { ...form.value, status: 'pending' }
  contact.value = await api.getDemandContact(d.value.id)
  sheetOpen.value = false
  bus.emit('notify', res.message)
  track('demand_claim', { id: d.value?.id, type: (d.value?.types || [])[0] || '' })
}
</script>

<template>
  <div class="container page">
    <router-link to="/demands" class="back">
      <ArrowLeft :size="15" /> 需求广场
    </router-link>

    <div v-if="loading" class="card sk-wrap">
      <div class="sk-line w50" />
      <div class="sk-line w80" />
      <div class="sk-line w30" />
    </div>

    <div v-else-if="!d" class="card empty-state">
      <Inbox :size="40" :stroke-width="1.2" class="empty-icon" />
      <h2>这条需求不存在或已下线</h2>
      <p>可能是发布方撤回了。广场上还有别的地方在等人。</p>
      <router-link to="/demands" class="btn btn-quiet btn-sm">回需求广场</router-link>
    </div>

    <div v-else class="wrap">
      <!-- ---------- 正文 ---------- -->
      <main class="main">
        <header class="hd">
          <div class="hd-tags">
            <span
              v-for="t in d.types"
              :key="t"
              class="hd-type"
              :style="{ '--tone': typeMeta(t).tone }"
            ><DomainIcon :name="typeMeta(t).icon" :size="13" />{{ t }}</span>
            <span v-if="d.urgent && openable" class="hd-urgent">急缺</span>
            <span class="hd-status" :class="'s-' + d.status">{{ statusMeta(d.status).label }}</span>
          </div>
          <h1 class="hd-title">{{ d.title }}</h1>
          <div class="hd-org">
            <Building2 :size="15" :stroke-width="1.7" />
            <span>{{ d.org }}</span>
            <i>{{ orgLabel(d.orgType) }}</i>
            <!-- 发布方真实性：队伍要据此判断"这条需求是不是真的有单位在背后" -->
            <span v-if="d.verifyStatus === 'verified'" class="hd-vf ok">
              <ShieldCheck :size="12" />已核实
            </span>
            <span v-else-if="d.verifyStatus === 'pending'" class="hd-vf wait">待核实</span>
            <!-- 发布人：点开看是谁、认证状态、所属队伍——对接前心里有底 -->
            <button v-if="d.publisherId" class="hd-pub" type="button" @click="ucOpen = true">
              <UserRound :size="12" />发布人<ChevronRight :size="11" />
            </button>
          </div>

          <dl class="hd-meta">
            <div>
              <dt><MapPin :size="13" /> 地点</dt>
              <dd>{{ d.province }} · {{ d.city }} · {{ d.county }}<template v-if="d.town"> · {{ d.town }}</template></dd>
            </div>
            <div>
              <dt><CalendarDays :size="13" /> 时间</dt>
              <dd>{{ fmtRange(d.startDate, d.endDate) }}</dd>
            </div>
            <div>
              <dt><Users :size="13" /> 需人</dt>
              <dd>{{ d.slots }} 人<template v-if="d.claims"> · 已有 {{ d.claims }} 支队伍申请</template></dd>
            </div>
          </dl>
        </header>

        <p class="brief">{{ d.brief }}</p>

        <!-- 对接条：名额、倒计时、匹配理由、申请入口，一条横带说清"去不去得了"
             放在摘要之后而不是侧栏——内容区实测只有 570px 左右，留不出侧栏的位置，
             硬塞会把正文压成每行 8 个字。 -->
        <div class="card action-card" :class="{ done: claimed }">
          <div class="ac-main">
            <div class="ac-facts">
              <span class="ac-slots"><b>{{ d.slots }}</b> 人</span>
              <span v-if="left !== null" class="ac-eta">{{ etaLabel(left) }}</span>
              <span v-if="d.claims" class="ac-claims">已有 {{ d.claims }} 支队伍申请</span>
              <span v-if="match" class="ac-match" :class="toneClass(match.score)">{{ match.score }}% 匹配</span>
            </div>
            <ul v-if="match" class="ac-reasons">
              <li v-for="r in match.reasons" :key="r"><Sparkles :size="12" />{{ r }}</li>
            </ul>
            <div v-if="claimed && !claimDeclined && contact?.phone" class="ac-contact">
              <span class="ac-c-label">发布方联系方式</span>
              <a :href="contact.masked ? undefined : `tel:${contact.phone}`" class="ac-c-phone">{{ contact.phone }}</a>
              <em>{{ contact.masked ? '对方确认后会主动联系你' : (d.contactName || '发布方') + ' · 建议工作时间致电' }}</em>
            </div>
          </div>

          <div class="ac-side">
            <template v-if="claimed">
              <div class="ac-done" :class="{ accepted: claimAccepted, declined: claimDeclined }">
                <CheckCircle2 :size="15" /> {{ claimLabel }}
              </div>
              <!-- 认领之后下一步必然是"立项"。把入口放在这里，而不是让用户
                   自己去「实践档案 → 新建」重新填一遍县名和期望产出。 -->
              <router-link v-if="!claimDeclined" :to="`/practices/new?demand=${d.id}`" class="btn btn-sm ac-start">
                <PenLine :size="15" />带着这份需求立项
              </router-link>
              <router-link :to="claimDeclined ? '/demands' : '/practices'" class="ac-sub-link">
                {{ claimDeclined ? '看看其他还在对接的需求' : '先看看同类档案怎么做' }}
              </router-link>
            </template>
            <template v-else-if="openable">
              <button class="btn" @click="openSheet">申请对接</button>
              <p class="ac-foot">填队伍名 + 一句计划即可</p>
            </template>
            <template v-else>
              <button class="btn" disabled>{{ statusMeta(d.status).label }}</button>
              <p class="ac-foot">已停止对接，可看下方相近需求</p>
            </template>
          </div>
        </div>

        <section class="sec">
          <h2 class="sec-title"><Package :size="16" /> 能提供什么</h2>
          <div class="prov-grid">
            <span
              v-for="p in PROVISIONS"
              :key="p"
              class="prov-item"
              :class="{ off: !(d.provisions || []).includes(p) }"
            >
              <CheckCircle2 v-if="(d.provisions || []).includes(p)" :size="14" />
              <X v-else :size="14" />
              {{ p }}
            </span>
          </div>
          <p class="prov-note">未列出的项目请与发布方另行沟通——没有写"提供食宿"不代表一定不提供，但请按没有准备预算。</p>
        </section>

        <section class="sec" id="sec-situation">
          <h2 class="sec-title"><span class="sec-num">01</span> 我们这儿的情况</h2>
          <p class="sec-body">{{ d.situation }}</p>
        </section>

        <section class="sec" id="sec-expect">
          <h2 class="sec-title"><span class="sec-num">02</span> 希望你们带来什么</h2>
          <p class="sec-body expect">{{ d.expect }}</p>
          <p class="sec-tip">这一段是验收标准。写进实践报告时，可以直接对照勾选。</p>
        </section>

        <section class="sec" id="sec-notes">
          <h2 class="sec-title"><AlertTriangle :size="16" /> 来了要注意</h2>
          <p class="sec-body notes">{{ d.notes }}</p>
        </section>

        <div class="privacy">
          <ShieldCheck :size="16" />
          <p>
            发布方的联系方式不公开在页面上。提交对接申请后，由发布方确认并主动联系你，
            避免号码被批量收集。平台不向任何第三方提供你的手机号。
          </p>
        </div>

        <div class="proof-note">
          <h3>发布方为什么信你</h3>
          <p>
            附上你们做过的事最有说服力。实践档案可以用同一个链接发给村委或学校，
            比一段自我介绍有用得多。
          </p>
          <router-link to="/practices/new" class="side-link">
            新建实践档案 <ChevronRight :size="13" />
          </router-link>
        </div>
      </main>
    </div>

    <!-- 移动端固定操作条：名额一眼可见，不用滚到底 -->
    <div v-if="d && !loading" class="mobile-bar">
      <div class="mb-info">
        <template v-if="claimed">
          <b>{{ claimDeclined ? '未匹配' : claimAccepted ? '已接受' : (contact?.phone || '已申请') }}</b>
          <span>{{ claimDeclined ? '看看其他需求' : claimAccepted ? '建议尽快联系发布方' : (contact?.phone ? '发布方联系方式' : '等待发布方处理') }}</span>
        </template>
        <template v-else>
          <b>{{ d.slots }} 人</b>
          <span v-if="left !== null">{{ etaLabel(left) }}</span>
          <span v-else>{{ statusMeta(d.status).label }}</span>
        </template>
      </div>
      <button v-if="claimed && !claimDeclined" class="btn" @click="goStart">立项建档</button>
      <button v-else-if="claimDeclined" class="btn" @click="router.push('/demands')">看其他需求</button>
      <button v-else-if="openable" class="btn" @click="openSheet">申请对接</button>
      <button v-else class="btn" disabled>{{ statusMeta(d.status).label }}</button>
    </div>

    <!-- 相关需求 -->
    <section v-if="related.length" class="related">
      <h2>这个方向的其他需求</h2>
      <div class="rel-grid">
        <router-link v-for="r in related" :key="r.id" :to="`/demands/${r.id}`" class="card rel-card">
          <div class="rel-top">
            <span class="rel-type" :style="{ '--tone': typeMeta(r.types?.[0]).tone }">
              <DomainIcon :name="typeMeta(r.types?.[0]).icon" :size="13" />{{ r.types?.[0] }}
            </span>
            <span class="rel-loc">{{ r.province }} {{ r.county }}</span>
          </div>
          <h3>{{ r.title }}</h3>
          <span class="rel-go">查看 <ChevronRight :size="13" /></span>
        </router-link>
      </div>
    </section>

    <!-- 申请表单 -->
    <div v-if="sheetOpen" class="mask" @click.self="sheetOpen = false">
      <div class="sheet" role="dialog" aria-modal="true" aria-label="提交对接申请">
        <div class="sheet-head">
          <h3>申请对接</h3>
          <button class="icon-btn" aria-label="关闭" @click="sheetOpen = false"><X :size="18" /></button>
        </div>
        <p class="sheet-target">{{ d?.title }}</p>

        <label class="f-label">队伍 / 团队名称 <i>*</i></label>
        <input v-model="form.teamName" class="f-input" maxlength="40" placeholder="如：兰州大学静宁苹果调研团" />

        <label class="f-label">你们打算怎么做（可留空）</label>
        <textarea
          v-model="form.plan"
          class="f-textarea"
          rows="3"
          maxlength="500"
          placeholder="一句话说清人数、专业、打算待多久。发布方最关心这个。"
        />

        <label class="f-label">联系方式（手机或邮箱）</label>
        <input v-model="form.contact" class="f-input" maxlength="60" placeholder="发布方确认后会联系你" />

        <p v-if="formError" class="f-err">{{ formError }}</p>

        <div class="sheet-actions">
          <button class="btn btn-quiet" @click="sheetOpen = false">取消</button>
          <button class="btn" :disabled="submitting" @click="submit">
            {{ submitting ? '提交中…' : '提交申请' }}
          </button>
        </div>
        <p class="sheet-note">这是双向选择：你提交后，发布方会看你的队伍情况和计划，双方都同意才算对接成功。</p>
      </div>
    </div>

    <!-- 发布人用户卡片：与论坛/队伍页同一套（认证、队伍、换微信/QQ） -->
    <UserCard v-model:open="ucOpen" :user-id="d?.publisherId || ''" />
  </div>
</template>

<style scoped>
.page { padding-top: 16px; padding-bottom: 56px; }

.back {
  display: inline-flex; align-items: center; gap: 5px; font-size: 13px;
  color: var(--c-text-soft); margin-bottom: 14px; text-decoration: none;
}
.back:hover { color: var(--c-green); text-decoration: none; }

/* 单栏。三栏布局（左导航 + 内容 + 右侧信息栏）下内容区只有 570px 左右，
   再切一个侧栏会把正文压成每行 8 个字——比"没有侧栏"更伤阅读。 */
.wrap { max-width: 760px; }

/* ---------- 头部 ---------- */
.hd { margin-bottom: 16px; }
.hd-tags { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px; align-items: center; }
.hd-type {
  display: inline-flex; align-items: center; gap: 4px; line-height: 1.75;
  font-size: 12px; font-weight: 500;
  color: color-mix(in srgb, var(--tone, var(--c-green)) 80%, #000);
  background: color-mix(in srgb, var(--tone, var(--c-green)) 8%, #fff);
  padding: 2px 8px 2px 7px; border-radius: var(--r-xs);
}
.hd-type svg { flex: none; color: var(--tone, var(--c-green)); }
.hd-urgent { font-size: 12px; color: #fff; background: var(--c-red); padding: 3px 8px; border-radius: var(--r-xs); font-weight: 500; }
.hd-status { font-size: 11.5px; padding: 3px 8px; border-radius: var(--r-xs); border: 1px solid var(--c-line); color: var(--ink-3); }
.hd-status.s-matched { color: var(--c-green); border-color: rgba(46, 90, 67, 0.25); background: rgba(46, 90, 67, 0.05); }
.hd-status.s-closed { color: var(--ink-4); background: var(--c-fill); }

.hd-title { font-size: clamp(20px, 2.4vw, 25px); line-height: 1.34; margin: 0 0 10px; letter-spacing: -0.015em; text-wrap: balance; }
.hd-org { display: flex; align-items: center; gap: 6px; font-size: 13.5px; color: var(--ink-2); flex-wrap: wrap; }
.hd-org i { font-style: normal; font-size: 11.5px; color: var(--ink-4); border-left: 1px solid var(--c-line); padding-left: 8px; margin-left: 2px; }
.hd-vf {
  display: inline-flex; align-items: center; gap: 2px;
  font-size: 11.5px; line-height: 1.8; padding: 0 6px; border-radius: var(--r-xs);
}
.hd-vf.ok { color: var(--c-green); background: rgba(46, 90, 67, 0.08); }
.hd-vf.wait { color: #946B23; background: rgba(200, 135, 58, 0.12); }

/* 发布人入口：低调的胶囊按钮，混在标签行里不抢戏，但想看的人一眼能找到 */
.hd-pub {
  display: inline-flex; align-items: center; gap: 3px;
  font-size: 11.5px; line-height: 1.8; padding: 0 7px 0 8px;
  border: 1px solid var(--c-line); border-radius: 999px;
  background: var(--c-card); color: var(--ink-2); cursor: pointer;
  font-family: inherit;
}
.hd-pub:hover { color: var(--c-green); border-color: rgba(46, 90, 67, 0.35); }

/* 地点/时间/人数：地点独占一行（县+镇名长，挤成三分之一宽会折成两行），
   时间与人数并排。任何宽度下都不折得难看。 */
.hd-meta {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px;
  margin: 16px 0 0; padding: 12px 14px; background: var(--c-fill); border-radius: var(--r-sm);
}
.hd-meta > div:first-child { grid-column: 1 / -1; }
.hd-meta dt {
  display: flex; align-items: center; gap: 4px; font-size: 11.5px;
  color: var(--c-text-mute); margin-bottom: 3px;
}
.hd-meta dd { margin: 0; font-size: 13px; color: var(--ink-1); line-height: 1.45; }

.brief {
  font-size: 15px; line-height: 1.78; color: var(--ink-1); margin: 0 0 8px;
  padding-left: 14px; border-left: 3px solid rgba(46, 90, 67, 0.35);
}

/* ---------- 段落 ---------- */
.sec { margin-top: 30px; }
.sec-title {
  display: flex; align-items: center; gap: 7px; font-size: 16px;
  margin: 0 0 10px; color: var(--ink-1); letter-spacing: -0.005em;
}
.sec-num {
  font-size: 11.5px; color: var(--c-green); font-variant-numeric: tabular-nums;
  border: 1px solid rgba(46, 90, 67, 0.3); border-radius: 4px; padding: 1px 4px;
  font-weight: 600; letter-spacing: 0.04em;
}
.sec-body { font-size: 14.5px; line-height: 1.85; color: var(--ink-2); margin: 0; }
.sec-body.expect { color: var(--ink-1); }
.sec-body.notes { color: var(--ink-2); background: rgba(200, 135, 58, 0.05); border-radius: var(--r-sm); padding: 12px 14px; border-left: 2px solid rgba(200, 135, 58, 0.5); }
.sec-tip { font-size: 12px; color: var(--c-text-mute); margin: 8px 0 0; }

.prov-grid { display: flex; flex-wrap: wrap; gap: 8px; }
.prov-item {
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 12.5px; padding: 6px 10px; border-radius: var(--r-sm);
  background: rgba(46, 90, 67, 0.07); color: var(--c-green); border: 1px solid rgba(46, 90, 67, 0.14);
}
.prov-item.off { background: var(--c-fill); color: var(--ink-4); border-color: var(--c-line-soft); text-decoration: line-through; text-decoration-color: var(--ink-5); }
.prov-note { font-size: 11.8px; color: var(--c-text-mute); margin: 10px 0 0; line-height: 1.6; }

.privacy {
  display: flex; gap: 10px; align-items: flex-start; margin-top: 30px;
  padding: 14px; border-radius: var(--r-sm); background: var(--c-fill); color: var(--ink-3);
}
.privacy p { margin: 0; font-size: 12.2px; line-height: 1.7; }
.privacy svg { color: var(--c-green); flex-shrink: 0; margin-top: 1px; }

/* ---------- 对接条 ---------- */
.action-card {
  display: flex; align-items: stretch; gap: 16px; flex-wrap: wrap;
  margin: 16px 0 4px; padding: 16px 18px;
  background: linear-gradient(100deg, rgba(46, 90, 67, 0.05), rgba(200, 135, 58, 0.04));
  border: 1px solid rgba(46, 90, 67, 0.14);
}
.action-card.done { background: rgba(46, 90, 67, 0.055); }
.ac-main { flex: 1 1 260px; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
.ac-side { flex: 0 0 auto; display: flex; flex-direction: column; gap: 6px; justify-content: center; min-width: 170px; }
.ac-side .btn { width: 100%; }

.ac-facts { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.ac-slots { font-size: 12.5px; color: var(--ink-3); }
.ac-slots b { font-size: 24px; color: var(--c-green); font-variant-numeric: tabular-nums; margin-right: 1px; }
.ac-eta { font-size: 12.5px; color: var(--c-gold); }
.ac-claims { font-size: 11.5px; color: var(--ink-4); }
.ac-match { margin-left: auto; font-size: 15px; font-weight: 600; font-variant-numeric: tabular-nums; }
.mt-high { color: var(--c-red); } .mt-mid { color: var(--c-gold); } .mt-low { color: var(--ink-4); }

.ac-reasons { list-style: none; padding: 0; margin: 0; display: flex; flex-wrap: wrap; gap: 4px 12px; }
.ac-reasons li { display: flex; align-items: center; gap: 4px; font-size: 11.8px; color: var(--ink-3); }
.ac-reasons svg { color: var(--c-gold); flex-shrink: 0; }

.ac-foot { font-size: 11.5px; color: var(--c-text-mute); margin: 0; text-align: center; line-height: 1.5; }
.ac-done {
  display: flex; align-items: center; gap: 5px; justify-content: center;
  width: 100%;
  font-size: 12.5px; color: var(--c-green); font-weight: 500;
  background: rgba(46, 90, 67, 0.09); border-radius: var(--r-sm); padding: 7px 10px;
}
.ac-done.accepted { color: #1F5A3C; background: rgba(46, 90, 67, 0.16); }
.ac-done.declined { color: var(--c-red); background: rgba(200, 16, 46, 0.07); }

.ac-start { width: 100%; }
.ac-sub-link { font-size: 12.5px; color: var(--c-text-soft); text-align: center; text-decoration: none; }
.ac-sub-link:hover { color: var(--c-green); text-decoration: none; }

.ac-contact {
  display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap;
  padding: 8px 10px; border-radius: var(--r-sm);
  background: rgba(255, 255, 255, 0.72); border: 1px dashed var(--c-line);
}
.ac-c-label { font-size: 11.5px; color: var(--c-text-mute); }
.ac-c-phone {
  font-size: 15px; font-weight: 600; color: var(--ink-1); letter-spacing: 0.02em;
  font-variant-numeric: tabular-nums; text-decoration: none;
}
a.ac-c-phone:hover { color: var(--c-green); text-decoration: none; }
.ac-contact em { font-style: normal; font-size: 11.5px; color: var(--c-text-mute); }

.proof-note {
  margin-top: 18px; padding: 14px 16px; border-radius: var(--r-sm);
  border: 1px dashed var(--c-line); background: #fff;
}
.proof-note h3 { font-size: 13px; margin: 0 0 5px; }
.proof-note p { font-size: 12px; color: var(--c-text-soft); line-height: 1.7; margin: 0 0 8px; }
.side-link { display: inline-flex; align-items: center; gap: 2px; font-size: 12.5px; color: var(--c-green); }

/* ---------- 移动端操作条 ---------- */
.mobile-bar { display: none; }

/* ---------- 相关 ---------- */
.related { margin-top: 44px; }
.related h2 { font-size: 15px; margin: 0 0 12px; color: var(--ink-2); }
.rel-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.rel-card { display: block; padding: 14px 16px; color: inherit; position: relative; }
.rel-card:hover { text-decoration: none; box-shadow: var(--shadow-sm); }
.rel-top { display: flex; justify-content: space-between; font-size: 11.5px; color: var(--c-text-mute); margin-bottom: 6px; }
.rel-type { display: inline-flex; align-items: center; gap: 4px; color: var(--tone, var(--c-green)); }
.rel-card h3 { font-size: 14px; margin: 0 0 8px; line-height: 1.4; }
.rel-go { display: inline-flex; align-items: center; gap: 1px; font-size: 11.5px; color: var(--c-green); }

/* ---------- 表单 ---------- */
.mask { position: fixed; inset: 0; background: rgba(31, 29, 26, 0.42); display: flex; align-items: flex-end; justify-content: center; z-index: 130; }
.sheet { background: #fff; width: 100%; max-width: 480px; border-radius: var(--r-lg) var(--r-lg) 0 0; padding: 20px; max-height: 90vh; overflow-y: auto; box-shadow: 0 -8px 40px rgba(31, 29, 26, 0.22); }
.sheet-head { display: flex; align-items: center; justify-content: space-between; }
.sheet-head h3 { margin: 0; font-size: 17px; }
.icon-btn { border: none; background: var(--c-fill); width: 32px; height: 32px; border-radius: 50%; cursor: pointer; display: grid; place-items: center; color: var(--ink-2); }
.sheet-target { font-size: 12.5px; color: var(--c-text-soft); margin: 6px 0 4px; line-height: 1.5; }
.f-label { display: block; font-size: 12.5px; color: var(--ink-2); margin: 14px 0 6px; font-weight: 500; }
.f-label i { color: var(--c-red); font-style: normal; }
.f-input, .f-textarea {
  width: 100%; padding: 0 12px; border-radius: var(--r-sm); border: 1px solid var(--c-line);
  background: #fff; font-size: 14px; font-family: inherit;
}
.f-input { height: 44px; }
.f-textarea { padding: 10px 12px; line-height: 1.6; resize: vertical; }
.f-err { color: var(--c-red); font-size: 12.5px; margin: 10px 0 0; }
.sheet-actions { display: flex; gap: 10px; margin-top: 20px; }
.sheet-actions .btn { flex: 1; }
.sheet-note { font-size: 11.5px; color: var(--c-text-mute); margin: 12px 0 0; line-height: 1.6; }

.sk-wrap { padding: 20px; }
.sk-line { height: 12px; border-radius: 4px; background: linear-gradient(90deg, var(--c-fill), #fff, var(--c-fill)); background-size: 200% 100%; animation: sk 1.2s infinite; margin-bottom: 12px; }
.sk-line.w50 { width: 50%; } .sk-line.w80 { width: 80%; } .sk-line.w30 { width: 30%; margin-bottom: 0; }
@keyframes sk { 0% { background-position: 100% 0; } 100% { background-position: -100% 0; } }

/* 手机/平板：正文里的对接条滚走之后，主操作靠底部固定条兜住 */
@media (max-width: 880px) {
  .mobile-bar {
    display: flex; align-items: center; gap: 10px;
    position: fixed; left: 0; right: 0; bottom: calc(60px + env(safe-area-inset-bottom, 0px));
    padding: 10px 16px; background: rgba(255, 255, 255, 0.97);
    backdrop-filter: blur(8px); border-top: 1px solid var(--c-line); z-index: 90;
  }
  .mobile-bar .btn { flex: 0 0 auto; min-width: 104px; }
  .mb-info { display: flex; flex-direction: column; font-size: 11.5px; color: var(--c-text-mute); flex: 1; }
  .mb-info b { font-size: 15px; color: var(--c-green); }
  .page { padding-bottom: 156px; }
  .rel-grid { grid-template-columns: 1fr; }
}

/* 真正的手机（不是窄内容区）：元信息改为「标签 + 值」同行，省一半高度 */
@media (max-width: 720px) {
  .hd-meta { grid-template-columns: 1fr; gap: 8px; }
  .hd-meta > div { display: flex; align-items: baseline; gap: 8px; }
  .hd-meta > div:first-child { grid-column: auto; }
  .hd-meta dt { margin-bottom: 0; min-width: 52px; flex-shrink: 0; }
  .sec-body { font-size: 14px; }
  .brief { font-size: 14.5px; }
  /* 手机上正文里的按钮与底部固定条是同一个操作，留一个就够——
     首屏出现两个一模一样的红按钮会让人以为页面坏了 */
  .ac-side { display: none; }
  .action-card { padding: 14px; }
}
</style>
