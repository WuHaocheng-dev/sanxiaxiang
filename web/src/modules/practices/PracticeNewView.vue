<script setup>
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { CircleCheck, CloudOff, AlertTriangle, Map as MapIcon, Link2 } from 'lucide-vue-next'
import api from '../../services/api.js'
import { isOffline, enqueue, pendingCount, saveDraft, loadDraft, clearDraft } from '../../utils/offline.js'
import { THEMES, OUTPUT_TYPES, PITFALL_TYPES, TIMELINE_KINDS } from './meta.js'
import { groupRegions } from './regions.js'
import { track } from '../../utils/track.js'
import { useUnsavedGuard } from '../../utils/useUnsavedGuard.js'

const router = useRouter()
const route = useRoute()

// 画像字段（必填仅「团队名称」，其余皆选填；在线提交仍需登录态）
const form = ref({
  title: '', school: '', teamName: '', theme: '',
  province: '', city: '', location: '', serviceTarget: '',
  startDate: '', endDate: '', durationHours: '', memberCount: '',
  summary: '', contact: '',
  // 来源需求 id：从需求详情页「带着这份需求立项」跳来时带上，提交后写入 practices.demand_id。
  // 为空表示自发实践——多数档案都是自发的，所以这个字段不能参与校验。
  demandId: null
})

const outputs = ref([{ id: 1, title: '', type: '教案', file: '', desc: '' }])
const pitfalls = ref([{ id: 1, content: '', type: '有效做法' }])
/** 过程节点：默认给一行空壳，填日期+一句话就能成为时间轴上的一个点 */
const timeline = ref([{ id: 1, date: '', kind: 'day', title: '', desc: '' }])

const errors = ref({})
const submitting = ref(false)
const submitError = ref('')           // 提交失败的可见提示（此前 catch 缺失，失败毫无反馈）
const agreed = ref(false)              // 合规：肖像授权必勾
const done = ref(null)          // 提交成功后的记录（展示待审核提示）
useUnsavedGuard(
  () => !done.value && Boolean(form.value.title.trim() || form.value.teamName.trim() || form.value.summary.trim()),
  '实践档案还没提交，离开会丢掉已填内容（草稿会自动保存）。确定离开？'
)
const offlineMode = ref(isOffline())
// pendingCount() 返回 Promise，不能直接塞进 ref——模板会渲染成 [object Promise]
const queueCount = ref(0)
async function refreshQueueCount() {
  queueCount.value = await pendingCount().catch(() => 0)
}

// ---- 行政区划三级级联 ----
const regionsReady = ref(false)          // regions.json 是否就位
const provinceOptions = ref([])
const cityOptions = ref([])
const countyOptions = ref([])
const regionForm = ref({ province: '', city: '', county: '' })

/* ---- 草稿：15+ 字段的长表单，手机填一半切出去（回微信/接电话）不至于全丢 ----
   持久化在 offline.js 的 IndexedDB 草稿仓；800ms 防抖自动存，进入页面自动恢复 */
const DRAFT_KEY = 'draft:practice-new'
let draftTimer = null
watch(
  [form, outputs, pitfalls, timeline, regionForm],
  () => {
    clearTimeout(draftTimer)
    draftTimer = setTimeout(() => {
      saveDraft(DRAFT_KEY, {
        form: form.value,
        outputs: outputs.value,
        pitfalls: pitfalls.value,
        timeline: timeline.value,
        regionForm: regionForm.value,
        cityManual: cityManual.value,
        countyManual: countyManual.value
      })
    }, 800)
  },
  { deep: true }
)
async function restoreDraft() {
  const d = await loadDraft(DRAFT_KEY)
  if (!d) return
  if (d.form) Object.assign(form.value, d.form)
  if (Array.isArray(d.outputs) && d.outputs.length) outputs.value = d.outputs
  if (Array.isArray(d.pitfalls) && d.pitfalls.length) pitfalls.value = d.pitfalls
  if (Array.isArray(d.timeline) && d.timeline.length) timeline.value = d.timeline
  if (d.regionForm) Object.assign(regionForm.value, d.regionForm)
  if (typeof d.cityManual === 'boolean') cityManual.value = d.cityManual
  if (typeof d.countyManual === 'boolean') countyManual.value = d.countyManual
  // 恢复级联下拉的可选项（需在 regions 加载完成后调用）。
  // 注意顺序：onProvincePick 会清空 city/county，所以先把草稿值存下来再回填，
  // 否则"存了草稿、刷新后省市没了"——这是之前没人发现的丢数据路径。
  if (regionForm.value.province) {
    const saved = { city: regionForm.value.city, county: regionForm.value.county }
    onProvincePick()
    if (saved.city) {
      regionForm.value.city = saved.city
      onCityPick()
      regionForm.value.county = saved.county || ''
    }
    // onProvincePick 会把两个 manual 重置，恢复草稿时要还原成草稿里的模式
    if (typeof d.cityManual === 'boolean') cityManual.value = d.cityManual
    if (typeof d.countyManual === 'boolean') countyManual.value = d.countyManual
  }
}

/* ---- 从需求对接立项 ----
   村里发了一条需求，队伍点了「带着这份需求立项」跳到这里。
   这条链路真正省的是「重新描述一遍要做什么」：已知的都填好，人只补团队自己的部分。
   规则：只填空白字段，不覆盖用户已经写下的内容（草稿可能是他自己写的）。 */
const fromDemand = ref(null)
const fromRef = ref(null)
const DEMAND_THEME = {
  '支教助学': '支教', '产业调研': '调研', '农技指导': '助农',
  '医疗健康': '其他', '文化记录': '其他', '电商助农': '助农', '环境治理': '其他'
}
const findProvince = (name) =>
  name ? provinceOptions.value.find((p) => p.name.startsWith(String(name).slice(0, 2))) || null : null

async function applyDemandPrefill() {
  const raw = route.query.demand
  if (!raw) return
  const d = await api.getDemand(String(raw)).catch(() => null)
  if (!d) return
  fromDemand.value = d
  form.value.demandId = d.id

  if (!form.value.title) form.value.title = `${d.county || d.city || ''}${d.types?.[0] || '暑期实践'}`
  if (!form.value.theme) form.value.theme = DEMAND_THEME[d.types?.[0]] || '其他'
  if (!form.value.serviceTarget) form.value.serviceTarget = d.org || ''
  if (!form.value.summary) {
    form.value.summary =
      `本次实践源自平台「乡约」需求「${d.title}」（发布方：${d.org}）。` +
      '队伍按需求方期望完成交付，过程与产出见下方记录。'
  }

  // 地区：优先匹配 6 位代码（级联回显），匹配不上退回文本——内置区划只覆盖部分地市，
  // 不能让"数据没收录"变成"用户填不了"。
  const prov = findProvince(d.province)
  if (prov && !regionForm.value.province) {
    regionForm.value.province = prov.code
    onProvincePick()
    const city = cityOptions.value.find(
      (c) => c.name === d.city || c.name.startsWith(String(d.city || '').replace(/市$/, ''))
    )
    if (city) {
      regionForm.value.city = city.code
      onCityPick()
      const county = countyOptions.value.find(
        (c) => c.name === d.county || c.name.startsWith(String(d.county || '').replace(/县$/, ''))
      )
      if (county) regionForm.value.county = county.code
      else {
        countyManual.value = true
        if (!form.value.location) form.value.location = d.county || ''
      }
    } else {
      cityManual.value = true
      countyManual.value = true
      if (!form.value.city) form.value.city = d.city || ''
      if (!form.value.location) form.value.location = d.county || ''
    }
  }

  // 时间窗沿用需求上的约定，实际执行有出入再改
  if (!form.value.startDate) form.value.startDate = d.startDate || ''
  if (!form.value.endDate) form.value.endDate = d.endDate || ''

  // 时间线第一条就写「对接」：档案从第一个节点起就有出处，而不是事后补一段总结
  const onlyEmptyRow = timeline.value.length === 1 && !timeline.value[0].title.trim()
  if (onlyEmptyRow) {
    timeline.value[0] = {
      ...timeline.value[0],
      date: d.startDate || '',
      kind: 'launch',
      title: `对接待访单位：${d.org}`,
      desc: `来源需求：${d.title}`
    }
  }
}

/* ---- 从“参考了这份”立项 ----
   只继承主题、地区、服务对象这类“事实字段”，不复制标题和总结，避免把别人的成果抄成自己的。
   来源会显示在表单顶部，提交后由 practices.demand_id 之外的人工说明保留在时间线里。 */
async function applyRefPrefill() {
  if (route.query.demand) return // 需求来源优先，两个来源同时出现时以需求为准
  const raw = route.query.ref
  if (!raw) return
  const src = await api.getPractice(String(raw)).catch(() => null)
  if (!src) return
  fromRef.value = src

  if (!form.value.theme && src.theme) form.value.theme = src.theme
  if (!form.value.serviceTarget && src.serviceTarget) form.value.serviceTarget = src.serviceTarget

  const provCode = String(src.province || '').slice(0, 2)
  const prov = provinceOptions.value.find((x) => String(x.code).slice(0, 2) === provCode)
  if (prov && !regionForm.value.province) {
    regionForm.value.province = prov.code
    onProvincePick()
    const cityCode = String(src.city || '').slice(0, 4)
    const city = cityOptions.value.find((x) => String(x.code).slice(0, 4) === cityCode)
    if (city) {
      regionForm.value.city = city.code
      onCityPick()
      const countyCode = String(src.location || '').slice(0, 6)
      const county = countyOptions.value.find((x) => String(x.code).slice(0, 6) === countyCode)
      if (county) regionForm.value.county = county.code
    }
  }

  const onlyEmptyRow = timeline.value.length === 1 && !timeline.value[0].title.trim()
  if (onlyEmptyRow) {
    timeline.value[0] = {
      ...timeline.value[0],
      kind: 'launch',
      title: `参考《${String(src.title || '这份档案').slice(0, 36)}》后立项`,
      desc: '记录来源：先读已有档案，再结合本队实际设计自己的实践。'
    }
  }
}

function onOfflineChange(e) {  offlineMode.value = isOffline()
  if (typeof e.detail?.count === 'number') queueCount.value = e.detail.count
  else refreshQueueCount()
}
onMounted(async () => {
  window.addEventListener('offline:change', onOfflineChange)
  refreshQueueCount()
  const rows = await api.getRegions().catch(() => null)
  if (Array.isArray(rows) && rows.length) {
    const { provinces } = groupRegions(rows)
    provinceOptions.value = provinces
    regionsReady.value = true
  }
  await restoreDraft() // regions 就位后恢复草稿，级联选项才能正确重建
  // 必须放在草稿恢复之后：否则草稿会把从需求带过来的预填值盖掉
  await applyDemandPrefill()
  await applyRefPrefill()
})
onUnmounted(() => window.removeEventListener('offline:change', onOfflineChange))

/* 城市/区县：内置区划只覆盖部分地市（全国 300+ 个地级市，不可能手写全）。
   所以这两个字段是"能选就选，选不到就手填"——下拉里始终留一个「其他（手动填写）」，
   否则外省队伍会在这一步卡死：想填的城市不在列表里，也没有别的路。 */
const cityManual = ref(false)
const countyManual = ref(false)
const cityIsText = computed(() => !cityOptions.value.length || cityManual.value)
const countyIsText = computed(() => !countyOptions.value.length || countyManual.value)

function onProvincePick() {
  const p = provinceOptions.value.find((x) => x.code === regionForm.value.province)
  cityOptions.value = p?.cities || []
  countyOptions.value = []
  regionForm.value.city = ''
  regionForm.value.county = ''
  form.value.city = ''
  form.value.location = ''
  cityManual.value = !cityOptions.value.length
  countyManual.value = true
}
function onCityPick() {
  if (regionForm.value.city === '__text') {
    cityManual.value = true
    regionForm.value.city = ''
    form.value.city = ''
    countyOptions.value = []
    countyManual.value = true
    regionForm.value.county = ''
    return
  }
  const c = cityOptions.value.find((x) => x.code === regionForm.value.city)
  countyOptions.value = c?.counties || []
  regionForm.value.county = ''
  form.value.location = ''
  countyManual.value = !countyOptions.value.length
}

let seq = 100
// 产出条目动态增删
function addOutput() { outputs.value.push({ id: ++seq, title: '', type: '其他', file: '', desc: '' }) }
function removeOutput(i) { if (outputs.value.length > 1) outputs.value.splice(i, 1) }
// 踩坑条目动态增删
function addPitfall() { pitfalls.value.push({ id: ++seq, content: '', type: '有效做法' }) }
function removePitfall(i) { if (pitfalls.value.length > 1) pitfalls.value.splice(i, 1) }
// 过程节点动态增删
function addTimeline() { timeline.value.push({ id: ++seq, date: '', kind: 'day', title: '', desc: '' }) }
function removeTimeline(i) { if (timeline.value.length > 1) timeline.value.splice(i, 1) }
/** 按日期排一下再提交：填表顺序往往不是时间顺序 */
function sortTimeline() {
  timeline.value = [...timeline.value].sort((a, b) => String(a.date).localeCompare(String(b.date)))
}

function validate() {
  const e = {}
  if (!form.value.teamName.trim()) e.teamName = '请填写团队名称（唯一必填项）'
  if (form.value.startDate && form.value.endDate && form.value.endDate < form.value.startDate) {
    e.endDate = '结束日期不能早于开始日期'
  }
  errors.value = e
  return Object.keys(e).length === 0
}

async function submit() {
  // 防重：离线分支在 await enqueue 前未置标志，双击会入队两条（缺 idempotencyKey 时不去重）
  if (submitting.value) return
  if (!validate()) return
  if (!agreed.value) return // 合规：未勾选肖像授权禁止提交
  // 级联选择启用时：提交 6 位 GB/T 2260 代码；回退文本输入时存原文
  const payload = {
    ...form.value,
    teamName: form.value.teamName.trim(),
    province: regionsReady.value ? (regionForm.value.province || form.value.province) : form.value.province,
    city: regionsReady.value ? (regionForm.value.city || form.value.city) : form.value.city,
    location: regionsReady.value ? (regionForm.value.county || form.value.location) : form.value.location,
    outputs: outputs.value.filter((o) => o.title.trim()),
    pitfalls: pitfalls.value.filter((x) => x.content.trim()),
    // 只有填了日期和标题的才算一个节点，空行不提交（避免时间轴上出现空白项）
    timeline: timeline.value
      .filter((n) => n.date && n.title.trim())
      .sort((a, b) => String(a.date).localeCompare(String(b.date)))
  }

  // 弱网：入离线队列，联网后自动重放
  if (isOffline()) {
    submitting.value = true // 先置位，避免 await enqueue 期间被二次点击入队重复
    await enqueue({ type: 'practices.create', payload }) // 必须 await： IndexedDB 未落盘前关页会丢
    await refreshQueueCount()
    done.value = { offline: true }
    submitting.value = false
    return
  }

  submitting.value = true
  submitError.value = ''
  try {
    await api.createPractice(payload)
    clearDraft(DRAFT_KEY)
    done.value = {}
    track('practice_submit', { theme: payload.theme || '', from: payload.demandId ? 'demand' : 'self' })
  } catch (err) {
    // 此前此处没有 catch：失败时按钮复位但毫无提示，用户不知道档案没提交成功
    submitError.value = err?.message || '提交失败，请检查网络后重试'
  } finally {
    submitting.value = false
  }
}

function goList() { router.push('/practices') }
</script>

<template>
  <div class="container page">
    <router-link to="/practices" class="back">← 返回档案列表</router-link>

    <!-- 提交成功态：审核后展示 -->
    <div v-if="done" class="card success">
      <CircleCheck v-if="!done.offline" :size="44" :stroke-width="1.4" class="success-icon ok" />
      <CloudOff v-else :size="44" :stroke-width="1.4" class="success-icon offline" />
      <h1 v-if="done.offline">离线模式 · 已提交排队</h1>
      <h1 v-else>已提交，待审核</h1>
      <p v-if="done.offline" class="success-desc">
        当前处于离线状态，档案已进入离线队列（已排队 {{ queueCount }} 条），
        联网后将自动补提交。审核通过后才会公开展示。
      </p>
      <p v-else class="success-desc">
        您的实践档案已提交，进入审核队列。
        审核通过后将公开展示——让每一次实践的经验，成为下一次实践的起点。
      </p>
      <button class="btn" @click="goList">返回档案列表</button>
    </div>

    <!-- 表单 -->
    <template v-else>
      <h1 class="title">新建实践档案</h1>
      <p class="intro">登录后填写团队名称即可提交。把这次实践沉淀下来，是后来者最直接的起点。</p>

      <!-- 来源需求：让作者确认「这份档案是给谁做的」，也给出回到原需求的入口 -->
      <div v-if="fromDemand" class="from-demand">
        <Link2 :size="15" class="fd-ic" />
        <div class="fd-body">
          <b>本次立项来自乡约</b>
          <p>{{ fromDemand.title }}<span class="fd-org">· {{ fromDemand.org }}</span></p>
        </div>
        <router-link :to="`/demands/${fromDemand.id}`" class="fd-link">看原需求</router-link>
      </div>

      <!-- 来源档案：只继承事实字段，标题与总结仍由作者自己写 -->
      <div v-if="fromRef && !fromDemand" class="from-demand">
        <Link2 :size="15" class="fd-ic" />
        <div class="fd-body">
          <b>参考已有档案</b>
          <p>{{ fromRef.title }}<span class="fd-org">· {{ fromRef.school || fromRef.teamName }}</span></p>
        </div>
        <router-link :to="`/practices/${fromRef.id}`" class="fd-link">看原档案</router-link>
      </div>

      <!-- 提交失败可见提示（与发帖页同风格，不静默失败） -->
      <p v-if="submitError" class="submit-error"><AlertTriangle :size="15" class="inline-ic" />{{ submitError }}</p>

      <!-- ① 实践画像 -->
      <section class="card block">
        <h2 class="block-title">① 实践画像<small>* 为必填</small></h2>

        <label class="field">
          <span class="label">团队名称 <i>*（必填）</i></span>
          <input v-model="form.teamName" data-test="team-name" placeholder="例：萤火·乡土青行实践团" />
          <small v-if="errors.teamName" class="err">{{ errors.teamName }}</small>
        </label>

        <label class="field">
          <span class="label">档案标题</span>
          <input v-model="form.title" data-test="practice-title" placeholder="例：静宁县留守儿童暑期英语课堂实践" />
        </label>

        <div class="row">
          <label class="field">
            <span class="label">学校</span>
            <input v-model="form.school" placeholder="例：内蒙古科技大学" />
          </label>
          <label class="field">
            <span class="label">实践主题</span>
            <select v-model="form.theme">
              <option value="">请选择主题（五类）</option>
              <option v-for="t in THEMES" :key="t" :value="t">{{ t }}</option>
            </select>
          </label>
        </div>

        <!-- 行政区划：三级级联；数据未就位时回退文本输入 -->
        <template v-if="regionsReady">
          <label class="field">
            <span class="label">省份</span>
            <select v-model="regionForm.province" @change="onProvincePick">
              <option value="">请选择省份</option>
              <option v-for="p in provinceOptions" :key="p.code" :value="p.code">{{ p.name }}</option>
            </select>
          </label>
          <div class="row">
            <label class="field">
              <span class="label">城市</span>
              <select v-if="!cityIsText" v-model="regionForm.city" @change="onCityPick">
                <option value="">请选择城市</option>
                <option v-for="c in cityOptions" :key="c.code" :value="c.code">{{ c.name }}</option>
                <option value="__text">其他（手动填写）</option>
              </select>
              <input v-else v-model="form.city" placeholder="例：陇南市（可直接填写）" />
            </label>
            <label class="field">
              <span class="label">区县</span>
              <select v-if="!countyIsText" v-model="regionForm.county">
                <option value="">请选择区县</option>
                <option v-for="x in countyOptions" :key="x.code" :value="x.code">{{ x.name }}</option>
                <option value="__text">其他（手动填写）</option>
              </select>
              <input v-else v-model="form.location" placeholder="例：礼县（可直接填写）" />
            </label>
          </div>
          <p v-if="regionForm.province && (cityManual || countyManual) && (cityOptions.length || countyOptions.length)" class="region-note">
            该省的市/县名录还在补充，直接填地名即可，不影响审核与展示。
            <button v-if="cityManual && cityOptions.length" type="button" class="region-undo" @click="cityManual = false; form.city = ''">改回从列表选择</button>
          </p>
        </template>
        <template v-else>
          <p class="region-fallback"><MapIcon :size="14" class="inline-ic" />行政区划数据加载中，可暂用文字填写（提交后可编辑）：</p>
          <div class="row">
            <label class="field">
              <span class="label">省份</span>
              <input v-model="form.province" placeholder="例：甘肃省" />
            </label>
            <label class="field">
              <span class="label">城市</span>
              <input v-model="form.city" placeholder="例：平凉市" />
            </label>
          </div>
          <label class="field">
            <span class="label">具体地点</span>
            <input v-model="form.location" placeholder="例：静宁县界石铺镇中心小学" />
          </label>
        </template>

        <label class="field">
          <span class="label">服务对象</span>
          <input v-model="form.serviceTarget" placeholder="例：留守儿童 40 人 / 苹果种植户 12 户" />
        </label>

        <div class="row">
          <label class="field">
            <span class="label">开始日期</span>
            <input type="date" v-model="form.startDate" />
          </label>
          <label class="field">
            <span class="label">结束日期</span>
            <input type="date" v-model="form.endDate" />
            <small v-if="errors.endDate" class="err">{{ errors.endDate }}</small>
          </label>
        </div>

        <div class="row">
          <label class="field">
            <span class="label">服务时长（小时）</span>
            <input type="number" min="0" v-model="form.durationHours" placeholder="例：293" />
          </label>
          <label class="field">
            <span class="label">团队人数</span>
            <input type="number" min="0" v-model="form.memberCount" placeholder="例：12" />
          </label>
        </div>

        <label class="field">
          <span class="label">实践摘要</span>
          <textarea v-model="form.summary" rows="3" placeholder="一两句话讲清这次实践做了什么、收获了什么…" />
        </label>

        <label class="field">
          <span class="label">联系方式<small>（选填，审核/对接时联系你）</small></span>
          <input v-model="form.contact" placeholder="微信号 / 手机号（仅审核与对接可见）" />
        </label>
      </section>

      <!-- ② 实践过程 -->
      <section class="card block">
        <h2 class="block-title">② 实践过程<small>立项 → 走访 → 产出 → 复盘，一天一行就够</small></h2>
        <p class="block-tip">
          这一段是别人真正会读的部分：不用写成总结，写清「哪天、做了什么、结果如何」。
          填了日期和标题才会出现在时间轴上，留空的不会提交。
        </p>
        <div v-for="(n, i) in timeline" :key="n.id" class="entry tl-entry">
          <div class="row">
            <input v-model="n.date" type="date" class="grow" :aria-label="`第 ${i + 1} 个节点的日期`" />
            <select v-model="n.kind">
              <option v-for="k in TIMELINE_KINDS" :key="k.value" :value="k.value">{{ k.label }}</option>
            </select>
          </div>
          <input v-model="n.title" placeholder="例：第 2 天 · 雷大镇入户发放问卷 43 份" maxlength="60" />
          <textarea v-model="n.desc" rows="2" placeholder="具体做法与结果，例如：下午普遍拒访，把收入题挪到最后，完成率从 3 成升到 7 成" maxlength="500" />
          <button class="del" @click="removeTimeline(i)">删除此节点</button>
        </div>
        <button class="add" @click="addTimeline">＋ 添加过程节点</button>
        <button v-if="timeline.length > 1" class="sort" @click="sortTimeline">按日期重新排序</button>
      </section>

      <!-- ③ 可复用产出 -->
      <section class="card block">
        <h2 class="block-title">③ 可复用产出<small>教案 / 问卷 / 访谈提纲 / 安全预案…</small></h2>
        <div v-for="(o, i) in outputs" :key="o.id" class="entry">
          <div class="row">
            <input v-model="o.title" placeholder="产出标题" class="grow" />
            <select v-model="o.type">
              <option v-for="t in OUTPUT_TYPES" :key="t" :value="t">{{ t }}</option>
            </select>
          </div>
          <input v-model="o.file" placeholder="文件链接（可选，可下载）" />
          <textarea v-model="o.desc" rows="2" placeholder="这条产出是什么、怎么用…" />
          <button class="del" @click="removeOutput(i)">删除此产出</button>
        </div>
        <button class="add" @click="addOutput">＋ 添加产出条目</button>
      </section>

      <!-- ④ 踩坑记录 -->
      <section class="card block">
        <h2 class="block-title">④ 踩坑记录<small>写给下一次实践的你</small></h2>
        <div v-for="(x, i) in pitfalls" :key="x.id" class="entry">
          <select v-model="x.type">
            <option v-for="t in PITFALL_TYPES" :key="t" :value="t">{{ t }}</option>
          </select>
          <textarea v-model="x.content" rows="2" placeholder="例：村委会对接要提前两周发公函，临时上门往往找不到人…" />
          <button class="del" @click="removePitfall(i)">删除此条</button>
        </div>
        <button class="add" @click="addPitfall">＋ 添加踩坑记录</button>
      </section>

      <!-- 提交区（拇指热区） -->
      <div class="submit-bar">
        <!-- 合规必勾：肖像授权 -->
        <label class="consent">
          <input type="checkbox" data-test="consent" v-model="agreed" />
          <span>我确认已获得照片中人物（含未成年人）的肖像授权，同意平台在公益场景内使用</span>
        </label>
        <p v-if="offlineMode" class="offline-tip"><CloudOff :size="14" class="inline-ic" />离线模式 · 已排队 {{ queueCount }} 条，联网后自动提交</p>
        <p v-if="submitError" class="err submit-err">{{ submitError }}</p>
        <button class="btn submit-btn" :disabled="submitting || !agreed" @click="submit">
          {{ submitting ? '提交中…' : '提交档案（审核后展示）' }}
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.page { padding-top: 20px; padding-bottom: 60px; max-width: 720px; }
.back { font-size: 14px; }
.title { font-size: 22px; margin: 14px 0 6px; }
.intro { font-size: 14px; color: var(--c-text-soft); margin: 0 0 18px; }

/* 来源需求条：绿系而不是红系——它不是警告，是"有出处"这件事本身 */
.from-demand {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 11px 13px;
  margin: 0 0 16px;
  border-radius: var(--r-sm);
  background: rgba(46, 90, 67, 0.055);
  border: 1px solid rgba(46, 90, 67, 0.16);
}
.from-demand .fd-ic { flex: none; margin-top: 2px; color: var(--c-green); }
.fd-body { min-width: 0; flex: 1; }
.fd-body b { display: block; font-size: 12.5px; color: var(--c-green); font-weight: 600; margin-bottom: 1px; }
.fd-body p {
  margin: 0; font-size: 13px; color: var(--ink-2); line-height: 1.55;
  overflow: hidden; text-overflow: ellipsis; display: -webkit-box;
  -webkit-line-clamp: 2; -webkit-box-orient: vertical;
}
.fd-org { color: var(--ink-4); margin-left: 5px; }
.fd-link { flex: none; font-size: 12.5px; color: var(--c-green); white-space: nowrap; padding-top: 1px; }

.block { padding: 18px 16px; margin-bottom: 16px; }
.block-title { font-size: 16px; margin: 0 0 14px; display: flex; align-items: baseline; gap: 8px; }
.block-title small { font-size: 12px; color: var(--c-text-soft); font-weight: normal; }

.row { display: grid; grid-template-columns: 1fr; gap: 12px; }
.field { display: block; margin-bottom: 14px; }
.label { display: block; font-size: 13px; color: var(--c-text-soft); margin-bottom: 6px; }
.label i { color: var(--c-red); font-style: normal; }
.label small { font-weight: normal; }

.region-note { font-size: 12px; color: var(--c-text-mute); margin: 6px 0 0; line-height: 1.6; }
.region-undo { background: none; border: none; padding: 0 0 0 6px; font-size: 12px; color: var(--c-green); cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
.region-undo { background: none; border: none; padding: 0 0 0 6px; font-size: 12px; color: var(--c-green); cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
.region-fallback {
  font-size: 13px;
  color: #9A6B1F;
  background: rgba(232, 163, 61, 0.1);
  border-radius: 8px;
  padding: 8px 12px;
  margin: 0 0 12px;
}

input, select, textarea {
  width: 100%;
  min-height: 46px;
  padding: 11px 12px;
  border: 1px solid var(--c-line);
  border-radius: 8px;
  font-size: 15px;
  background: var(--c-card);
  color: var(--c-text);
}
textarea { min-height: 72px; resize: vertical; }
input:focus, select:focus, textarea:focus { outline: 2px solid rgba(200, 16, 46, 0.25); border-color: var(--c-red); }
select:disabled { background: var(--c-bg); color: var(--c-text-soft); }
.err { color: var(--c-red); font-size: 12.5px; }

/* 动态条目 */
.entry {
  border: 1px dashed var(--c-line);
  border-radius: var(--radius);
  padding: 12px;
  margin-bottom: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
/* 过程节点：左侧一条竖线暗示"这是一串按时间排的"，不用读说明也知道顺序 */
.tl-entry {
  border-left: 3px solid rgba(120, 110, 92, 0.25);
  border-radius: 4px var(--radius) var(--radius) 4px;
}
.block-tip {
  font-size: 13px;
  line-height: 1.7;
  color: var(--c-text-soft);
  background: var(--c-bg);
  border-radius: 8px;
  padding: 8px 12px;
  margin: 0 0 12px;
}
.sort {
  margin-top: 8px;
  min-height: 40px;
  padding: 0 14px;
  border: 1px solid var(--c-line);
  border-radius: 999px;
  background: var(--c-card);
  font-size: 13.5px;
  color: var(--c-text);
  cursor: pointer;
}
.entry .row { gap: 8px; grid-template-columns: 1fr; }
.grow { flex: 1; }
.del {
  align-self: flex-start;
  min-height: 44px;
  padding: 8px 14px;
  border: none;
  background: transparent;
  color: var(--c-red);
  font-size: 13.5px;
  cursor: pointer;
}
.add {
  width: 100%;
  min-height: 46px;
  border: 1px dashed var(--c-green);
  background: rgba(46, 90, 67, 0.05);
  color: var(--c-green);
  border-radius: var(--radius);
  font-size: 14px;
  cursor: pointer;
}

/* 提交区 */
.submit-bar { margin-top: 20px; }
.submit-error {
  font-size: 13.5px;
  color: var(--c-red);
  background: rgba(200, 16, 46, 0.08);
  border: 1px solid rgba(200, 16, 46, 0.3);
  border-radius: 8px;
  padding: 10px 12px;
}
.consent {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px;
  margin-bottom: 12px;
  min-height: 44px;
  border: 1px solid var(--c-line);
  border-radius: var(--radius);
  background: var(--c-card);
  font-size: 13.5px;
  line-height: 1.6;
  cursor: pointer;
}
.consent input { width: 20px; height: 20px; min-height: 20px; margin-top: 2px; flex: 0 0 auto; }
.offline-tip { font-size: 13.5px; color: #9A6B1F; background: rgba(232, 163, 61, 0.12); border-radius: 8px; padding: 10px 12px; }
.submit-err { font-size: 13.5px; margin: 0 0 10px; }
.submit-btn { width: 100%; min-height: 52px; font-size: 16px; }
.submit-btn:disabled { opacity: 0.55; cursor: not-allowed; }

/* 成功态 */
.success { text-align: center; padding: 40px 20px; margin-top: 16px; }
.success-icon { display: block; margin-bottom: 4px; }
.success-icon.ok { color: var(--c-green); }
.success-icon.offline { color: var(--c-gold); }
.success h1 { font-size: 20px; margin: 10px 0; }
.success-desc { font-size: 14px; color: var(--c-text-soft); margin: 0 auto 20px; max-width: 420px; }

@media (min-width: 640px) {
  .row { grid-template-columns: 1fr 1fr; }
  .entry .row { grid-template-columns: 2fr 1fr; }
}
</style>
