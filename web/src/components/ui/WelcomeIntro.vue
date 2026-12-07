<script setup>
/**
 * 首次进入的三屏引导（Welcome Intro）
 * ------------------------------------------------------------------
 * 为什么需要它：开屏动画只解决「有没有仪式感」，不解决「用户第一眼看不懂这是干什么的」。
 * 三屏各承担一个认知任务，顺序是刻意的：
 *   ① 我能在这里做什么  → ② 为什么我敢发/敢看（安全） → ③ 从哪儿开始（和我有关）
 * 第二屏放在「安全」而不是最后，是因为三下乡内容涉及未成年人、支教对象、真实联系方式，
 * 「动态先发后审、档案审核后展示」必须是用户理解产品的前提，不是补充条款。
 *
 * 交互约定：
 *   - 左右滑动 / 键盘方向键 / 圆点 / 下一步，四种方式都能翻页（别只做按钮）
 *   - 「跳过」始终可见且不被弱化：强迫看完的引导等于广告
 *   - 只在首次进入显示；自动化环境（navigator.webdriver）不弹，避免拦截 E2E 点击
 */
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { ArrowRight, ShieldCheck, MapPin, X } from 'lucide-vue-next'
import BrandLogo from '../BrandLogo.vue'

const KEY = 'sx:welcome-v1'
const open = ref(false)
const index = ref(0)
const dir = ref(1)
const rootEl = ref(null)

const SLIDES = [
  {
    tag: '一个地方，收好所有实践',
    title: '把一次下乡，\n变成可复用的经验',
    desc: '调研纪实、成果影像、可下载的资料模板——不是发完就沉底的朋友圈，是下一次队伍能直接接着用的档案。',
    points: ['实践档案：从筹备到复盘全流程留痕', '经验广场：踩过的坑有人替你标出来', '成果展厅：田间课堂与团队风采'],
    art: 'archive'
  },
  {
    tag: '两类内容 · 两种节奏',
    title: '动态先发后审，\n档案审核后展示',
    desc: '社区动态发布后立即公开，靠敏感词前置、人工抽检和举报下架兜底；实践档案经志愿者核对后再展示。',
    points: ['动态：敏感词前置 + 举报下架', '档案：审核通过后公开展示', '队伍 / 乡约：发布后展示，单独核验'],
    art: 'shield'
  },
  {
    tag: '和你所在的地方有关',
    title: '从你脚下这片土地，\n开始找机会',
    desc: '按省份推荐周边的实践点、队伍与指导老师。位置只精确到省，随时可以在设置里关闭。',
    points: ['附近实践：本省正在招募的队伍', '经验对齐：同区域的气候、作物、政策', '随时可关：不采集精确坐标'],
    art: 'map'
  }
]

const cur = computed(() => SLIDES[index.value])
const isLast = computed(() => index.value === SLIDES.length - 1)

function shouldShow() {
  try {
    if (localStorage.getItem(KEY)) return false
  } catch { /* 隐私模式下 storage 不可用：不弹，宁可少一次引导 */ return false }
  return true
}

function finish() {
  try { localStorage.setItem(KEY, '1') } catch { /* 忽略 */ }
  open.value = false
}

function next() {
  if (isLast.value) return finish()
  dir.value = 1
  index.value += 1
}
function prev() {
  if (index.value === 0) return
  dir.value = -1
  index.value -= 1
}
function go(i) {
  if (i === index.value) return
  dir.value = i > index.value ? 1 : -1
  index.value = i
}

/* 触摸滑动：阈值 46px，纵向位移大于横向时不抢（避免和页面纵向滚动打架） */
let sx = 0
let sy = 0
let tracking = false
function onTouchStart(e) {
  const t = e.touches[0]
  sx = t.clientX
  sy = t.clientY
  tracking = true
}
function onTouchEnd(e) {
  if (!tracking) return
  tracking = false
  const t = e.changedTouches[0]
  const dx = t.clientX - sx
  const dy = t.clientY - sy
  if (Math.abs(dx) < 46 || Math.abs(dx) < Math.abs(dy)) return
  dx < 0 ? next() : prev()
}
function onKey(e) {
  if (!open.value) return
  if (e.key === 'ArrowRight') { e.preventDefault(); next() }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); prev() }
  else if (e.key === 'Escape') finish()
}

let showTimer = null
function replay() {
  index.value = 0
  dir.value = 1
  open.value = true
  nextTick(() => rootEl.value?.focus?.())
}
onMounted(() => {
  // 重播通道：个人中心「新手引导」入口会派发这个事件。
  // 引导只该在首次自动出现一次，但要允许用户主动再看。
  window.addEventListener('sx:show-welcome', replay)
  if (navigator.webdriver) return
  if (!shouldShow()) return
  // 等开屏幕布退完再浮出，否则两层全屏会叠在一起
  const fast = document.documentElement.classList.contains('splash-fast')
  showTimer = setTimeout(async () => {
    open.value = true
    await nextTick()
    rootEl.value?.focus?.()
  }, fast ? 900 : 2150)
  window.addEventListener('keydown', onKey)
})
onUnmounted(() => {
  if (showTimer) clearTimeout(showTimer)
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('sx:show-welcome', replay)
})
</script>

<template>
  <transition name="wl">
    <div
      v-if="open"
      ref="rootEl"
      class="welcome"
      role="dialog"
      aria-modal="true"
      aria-label="产品介绍"
      tabindex="-1"
      @touchstart.passive="onTouchStart"
      @touchend.passive="onTouchEnd"
    >
      <div class="wl-aura" aria-hidden="true"></div>

      <header class="wl-head">
        <span class="wl-brand">
          <BrandLogo :size="26" />
          <b>乡土青行</b>
        </span>
        <button class="wl-skip" type="button" @click="finish">
          跳过<X :size="14" />
        </button>
      </header>

      <div class="wl-body">
        <transition :name="dir > 0 ? 'wl-next' : 'wl-prev'" mode="out-in">
          <section :key="index" class="wl-slide">
            <div class="wl-art" aria-hidden="true">
              <!-- ① 档案：三张错落的卡片 -->
              <svg v-if="cur.art === 'archive'" viewBox="0 0 200 140">
                <rect x="34" y="30" width="112" height="74" rx="10" fill="#fff" opacity="0.14" />
                <rect x="44" y="40" width="112" height="74" rx="10" fill="#fff" opacity="0.2" />
                <rect x="54" y="50" width="112" height="74" rx="10" fill="#FAF7F2" />
                <rect x="68" y="66" width="56" height="6" rx="3" fill="#C8102E" opacity="0.85" />
                <rect x="68" y="80" width="84" height="5" rx="2.5" fill="#2B2B2B" opacity="0.28" />
                <rect x="68" y="92" width="66" height="5" rx="2.5" fill="#2B2B2B" opacity="0.18" />
                <circle cx="72" cy="110" r="6" fill="#E8A33D" opacity="0.9" />
                <rect x="84" y="107" width="30" height="5" rx="2.5" fill="#2B2B2B" opacity="0.15" />
              </svg>

              <!-- ② 盾牌：勾 + 双向扫描 -->
              <svg v-else-if="cur.art === 'shield'" viewBox="0 0 200 140">
                <path d="M100 22 L142 38 V74c0 22-18 38-42 46-24-8-42-24-42-46V38Z" fill="#fff" opacity="0.16" />
                <path d="M100 32 L132 44.5 V74c0 17-14 29-32 35.5C82 103 68 91 68 74V44.5Z" fill="#FAF7F2" />
                <path d="M86 74 l10.5 10.5 L118 62" fill="none" stroke="#2E5A43" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" />
                <circle cx="100" cy="74" r="56" fill="none" stroke="#E8A33D" stroke-opacity="0.45" stroke-width="1.5" stroke-dasharray="5 9" />
              </svg>

              <!-- ③ 地图：定位点 + 涟漪 + 路线 -->
              <svg v-else viewBox="0 0 200 140">
                <path d="M28 108 C58 84 62 60 92 58 C124 56 132 92 172 82" fill="none" stroke="#FAF7F2" stroke-opacity="0.35" stroke-width="2" stroke-dasharray="6 8" stroke-linecap="round" />
                <circle cx="100" cy="70" r="34" fill="none" stroke="#E8A33D" stroke-opacity="0.28" stroke-width="1.5" />
                <circle cx="100" cy="70" r="22" fill="none" stroke="#E8A33D" stroke-opacity="0.5" stroke-width="1.5" />
                <path d="M100 44 c-11 0 -20 9 -20 20 0 15 20 34 20 34s20-19 20-34c0-11-9-20-20-20z" fill="#FAF7F2" />
                <circle cx="100" cy="64" r="7.5" fill="#C8102E" />
                <circle cx="158" cy="48" r="4" fill="#E8A33D" />
                <circle cx="46" cy="94" r="3" fill="#E8A33D" opacity="0.75" />
              </svg>
            </div>

            <p class="wl-tag">{{ cur.tag }}</p>
            <h2 class="wl-title">{{ cur.title }}</h2>
            <p class="wl-desc">{{ cur.desc }}</p>

            <ul class="wl-points">
              <li v-for="(p, i) in cur.points" :key="p" :style="{ animationDelay: `${120 + i * 90}ms` }">
                <span class="wl-tick">
                  <ShieldCheck v-if="index === 1" :size="12" />
                  <MapPin v-else-if="index === 2" :size="12" />
                  <b v-else>·</b>
                </span>{{ p }}
              </li>
            </ul>
          </section>
        </transition>
      </div>

      <footer class="wl-foot">
        <p v-if="isLast" class="wl-replay-hint">以后想随时回看，来「我的 → 新手引导」</p>
        <div class="wl-dots" role="tablist" aria-label="引导页码">
          <button
            v-for="(s, i) in SLIDES"
            :key="s.tag"
            type="button"
            class="wl-dot"
            :class="{ on: i === index }"
            :aria-label="`第 ${i + 1} 屏`"
            :aria-selected="i === index"
            role="tab"
            @click="go(i)"
          ></button>
        </div>
        <button class="wl-go" type="button" @click="next">
          <span>{{ isLast ? '开始探索' : '下一步' }}</span>
          <ArrowRight :size="17" />
        </button>
      </footer>
    </div>
  </transition>
</template>

<style scoped>
.welcome {
  position: fixed;
  inset: 0;
  z-index: 600;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: radial-gradient(120% 90% at 50% 0%, #C8102E 0%, #A50D25 55%, #7E0819 100%);
  color: #FAF7F2;
  padding: calc(14px + env(safe-area-inset-top)) 0 calc(18px + env(safe-area-inset-bottom));
  outline: none;
}
.wl-aura {
  position: absolute;
  left: 50%;
  top: 6%;
  width: 120vmax;
  height: 120vmax;
  margin-left: -60vmax;
  background: radial-gradient(circle, rgba(232, 163, 61, 0.16) 0%, rgba(232, 163, 61, 0) 55%);
  pointer-events: none;
  animation: wl-breathe 7s var(--ease-standard) infinite;
}
@keyframes wl-breathe {
  0%, 100% { transform: scale(1); opacity: 0.85; }
  50% { transform: scale(1.08); opacity: 1; }
}

.wl-head {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 18px;
}
.wl-brand { display: inline-flex; align-items: center; gap: 8px; }
.wl-brand b { font-size: 14px; font-weight: 700; letter-spacing: 0.02em; }
.wl-skip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-height: 40px;
  padding: 0 12px;
  background: rgba(255, 255, 255, 0.1);
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 999px;
  color: rgba(250, 247, 242, 0.9);
  font-size: 13px;
  cursor: pointer;
  transition: background var(--dur-2) var(--ease-standard);
}
.wl-skip:hover { background: rgba(255, 255, 255, 0.18); }

.wl-body {
  position: relative;
  z-index: 2;
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 0;
}
.wl-slide {
  width: min(560px, 100%);
  padding: 0 28px;
  text-align: center;
}

.wl-art { display: flex; justify-content: center; margin-bottom: 16px; }
.wl-art svg {
  width: 216px;
  height: 151px;
  filter: drop-shadow(0 14px 30px rgba(90, 4, 16, 0.34));
}
@media (max-height: 720px) {
  .wl-art svg { width: 168px; height: 118px; }
  .wl-art { margin-bottom: 8px; }
}

.wl-tag {
  margin: 6px 0 10px;
  font-size: 11.5px;
  letter-spacing: 0.18em;
  text-indent: 0.18em;
  color: #F0C27B;
  text-transform: none;
}
.wl-title {
  margin: 0 0 12px;
  font-size: clamp(22px, 5.4vw, 29px);
  line-height: 1.38;
  font-weight: 800;
  letter-spacing: 0.01em;
  white-space: pre-line;
}
.wl-desc {
  margin: 0 auto 18px;
  max-width: 30em;
  font-size: 14px;
  line-height: 1.75;
  color: rgba(250, 247, 242, 0.76);
}

.wl-points {
  list-style: none;
  margin: 0 auto;
  padding: 0;
  max-width: 30em;
  display: flex;
  flex-direction: column;
  gap: 8px;
  text-align: left;
}
.wl-points li {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 13px;
  line-height: 1.6;
  color: rgba(250, 247, 242, 0.86);
  animation: wl-item var(--dur-3) var(--ease-decelerate) both;
}
@keyframes wl-item {
  from { opacity: 0; transform: translate3d(0, 6px, 0); }
  to { opacity: 1; transform: none; }
}
.wl-tick {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  margin-top: 2px;
  border-radius: 50%;
  background: rgba(232, 163, 61, 0.22);
  color: #F0C27B;
  font-size: 12px;
}
.wl-tick b { font-weight: 900; line-height: 1; }

.wl-foot {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  padding: 0 24px;
}
.wl-dots { display: flex; gap: 7px; }
.wl-replay-hint {
  margin: 0;
  font-size: 11.5px;
  letter-spacing: 0.06em;
  color: rgba(250, 247, 242, 0.55);
}
.wl-dot {
  width: 7px;
  height: 7px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: rgba(250, 247, 242, 0.3);
  cursor: pointer;
  transition: width var(--dur-3) var(--ease-spring), background var(--dur-2) var(--ease-standard);
}
.wl-dot.on { width: 22px; background: #E8A33D; }

.wl-go {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: min(320px, 100%);
  min-height: 50px;
  border: none;
  border-radius: 999px;
  background: #FAF7F2;
  color: #9E0B23;
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 0.04em;
  cursor: pointer;
  box-shadow: 0 10px 26px rgba(90, 4, 16, 0.32);
  transition: transform var(--dur-2) var(--ease-spring), box-shadow var(--dur-2) var(--ease-standard);
}
.wl-go:hover { transform: translateY(-1px); box-shadow: 0 14px 32px rgba(90, 4, 16, 0.38); }
.wl-go:active { transform: scale(0.975); }

/* ---------- 翻页转场：横向位移 + 淡入，方向跟随操作 ---------- */
.wl-next-enter-active { transition: opacity 260ms var(--ease-decelerate), transform 320ms var(--ease-decelerate); }
.wl-next-leave-active { transition: opacity 140ms var(--ease-accelerate), transform 180ms var(--ease-accelerate); }
.wl-next-enter-from { opacity: 0; transform: translate3d(34px, 0, 0); }
.wl-next-leave-to { opacity: 0; transform: translate3d(-20px, 0, 0); }

.wl-prev-enter-active { transition: opacity 260ms var(--ease-decelerate), transform 320ms var(--ease-decelerate); }
.wl-prev-leave-active { transition: opacity 140ms var(--ease-accelerate), transform 180ms var(--ease-accelerate); }
.wl-prev-enter-from { opacity: 0; transform: translate3d(-34px, 0, 0); }
.wl-prev-leave-to { opacity: 0; transform: translate3d(20px, 0, 0); }

/* 整层浮出：与开屏「上提揭幕」方向相反，形成一收一放 */
.wl-enter-active { transition: opacity 420ms var(--ease-standard), transform 480ms var(--ease-decelerate); }
.wl-leave-active { transition: opacity 300ms var(--ease-accelerate), transform 340ms var(--ease-accelerate); }
.wl-enter-from { opacity: 0; transform: translate3d(0, 16px, 0); }
.wl-leave-to { opacity: 0; transform: translate3d(0, 10px, 0); }

@media (max-width: 420px) {
  .wl-desc { font-size: 13.5px; }
}

@media (prefers-reduced-motion: reduce) {
  .wl-aura { animation: none; }
  .wl-points li { animation: none; }
}
</style>
