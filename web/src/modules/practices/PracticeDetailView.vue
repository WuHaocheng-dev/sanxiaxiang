<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  FileQuestion, Route, Paperclip, TriangleAlert, Download, Link2, Share2, MessageSquare,
  UserPlus, UserCheck, MessageCircle, Camera, BookmarkCheck, Sparkles, ArrowUpRight
} from 'lucide-vue-next'
import api from '../../services/api.js'
import DomainIcon from '../../components/icons/DomainIcon.vue'
import * as rec from '../../services/domains/recommend.js'
import Lightbox from '../gallery/components/Lightbox.vue'
import TimelineNode from './components/TimelineNode.vue'
import { themeMeta, PITFALL_TYPES, PITFALL_META, STATUS_META } from './meta.js'
import { midSrc, thumbSrcset, fullSrc } from '../../utils/image-variants.js'
import { cdnImg } from '../../utils/img-cdn.js'
import { groupRegions, resolveRegion } from './regions.js'

const route = useRoute()
const router = useRouter()
const p = ref(null)
const notFound = ref(false)
const toast = ref('')
const nameMap = ref(new Map())
let toastTimer = null

const meta = computed(() => themeMeta(p.value?.theme))
const place = computed(() =>
  [
    resolveRegion(p.value?.province, nameMap.value),
    resolveRegion(p.value?.city, nameMap.value),
    resolveRegion(p.value?.location, nameMap.value)
  ].filter(Boolean).join(' · ') || '地点待补充'
)
const period = computed(() => {
  if (!p.value?.startDate && !p.value?.endDate) return '时间待补充'
  return `${p.value.startDate || '?'} 至 ${p.value.endDate || '?'}`
})

/** 现场照片：小队录入时上传的实拍图，也是「这份档案不是编的」最直接的证据 */
const photos = computed(() => (Array.isArray(p.value?.photos) ? p.value.photos.filter(Boolean) : []))

/** 档案复用闭环：同一浏览器只记一次，计数来自 /api/practice-ref（app_events） */
const refCount = ref(0)
const refDone = ref(false)
const refBusy = ref(false)
const refKey = computed(() => (p.value?.id ? `sx:practice-ref:${p.value.id}` : ''))
const related = ref([])

async function loadRefState() {
  refCount.value = 0
  refDone.value = false
  if (!p.value?.id) return
  try { refDone.value = localStorage.getItem(refKey.value) === '1' } catch { /* 隐私模式 */ }
  refCount.value = await api.getPracticeRefCount(p.value.id).catch(() => 0)
}

async function markReference() {
  if (!p.value?.id || refBusy.value) return
  refBusy.value = true
  const res = await api.markPracticeReferenced(p.value.id)
  if (res.ok) {
    refDone.value = true
    refCount.value = res.count
    try { localStorage.setItem(refKey.value, '1') } catch { /* 隐私模式 */ }
    showToast(res.already ? '你已经标记过这份档案' : '已记下：你参考了这份档案')
  } else {
    showToast('标记失败，稍后再试')
  }
  refBusy.value = false
}

async function writeFromRef() {
  if (!p.value?.id) return
  await markReference()
  router.push({ path: '/practices/new', query: { ref: p.value.id } })
}

async function loadRelated() {
  related.value = []
  if (!p.value) return
  const list = await api.getPractices({
    theme: p.value.theme || undefined,
    province: p.value.province_code || p.value.province || undefined
  }).catch(() => [])
  related.value = (list || [])
    .filter((x) => String(x.id) !== String(p.value.id))
    .slice(0, 3)
}

/** 踩坑记录按类型分栏 */
const pitfallGroups = computed(() => {  const pitfalls = Array.isArray(p.value?.pitfalls) ? p.value.pitfalls : []
  const groups = {}
  PITFALL_TYPES.forEach((t) => { groups[t] = [] })
  pitfalls.forEach((item) => {
    const key = PITFALL_TYPES.includes(item.type) ? item.type : '其他'
    if (!groups[key]) groups[key] = []
    groups[key].push(item)
  })
  return groups
})

/* ---------------- 实践过程时间线（节点样式见 components/TimelineNode.vue） ---------------- */
const timeline = computed(() => (Array.isArray(p.value?.timeline) ? p.value.timeline : []))
/** 折叠策略：只留前 5 条时，产出节点全被折在下面——用户只看到立项和走访，看不到"做成了什么"。
 *  改成首 3 + 末 2，一头是开端一头是结果，中间才是可折叠的过程。 */
const tlExpanded = ref(false)
const tlCollapsed = computed(() => !tlExpanded.value && timeline.value.length > 5)
const tlRender = computed(() => {
  const all = timeline.value
  const list = tlCollapsed.value ? [...all.slice(0, 3), ...all.slice(-2)] : all
  // 年份只在首次出现和跨年时标一次，否则每行都重复 2026-
  return list.map((n, i) => ({ ...n, showYear: i === 0 || yearOf(n.date) !== yearOf(list[i - 1]?.date) }))
})
const tlHead = computed(() => (tlCollapsed.value ? tlRender.value.slice(0, 3) : tlRender.value))
const tlTail = computed(() => (tlCollapsed.value ? tlRender.value.slice(3) : []))
const tlHidden = computed(() => Math.max(0, timeline.value.length - 5))

/** 过程里引用的产出：把 outputId 兑成可下载条目，避免"报告在过程里提了却找不到文件" */
const outputMap = computed(() => {
  const m = new Map()
  ;(Array.isArray(p.value?.outputs) ? p.value.outputs : []).forEach((o) => m.set(String(o.id), o))
  return m
})
const outputOf = (node) => (node.outputId != null ? outputMap.value.get(String(node.outputId)) || null : null)

/** 过程配图全部汇成一条列表，交给 Lightbox 左右翻——每张图单独开灯箱会切成 8 次独立浏览 */
const tlMedia = computed(() =>
  timeline.value.flatMap((n) =>
    (n.media || []).map((src) => ({ src, title: n.title, caption: n.desc, date: n.date }))
  )
)
const mediaIndex = ref(-1)
function openMedia(src) {
  const i = tlMedia.value.findIndex((m) => m.src === src)
  mediaIndex.value = i < 0 ? -1 : i
}

/** 段内跳转：档案页很长，没有目录只能靠滚 */
function jumpTo(id) {
  const el = document.getElementById(id)
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

/** 时间轴左侧只放「月-日」，年份在首个节点和跨年时单独标一次，避免每行都重复 2026- */
const shortDate = (d) => (d ? String(d).slice(5) : '')
const yearOf = (d) => (d ? String(d).slice(0, 4) : '')

function showToast(msg) {
  toast.value = msg
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.value = '' }, 2200)
}

async function copyLink() {
  const url = window.location.href
  try {
    await navigator.clipboard.writeText(url)
    showToast('分享链接已复制')
  } catch {
    // 兜底：非安全上下文时
    const input = document.createElement('input')
    input.value = url
    document.body.appendChild(input)
    input.select()
    document.execCommand('copy')
    document.body.removeChild(input)
    showToast('分享链接已复制')
  }
}

/** 系统分享（优先 navigator.share，不支持/失败降级复制链接） */
async function share() {
  const team = [p.value?.school, p.value?.teamName].filter(Boolean).join(' · ')
  if (navigator.share) {
    try {
      await navigator.share({
        title: p.value?.title || '实践档案',
        text: team ? `${team}的实践档案` : '三下乡实践档案',
        url: window.location.href
      })
      return
    } catch {
      // 用户取消或分享失败 → 走复制链接降级
    }
  }
  await copyLink()
}

/**
 * 「向这支队伍提问」
 * 原来这个按钮叫"咨询过来人"，点下去只弹一句"需先完成学生认证"——
 * 而全站根本没有学生认证流程（grep 只有这一行字符串），等于一个假门禁：
 * 承诺了一个永远到不了的功能。现在改成把问题真正送进社区，
 * 队伍和做过同类实践的人才看得到、答得上。
 */
function askTeam() {
  const asker = [p.value?.teamName, p.value?.school].filter(Boolean).join(' · ') || '该实践团队'
  const title = `向${p.value?.teamName || '实践团队'}请教：` + String(p.value?.title || '').slice(0, 28)
  const body =
    `我在看《${p.value?.title || ''}》这份档案，有几个问题想请教：\n\n1. \n2. \n\n` +
    '（补充你们的实际情况，例如队伍人数、时间、经费，回答会更具体）'
  router.push({
    path: '/forum/new',
    query: {
      ask: String(p.value?.id || ''),
      askLabel: asker,
      askTitle: title.slice(0, 60),
      askBody: body
    }
  })
}

async function load(id) {
  p.value = await api.getPractice(id)
  notFound.value = !p.value
  // 兴趣画像埋点：只记主题/省份粗粒度，本地可清除
  if (p.value) {
    try {
      rec.learn('view', { theme: p.value.theme, province: p.value.province_code || p.value.province, school: p.value.school })
    } catch { /* 忽略 */ }
    // 来源需求：档案由某条需求立项而来时，把出处显示出来
    loadDemandSource(p.value.demandId)
    // 关注状态：档案作者队伍（按队伍名建 key，与组队大厅同源）
    if (p.value.teamName) {
      following.value = await api.isFollowing({ name: p.value.teamName, school: p.value.school })
    }
    // 参考计数与同主题推荐是旁路，失败不影响档案主体
    await Promise.all([loadRefState(), loadRelated()])
  }
}

/* ---------- 关注 / 私信（作者队伍） ---------- */
const following = ref(false)
const followPulse = ref(false)
async function toggleFollow() {
  if (!p.value?.teamName) return
  const res = await api.toggleFollow({ name: p.value.teamName, school: p.value.school })
  following.value = res.following
  followPulse.value = true
  setTimeout(() => (followPulse.value = false), 350)
}
function dmTeam() {
  router.push({ path: '/messages', query: { team: p.value.teamName } })
}

/** 这条档案是不是由需求对接立项而来；是的话取回需求标题用于展示 */
const demandSrc = ref(null)
async function loadDemandSource(id) {
  demandSrc.value = null
  if (!id) return
  const d = await api.getDemand(String(id)).catch(() => null)
  if (d) demandSrc.value = { id: d.id, title: d.title, org: d.org }
}
onMounted(() => {
  load(route.params.id)
  api.getRegions().then((rows) => { if (rows) nameMap.value = groupRegions(rows).nameMap }).catch(() => {})
})
watch(() => route.params.id, (id) => load(id))
</script>

<template>
  <div class="container page">
    <router-link to="/practices" class="back">← 返回档案列表</router-link>

    <div v-if="notFound" class="card state">
      <FileQuestion :size="40" :stroke-width="1.2" class="state-icon" />
      <h2>未找到该档案</h2>
      <p>它可能还在审核中，或链接有误。</p>
      <router-link to="/practices" class="btn">浏览全部档案</router-link>
    </div>

    <div v-else-if="p" class="detail">
      <!-- 待审提示：作者本人能看到自己的 pending 档案，但必须说清楚"还没公开" -->
      <div v-if="p.status === 'pending'" class="pending-note">
        这份档案还在审核中，只有你自己能看到；审核通过后会在「实践档案」公开展示。
      </div>
      <div v-else-if="p.status === 'rejected'" class="pending-note rejected">
        这份档案未通过审核，请联系管理员了解原因后修改重新提交。
      </div>

      <!-- ① 实践画像 -->
      <section class="card profile">
        <div class="cover" :style="p.cover ? {} : { background: meta.gradient }">
          <template v-if="p.cover">
            <img :src="midSrc(p.cover)" :srcset="thumbSrcset(p.cover)" sizes="(max-width: 720px) 100vw, 760px" :alt="p.title" />
            <span class="cover-shade" aria-hidden="true" />
          </template>
          <template v-else>
            <span class="cover-weave" aria-hidden="true" />
            <DomainIcon :name="meta.icon" :size="76" :stroke="1" class="cover-mark" />
            <span class="cover-glow" aria-hidden="true" />
          </template>
        </div>
        <div class="profile-body">
          <div class="badges">
            <span class="theme-tag" :style="{ '--tone': meta.tone }">
              <DomainIcon :name="meta.icon" :size="13" />{{ meta.label }}
            </span>
            <span
              v-if="p.status && STATUS_META[p.status]"
              class="status-tag"
              :style="{ color: STATUS_META[p.status].color, background: STATUS_META[p.status].color + '1f' }"
            >{{ STATUS_META[p.status].label }}</span>
          </div>
          <h1 class="title">{{ p.title }}</h1>
          <p class="org">{{ p.school }}<template v-if="p.teamName"> · {{ p.teamName }}</template></p>

          <!-- 出处：这条档案是为哪条需求做的。没有它，需求方永远不知道"谁接了我的活" -->
          <div v-if="demandSrc" class="demand-src">
            <Link2 :size="13" />
            <span>乡约立项</span>
            <router-link :to="`/demands/${demandSrc.id}`">{{ demandSrc.title }}</router-link>
            <em v-if="demandSrc.org">· {{ demandSrc.org }}</em>
          </div>

          <dl class="facts">
            <div class="fact"><dt>服务对象</dt><dd>{{ p.serviceTarget || '待补充' }}</dd></div>
            <div class="fact"><dt>实践地点</dt><dd>{{ place }}</dd></div>
            <div class="fact"><dt>实践时间</dt><dd>{{ period }}</dd></div>
            <div class="fact"><dt>服务时长</dt><dd>{{ p.durationHours ? p.durationHours + ' 小时' : '待补充' }}</dd></div>
            <div class="fact"><dt>团队规模</dt><dd>{{ p.memberCount ? p.memberCount + ' 人' : '待补充' }}</dd></div>
          </dl>

          <p v-if="p.summary" class="summary">{{ p.summary }}</p>

          <!-- 档案复用闭环：先标记“参考了这份”，再带着来源去写自己的档案 -->
          <div class="ref-strip">
            <div class="ref-main">
              <button class="ref-btn" :class="{ done: refDone }" :disabled="refBusy" @click="markReference">
                <BookmarkCheck :size="15" />{{ refDone ? '已标记参考' : '参考了这份' }}
              </button>
              <button class="ref-write" :disabled="refBusy" @click="writeFromRef">
                照着写一份 <ArrowUpRight :size="14" />
              </button>
            </div>
            <span class="ref-count">{{ refCount > 0 ? `已被 ${refCount} 人参考` : '还没有人标记参考' }}</span>
          </div>

          <!-- 关注 + 私信：档案的作者是一支队伍，想持续看它、想约它，动作都落在这一行 -->
          <div v-if="p.teamName" class="author-actions">
            <button
              class="follow-btn"
              :class="{ on: following, pulse: followPulse }"
              @click="toggleFollow"
            >
              <UserCheck v-if="following" :size="14" />
              <UserPlus v-else :size="14" />
              {{ following ? '已关注这支队伍' : '关注这支队伍' }}
            </button>
            <button class="dm-btn" @click="dmTeam"><MessageCircle :size="14" />私信</button>
          </div>
        </div>
      </section>

      <!-- 目录：档案动辄两三屏，没有目录只能一路滚 -->
      <nav class="sec-nav" aria-label="档案章节">
        <button v-if="timeline.length" @click="jumpTo('sec-process')">实践过程<span>{{ timeline.length }}</span></button>
        <button v-if="photos.length" @click="jumpTo('sec-photos')">现场照片<span>{{ photos.length }}</span></button>
        <button @click="jumpTo('sec-outputs')">可复用产出<span>{{ (p.outputs || []).length }}</span></button>
        <button @click="jumpTo('sec-pitfalls')">踩坑记录<span>{{ Object.values(pitfallGroups).flat().length }}</span></button>
      </nav>

      <!-- ② 实践过程：立项 → 走访 → 产出 → 复盘 -->
      <section v-if="timeline.length" id="sec-process" class="block">
        <h2 class="block-title"><Route :size="17" class="bt-ic" />实践过程<small>从立项到复盘，{{ timeline.length }} 个节点</small></h2>
        <ol class="tl">
          <TimelineNode
            v-for="n in tlHead"
            :key="n.id"
            :node="n"
            :output="outputOf(n)"
            @open="openMedia"
          />

          <!-- 折叠提示插在中间：上面是开端，下面是结果 -->
          <li v-if="tlCollapsed" class="tl-fold">
            <button class="tl-more" @click="tlExpanded = true">展开其余 {{ tlHidden }} 个节点</button>
          </li>

          <TimelineNode
            v-for="n in tlTail"
            :key="n.id"
            :node="n"
            :output="outputOf(n)"
            @open="openMedia"
          />
        </ol>
        <button v-if="tlExpanded && tlHidden" class="tl-more tl-more-end" @click="tlExpanded = false">
          收起中间过程
        </button>
      </section>

      <!-- ② 现场照片：小队自己传的实拍，比任何文字都更能证明「真的去过」 -->
      <section v-if="photos.length" id="sec-photos" class="block">
        <h2 class="block-title"><Camera :size="17" class="bt-ic" />现场照片<small>{{ photos.length }} 张</small></h2>
        <div class="photos">
          <a
            v-for="(src, i) in photos"
            :key="i"
            :href="src"
            target="_blank"
            rel="noopener noreferrer"
            class="photo"
          >
            <img :src="cdnImg(src)" :alt="`${p.title} 现场照片 ${i + 1}`" loading="lazy" decoding="async" />
          </a>
        </div>
      </section>

      <!-- ③ 可复用产出 -->
      <section id="sec-outputs" class="block">        <h2 class="block-title"><Paperclip :size="17" class="bt-ic" />可复用产出<small v-if="Array.isArray(p.outputs)">{{ p.outputs.length }} 份</small></h2>
        <div v-if="!Array.isArray(p.outputs) || p.outputs.length === 0" class="card state-sm">该团队暂未上传产出条目。</div>
        <div v-else class="outputs">
          <div v-for="o in p.outputs" :key="o.id" class="card output">
            <div class="output-head">
              <span class="type-tag">{{ o.type || '其他' }}</span>
              <h3>{{ o.title }}</h3>
            </div>
            <p v-if="o.desc" class="output-desc">{{ o.desc }}</p>
            <a v-if="o.file" class="download" :href="o.file" download :aria-label="`下载 ${o.title}`"><Download :size="14" />下载文件</a>
          </div>
        </div>
      </section>

      <!-- ③ 踩坑记录 -->
      <section id="sec-pitfalls" class="block">
        <h2 class="block-title"><TriangleAlert :size="17" class="bt-ic" />踩坑记录<small>写给下一次实践的你</small></h2>
        <div v-if="Object.values(pitfallGroups).flat().length === 0" class="card state-sm">该团队暂未留下踩坑记录。</div>
        <div v-else class="pitfalls">
          <div
            v-for="(items, type) in pitfallGroups"
            :key="type"
            v-show="items.length"
            class="pitfall-group"
          >
            <h3 class="pitfall-type" :style="{ borderLeftColor: PITFALL_META[type]?.color || 'var(--c-line)' }">
              {{ type }}<small v-if="PITFALL_META[type]">{{ PITFALL_META[type].desc }}</small>
            </h3>
            <div
              v-for="item in items"
              :key="item.id"
              class="card pitfall"
              :style="{ borderLeft: `4px solid ${PITFALL_META[type]?.color || 'var(--c-gold)'}` }"
            >
              {{ item.content }}
            </div>
          </div>
        </div>
      </section>

      <!-- 同主题 / 同省档案：把“参考”从一次性动作变成下一条可走的路径 -->
      <section v-if="related.length" class="block related-block">
        <h2 class="block-title"><Sparkles :size="17" class="bt-ic" />同主题档案<small>照着做，少走弯路</small></h2>
        <div class="related-grid">
          <router-link v-for="r in related" :key="r.id" :to="`/practices/${r.id}`" class="related-card">
            <span class="related-theme">{{ r.theme || '实践' }}</span>
            <strong>{{ r.title }}</strong>
            <em>{{ r.school }}<template v-if="r.teamName"> · {{ r.teamName }}</template></em>
            <p v-if="r.summary">{{ r.summary }}</p>
          </router-link>
        </div>
      </section>

      <!-- 行动区 -->
      <section class="actions card">
        <button class="btn action-btn" @click="copyLink"><Link2 :size="16" />复制分享链接</button>
        <button class="btn action-btn" @click="share"><Share2 :size="16" />分享</button>
        <button class="btn btn-ghost action-btn" @click="askTeam"><MessageSquare :size="16" />向这支队伍提问</button>
      </section>
    </div>

    <div v-else class="card state">档案加载中…</div>

    <!-- Toast -->
    <transition name="toast">
      <div v-if="toast" class="toast">{{ toast }}</div>
    </transition>

    <Lightbox v-model:index="mediaIndex" :list="tlMedia" :src-of="(it) => fullSrc(it.src)" />
  </div>
</template>

<style scoped>
.page { padding-top: 20px; padding-bottom: 40px; max-width: 860px; }
.back { font-size: 14px; }

.state { text-align: center; padding: 40px 20px; margin-top: 16px; }
.state-icon { color: var(--c-line); }
.state h2 { font-size: 18px; margin: 10px 0 8px; }
.state p { color: var(--c-text-soft); font-size: 14px; }

.detail { margin-top: 14px; display: flex; flex-direction: column; gap: 22px; }
.pending-note {
  font-size: 13.5px;
  line-height: 1.7;
  color: #9A6B1F;
  background: rgba(232, 163, 61, 0.12);
  border: 1px solid rgba(232, 163, 61, 0.35);
  border-radius: 8px;
  padding: 10px 14px;
}
.pending-note.rejected { color: var(--c-red); background: rgba(200, 16, 46, 0.06); border-color: rgba(200, 16, 46, 0.25); }

/* ① 实践画像 */
.profile { padding: 0; overflow: hidden; }
.cover {
  position: relative; height: 184px; display: flex;
  align-items: center; justify-content: center; overflow: hidden; isolation: isolate;
}
.cover img { width: 100%; height: 100%; object-fit: cover; }
.cover-shade {
  position: absolute; inset: 0;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0.06) 0%, transparent 35%, rgba(0, 0, 0, 0.16) 100%);
}
.cover-weave {
  position: absolute; inset: 0;
  background-image: repeating-linear-gradient(45deg, rgba(255, 255, 255, 0.055) 0 1px, transparent 1px 9px);
  mix-blend-mode: overlay;
}
.cover-glow {
  position: absolute; inset: 0;
  background: radial-gradient(120% 90% at 22% 0%, rgba(255, 255, 255, 0.16), transparent 58%);
}
.cover-mark { position: relative; z-index: 1; color: #fff; opacity: 0.26; }
.profile-body { padding: 18px 20px 22px; }
.badges { display: flex; gap: 8px; margin-bottom: 10px; }
.theme-tag {
  display: inline-flex; align-items: center; gap: 4px; line-height: 1.7;
  color: color-mix(in srgb, var(--tone, var(--c-green)) 82%, #000);
  background: color-mix(in srgb, var(--tone, var(--c-green)) 9%, #fff);
  border: 1px solid color-mix(in srgb, var(--tone, var(--c-green)) 20%, #fff);
  font-size: 12px; font-weight: 500;
  border-radius: var(--r-xs); padding: 2px 9px 2px 8px;
}
.theme-tag svg { flex: none; color: var(--tone, var(--c-green)); }
.status-tag {
  background: rgba(232, 163, 61, 0.15); color: #9A6B1F;
  font-size: 12px; border-radius: 4px; padding: 3px 10px;
}
.title { font-size: 22px; margin: 0 0 6px; line-height: 1.4; }
.org { font-size: 14px; color: var(--c-text-soft); margin: 0 0 14px; }

.demand-src {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  font-size: 12.5px;
  color: var(--c-green);
  background: rgba(46, 90, 67, 0.06);
  border-radius: var(--r-xs);
  padding: 5px 10px;
  margin: -6px 0 14px;
  line-height: 1.6;
}
.demand-src svg { flex: none; opacity: 0.85; }
.demand-src a { color: var(--c-green); text-decoration: underline; text-underline-offset: 3px; }
.demand-src em { font-style: normal; color: var(--text-mute, var(--c-text-mute)); }

.facts {
  display: grid;
  grid-template-columns: 1fr;
  gap: 8px;
  margin: 0 0 14px;
  padding: 12px 0;
  border-top: 1px solid var(--c-line);
  border-bottom: 1px solid var(--c-line);
}
.fact { display: flex; gap: 10px; font-size: 14px; }
.fact dt { flex: 0 0 64px; color: var(--c-text-soft); }
.fact dd { margin: 0; }
.summary { font-size: 15px; margin: 0; }
/* 档案复用：标记参考 + 同主题推荐 */
.ref-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 14px;
  padding: 10px 12px;
  border: 1px solid var(--c-line);
  border-radius: 10px;
  background: color-mix(in srgb, var(--c-green) 4%, var(--c-card));
}
.ref-main { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ref-btn, .ref-write {
  display: inline-flex; align-items: center; gap: 5px;
  min-height: 34px; padding: 0 12px; border-radius: 8px;
  font-size: 13px; cursor: pointer;
}
.ref-btn { border: 1px solid var(--c-green); background: var(--c-green); color: #fff; }
.ref-btn.done { background: transparent; color: var(--c-green); }
.ref-btn:disabled, .ref-write:disabled { opacity: 0.65; cursor: default; }
.ref-write { border: 1px solid var(--c-line); background: var(--c-card); color: var(--c-text); }
.ref-write:hover { border-color: var(--c-green); color: var(--c-green); }
.ref-count { font-size: 12.5px; color: var(--c-text-soft); }
.related-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.related-card {
  display: flex; flex-direction: column; gap: 5px;
  padding: 14px; border: 1px solid var(--c-line); border-radius: 10px;
  background: var(--c-card); color: var(--c-text); min-height: 132px;
}
.related-card:hover { border-color: var(--c-green); text-decoration: none; }
.related-theme { font-size: 11.5px; color: var(--c-green); }
.related-card strong { font-size: 14.5px; line-height: 1.45; }
.related-card em { font-style: normal; font-size: 12px; color: var(--c-text-soft); }
.related-card p {
  margin: 2px 0 0; font-size: 12.5px; line-height: 1.6; color: var(--c-text-soft);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
@media (max-width: 720px) { .related-grid { grid-template-columns: 1fr; } }

/* 关注 / 私信作者队伍（样式与队伍空间同款，视觉一致） */
.author-actions { display: flex; gap: 10px; margin-top: 16px; flex-wrap: wrap; }
.follow-btn, .dm-btn {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 8px 14px; border-radius: 10px; font-size: 13px; cursor: pointer;
  border: 1px solid var(--c-line); background: var(--c-card); color: var(--c-text);
}
.follow-btn { border-color: var(--c-green); color: var(--c-green); font-weight: 600; }
.follow-btn.on { background: var(--c-green); color: #fff; }
.follow-btn.pulse { animation: follow-pop 0.32s ease; }
@keyframes follow-pop { 45% { transform: scale(1.08); } }
.dm-btn:hover { border-color: var(--c-green); color: var(--c-green); }
@media (prefers-reduced-motion: reduce) { .follow-btn.pulse { animation: none; } }

/* 目录：只在档案够长时才有意义，移动端横向可滚 */
.sec-nav {
  display: flex;
  gap: 8px;
  margin: -8px 0 -4px;
  overflow-x: auto;
  scrollbar-width: none;
}
.sec-nav::-webkit-scrollbar { display: none; }
.sec-nav button {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  padding: 0 14px;
  border: 1px solid var(--c-line);
  border-radius: 999px;
  background: var(--c-card);
  color: var(--c-text);
  font-size: 13.5px;
  cursor: pointer;
}
.sec-nav button:hover { border-color: var(--c-green); color: var(--c-green); }
.sec-nav button span {
  font-size: 12px;
  color: var(--c-text-soft);
  font-variant-numeric: tabular-nums;
}

/* 实践过程时间轴：节点样式在 TimelineNode.vue，这里只留容器与折叠 */
.tl { list-style: none; margin: 0; padding: 0; }
.tl-fold { position: relative; padding: 0 0 16px 40px; }
/* 折叠处补一段虚线：实线到此断开，眼睛才知道"中间还有东西"，而不是以为过程到此为止 */
.tl-fold::before {
  content: '';
  position: absolute;
  left: 13px;
  top: -6px;
  bottom: 0;
  width: 2px;
  background: repeating-linear-gradient(
    to bottom,
    rgba(120, 110, 92, 0.22) 0 4px,
    transparent 4px 8px
  );
}
.tl-more {
  min-height: 40px;
  padding: 0 16px;
  border: 1px solid var(--c-line);
  border-radius: 999px;
  background: var(--c-card);
  font-size: 13.5px;
  color: var(--c-text);
  cursor: pointer;
}
.tl-more:hover { border-color: var(--c-green); color: var(--c-green); }
.tl-more-end { margin-left: 40px; }

/* ② 产出 */
/* 档案页很长：屏外章节用 content-visibility 跳过布局与绘制，
   长页滚动/首屏渲染都更省；contain-intrinsic-size 防止滚动条跳动 */
section.block { content-visibility: auto; contain-intrinsic-size: auto 560px; }
.block-title { font-size: 18px; margin: 0 0 12px; display: flex; align-items: baseline; gap: 8px; }
.block-title .bt-ic { align-self: center; flex: none; color: var(--c-green); opacity: 0.9; }
.block-title small { font-size: 12px; color: var(--c-text-soft); font-weight: normal; }
.state-sm { font-size: 14px; color: var(--c-text-soft); }
.outputs { display: flex; flex-direction: column; gap: 10px; }
.output { padding: 14px 16px; }
.output-head { display: flex; align-items: center; gap: 10px; }
.output-head h3 { font-size: 15px; margin: 0; }
.type-tag {
  flex: 0 0 auto;
  font-size: 12px; color: var(--c-green);
  background: rgba(46, 90, 67, 0.08);
  border-radius: 4px; padding: 2px 8px;
}
.output-desc { font-size: 13.5px; color: var(--c-text-soft); margin: 8px 0 0; }
.download {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-top: 10px;
  min-height: 44px;
  line-height: 24px;
  padding: 10px 16px;
  border: 1px solid var(--c-green);
  border-radius: 999px;
  color: var(--c-green);
  font-size: 14px;
}

/* ③ 踩坑 */
.pitfalls { display: flex; flex-direction: column; gap: 14px; }
.pitfall-type {
  font-size: 15px;
  margin: 0 0 8px;
  padding-left: 10px;
  border-left: 4px solid var(--c-gold);
  display: flex; align-items: baseline; gap: 8px;
}
.pitfall-type small { font-size: 12px; color: var(--c-text-soft); font-weight: normal; }
.pitfall { padding: 12px 16px; font-size: 14.5px; }

/* 行动区：拇指热区 */
.actions { display: flex; flex-direction: column; gap: 10px; padding: 16px; }
.action-btn { min-height: 48px; width: 100%; font-size: 15px; }

.toast {
  position: fixed;
  bottom: 32px;
  left: 50%;
  transform: translateX(-50%);
  background: var(--c-text);
  color: #fff;
  font-size: 14px;
  border-radius: 999px;
  padding: 10px 20px;
  z-index: 200;
  white-space: nowrap;
}
.toast-enter-active, .toast-leave-active { transition: opacity 0.2s; }
.toast-enter-from, .toast-leave-to { opacity: 0; }

@media (min-width: 640px) {
  .facts { grid-template-columns: 1fr 1fr; }
  .actions { flex-direction: row; }
  .action-btn { flex: 1; }
}

/* 顶部有吸顶栏，跳转后标题不能被盖住 */
#sec-process, #sec-outputs, #sec-pitfalls, #sec-photos { scroll-margin-top: 84px; }

/* 现场照片：三列方格，移动端两列；点开原图新标签看细节 */
.photos { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
@media (max-width: 620px) { .photos { grid-template-columns: repeat(2, 1fr); } }
.photo {
  display: block;
  aspect-ratio: 4 / 3;
  border-radius: var(--r-md);
  overflow: hidden;
  border: 1px solid var(--c-line);
  background: var(--c-fill);
}
.photo img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform .3s ease;
}
.photo:hover img { transform: scale(1.04); }

@media (max-width: 520px) {
  .tl-fold { padding-left: 34px; }
  .tl-fold::before { left: 11px; }
  .tl-more-end { margin-left: 34px; }
}
</style>
