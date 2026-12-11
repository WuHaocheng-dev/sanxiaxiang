<script setup>
import { ref, onMounted, onUnmounted } from 'vue'
import { X, ArrowRight, Sprout } from 'lucide-vue-next'
import api from '../../services/api.js'
// 先导图与预渲染共用同一份 JSON（web/scripts/gen-hero-lqip.mjs 生成）
import HERO_LQIP from '../../utils/hero-lqip.json'
import { cdnImg } from '../../utils/img-cdn.js'
import Skeleton from '../../components/Skeleton.vue'
import NearbySection from '../../components/ui/NearbySection.vue'

// 内容量叙事（不再暴露冷启动团队数等数字）
const counts = ref({ practices: 0, articles: 0, gallery: 0, resources: 0 })
// 屏幕上实际显示的数字：从 0 滚到目标值，而不是"啪"地出现
const shown = ref({ practices: 0, articles: 0, gallery: 0, resources: 0 })
const latest = ref([])
const loading = ref(true)

let rafId = 0
/** 数字滚动：easeOutCubic，640ms。目标为 0 时直接落位，不做空转动画 */
function countUp(target) {
  cancelAnimationFrame(rafId)
  const from = { ...shown.value }
  const dur = 640
  const t0 = performance.now()
  const ease = (t) => 1 - Math.pow(1 - t, 3)
  const step = (now) => {
    const p = Math.min(1, (now - t0) / dur)
    const k = ease(p)
    shown.value = {
      practices: Math.round(from.practices + (target.practices - from.practices) * k),
      articles: Math.round(from.articles + (target.articles - from.articles) * k),
      gallery: Math.round(from.gallery + (target.gallery - from.gallery) * k),
      resources: Math.round(from.resources + (target.resources - from.resources) * k)
    }
    if (p < 1) rafId = requestAnimationFrame(step)
  }
  // 用户偏好减少动效时不要"跳数"，直接给结果
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (reduced) { shown.value = { ...target }; return }
  rafId = requestAnimationFrame(step)
}
onUnmounted(() => cancelAnimationFrame(rafId))

// iOS 添加到主屏幕引导条：只在 iOS Safari、且还没被装成应用时才有意义
const isIosSafari = (() => {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent
  const ios = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && 'ontouchend' in document)
  const safari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|MicroMessenger/.test(ua)
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone
  return ios && safari && !standalone
})()
const iosBanner = ref(isIosSafari && !localStorage.getItem('sx-ios-banner-dismissed'))
function dismissIos() {
  iosBanner.value = false
  localStorage.setItem('sx-ios-banner-dismissed', '1')
}

/** 首屏数据：web/scripts/prerender.mjs 在构建时把一份快照写进 <script id="sx-boot">。
 *  有它就先渲染 —— 省掉「等 JS 下载完 → 发三个接口 → 再渲染」的串行等待，
 *  弱网和国内跨境线路下这一段通常是 2~3 秒。后台仍会拉一次最新数据覆盖，不会一直看到旧快照。 */
function readBoot() {
  try {
    const el = document.getElementById('sx-boot')
    return el ? JSON.parse(el.textContent) : null
  } catch {
    return null
  }
}

onMounted(async () => {
  const boot = readBoot()
  if (boot?.counts) {
    counts.value = { practices: 0, articles: 0, gallery: 0, resources: 0, ...boot.counts }
    if (Array.isArray(boot.latest) && boot.latest.length) latest.value = boot.latest
    loading.value = false
    countUp(counts.value)
  }
  try {
    const [p, a, g, r] = await Promise.all([
      api.getPractices().catch(() => []),
      api.getArticles({ page: 1, size: 6 }),
      api.getGallery().catch(() => []),
      api.getResources().catch(() => [])
    ])
    counts.value = {
      practices: (p || []).length,
      articles: a.total,
      gallery: (g || []).length,
      resources: (r || []).length
    }
    latest.value = a.list
    loading.value = false
    countUp(counts.value)
  } catch (e) {
    // 没有快照又拉不到：把骨架收掉，至少露出静态内容，别一直闪
    if (!boot) loading.value = false
  }
})


// 四季低语 + 四季首屏：跟 DashboardView 同一套实践季划分。
// 意境文案的作用是让首屏「像个人」，而不是一台数据机器——
// 一年四季话不同，回到站里的人会察觉到时间在流动。
// 首屏图同理：春种水田 / 盛夏玉米 / 秋收果园 / 冬藏炊烟，
// 四张同影调的乡土晨景（AI 生成、无人物无队伍标识，见 2026-11-03 日志）。
const month = new Date().getMonth() + 1
const SEASONS = [
  { key: 'spring', from: 3, to: 5, line: '春天下种，先组队，先立题' },
  { key: 'summer', from: 6, to: 8, line: '盛夏，正是下乡的季节' },
  { key: 'autumn', from: 9, to: 11, line: '秋收了，把田野的答案带回来' },
  { key: 'winter', from: 12, to: 2, line: '冬藏经验，开春再出发' }
]
const season = SEASONS.find((s) =>
  s.from <= s.to ? month >= s.from && month <= s.to : month >= s.from || month <= s.to
) || SEASONS[2]
const whisper = season.line
const heroBase = cdnImg(`/content/gallery/hero-${season.key}`)
// 首屏图三件套（2026-12-10 改造，原先是 CSS background-image + image-set）：
//   ① heroSrc/heroSrcset 交给 <picture>+<img>：带 w 描述符 + sizes，浏览器按「视口宽 × DPR」
//      自己挑档，比 image-set 的 1x/2x 更准；img 还能吃 fetchpriority=high 的调度优先级。
//   ② heroLqip 是一张 24px 的模糊 data URI（约 0.3KB，随 JS 一起到），先铺底。
//   ③ 真图 onload 后淡入盖住先导图 —— 于是「等图」这件事从白屏变成由虚到实。
const heroLqip = HERO_LQIP[season.key] || ''
const heroJpg = `${heroBase}-1600w.jpg`
// 两套 srcset 走同一批档位：支持 avif 的拿 avif（1200w 只有 68KB），不支持的退 webp，
// 再老的退 jpg。<picture> 会自己挑，这里只负责把三档都说清楚。
const heroAvifSrcset = `${heroBase}-800w.avif 800w, ${heroBase}-1200w.avif 1200w, ${heroBase}-1600w.avif 1600w`
const heroWebpSrcset = `${heroBase}-800w.webp 800w, ${heroBase}-1200w.webp 1200w, ${heroBase}-1600w.webp 1600w`
const heroLoaded = ref(false)
const heroImgEl = ref(null)
// 命中浏览器缓存时 load 可能在监听绑定之前就结束了 —— 挂载后自查一次，
// 否则真图会永远停在 opacity:0，只剩一张糊图（比白屏更糟）。
onMounted(() => {
  const el = heroImgEl.value
  if (el && el.complete && el.naturalWidth > 0) heroLoaded.value = true
})

// 四个入口对应平台的四条真实动线，顺序就是学生下乡的实际顺序：
// 先看别人怎么做（档案）→ 找到要去的地方（乡约）→ 凑齐人（组队）→ 遇到问题发帖（社区）
// 原先第一格叫"实践档案"却指向 /articles（实践动态），名字和落点对不上。
// 「立项指南」不放这里：内容列只有 668px，五格会挤成 3+2，改在下面单独一条引导，
// 位置也更对——它是"还没立项的人"该看到的第一个东西。
// 图标用自绘乡土线稿（fieldIcons.js），与底部导航同一套——脸面要成套。
import { ArchiveBook, VillageBoard, TeamFlags, LetterPost, MentorPath } from '../../components/ui/fieldIcons.js'
const quickEntries = ref([
  { title: '实践档案', desc: '前人趟过的路，都留着脚印', path: '/practices', icon: ArchiveBook },
  { title: '乡约', desc: '村里发榜，等一支队伍来揭', path: '/demands', icon: VillageBoard },
  { title: '组队大厅', desc: '同路人聚齐，荒地也成田', path: '/teams', icon: TeamFlags },
  { title: '交流社区', desc: '跌过的跤，说与后来人听', path: '/forum', icon: LetterPost }
])
</script>

<template>
  <div>
    <!-- iOS 添加到主屏幕引导：只在 iOS Safari 且未安装为应用时出现。
         原来是无条件显示——Windows 用户看到"iOS 用户"四个字，第一印象直接打折。 -->
    <div v-if="iosBanner" class="ios-banner">
      <p>在 Safari 中点「分享 → 添加到主屏幕」，即可全屏使用并支持弱网离线补发。</p>
      <button class="ios-close" aria-label="关闭提示" @click="dismissIos"><X :size="15" /></button>
    </div>

    <!-- Hero 区：全国平台定位（不写单一团队/单站文案——种子团队内容只在列表自然出现） -->
    <section class="hero">
      <!-- 四季首屏图：按月份换景。
           先导图立刻可见（0.3KB 内联，不产生请求），真图 onload 后淡入——首屏不会出现空底色。
           <picture> 让支持 webp 的浏览器走 800w/1600w 两档，老环境退回 1600w jpg。 -->
      <div class="hero-lqip" :style="{ backgroundImage: `url('${heroLqip}')` }" aria-hidden="true"></div>
      <picture class="hero-bg">
        <source type="image/avif" :srcset="heroAvifSrcset" sizes="100vw" />
        <source type="image/webp" :srcset="heroWebpSrcset" sizes="100vw" />
        <img
          ref="heroImgEl"
          :src="heroJpg"
          alt=""
          fetchpriority="high"
          decoding="async"
          :class="{ 'is-ready': heroLoaded }"
          @load="heroLoaded = true"
        />
      </picture>
      <div class="container hero-inner">
        <p class="hero-eyebrow">大学生三下乡实践交流平台</p>
        <p class="hero-pilot">校内试点 · 尚未完成 ICP/公安备案</p>
        <h1 class="hero-title">把走过的路，<br />变成后来人的地图</h1>
        <p v-if="whisper" class="hero-whisper">{{ whisper }}</p>
        <p class="hero-slogan">
          找队友<i class="sep">·</i>找项目<i class="sep">·</i>找往届做法
        </p>
        <div class="hero-actions">
          <router-link to="/teams/new" class="hero-cta">创建队伍</router-link>
          <router-link to="/demands" class="hero-cta-quiet">找项目</router-link>
          <router-link to="/practices" class="hero-link">看往届档案<ArrowRight :size="14" /></router-link>
        </div>

        <!-- 内容量：不做三个白盒子抢戏，收进 Hero 底部一条数据带 -->
        <dl class="hero-stats" aria-label="平台内容量" :aria-busy="loading">
          <div class="hs">
            <dt>实践档案</dt>
            <dd>
              <span v-if="loading" class="stat-skeleton" aria-hidden="true"></span>
              <template v-else><span class="stat-value">{{ shown.practices }}</span><i>篇</i></template>
            </dd>
          </div>
          <div class="hs">
            <dt>实践动态</dt>
            <dd>
              <span v-if="loading" class="stat-skeleton" aria-hidden="true"></span>
              <template v-else><span class="stat-value">{{ shown.articles }}</span><i>篇</i></template>
            </dd>
          </div>
          <div class="hs">
            <dt>展厅照片</dt>
            <dd>
              <span v-if="loading" class="stat-skeleton" aria-hidden="true"></span>
              <template v-else><span class="stat-value">{{ shown.gallery }}</span><i>张</i></template>
            </dd>
          </div>
          <div class="hs">
            <dt>资料模板</dt>
            <dd>
              <span v-if="loading" class="stat-skeleton" aria-hidden="true"></span>
              <template v-else><span class="stat-value">{{ shown.resources }}</span><i>份</i></template>
            </dd>
          </div>
        </dl>
      </div>
    </section>

    <!-- 校内试点提示：试运行阶段最需要说清的三件事——服务范围、账号边界、内容边界。
         放在 Hero 之后第一屏内，不用弹窗，避免吓人；一段话能扫完。 -->
    <section class="container pilot" aria-labelledby="pilot-title">
      <span class="pilot-badge">校内试点</span>
      <div class="pilot-main">
        <h2 id="pilot-title">平台正在试运行，仅面向本校及合作院校师生开放</h2>
        <ul class="pilot-points">
          <li><b>服务范围</b>本校及合作院校师生；账号由发起人邀请开通，仅限本人使用。</li>
          <li><b>账号边界</b>建队、发需求需完成校园认证；认证材料只用于身份核验，不会公开展示。</li>
          <li><b>内容边界</b>发布采用先发后审 + 敏感词前置 + 举报下架；请勿发布他人隐私、未授权肖像或虚假招募，违规内容会下架并留痕。</li>
        </ul>
      </div>
    </section>

    <!-- 你附近正在发生：地理定位推荐（隐私优先，位置不出设备）；
         放在统计条之后：stats-bar 有 -32px 负边距贴着 Hero，插在前面会被压住 -->
    <section class="container section">
      <NearbySection />
    </section>

    <!-- 还没参加的人该看到的第一条：先给一张从 0 到出发的路线图 -->
    <section class="container section" style="margin-top: 26px">
      <router-link to="/newcomer" class="start-strip">
        <span class="ss-ic"><Sprout :size="18" /></span>
        <span class="ss-main">
          <b>第一次参加？先看新人专区</b>
          <i class="ss-sub">
            <span>报名找谁</span>
            <span>完整流程</span>
            <span>费用预算</span>
            <span>分工与当地对接</span>
            <span>交通 / 药箱 / 安全</span>
          </i>
        </span>
        <ArrowRight :size="16" class="ss-arrow" />
      </router-link>
      <p class="start-alt">
        已经组队、准备写申报书？<router-link to="/guide">直接看立项指南 →</router-link>
        <span class="start-alt-sep" aria-hidden="true">·</span>
        第一次用平台？<router-link to="/help">看帮助与资源 →</router-link>
      </p>
    </section>

    <!-- 快捷入口：移动端横向滑动卡片流 -->
    <section class="container section">
      <h2>快捷入口</h2>
      <div class="entry-rail">
        <router-link
          v-for="(e, i) in quickEntries"
          :key="e.title"
          :to="e.path"
          class="card entry-card u-lift"
          v-reveal="{ delay: i * 60 }"
        >
          <span class="entry-icon"><component :is="e.icon" :size="17" /></span>
          <div class="entry-title">{{ e.title }}</div>
          <div class="entry-desc">{{ e.desc }}</div>
        </router-link>
      </div>
    </section>

    <!-- 三方平台的两条机构入口：村委发需求、老师入驻。
         大学生动线在上面四张卡，这里是另外两端的门——
         让打开 APP 的人第一屏就知道这不只是个学生论坛。 -->
    <section class="container section">
      <div class="org-banner">
        <router-link to="/demands/new" class="org-item">
          <span class="org-icon"><VillageBoard :size="20" /></span>
          <span class="org-body">
            <b>村委 / 乡政府 · 乡约</b>
            <span>村里要人干活？发一条需求，全国队伍看得见</span>
          </span>
        </router-link>
        <router-link to="/mentors/apply" class="org-item">
          <span class="org-icon t"><MentorPath :size="20" /></span>
          <span class="org-body">
            <b>老师 / 团委 · 师者同行</b>
            <span>入驻后实时掌握学生队伍去向、安全与成果</span>
          </span>
        </router-link>
      </div>
    </section>

    <!-- 最新实践动态 -->
    <section class="container section">
      <div class="section-head">
        <h2>最新实践动态</h2>
        <router-link to="/articles">查看全部 →</router-link>
      </div>
      <div v-if="loading" class="article-grid" aria-hidden="true">
        <div v-for="i in 3" :key="i" class="card article-skel">
          <Skeleton height="12px" width="40%" style="margin-bottom: 10px" />
          <Skeleton height="20px" style="margin-bottom: 10px" />
          <Skeleton :rows="2" height="12px" />
        </div>
      </div>
      <div v-else class="article-grid">
        <router-link
          v-for="(a, i) in latest"
          :key="a.id"
          :to="`/articles/${a.id}`"
          class="card article-card u-lift"
          v-reveal="{ delay: i * 70 }"
        >
          <div class="article-date">{{ a.date }}</div>
          <h3 class="article-title">{{ a.title }}</h3>
          <p class="article-summary">{{ a.summary }}</p>
          <span class="tag">{{ a.category }}</span>
        </router-link>
      </div>
    </section>

    <!-- 平台定位说明区 -->
    <section class="container section">
      <div class="card positioning">
        <h2>关于本平台</h2>
        <p>
          本平台是面向大学生暑期「三下乡」社会实践团队的公益交流阵地，
          坚持<b>公益定位、零成本试点</b>：不向学生与乡村组织收取任何费用，
          以轻量化技术方案运行，把资源真正留给田野。
        </p>
        <p>
          社区动态与回帖先发后审：发布后立即公开，靠敏感词前置、人工抽检和举报下架兜底，处置过程留痕；
          实践档案提交后进入审核队列、通过后展示；队伍资料与乡约需求发布后展示，并单独标注真实性核验状态。
          我们承诺保护采访对象隐私、对未成年人内容做脱敏处理，内容如有差错将及时更正删除。
        </p>
        <p>
          当前为校内试点版本，尚未完成 ICP 备案和公安联网备案，暂不面向校外公开推广。
        </p>
        <p>
          三下乡的参加形式各学院不同：有的由老师牵头建队、带队下乡，有的由学生自由组队。
          <b>今年具体怎么报名、什么时候截止、要交什么材料，请先问所在学院团委老师</b>，
          以学校和学院的正式通知为准。本平台只用于交流与经验分享，不是报名入口。
        </p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.ios-banner {
  display: flex;
  align-items: center;
  gap: 12px;
  background: #FBF4E6;
  border-bottom: 1px solid #EFE2C9;
  padding: 10px 16px;
  font-size: 12.5px;
  color: var(--ink-2);
}
.ios-banner p { flex: 1; margin: 0; }
.ios-close {
  border: none; background: none; cursor: pointer;
  font-size: 13px; color: var(--ink-4);
  min-width: 32px; min-height: 32px;
}

.hero {
  position: relative;
  overflow: hidden;
  color: #fff;
  padding: 76px 0 0;
  background: #16241B; /* 图未加载时的兜底色，取画面的深绿基调，避免白块 */
  isolation: isolate;
}
/* 先导图层：24px 的糊图铺满并放大，等真图淡入后它就被完全盖住。
   z-index -3 在 .hero-bg(-2) 之下、兜底底色 #16241B 之上。 */
.hero-lqip {
  position: absolute;
  inset: -6%;
  z-index: -3;
  background-position: center 58%;
  background-size: cover;
  background-repeat: no-repeat;
  filter: blur(16px) saturate(0.9);
  transform: scale(1.06);
  pointer-events: none;
}
/* 背景图单独一层，才能做极缓慢的「呼吸式推近」（Ken Burns）。
   幅度 6%、周期 26 秒——慢到几乎察觉不到在动，但静止截图与动态观感差别很大。
   具体图片由模板按季节注入，这里只负责材质与动效。 */
.hero-bg {
  position: absolute;
  inset: -3%;
  z-index: -2;
  display: block;
  margin: 0;
}
.hero-bg img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 58%;
  /* 真图到位前 opacity 0：只看到先导图，不会出现「半张图 + 半张糊图」的接缝 */
  opacity: 0;
  transition: opacity 420ms ease-out;
  animation: hero-drift 26s ease-in-out infinite alternate;
  will-change: transform, opacity;
  /* 降饱和压一点：让绿更沉、金更暖，和"乡土"两个字的调性才配 */
  filter: saturate(0.82) contrast(1.03) brightness(1.02);
}
.hero-bg img.is-ready { opacity: 1; }
/* 单向暗角：文字那边更暗、右侧透出画面。比"红绿双色平涂"高级，
   因为保留照片本身的信息，而不是把它糊成一块红布。 */
.hero::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  background:
    linear-gradient(100deg, rgba(13, 18, 13, 0.84) 0%, rgba(14, 19, 14, 0.64) 48%, rgba(13, 20, 14, 0.3) 100%),
    linear-gradient(180deg, rgba(13, 18, 13, 0.3) 0%, rgba(13, 18, 13, 0) 34%, rgba(13, 18, 13, 0.4) 100%);
}
@keyframes hero-drift {
  from { transform: scale(1) translate3d(0, 0, 0); }
  to { transform: scale(1.06) translate3d(-1.2%, -0.8%, 0); }
}
.hero-inner { position: relative; z-index: 2; }

/* 眉标：一个字距拉开的小字 + 细线，替代原来"又黄又粗"的胶囊标语 */
.hero-eyebrow {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 0 18px;
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.16em;
  color: rgba(255, 255, 255, 0.66);
  animation: mx-fade-up 520ms var(--ease-decelerate) both;
}
.hero-eyebrow::before {
  content: '';
  width: 6px;
  height: 6px;
  flex: none;
  background: var(--c-red);
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.35), 0 0 12px 2px rgba(200, 16, 46, 0.55);
}
.hero-eyebrow::after {
  content: '';
  width: 34px;
  height: 1px;
  flex: none;
  background: linear-gradient(90deg, rgba(255, 255, 255, 0.42), transparent);
}

.hero-pilot {
  display: inline-flex;
  align-items: center;
  margin: 0 0 10px;
  padding: 4px 9px;
  border: 1px solid rgba(255, 255, 255, 0.24);
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.16);
  color: rgba(255, 255, 255, 0.8);
  font-size: 11.5px;
  letter-spacing: 0.02em;
  animation: mx-fade-up 520ms var(--ease-decelerate) both;
}

/* 校内试点提示：首屏之后的第一块信息，用浅红边框而不是大红色块，醒目但不报警 */
.pilot {
  display: flex;
  gap: 14px;
  margin-top: 28px;
  padding: 18px 20px;
  border: 1px solid rgba(200, 16, 46, 0.22);
  border-radius: var(--radius, 14px);
  background: linear-gradient(180deg, var(--c-red-soft), var(--c-card));
  box-shadow: var(--shadow-xs, 0 1px 2px rgba(0, 0, 0, 0.03));
}
.pilot-badge {
  flex: none;
  align-self: flex-start;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--c-red);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.08em;
}
.pilot-main { min-width: 0; }
.pilot-main h2 {
  margin: 0 0 7px;
  font-size: 15px;
  line-height: 1.5;
  color: var(--ink-1);
  letter-spacing: 0;
}
.pilot-points {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 3px;
}
.pilot-points li {
  color: var(--ink-3);
  font-size: 13px;
  line-height: 1.7;
}
.pilot-points b {
  margin-right: 8px;
  color: var(--ink-1);
  font-weight: 600;
}

.hero-title {
  max-width: 14em;
  margin: 0 0 14px;
  color: #fff;
  font-size: var(--fs-hero);
  /* 宋体大字：行高必须放到 1.3 以上，否则上行的收笔会压到下行的字头；
     字距用正值，衬线末端需要呼吸。 */
  letter-spacing: 0.02em;
  line-height: 1.32;
  /* 双行文本在照片上，纯白会发飘：加一层极轻的暖色投影把它压住 */
  text-shadow: 0 1px 3px rgba(18, 12, 11, 0.42), 0 8px 32px rgba(18, 12, 11, 0.5);
  animation: mx-fade-up 520ms var(--ease-decelerate) 70ms both;
}
/* 四季低语：一句随季节换的小字，宋体、微金、弱存在感——
   它不解释功能，只负责让首屏有一点「人写的」气息 */
.hero-whisper {
  margin: -6px 0 14px;
  font-family: var(--font-display);
  font-size: 14px;
  letter-spacing: 0.14em;
  color: rgba(240, 194, 123, 0.78);
  animation: mx-fade-up 520ms var(--ease-decelerate) 100ms both;
}
.hero-slogan {
  margin: 0 0 30px;
  font-size: 14.5px;
  letter-spacing: 0.1em;
  color: rgba(255, 255, 255, 0.72);
  animation: mx-fade-up 520ms var(--ease-decelerate) 130ms both;
}
.hero-slogan .sep {
  color: var(--c-gold);
  margin: 0 2px;
  font-style: normal;
}

.hero-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  animation: mx-fade-up 520ms var(--ease-decelerate) 190ms both;
}

/* 主按钮用白底深字：在深色照片上对比最强，也避免"红底红字"糊成一片 */
.hero-cta {
  display: inline-flex;
  align-items: center;
  height: 46px;
  padding: 0 26px;
  border-radius: 10px;
  background: #fff;
  color: var(--ink-1);
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.01em;
  box-shadow: 0 10px 26px -12px rgba(0, 0, 0, 0.7);
  transition: transform 0.14s ease, box-shadow 0.2s ease, background 0.2s ease;
}
.hero-cta:hover { text-decoration: none; background: #FDFBF7; transform: translateY(-1px); }
.hero-cta:active { transform: translateY(0) scale(0.99); }

.hero-cta-quiet {
  display: inline-flex;
  align-items: center;
  height: 46px;
  padding: 0 22px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.26);
  color: #fff;
  font-size: 14.5px;
  font-weight: 500;
  background: rgba(255, 255, 255, 0.06);
  backdrop-filter: blur(6px);
  transition: background 0.2s ease, border-color 0.2s ease;
}
.hero-cta-quiet:hover {
  text-decoration: none;
  background: rgba(255, 255, 255, 0.13);
  border-color: rgba(255, 255, 255, 0.45);
}

/* 第三入口降级为文字链：三个同等分量的按钮 = 没有主次 */
.hero-link {
  height: 46px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 6px 0 10px;
  color: rgba(255, 255, 255, 0.76);
  font-size: 14px;
  border-bottom: 1px solid transparent;
  transition: color 0.2s ease, gap 0.2s ease;
}
.hero-link:hover {
  text-decoration: none;
  color: #fff;
  gap: 8px;
}

/* 数据带：一条发丝分隔线 + 三组等宽数字，比三个白卡片安静得多 */
.hero-stats {
  display: flex;
  align-items: stretch;
  gap: 0;
  margin: 52px 0 0;
  padding: 18px 0 22px;
  border-top: 1px solid rgba(255, 255, 255, 0.14);
  animation: mx-fade-up 520ms var(--ease-decelerate) 250ms both;
}
.hero-stats .hs {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column-reverse;
  gap: 1px;
  padding-right: 16px;
}
.hero-stats .hs + .hs { padding-left: 20px; border-left: 1px solid rgba(255, 255, 255, 0.10); }
.hero-stats dt {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.52);
  letter-spacing: 0.06em;
}
.hero-stats dd {
  margin: 0;
  display: flex;
  align-items: baseline;
  min-height: 32px;
  font-size: 27px;
  /* 数字用宋体：衬线数字有"印刷年代感"，比黑体数字更沉，
     也让这条数据带看起来像扉页上的统计，而不是后台看板的指标卡。 */
  font-family: var(--font-display);
  font-weight: 600;
  line-height: 1.2;
  color: #fff;
  letter-spacing: 0.02em;
  font-variant-numeric: tabular-nums lining-nums;
}
/* 首屏统计未就绪时给一条 shimmer，而不是一个"没加载出来"的破折号。
   宽度预留到三位数，数字落位后不推动右侧分隔线。 */
.stat-skeleton {
  align-self: center;
  width: 52px;
  height: 21px;
  border-radius: 3px;
  background: linear-gradient(
    90deg,
    rgba(255, 255, 255, 0.10) 25%,
    rgba(255, 255, 255, 0.22) 37%,
    rgba(255, 255, 255, 0.10) 63%
  );
  background-size: 400% 100%;
  animation: stat-shimmer 1.4s ease-in-out infinite;
}
.stat-value { animation: stat-arrive 420ms var(--ease-decelerate) both; }
@keyframes stat-shimmer {
  from { background-position: 100% 0; }
  to { background-position: 0 0; }
}
@keyframes stat-arrive {
  from { opacity: 0; transform: translateY(5px); }
  to { opacity: 1; transform: none; }
}
@media (prefers-reduced-motion: reduce) {
  .stat-skeleton, .stat-value { animation: none; }
}
.hero-stats dd i {
  font-style: normal;
  font-size: 12px;
  font-weight: 400;
  color: rgba(255, 255, 255, 0.48);
  margin-left: 3px;
}

.section { margin-top: 40px; }
.section-head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 16px; }
.section-head h2, .section h2 { font-size: var(--fs-title); letter-spacing: -0.01em; }
.section-head a { font-size: 13px; color: var(--ink-3); }
.section-head a:hover { color: var(--c-red); text-decoration: none; }

/* 横向滑动卡片流（移动原生手感） */
.entry-rail {
  display: flex;
  gap: 12px;
  overflow-x: auto;
  padding-bottom: 8px;
  scroll-snap-type: x mandatory;
  -webkit-overflow-scrolling: touch;
}
.entry-card {
  flex: 0 0 62%;
  scroll-snap-align: start;
  color: var(--c-text);
  padding: 16px;
}
.entry-card:hover { text-decoration: none; border-color: var(--ink-5); box-shadow: var(--shadow-sm); }
.entry-icon {
  display: inline-grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: var(--r-sm);
  background: var(--c-fill);
  color: var(--ink-2);
  margin-bottom: 10px;
}
.entry-title { font-size: 15px; font-weight: 600; color: var(--c-text); letter-spacing: -0.01em; }
.entry-desc { font-size: 12.5px; color: var(--ink-4); margin-top: 3px; line-height: 1.5; }

/* 立项指南引导条：一条就能放下的事，不占一整格卡片 */
.start-strip {
  display: flex; align-items: center; gap: 12px;
  padding: 14px 16px; border-radius: var(--r-md, 12px);
  background: linear-gradient(100deg, rgba(200, 16, 46, .06), rgba(180, 130, 40, .05));
  border: 1px solid var(--c-line);
  color: var(--c-text);
}
.start-strip:hover { text-decoration: none; border-color: rgba(200, 16, 46, .35); }
.ss-ic {
  display: grid; place-items: center; width: 34px; height: 34px; flex: none;
  border-radius: 10px; background: var(--c-card); color: var(--c-red);
  border: 1px solid var(--c-line);
}
.ss-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ss-main b { font-size: 14.5px; font-weight: 600; letter-spacing: -0.01em; }
/* 四个词用间距分组，不用「·」：窄屏换行时行首挂一个点很难看 */
.ss-sub {
  display: flex; flex-wrap: wrap; column-gap: 14px; row-gap: 1px;
  font-style: normal; font-size: 12.5px; color: var(--ink-3); line-height: 1.5;
}
.ss-arrow { flex: none; color: var(--c-red); }
.start-alt {
  margin: 7px 2px 0; font-size: 12px; color: var(--ink-4); line-height: 1.6;
}
.start-alt a { color: var(--c-red); font-weight: 500; }
.start-alt-sep { margin: 0 7px; color: var(--ink-4); }

.article-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(var(--grid-min, 240px), 1fr)); gap: 14px; }
.article-card { color: var(--c-text); display: block; transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease; }
.article-card:hover {
  text-decoration: none;
  border-color: var(--ink-5);
  transform: translateY(-2px);
  box-shadow: var(--shadow-md);
}
.article-date { font-size: 11.5px; color: var(--ink-4); letter-spacing: 0.02em; font-variant-numeric: tabular-nums; }
.article-title { font-size: 16.5px; font-weight: 600; margin: 6px 0 8px; line-height: 1.45; letter-spacing: -0.012em; }
.article-summary {
  font-size: 13.5px;
  line-height: 1.7;
  color: var(--ink-3);
  margin: 0 0 12px;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.positioning p { font-size: 13.5px; color: var(--ink-3); line-height: 1.75; }

@media (min-width: 768px) {
  .hero { padding-top: 92px; }
  /* 内容列只有 ~668px，四格 flex 会掉成 3+1；改成 2×2 才对齐 */
  .entry-rail {
    display: grid; grid-template-columns: 1fr 1fr;
    overflow: visible; gap: 12px; padding-bottom: 0;
  }
  .entry-card { flex: none; }
}

/* 平板 768–1023 不该吃桌面端 92px 的顶栏留白，否则 Hero 整体下沉 */
@media (min-width: 768px) and (max-width: 1023px) {
  .hero { padding-top: 72px; }
}

@media (max-width: 520px) {
  .hero { padding-top: 58px; }
  .hero-title { font-size: 27px; letter-spacing: -0.018em; }
  .hero-slogan { font-size: 13px; margin-bottom: 24px; }
  .hero-actions { gap: 8px; }
  .hero-cta { height: 44px; padding: 0 22px; font-size: 14.5px; }
  .hero-cta-quiet { height: 44px; padding: 0 16px; font-size: 13.5px; }
  .hero-link { height: 44px; font-size: 13px; }
  .hero-stats { margin-top: 36px; padding: 14px 0 16px; }
  .hero-stats dd { font-size: 21px; }
  .hero-stats .hs { padding-right: 10px; }
  .hero-stats .hs + .hs { padding-left: 12px; }
}

/* 三方机构横幅：两张门牌并排（窄屏纵向），一眼知道平台不只是学生论坛 */
.org-banner { display: flex; gap: 12px; }
.org-item {
  flex: 1; display: flex; gap: 12px; align-items: flex-start;
  padding: 16px; border-radius: 14px; text-decoration: none;
  background: var(--c-card); border: 1px solid var(--c-line);
  transition: border-color 0.16s, transform 0.16s;
}
.org-item:hover { border-color: var(--c-red); transform: translateY(-2px); }
.org-icon {
  flex: none; width: 38px; height: 38px; border-radius: 10px;
  display: grid; place-items: center;
  background: color-mix(in srgb, var(--c-red) 10%, transparent); color: var(--c-red);
}
.org-icon.t { background: color-mix(in srgb, var(--c-green) 12%, transparent); color: var(--c-green); }
.org-body { display: flex; flex-direction: column; gap: 3px; }
.org-body b { font-size: 14.5px; color: var(--c-text); }
.org-body span { font-size: 12.5px; color: var(--c-text-soft); line-height: 1.5; }
@media (max-width: 640px) { .org-banner { flex-direction: column; } }
@media (max-width: 640px) {
  .pilot { flex-direction: column; gap: 9px; padding: 16px; }
  .pilot-badge { align-self: flex-start; }
}

</style>
