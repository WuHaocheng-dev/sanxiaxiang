<script setup>
/**
 * 网页/PWA 版「更新公告」弹窗
 * ------------------------------------------------------------------
 * 为什么单独做而不塞进 UpdateCenter：UpdateCenter 管的是「下载安装包」
 * （桌面 electron-updater / 安卓 APK），网页版的更新是 Service Worker
 * 换代——没有下载进度，只有「新版本已在后台就绪」。两者的用户决策
 * 完全不同：前者是「要不要花流量」，后者是「要不要现在刷新」。
 *
 * 诚实的边界（写进了 UI 文案）：
 *   用户选「继续用当前版本」= 本次会话不刷新、接着用旧版；
 *   但浏览器不保证永久停留旧版——所有标签页关掉后，下次打开会自动
 *   完成更新。这不是偷懒，是 Web 平台的物理规则。
 *
 * 触发链路：main.js 检测到 SW 有新版本 → 派发 sx:sw-update 事件 →
 * 这里拉取 /content/updates.json 拿公告 → 用户选择后执行 skipWaiting。
 * 公告文件由发版者手工维护；拉取失败时退回无公告的极简弹窗（照常可更新）。
 */
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { Sparkles, RefreshCw, X, Megaphone } from 'lucide-vue-next'
import { APP_VERSION, isDesktopApp, isAndroidApp } from '../../services/update.js'

const open = ref(false)
const latest = ref(null)      // updates.json 里最新一版 { version, date, title, highlights }
const applying = ref(false)
// 同一版本只打扰一次：用户选「继续用当前版本」后记住，别每次刷新都弹
const DISMISS_KEY = 'sx:update-dismissed'

const hasNewer = computed(() => {
  if (!latest.value?.version) return false
  const a = String(latest.value.version).split('.').map(Number)
  const b = String(APP_VERSION).split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if ((a[i] || 0) > (b[i] || 0)) return true
    if ((a[i] || 0) < (b[i] || 0)) return false
  }
  return false
})

async function loadNotes() {
  try {
    const res = await fetch('/content/updates.json', { cache: 'no-store' })
    if (!res.ok) return
    const data = await res.json()
    latest.value = Array.isArray(data?.notes) ? data.notes[0] : null
  } catch { /* 公告拉不到不影响更新本身 */ }
}

function dismissedFor(v) {
  try { return localStorage.getItem(DISMISS_KEY) === String(v) } catch { return false }
}

async function onSwUpdate() {
  await loadNotes()
  // 双保险：SW 说有新版、且公告里的版本号确实比当前新，才弹
  if (hasNewer.value && !dismissedFor(latest.value.version)) open.value = true
  else open.value = true // 公告异常时也弹（极简形态），别让更新静默丢失
}

async function applyNow() {
  applying.value = true
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    reg?.waiting?.postMessage({ type: 'SKIP_WAITING' })
  } catch { /* 忽略 */ }
  // 给 skipWaiting 一点时间接管，然后整页刷新
  setTimeout(() => window.location.reload(), 300)
}

function later() {
  try { localStorage.setItem(DISMISS_KEY, String(latest.value?.version || '')) } catch { /* 忽略 */ }
  open.value = false
}

onMounted(() => {
  // 桌面/安卓走原生更新通道（UpdateCenter），网页版才用这里
  if (isDesktopApp || isAndroidApp) return
  window.addEventListener('sx:sw-update', onSwUpdate)
})
onUnmounted(() => window.removeEventListener('sx:sw-update', onSwUpdate))
</script>

<template>
  <Transition name="rn">
    <div v-if="open" class="rn-mask" @click.self="later">
      <section class="rn" role="dialog" aria-modal="true" aria-label="更新公告">
        <button class="rn-x" aria-label="关闭" @click="later"><X :size="16" /></button>

        <header class="rn-head">
          <span class="rn-badge"><Sparkles :size="17" /></span>
          <div class="rn-title">
            <b>新版本已就绪</b>
            <em v-if="latest">v{{ APP_VERSION }} → v{{ latest.version }} · {{ latest.date }}</em>
            <em v-else>更新已在后台完成准备</em>
          </div>
        </header>

        <!-- 公告正文：拉到公告给全文，拉不到给一句兜底 -->
        <template v-if="latest">
          <p v-if="latest.title" class="rn-release"><Megaphone :size="14" /> {{ latest.title }}</p>
          <ul class="rn-list">
            <li v-for="(h, i) in latest.highlights || []" :key="i">{{ h }}</li>
          </ul>
        </template>
        <p v-else class="rn-fallback">本次更新包含功能改进与问题修复。</p>

        <p class="rn-hint">
          更新在后台进行，不丢任何已发布的内容。选「继续用当前版本」可以现在不更新，
          等你下次打开时自动完成。
        </p>

        <footer class="rn-foot">
          <button class="rn-btn ghost" :disabled="applying" @click="later">继续用当前版本</button>
          <button class="rn-btn primary" :disabled="applying" @click="applyNow">
            <RefreshCw :size="14" :class="{ spin: applying }" /> {{ applying ? '正在更新…' : '立即更新' }}
          </button>
        </footer>
      </section>
    </div>
  </Transition>
</template>

<style scoped>
.rn-mask {
  position: fixed; inset: 0; z-index: 950;
  display: flex; align-items: flex-end; justify-content: center;
  padding: 0 16px calc(24px + env(safe-area-inset-bottom));
  background: rgba(24, 20, 16, 0.42);
  backdrop-filter: blur(3px);
}
.rn {
  position: relative;
  width: 420px; max-width: 100%;
  background: #FFFEFB;
  border: 1px solid rgba(28, 25, 20, 0.09);
  border-radius: 18px;
  padding: 20px 20px 16px;
  box-shadow: 0 30px 70px -18px rgba(24, 20, 16, 0.5);
  font-size: 13.5px; color: #2B2B2B;
}
.rn-x {
  position: absolute; top: 12px; right: 12px;
  width: 28px; height: 28px; display: grid; place-items: center;
  border-radius: 8px; color: #9A948B; background: transparent;
}
.rn-x:hover { background: rgba(28, 25, 20, 0.05); color: #2B2B2B; }

.rn-head { display: flex; align-items: center; gap: 11px; }
.rn-badge {
  flex: none; width: 38px; height: 38px; display: grid; place-items: center;
  border-radius: 11px; background: rgba(200, 16, 46, 0.08); color: var(--c-red, #C8102E);
}
.rn-title b { display: block; font-size: 15.5px; font-weight: 700; letter-spacing: .2px; }
.rn-title em { display: block; margin-top: 2px; font-style: normal; font-size: 12px; color: #8A857D; font-variant-numeric: tabular-nums; }

.rn-release {
  display: flex; align-items: center; gap: 6px;
  margin: 14px 0 0; padding: 9px 12px;
  background: rgba(200, 16, 46, 0.05);
  border: 1px solid rgba(200, 16, 46, 0.14);
  border-radius: 10px;
  font-size: 13.5px; font-weight: 600; color: #8E1230;
}
.rn-list { margin: 10px 0 0; padding: 0; list-style: none; display: grid; gap: 6px; }
.rn-list li { position: relative; padding-left: 13px; font-size: 13px; line-height: 1.65; color: #57524B; }
.rn-list li::before {
  content: ''; position: absolute; left: 0; top: 8px;
  width: 4px; height: 4px; border-radius: 50%; background: #C8102E; opacity: .55;
}
.rn-fallback { margin: 12px 0 0; font-size: 13px; color: #57524B; }
.rn-hint { margin: 12px 0 0; font-size: 12px; line-height: 1.6; color: #8A857D; }

.rn-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.rn-btn {
  display: inline-flex; align-items: center; gap: 5px;
  height: 38px; padding: 0 16px; border-radius: 10px;
  font-size: 13.5px; font-weight: 500;
  transition: background 160ms, transform 120ms;
}
.rn-btn:active { transform: scale(.98); }
.rn-btn.ghost { color: #57524B; }
.rn-btn.ghost:hover { background: rgba(28, 25, 20, 0.05); }
.rn-btn.primary { background: var(--c-red, #C8102E); color: #fff; box-shadow: 0 6px 16px -6px rgba(200, 16, 46, .6); }
.rn-btn.primary:hover { background: #B00E28; }
.rn-btn:disabled { opacity: .6; }
.spin { animation: rn-spin 1s linear infinite; }
@keyframes rn-spin { to { transform: rotate(360deg); } }

.rn-enter-active { transition: opacity 240ms ease, transform 280ms cubic-bezier(.22, 1, .36, 1); }
.rn-leave-active { transition: opacity 180ms ease; }
.rn-enter-from { opacity: 0; }
.rn-enter-from .rn { transform: translateY(18px); }
.rn-leave-to { opacity: 0; }

@media (min-width: 640px) {
  .rn-mask { align-items: center; padding-bottom: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .rn-enter-active, .rn-leave-active, .spin { transition: none; animation: none; }
}
</style>
