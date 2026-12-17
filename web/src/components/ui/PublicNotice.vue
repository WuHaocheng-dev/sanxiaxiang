<script setup>
/**
 * 开站告示：公益属性 + 三下乡参加形式
 * ------------------------------------------------------------------
 * 为什么单独做：
 *   1. 这是平台的「身份说明」，不是更新日志，也不该埋在页脚；
 *   2. 每年各学院的组织方式会变（老师带队 / 学生自由组队），
 *      新生最容易被「网上报名」误导，开站必须先说清楚「去问团委老师」；
 *   3. 只首次自动弹一次，关闭后可从页脚「平台说明」随时再看，
 *      不做每次刷新都拦人的广告。
 */
import { ref, onMounted, onUnmounted, nextTick } from 'vue'
import { HeartHandshake, Users, Info, X } from 'lucide-vue-next'

const KEY = 'sx:public-notice-v1'
const open = ref(false)
const rootEl = ref(null)
let showTimer = null

function seen() {
  try { return localStorage.getItem(KEY) === '1' } catch { return false }
}

function markSeen() {
  try { localStorage.setItem(KEY, '1') } catch { /* 隐私模式下不持久化，不影响本次阅读 */ }
}

function focusCard() {
  nextTick(() => {
    // preventScroll：不让 focus 把正文滚动到第二块；每次打开都从顶部读起
    try { rootEl.value?.focus?.({ preventScroll: true }) } catch { rootEl.value?.focus?.() }
    const body = rootEl.value?.querySelector('.pn-body')
    if (body) body.scrollTop = 0
  })
}

function show() {
  open.value = true
  focusCard()
}

function close() {
  if (!open.value) return
  markSeen()
  open.value = false
  window.dispatchEvent(new Event('sx:notice-closed'))
}

function onKey(e) {
  if (open.value && e.key === 'Escape') close()
}

onMounted(() => {
  window.addEventListener('sx:show-notice', show)
  window.addEventListener('keydown', onKey)

  // 直接访问 /?notice=1 可以强制打开，便于分享「平台说明」或人工验收
  if (new URLSearchParams(location.search).get('notice') === '1') {
    show()
    return
  }

  // Playwright / 自动化环境不弹，避免挡住 E2E 的首屏点击
  if (navigator.webdriver) return
  if (seen()) return

  // 等开屏幕布退完再浮出；与 WelcomeIntro 的节奏保持一致
  const fast = document.documentElement.classList.contains('splash-fast')
  showTimer = setTimeout(show, fast ? 950 : 2250)
})

onUnmounted(() => {
  if (showTimer) clearTimeout(showTimer)
  window.removeEventListener('sx:show-notice', show)
  window.removeEventListener('keydown', onKey)
})
</script>

<template>
  <Transition name="pn">
    <div v-if="open" class="pn-mask" @click.self="close">
      <section
        ref="rootEl"
        class="pn"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pn-title"
        tabindex="-1"
      >
        <button class="pn-x" type="button" aria-label="关闭平台说明" @click="close">
          <X :size="16" />
        </button>

        <header class="pn-head">
          <span class="pn-seal" aria-hidden="true">告</span>
          <div>
            <p class="pn-kicker">平台说明 · 请先看两件事</p>
            <h2 id="pn-title">公益交流平台，不是报名入口</h2>
          </div>
        </header>

        <div class="pn-body">
          <section class="pn-block">
            <h3><HeartHandshake :size="17" />公益网站</h3>
            <p>
              本平台由大学生志愿者运营，是公益性质的三下乡实践交流平台。
              <b>不向学生、团队或乡村收取任何费用</b>，也没有付费报名、付费推荐或代办服务。
            </p>
          </section>

          <section class="pn-block">
            <h3><Users :size="17" />三下乡怎么参加</h3>
            <p>
              各学院组织方式不一样：<b>有的由老师牵头组建队伍、带队下乡；有的由学生自由组队，再联系指导老师。</b>
            </p>
            <p>
              今年你们学院具体是哪种形式、怎么报名、什么时候截止、要交什么材料，
              <b>请先问所在学院团委老师</b>，以学校和学院的正式通知为准。
            </p>
          </section>

          <p class="pn-note">
            <Info :size="15" />
            <span>本平台只用于团队之间的交流、经验分享和资料参考，不是三下乡报名入口，也不替代团委的立项、审批、评优、保险和经费安排。</span>
          </p>

          <router-link class="pn-more" to="/newcomer" @click="close">
            第一次参加？去「新人专区」看流程、费用、分工和行前准备
            <span aria-hidden="true">→</span>
          </router-link>
        </div>

        <footer class="pn-foot">
          <span>关闭后可在页脚「平台说明」再次查看</span>
          <button class="pn-ok" type="button" @click="close">我知道了</button>
        </footer>
      </section>
    </div>
  </Transition>
</template>

<style scoped>
.pn-mask {
  position: fixed;
  inset: 0;
  z-index: 920;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding: 16px 14px calc(18px + env(safe-area-inset-bottom));
  background: rgba(24, 20, 16, 0.46);
  backdrop-filter: blur(3px);
}
.pn {
  position: relative;
  width: min(480px, 100%);
  max-height: min(86vh, 720px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--c-card, #FFFDF8);
  border: 1px solid var(--c-line, #E6DED0);
  border-radius: var(--r-xl, 24px);
  padding: 22px 22px 16px;
  box-shadow: 0 30px 80px -20px rgba(24, 20, 16, 0.55);
  color: var(--c-text, #1C1A17);
  outline: none;
}
.pn-x {
  position: absolute;
  top: 12px;
  right: 12px;
  width: 32px;
  height: 32px;
  display: grid;
  place-items: center;
  border-radius: 8px;
  color: var(--c-text-mute, #918A7E);
  background: transparent;
  border: 0;
  padding: 0;
  cursor: pointer;
}
.pn-x:hover { background: rgba(28, 25, 20, 0.05); color: var(--c-text, #1C1A17); }

.pn-head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding-right: 28px;
  flex: none;
}
.pn-seal {
  flex: none;
  width: 42px;
  height: 42px;
  display: grid;
  place-items: center;
  border: 1.5px solid var(--c-red, #C8102E);
  border-radius: 8px;
  color: var(--c-red, #C8102E);
  font-family: var(--font-display, Georgia, serif);
  font-size: 23px;
  font-weight: 600;
  line-height: 1;
  transform: rotate(-2deg);
  box-shadow: inset 0 0 0 3px rgba(200, 16, 46, 0.06);
}
.pn-kicker {
  margin: 0 0 3px;
  font-size: 11.5px;
  letter-spacing: 0.12em;
  color: var(--c-text-mute, #918A7E);
}
.pn-head h2 {
  margin: 0;
  font-family: var(--font-display, Georgia, serif);
  font-size: clamp(20px, 5.2vw, 24px);
  font-weight: 600;
  line-height: 1.35;
  letter-spacing: 0.01em;
}

.pn-body {
  margin-top: 18px;
  display: grid;
  gap: 12px;
  min-height: 0;
  overflow-y: auto;
  padding-right: 3px;
  overscroll-behavior: contain;
}
.pn-block {
  padding: 14px 14px 13px;
  border: 1px solid var(--c-line-soft, #EFE8DA);
  border-radius: var(--r-md, 12px);
  background: rgba(247, 243, 234, 0.55);
}
.pn-block h3 {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 7px;
  font-size: 14.5px;
  font-weight: 700;
  color: var(--c-red, #C8102E);
}
.pn-block p {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.75;
  color: var(--ink-2, #423C35);
}
.pn-block p + p { margin-top: 7px; }
.pn-block b { color: var(--c-text, #1C1A17); }

.pn-note {
  display: flex;
  align-items: flex-start;
  gap: 7px;
  margin: 0;
  padding: 10px 12px;
  border-left: 3px solid var(--c-gold, #B5822F);
  border-radius: 0 var(--r-sm, 8px) var(--r-sm, 8px) 0;
  background: rgba(181, 130, 47, 0.07);
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--c-text-soft, #675F55);
}
.pn-note svg { flex: none; margin-top: 2px; color: var(--c-gold, #B5822F); }
.pn-more {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 11px;
  border: 1px dashed rgba(200, 16, 46, 0.28);
  border-radius: var(--r-sm, 8px);
  color: var(--c-red, #C8102E);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.55;
  text-decoration: none;
  background: rgba(200, 16, 46, 0.035);
}
.pn-more:hover { background: rgba(200, 16, 46, 0.06); text-decoration: none; }

.pn-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 16px;
  flex: none;
}
.pn-foot > span {
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--c-text-mute, #918A7E);
}
.pn-ok {
  flex: none;
  min-height: 42px;
  padding: 0 22px;
  border: 0;
  border-radius: 999px;
  background: var(--c-red, #C8102E);
  color: #fff;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.03em;
  box-shadow: 0 8px 20px -8px rgba(200, 16, 46, 0.65);
  cursor: pointer;
  transition: background 160ms, transform 120ms;
}
.pn-ok:hover { background: var(--c-red-dark, #A50B24); }
.pn-ok:active { transform: scale(0.98); }

.pn-enter-active { transition: opacity 240ms ease, transform 300ms cubic-bezier(0.22, 1, 0.36, 1); }
.pn-leave-active { transition: opacity 180ms ease; }
.pn-enter-from { opacity: 0; }
.pn-enter-from .pn { transform: translateY(18px); }
.pn-leave-to { opacity: 0; }

@media (min-width: 640px) {
  .pn-mask { align-items: center; padding-bottom: 16px; }
}
@media (max-width: 420px) {
  .pn { padding: 18px 16px 14px; }
  .pn-foot { align-items: flex-end; }
  .pn-foot > span { max-width: 10em; }
}
@media (prefers-reduced-motion: reduce) {
  .pn-enter-active, .pn-leave-active { transition: none; }
}
</style>
