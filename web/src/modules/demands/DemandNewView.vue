<script setup>
/**
 * 发布需求：村里有什么活、缺什么人。
 *
 * 这是需求对接链路的另一端——此前平台只有「看需求 / 认领需求」，没有「发需求」，
 * 等于半个闭环：种子数据一停，页面就永远停在同样几条上。
 *
 * 三个设计决定：
 *  ① 一屏一事。四段（做什么 / 什么时候要人 / 你们是谁 / 承诺）分开，段落标题写人话，
 *    不写成「基本信息 / 详细信息」这种填表术语。
 *  ② 真实性前置。联系人、可回拨电话、单位佐证三项放在提交前一段，并解释「为什么要填」——
 *    不解释就只是三个必填项，发布方会随手编一个号。
 *  ③ 手机端优先。这是村委/合作社的人在填，大概率用手机、在办公室站着填，
 *    所以输入框 46px 起、单选做成大块可点区域、提交按钮吸底。
 */
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { todayISO } from '../../utils/date.js'
import { useRouter } from 'vue-router'
import {
  CircleCheck, ArrowLeft, ShieldCheck, Phone, Building2, MapPin,
  CalendarDays, Users, AlertTriangle, Info
} from 'lucide-vue-next'
import api from '../../services/api.js'
import bus from '../../utils/bus.js'
import { track } from '../../utils/track.js'
import { saveDraft, loadDraft, clearDraft } from '../../utils/offline.js'
import { DEMAND_TYPES, ORG_TYPES, PROVISIONS, typeMeta } from './meta.js'
import { useAuthStore } from '../../stores/auth.js'
import VerifyBanner from '../../components/VerifyBanner.vue'
import DomainIcon from '../../components/icons/DomainIcon.vue'

const router = useRouter()
const auth = useAuthStore()
const DRAFT_KEY = 'draft:demand-new'

const form = ref({
  title: '', org: '', orgType: 'village',
  province: '', city: '', county: '', town: '',
  types: [], slots: 8,
  startDate: '', endDate: '',
  provisions: [], matchTagsText: '',
  brief: '', situation: '', expect: '', notes: '',
  contactName: '', contactRole: '', phone: '', wechat: '',
  proofType: 'credit', proofValue: '',
  urgent: false
})
const agreed = ref(false)
const errors = ref({})
const submitting = ref(false)
const submitError = ref('')
const done = ref(null)

/* ---------------- 行政区划 ---------------- */
const regions = ref({ provinces: [] })
const regionsReady = ref(false)
const provinceOptions = computed(() => regions.value.provinces || [])
const cityOptions = computed(
  () => provinceOptions.value.find((p) => p.name === form.value.province)?.cities || []
)
const countyOptions = computed(
  () => cityOptions.value.find((c) => c.name === form.value.city)?.counties || []
)
/** 内置区划只覆盖部分地市，选不到就手填——不能因为"数据没收录"让人卡住 */
const cityIsText = ref(false)

function onProvincePick() {
  form.value.city = ''
  form.value.county = ''
  cityIsText.value = cityOptions.value.length === 0
}
function onCityPick() {
  if (form.value.city === '__text') {
    cityToText()
    return
  }
  form.value.county = ''
}
function cityToText() {
  cityIsText.value = true
  form.value.city = ''
  form.value.county = ''
}

/* ---------------- 草稿 ---------------- */
let draftTimer = null
watch([form, agreed], () => {
  clearTimeout(draftTimer)
  draftTimer = setTimeout(() => {
    // 草稿里不放手机号明文：手机可能借给别人用，IndexedDB 不是放明文联系方式的地方
    const { phone, ...rest } = form.value
    saveDraft(DRAFT_KEY, { form: rest, agreed: agreed.value, cityIsText: cityIsText.value })
  }, 800)
}, { deep: true })

/**
 * 草稿里有没有值得恢复的东西。
 * 空草稿绝不能覆盖：用户填一屏，回来被一个空对象冲掉，比不恢复更糟。
 */
function draftHasContent(d) {
  if (!d?.form) return false
  const textKeys = ['title', 'brief', 'org', 'contactName', 'proofValue',
    'province', 'city', 'county', 'town', 'situation', 'expect', 'notes']
  if (textKeys.some((k) => String(d.form[k] || '').trim())) return true
  if (Array.isArray(d.form.types) && d.form.types.length) return true
  return Boolean(d.form.startDate)
}

/** 草稿里的「城市用文本框」意图。区划晚到时不能把它冲掉。 */
let draftCityIsText = null
let draftApplied = false

async function restoreDraft() {
  if (draftApplied) return
  draftApplied = true
  const d = await loadDraft(DRAFT_KEY)
  if (!draftHasContent(d)) return
  // 保险：如果用户已经在填了（区划接口慢、恢复晚到），以用户输入为准
  if (String(form.value.title || '').trim() || String(form.value.org || '').trim()) return
  Object.assign(form.value, d.form)
  agreed.value = Boolean(d.agreed)
  draftCityIsText = Boolean(d.cityIsText)
  cityIsText.value = draftCityIsText
  bus.emit('notify', '已恢复上次未提交的草稿')
}

onMounted(async () => {
  // 必须先恢复草稿、再拉区划。
  // 反过来会有一个只在弱网出现的坏情况：区划接口转几秒，用户已经填了半屏，
  // 草稿这时候才回来，Object.assign 把用户刚填的内容整屏覆盖，
  // 提交时报「标题至少 4 个字」——用户认定是系统把他的字吃了。
  await restoreDraft()
  try {
    const rows = await api.getRegions()
    const { groupRegions } = await import('../practices/regions.js')
    const g = groupRegions(rows)
    if (g.provinces.length) {
      regions.value = g
      regionsReady.value = true
      // 区划到位后重新判断城市该用下拉还是手填；草稿里明确要手填的保持不变
      cityIsText.value = draftCityIsText === null
        ? cityOptions.value.length === 0
        : draftCityIsText
    }
  } catch { /* 区划拿不到就退化成纯文本输入，不影响发布 */ }
  if (!regionsReady.value) cityIsText.value = true
})
onUnmounted(() => clearTimeout(draftTimer))

/* ---------------- 交互 ---------------- */
function toggleType(v) {
  const i = form.value.types.indexOf(v)
  if (i >= 0) form.value.types.splice(i, 1)
  else if (form.value.types.length < 3) form.value.types.push(v)
}
function toggleProvision(p) {
  const i = form.value.provisions.indexOf(p)
  if (i >= 0) form.value.provisions.splice(i, 1)
  else form.value.provisions.push(p)
}

const minDate = todayISO()

/** 提交前自查：与服务层同规则，先把能当场改的错指出来 */
function validate() {
  const f = form.value
  const e = {}
  if (String(f.title).trim().length < 4) e.title = '至少 4 个字，写清要做什么'
  if (!String(f.org).trim()) e.org = '请填写发布方名称'
  if (!f.types.length) e.types = '至少选一类'
  if (!f.province || !f.city) e.region = '请选择省份与城市'
  if (!f.startDate || !f.endDate) e.dates = '请填写起止日期'
  else if (f.endDate < f.startDate) e.dates = '结束日期不能早于开始日期'
  const slots = Number(f.slots)
  if (!(slots >= 1 && slots <= 200)) e.slots = '1—200 之间'
  if (String(f.brief).trim().length < 10) e.brief = '至少 10 个字'
  if (!String(f.contactName).trim()) e.contactName = '请填写联系人'
  if (!/^(1[3-9]\d{9}|0\d{2,3}\d{7,8})$/.test(String(f.phone).replace(/[\s-]/g, ''))) {
    e.phone = '手机号或带区号的固定电话'
  }
  if (String(f.proofValue).trim().length < 4) e.proof = '请填写单位佐证'
  errors.value = e
  return Object.keys(e).length === 0
}

async function submit() {
  if (submitting.value) return
  submitError.value = ''
  // v1.9.0：发布需求与建队同档 —— 需求会挂到村/单位名下、会被队伍认领，
  // 是「代表学校对外」的动作，必须先把学生身份证掉。发帖不受影响。
  if (!auth.canPublishDemand) {
    if (!auth.isAuthed) {
      submitError.value = '需要先登录才能发布需求，填好的内容还在本页'
    } else if (auth.profileIncomplete) {
      submitError.value = '先花 10 秒补上昵称和学校'
    } else {
      submitError.value = '发布需求需要先完成认证：有学校邮箱 30 秒，没有就交学生证'
      router.push({ path: '/verify', query: { redirect: '/demands/new' } })
    }
    return
  }
  if (!validate()) {
    const first = document.querySelector('.has-err')
    first?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    return
  }
  if (!agreed.value) {
    bus.emit('notify', '请先确认信息真实可用')
    return
  }
  submitting.value = true
  try {
    const res = await api.createDemand({
      ...form.value,
      matchTags: String(form.value.matchTagsText)
        .split(/[、,，\s/]+/).map((s) => s.trim()).filter(Boolean).slice(0, 8)
    })
    if (!res.ok) {
      submitError.value = res.message || '发布失败，请稍后重试'
      return
    }
    clearDraft(DRAFT_KEY)
    done.value = res
    track('demand_create', { demandId: res.id, type: form.value.type })
  } catch (err) {
    submitError.value = err?.message || '发布失败，请检查网络后重试'
  } finally {
    submitting.value = false
  }
}

function again() {
  done.value = null
  errors.value = {}
  submitError.value = ''
  agreed.value = false
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

const typeInfo = (v) => typeMeta(v)
</script>

<template>
  <div class="container page">
    <router-link to="/demands" class="back">
      <ArrowLeft :size="15" /> 返回需求广场
    </router-link>

    <VerifyBanner
      v-if="auth.isAuthed && !auth.isVerified"
      action="发布需求"
      :pending="auth.profile?.verifyStatus === 'pending'"
      :need-profile="auth.profileIncomplete"
      :required="auth.isStudent"
    />

    <!-- 成功态：明确告诉发布方「下一步会发生什么」，而不是只说"已提交" -->
    <div v-if="done" class="card success">
      <CircleCheck :size="42" :stroke-width="1.3" class="ok-icon" />
      <h1>需求已发布</h1>
      <p class="success-desc">
        <template v-if="done.duplicate">这条需求刚才已经提交过一次，这里是它的页面。</template>
        <template v-else>
          已进入「待核实」，核实单位信息后会在列表里标「已核实」。
          队伍提交对接申请后，你的联系方式才会对这支队伍可见。
        </template>
      </p>
      <div class="success-actions">
        <button class="btn btn-ghost" @click="router.push(`/demands/${done.id}`)">查看这条需求</button>
        <button class="btn" @click="again">再发一条</button>
      </div>
    </div>

    <template v-else>
      <header class="head">
        <h1 class="title">发布一条需求</h1>
        <p class="intro">
          需要几个人、做什么、时间多久、能提供什么支持——写清楚这四件事，队伍就能直接判断能不能接。
          免费发布，核实单位信息后展示。
        </p>
      </header>

      <!-- ① 做什么 -->
      <section class="card block">
        <div class="block-head">
          <span class="step">1</span>
          <div>
            <h2>要做什么</h2>
            <p>一句话说清活儿本身，队伍先看这一行决定要不要点开。</p>
          </div>
        </div>

        <label class="field" :class="{ 'has-err': errors.title }">
          <span class="label">需求标题 <i>*</i></span>
          <input
            v-model="form.title"
            maxlength="80"
            data-test="demand-title"
            placeholder="例：暑期留守儿童课业辅导，需要 8 名师范生"
          />
          <small v-if="errors.title" class="err">{{ errors.title }}</small>
          <small v-else class="hint">{{ form.title.length }}/80</small>
        </label>

        <div class="field" :class="{ 'has-err': errors.types }">
          <span class="label">属于哪几类 <i>*</i><small>（最多 3 类）</small></span>
          <div class="chips">
            <button
              v-for="t in DEMAND_TYPES"
              :key="t.value"
              type="button"
              class="chip"
              :class="{ on: form.types.includes(t.value) }"
              :style="{ '--tone': t.tone }"
              @click="toggleType(t.value)"
            >
              <DomainIcon :name="t.icon" :size="15" />{{ t.value }}
            </button>
          </div>
          <small v-if="errors.types" class="err">{{ errors.types }}</small>
        </div>

        <label class="field" :class="{ 'has-err': errors.brief }">
          <span class="label">一句话说明 <i>*</i><small>（会出现在列表卡片上，10—300 字）</small></span>
          <textarea
            v-model="form.brief"
            rows="3"
            maxlength="300"
            data-test="demand-brief"
            placeholder="例：村里 30 多个孩子暑假没人管，想请一支队伍来做两周课业辅导和兴趣课，村小教室和午饭我们解决。"
          />
          <small v-if="errors.brief" class="err">{{ errors.brief }}</small>
        </label>

        <label class="field">
          <span class="label">目前的情况<small>（选填，越具体越容易被接）</small></span>
          <textarea v-model="form.situation" rows="3" placeholder="例：村小只有 6 名老师，暑期无课；孩子多为留守，由祖辈照看。" />
        </label>

        <label class="field">
          <span class="label">希望做出什么<small>（选填）</small></span>
          <textarea v-model="form.expect" rows="3" placeholder="例：两周课程表、结课汇演、一份孩子情况记录交给村小。" />
        </label>

        <label class="field">
          <span class="label">要注意的事<small>（选填，安全与禁忌写在这里）</small></span>
          <textarea v-model="form.notes" rows="2" placeholder="例：村道夜间无路灯；不接受单独入户家访；需提前三天报备名单。" />
        </label>
      </section>

      <!-- ② 什么时候、要几个人 -->
      <section class="card block">
        <div class="block-head">
          <span class="step">2</span>
          <div>
            <h2>地点、时间与人</h2>
            <p>这三项决定队伍能不能来，缺一项他们就没法排行程。</p>
          </div>
        </div>

        <div class="field" :class="{ 'has-err': errors.region }">
          <span class="label"><MapPin :size="13" class="lic" />所在地区 <i>*</i></span>
          <div class="region-grid">
            <select v-if="regionsReady" v-model="form.province" @change="onProvincePick">
              <option value="">选择省份</option>
              <option v-for="p in provinceOptions" :key="p.code" :value="p.name">{{ p.name }}</option>
            </select>
            <input v-else v-model="form.province" placeholder="省份，例：甘肃省" />

            <select v-if="regionsReady && !cityIsText" v-model="form.city" @change="onCityPick">
              <option value="">选择城市</option>
              <option v-for="c in cityOptions" :key="c.code" :value="c.name">{{ c.name }}</option>
              <option value="__text">其他（手动填写）</option>
            </select>
            <input
              v-else-if="regionsReady"
              v-model="form.city"
              placeholder="城市，例：陇南市"
            />

            <input v-model="form.county" list="county-list" placeholder="区县，例：礼县" />
            <datalist id="county-list">
              <option v-for="x in countyOptions" :key="x.code" :value="x.name" />
            </datalist>
          </div>
          <button
            v-if="regionsReady && cityIsText && cityOptions.length"
            type="button"
            class="link-undo"
            @click="cityIsText = false"
          >
            改回从列表选择
          </button>
          <input v-model="form.town" class="town" placeholder="乡镇 / 村（选填），例：雷大镇" />
          <small v-if="errors.region" class="err">{{ errors.region }}</small>
        </div>

        <div class="grid-2">
          <label class="field" :class="{ 'has-err': errors.dates }">
            <span class="label"><CalendarDays :size="13" class="lic" />开始日期 <i>*</i></span>
            <input v-model="form.startDate" type="date" :min="minDate" />
          </label>
          <label class="field" :class="{ 'has-err': errors.dates }">
            <span class="label">结束日期 <i>*</i></span>
            <input v-model="form.endDate" type="date" :min="form.startDate || minDate" />
          </label>
        </div>
        <small v-if="errors.dates" class="err block-err">{{ errors.dates }}</small>

        <div class="grid-2">
          <label class="field" :class="{ 'has-err': errors.slots }">
            <span class="label"><Users :size="13" class="lic" />需要多少人 <i>*</i></span>
            <input v-model="form.slots" type="number" min="1" max="200" inputmode="numeric" />
            <small v-if="errors.slots" class="err">{{ errors.slots }}</small>
          </label>
          <label class="field">
            <span class="label">专业 / 技能偏好<small>（选填，会用于匹配）</small></span>
            <input v-model="form.matchTagsText" placeholder="例：师范、护理、摄影" />
          </label>
        </div>

        <div class="field">
          <span class="label">能提供什么<small>（选填，直接决定队伍能不能来）</small></span>
          <div class="chips">
            <button
              v-for="p in PROVISIONS"
              :key="p"
              type="button"
              class="chip chip-plain"
              :class="{ on: form.provisions.includes(p) }"
              @click="toggleProvision(p)"
            >{{ p }}</button>
          </div>
        </div>

        <label class="check-line">
          <input v-model="form.urgent" type="checkbox" />
          <span>时间紧、缺人缺得急<small>勾选后会在列表里标「急缺」并排前</small></span>
        </label>
      </section>

      <!-- ③ 你们是谁 -->
      <section class="card block">
        <div class="block-head">
          <span class="step">3</span>
          <div>
            <h2>你们是谁</h2>
            <p>队伍要看发布方靠不靠得住。这三项只用于核实与对接，不会公开展示电话。</p>
          </div>
        </div>

        <div class="grid-2">
          <label class="field" :class="{ 'has-err': errors.org }">
            <span class="label"><Building2 :size="13" class="lic" />发布方名称 <i>*</i></span>
            <input v-model="form.org" data-test="demand-org" placeholder="例：礼县雷大镇人民政府" />
            <small v-if="errors.org" class="err">{{ errors.org }}</small>
          </label>
          <label class="field">
            <span class="label">单位类型 <i>*</i></span>
            <select v-model="form.orgType">
              <option v-for="(v, k) in ORG_TYPES" :key="k" :value="k">{{ v.label }}</option>
            </select>
          </label>
        </div>

        <div class="grid-2">
          <label class="field" :class="{ 'has-err': errors.contactName }">
            <span class="label">联系人 <i>*</i></span>
            <input v-model="form.contactName" data-test="demand-contact-name" placeholder="例：王建国" />
            <small v-if="errors.contactName" class="err">{{ errors.contactName }}</small>
          </label>
          <label class="field">
            <span class="label">职务<small>（选填）</small></span>
            <input v-model="form.contactRole" placeholder="例：驻村第一书记" />
          </label>
        </div>

        <div class="grid-2">
          <label class="field" :class="{ 'has-err': errors.phone }">
            <span class="label"><Phone :size="13" class="lic" />联系电话 <i>*</i></span>
            <input
              v-model="form.phone"
              type="tel"
              inputmode="tel"
              autocomplete="tel"
              data-test="demand-phone"
              placeholder="手机或带区号的座机"
            />
            <small v-if="errors.phone" class="err">{{ errors.phone }}</small>
            <small v-else class="hint">列表只显示 139****6721，队伍提交申请后才可见完整号码</small>
          </label>
          <label class="field">
            <span class="label">微信<small>（选填）</small></span>
            <input v-model="form.wechat" placeholder="微信号" />
          </label>
        </div>

        <!-- 真实性佐证：解释为什么，而不是硬要一个字段 -->
        <div class="proof" :class="{ 'has-err': errors.proof }">
          <div class="proof-head">
            <ShieldCheck :size="17" class="proof-ic" />
            <div>
              <b>单位佐证 <i>*</i></b>
              <p>
                三下乡的队伍会照着这条需求买票、借场地。所以发布方要能对上号：
                提供统一社会信用代码，或单位对外公开的电话 / 官网任一即可。
              </p>
            </div>
          </div>
          <div class="proof-types">
            <label v-for="o in [
              { v: 'credit', t: '统一社会信用代码' },
              { v: 'office', t: '单位公开电话' },
              { v: 'site', t: '单位官网 / 公众号' }
            ]" :key="o.v" class="proof-radio" :class="{ on: form.proofType === o.v }">
              <input v-model="form.proofType" type="radio" :value="o.v" />
              <span>{{ o.t }}</span>
            </label>
          </div>
          <input
            v-model="form.proofValue"
            data-test="demand-proof"
            :placeholder="form.proofType === 'credit'
              ? '18 位统一社会信用代码'
              : form.proofType === 'office'
                ? '例：0939-1234567（单位总机）'
                : '例：www.example.gov.cn 或公众号名称'"
          />
          <small v-if="errors.proof" class="err">{{ errors.proof }}</small>
        </div>
      </section>

      <!-- 提交区 -->
      <div class="submit-bar">
        <p v-if="submitError" class="submit-error">
          <AlertTriangle :size="15" class="lic" />{{ submitError }}
        </p>
        <label class="consent" :class="{ off: !agreed }">
          <input v-model="agreed" type="checkbox" data-test="demand-consent" />
          <span>
            我确认以上信息真实、可用，并同意在队伍提交对接申请后向其提供联系方式；
            如信息变更会及时在此更新或下线。
          </span>
        </label>
        <p class="tips">
          <Info :size="13" class="lic" />
          发布免费。平台只做撮合，不代收任何费用、不介入双方约定。
        </p>
        <button class="btn submit-btn" :disabled="submitting" data-test="demand-submit" @click="submit">
          {{ submitting ? '发布中…' : (auth.canPublishDemand ? '发布需求' : '去认证后发布') }}
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.page { padding-top: 18px; padding-bottom: 72px; max-width: 760px; }

.back {
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 13.5px; color: var(--c-text-soft);
}
.back:hover { color: var(--c-green); }

.head { margin: 14px 0 16px; }
.title { font-size: 24px; margin: 0 0 8px; letter-spacing: -0.01em; }
.intro { font-size: 14px; color: var(--c-text-soft); line-height: 1.7; margin: 0; max-width: 40em; }

/* ---- 分段 ---- */
.block { padding: 18px 18px 6px; margin-bottom: 14px; }
.block-head { display: flex; gap: 11px; margin-bottom: 16px; }
.step {
  flex: none; width: 24px; height: 24px; border-radius: 50%;
  display: grid; place-items: center; font-size: 12.5px; font-weight: 600;
  color: var(--c-green); background: rgba(46, 90, 67, 0.09);
  border: 1px solid rgba(46, 90, 67, 0.18); margin-top: 1px;
}
.block-head h2 { font-size: 16px; margin: 0 0 3px; }
.block-head p { font-size: 12.5px; color: var(--c-text-mute); margin: 0; line-height: 1.6; }

/* ---- 字段 ---- */
.field { display: block; margin-bottom: 15px; }
.label {
  display: flex; align-items: center; gap: 5px;
  font-size: 12.8px; color: var(--ink-2); margin-bottom: 6px; font-weight: 500;
}
.label i { color: var(--c-red); font-style: normal; }
.label small { font-weight: normal; color: var(--c-text-mute); font-size: 11.8px; }
.lic { color: var(--ink-4); flex: none; }
.hint { display: block; font-size: 11.8px; color: var(--c-text-mute); margin-top: 5px; }
.err { display: block; font-size: 12px; color: var(--c-red); margin-top: 5px; }
.block-err { margin: -8px 0 12px; }

input, select, textarea {
  width: 100%; min-height: 46px; padding: 11px 12px;
  border: 1px solid var(--c-line); border-radius: 9px;
  font-size: 15px; background: var(--c-card); color: var(--c-text);
  font-family: inherit;
}
textarea { min-height: 76px; resize: vertical; line-height: 1.6; }
input:focus, select:focus, textarea:focus {
  outline: 2px solid rgba(46, 90, 67, 0.18); border-color: var(--c-green); outline-offset: 0;
}
.has-err input, .has-err select, .has-err textarea { border-color: rgba(200, 16, 46, 0.55); }

.grid-2 { display: grid; grid-template-columns: 1fr; gap: 0 12px; }
.region-grid { display: grid; grid-template-columns: 1fr; gap: 8px; margin-bottom: 8px; }
.town { margin-bottom: 4px; }
.link-undo {
  background: none; border: none; padding: 0; margin: 0 0 8px;
  font-size: 12px; color: var(--c-green); cursor: pointer;
  text-decoration: underline; text-underline-offset: 3px;
}

/* ---- 类型 chip ---- */
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip {
  display: inline-flex; align-items: center; gap: 5px;
  height: 36px; padding: 0 13px; border-radius: 999px;
  border: 1px solid var(--c-line); background: #fff;
  font-size: 12.8px; color: var(--ink-2); cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}
.chip svg { color: var(--ink-4); transition: color 0.15s; }
.chip:hover { border-color: var(--ink-5); }
.chip.on {
  background: color-mix(in srgb, var(--tone, var(--c-green)) 10%, #fff);
  border-color: color-mix(in srgb, var(--tone, var(--c-green)) 42%, #fff);
  color: color-mix(in srgb, var(--tone, var(--c-green)) 84%, #000);
  font-weight: 500;
}
.chip.on svg { color: var(--tone, var(--c-green)); }
.chip-plain.on {
  background: rgba(26, 25, 23, 0.045); border-color: var(--ink-4); color: var(--ink); font-weight: 500;
}

.check-line {
  display: flex; align-items: flex-start; gap: 9px;
  padding: 11px 0 14px; cursor: pointer;
}
.check-line input { width: 19px; height: 19px; min-height: 19px; margin-top: 1px; flex: none; accent-color: var(--c-green); }
.check-line span { font-size: 13.5px; color: var(--ink-2); line-height: 1.5; }
.check-line small { display: block; font-size: 11.8px; color: var(--c-text-mute); margin-top: 2px; }

/* ---- 佐证 ---- */
.proof {
  border: 1px solid rgba(46, 90, 67, 0.2);
  background: rgba(46, 90, 67, 0.035);
  border-radius: 10px; padding: 14px; margin-bottom: 16px;
}
.proof.has-err { border-color: rgba(200, 16, 46, 0.45); background: rgba(200, 16, 46, 0.03); }
.proof-head { display: flex; gap: 9px; margin-bottom: 11px; }
.proof-ic { flex: none; color: var(--c-green); margin-top: 2px; }
.proof-head b { font-size: 13.5px; }
.proof-head b i { color: var(--c-red); font-style: normal; }
.proof-head p { font-size: 12.2px; color: var(--ink-3); line-height: 1.65; margin: 4px 0 0; }
.proof-types { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 9px; }
.proof-radio {
  display: inline-flex; align-items: center; gap: 6px;
  height: 34px; padding: 0 11px; border-radius: 8px;
  border: 1px solid var(--c-line); background: #fff;
  font-size: 12.5px; color: var(--ink-2); cursor: pointer;
}
.proof-radio input { width: 15px; height: 15px; min-height: 15px; accent-color: var(--c-green); }
.proof-radio.on { border-color: rgba(46, 90, 67, 0.5); background: #fff; color: var(--c-green); font-weight: 500; }
.proof input:not([type='radio']) { background: #fff; }

/* ---- 提交 ---- */
.submit-bar { margin-top: 18px; }
.consent {
  display: flex; align-items: flex-start; gap: 10px;
  padding: 13px; border: 1px solid var(--c-line); border-radius: 10px;
  background: var(--c-card); font-size: 13px; line-height: 1.65; color: var(--ink-2);
  cursor: pointer; margin-bottom: 10px;
}
.consent input { width: 20px; height: 20px; min-height: 20px; margin-top: 1px; flex: none; accent-color: var(--c-green); }
.consent.off { color: var(--ink-3); }
.tips { display: flex; align-items: center; gap: 5px; font-size: 12px; color: var(--c-text-mute); margin: 0 0 12px; line-height: 1.6; }
.submit-error {
  display: flex; align-items: center; gap: 6px;
  font-size: 13px; color: var(--c-red); background: rgba(200, 16, 46, 0.07);
  border: 1px solid rgba(200, 16, 46, 0.28); border-radius: 9px;
  padding: 10px 12px; margin: 0 0 10px;
}
.submit-btn { width: 100%; min-height: 52px; font-size: 16px; }
.submit-btn:disabled { opacity: 0.6; cursor: not-allowed; }

/* ---- 成功态 ---- */
.success { text-align: center; padding: 44px 22px; margin-top: 12px; }
.ok-icon { color: var(--c-green); display: block; margin: 0 auto 6px; }
.success h1 { font-size: 20px; margin: 8px 0 10px; }
.success-desc { font-size: 13.5px; color: var(--c-text-soft); line-height: 1.75; max-width: 34em; margin: 0 auto 20px; }
.success-actions { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }

@media (min-width: 620px) {
  .grid-2 { grid-template-columns: 1fr 1fr; }
  .region-grid { grid-template-columns: 1fr 1fr 1fr; }
  .region-grid .town { grid-column: 1 / -1; }
}
</style>
