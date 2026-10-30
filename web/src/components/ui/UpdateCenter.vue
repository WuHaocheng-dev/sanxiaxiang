<script setup>
/**
 * 更新中心
 * ---------------------------------------------------------------
 * 三种运行环境共用同一张卡片，行为按能力降级：
 *   桌面安装版  → 主进程 electron-updater（下载完可原地重启安装）
 *   安卓包      → 原生插件下载 APK + 调起系统安装器
 *   便携版/网页 → 只提示并给出下载入口，不做自动替换
 *
 * 设计原则：
 *   - 不打断：右下角滑入，不遮挡正文，不需要用户立刻处理
 *   - 不偷跑：下载必须由用户点，流量是用户的
 *   - 说人话：进度条只给百分比和速度，不显示 MB/s 小数
 */
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { Download, X, RotateCw, Check, AlertCircle, Sparkles } from 'lucide-vue-next'
import {
  isDesktopApp, isAndroidApp, checkForUpdate,
  androidDownload, androidInstall, androidCanInstall, androidOpenInstallSettings,
  androidApkUrl, formatBytes, manifestUrl, APP_VERSION
} from '../../services/update.js'

const status = ref('idle')          // idle | checking | available | downloading | downloaded | error | unsupported
const version = ref('')
const notes = ref([])
const size = ref(0)
const percent = ref(0)
const speed = ref(0)
const message = ref('')
const expanded = ref(false)
const dismissed = ref(false)
const busy = ref(false)
const apkPath = ref('')
const assetFile = ref('')
const assetBase = ref('') // 清单实际来自哪个源，下载跟着它走，避免多源时下错地址

const currentVersion = ref(APP_VERSION)

const visible = computed(() => {
  if (dismissed.value) return false
  return ['available', 'downloading', 'downloaded'].includes(status.value)
})

const headline = computed(() => {
  if (status.value === 'downloading') return '正在下载更新'
  if (status.value === 'downloaded') return '更新已就绪'
  return '发现新版本'
})

const shownNotes = computed(() => (expanded.value ? notes.value : notes.value.slice(0, 3)))
const canExpand = computed(() => notes.value.length > 3)

/* ---------------- 桌面端 ---------------- */

let unsub = null
async function initDesktop() {
  const env = await window.sxDesktop.getEnv()
  currentVersion.value = env.version
  applyDesktopState(env.state)

  unsub = window.sxDesktop.onState((s) => applyDesktopState(s))

  // 启动检查由主进程负责，这里只做兜底：用户手动点「检查更新」时才主动触发
}

function applyDesktopState(s) {
  if (!s) return
  currentVersion.value = s.currentVersion || currentVersion.value
  status.value = s.status
  if (s.version) version.value = s.version
  if (s.notes?.length) notes.value = s.notes
  percent.value = s.percent || 0
  speed.value = s.bytesPerSecond || 0
  message.value = s.message || ''
  if (s.status === 'available' && s.suppressed) dismissed.value = true
}

async function desktopDownload() {
  busy.value = true
  await window.sxDesktop.download()
  busy.value = false
}

async function desktopInstall() {
  await window.sxDesktop.install()
}

async function desktopLater() {
  await window.sxDesktop.dismiss(version.value)
  dismissed.value = true
}

/* ---------------- 安卓 ---------------- */

async function initAndroid() {
  if (!manifestUrl()) return
  const r = await checkForUpdate()
  if (!r.ok || !r.available) return
  version.value = r.manifest.version
  notes.value = r.notes
  size.value = r.asset?.size || 0
  assetFile.value = r.asset?.file || ''
  assetBase.value = r.base || ''
  status.value = 'available'
}

async function androidStart() {
  busy.value = true
  message.value = ''
  const allowed = await androidCanInstall()
  if (!allowed) {
    message.value = '需要先允许「安装未知应用」，再回来点一次'
    await androidOpenInstallSettings()
    busy.value = false
    return
  }

  status.value = 'downloading'
  percent.value = 0
  const url = androidApkUrl(assetFile.value, assetBase.value)
  if (!url) {
    status.value = 'available'
    message.value = '更新地址缺失，请联系管理员'
    busy.value = false
    return
  }
  const res = await androidDownload(url, assetFile.value, (e) => {
    percent.value = e.percent >= 0 ? e.percent : Math.min(95, percent.value + 1)
    speed.value = 0
  })
  busy.value = false

  if (!res.ok) {
    status.value = 'available'
    message.value = res.message || (res.reason === 'no-native' ? '当前版本不支持应用内安装，请用浏览器下载' : '下载失败，请重试')
    if (res.reason === 'no-native') {
      window.open(url, '_blank')
    }
    return
  }
  apkPath.value = res.path
  status.value = 'downloaded'
}

async function androidInstallNow() {
  const r = await androidInstall(apkPath.value)
  if (!r.ok) message.value = r.message || '无法调起安装界面'
}

/* ---------------- 通用 ---------------- */

async function retry() {
  message.value = ''
  status.value = 'checking'
  if (isDesktopApp) {
    const r = await window.sxDesktop.check()
    if (!r?.ok) status.value = 'error'
    return
  }
  const r = await checkForUpdate()
  if (r.ok && r.available) {
    notes.value = r.notes
    version.value = r.manifest.version
    size.value = r.asset?.size || 0
    status.value = 'available'
  } else {
    status.value = 'idle'
    message.value = r.ok ? '已是最新版本' : '检查失败，请稍后再试'
  }
}

function close() {
  dismissed.value = true
}

onMounted(async () => {
  if (isDesktopApp) {
    try { await initDesktop() } catch { /* 桥不可用时静默降级 */ }
  } else if (isAndroidApp) {
    // 推迟 4 秒：不与开屏动画和首屏请求抢带宽
    setTimeout(initAndroid, 4000)
  }
})

onUnmounted(() => { try { unsub?.() } catch { /* 忽略 */ } })

defineExpose({ retry })
</script>

<template>
  <Transition name="uc">
    <section v-if="visible" class="uc" role="dialog" aria-live="polite" aria-label="软件更新">
      <!-- 头部 -->
      <header class="uc-head">
        <span class="uc-badge" :class="{ done: status === 'downloaded' }">
          <Check v-if="status === 'downloaded'" :size="15" />
          <Download v-else-if="status === 'downloading'" :size="15" />
          <Sparkles v-else :size="15" />
        </span>
        <div class="uc-title">
          <b>{{ headline }}</b>
          <em v-if="version">v{{ currentVersion }} → v{{ version }}</em>
          <em v-else>{{ currentVersion }}</em>
        </div>
        <button class="uc-x" aria-label="关闭" @click="close"><X :size="16" /></button>
      </header>

      <!-- 更新说明 -->
      <ul v-if="status !== 'downloaded' && notes.length" class="uc-notes">
        <li v-for="(n, i) in shownNotes" :key="i">{{ n }}</li>
      </ul>
      <p v-else-if="status === 'downloaded'" class="uc-done">
        安装包已下载完成，重启应用即完成更新。当前工作会先在关闭前保存。
      </p>

      <button v-if="canExpand && !expanded" class="uc-more" @click="expanded = true">
        展开全部 {{ notes.length }} 条
      </button>

      <!-- 进度 -->
      <div v-if="status === 'downloading'" class="uc-progress">
        <div class="uc-bar"><i :style="{ width: `${percent}%` }"></i></div>
        <div class="uc-meta">
          <span>{{ percent }}%</span>
          <span v-if="size">{{ formatBytes(size) }}</span>
          <span v-else-if="speed">{{ formatBytes(speed) }}/s</span>
        </div>
      </div>

      <!-- 提示 -->
      <p v-if="message" class="uc-msg" :class="{ err: status === 'available' || /失败|无法|需要/.test(message) }">
        <AlertCircle :size="13" /> {{ message }}
      </p>

      <!-- 操作 -->
      <footer class="uc-foot">
        <template v-if="status === 'available'">
          <button class="uc-btn ghost" @click="isDesktopApp ? desktopLater() : close()">稍后</button>
          <button class="uc-btn primary" :disabled="busy" @click="isDesktopApp ? desktopDownload() : androidStart()">
            <Download :size="14" /> {{ busy ? '准备中…' : (size ? `下载 ${formatBytes(size)}` : '立即更新') }}
          </button>
        </template>

        <template v-else-if="status === 'downloading'">
          <span class="uc-hint">正在后台下载，可以先继续使用</span>
        </template>

        <template v-else>
          <button class="uc-btn ghost" @click="close">退出时安装</button>
          <button class="uc-btn primary" @click="isDesktopApp ? desktopInstall() : androidInstallNow()">
            <RotateCw :size="14" /> 立即重启更新
          </button>
        </template>
      </footer>
    </section>
  </Transition>
</template>

<style scoped>
.uc {
  position: fixed;
  right: 24px;
  bottom: 24px;
  z-index: 900;
  width: 364px;
  max-width: calc(100vw - 32px);
  padding: 18px 18px 16px;
  border-radius: 16px;
  background: #fff;
  border: 1px solid rgba(28, 25, 20, 0.08);
  box-shadow: 0 2px 6px rgba(28, 25, 20, 0.05), 0 24px 56px -12px rgba(28, 25, 20, 0.28);
  font-size: 13.5px;
  color: #2B2B2B;
}

.uc-head { display: flex; align-items: flex-start; gap: 10px; }
.uc-badge {
  flex: none;
  width: 30px; height: 30px;
  display: grid; place-items: center;
  border-radius: 9px;
  background: rgba(200, 16, 46, 0.08);
  color: var(--c-red);
}
.uc-badge.done { background: rgba(46, 90, 67, 0.1); color: var(--c-green); }
.uc-title { flex: 1; min-width: 0; }
.uc-title b { display: block; font-size: 14.5px; font-weight: 600; letter-spacing: .2px; }
.uc-title em {
  display: block;
  margin-top: 2px;
  font-style: normal;
  font-size: 11.5px;
  color: #8A857D;
  font-variant-numeric: tabular-nums;
}
.uc-x {
  flex: none;
  width: 26px; height: 26px;
  display: grid; place-items: center;
  border-radius: 7px;
  color: #9A948B;
  background: transparent;
}
.uc-x:hover { background: rgba(28, 25, 20, 0.05); color: #2B2B2B; }

.uc-notes {
  margin: 12px 0 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 5px;
}
.uc-notes li {
  position: relative;
  padding-left: 12px;
  font-size: 12.8px;
  line-height: 1.65;
  color: #57524B;
}
.uc-notes li::before {
  content: '';
  position: absolute;
  left: 0; top: 8px;
  width: 4px; height: 4px;
  border-radius: 50%;
  background: #CFC8BC;
}
.uc-done {
  margin: 12px 0 0;
  font-size: 12.8px;
  line-height: 1.65;
  color: #57524B;
}
.uc-more {
  margin-top: 6px;
  font-size: 12px;
  color: var(--c-red);
  background: none;
  padding: 0;
}

.uc-progress { margin-top: 14px; }
.uc-bar {
  height: 4px;
  border-radius: 2px;
  background: rgba(28, 25, 20, 0.08);
  overflow: hidden;
}
.uc-bar i {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: linear-gradient(90deg, var(--c-red), #E0553C);
  transition: width 320ms cubic-bezier(0.22, 1, 0.36, 1);
}
.uc-meta {
  display: flex;
  justify-content: space-between;
  margin-top: 6px;
  font-size: 11.5px;
  color: #8A857D;
  font-variant-numeric: tabular-nums;
}

.uc-msg {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 10px 0 0;
  font-size: 12px;
  color: #57524B;
}
.uc-msg.err { color: #A50E26; }

.uc-foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}
.uc-hint { margin-right: auto; font-size: 12px; color: #8A857D; }
.uc-btn {
  display: inline-flex; align-items: center; gap: 5px;
  height: 34px;
  padding: 0 14px;
  border-radius: 9px;
  font-size: 13px;
  font-weight: 500;
  transition: background 160ms, transform 120ms;
}
.uc-btn:active { transform: scale(0.98); }
.uc-btn.ghost { color: #57524B; }
.uc-btn.ghost:hover { background: rgba(28, 25, 20, 0.05); }
.uc-btn.primary {
  background: var(--c-red);
  color: #fff;
  box-shadow: 0 6px 16px -6px rgba(200, 16, 46, 0.6);
}
.uc-btn.primary:hover { background: #B00E28; }
.uc-btn:disabled { opacity: .6; }

/* 进出场：从下方轻推入，收起时原路退回 */
.uc-enter-active { transition: opacity 260ms cubic-bezier(0.22, 1, 0.36, 1), transform 260ms cubic-bezier(0.22, 1, 0.36, 1); }
.uc-leave-active { transition: opacity 180ms ease, transform 180ms ease; }
.uc-enter-from, .uc-leave-to { opacity: 0; transform: translateY(14px) scale(0.985); }

@media (max-width: 640px) {
  .uc {
    right: 12px; left: 12px; bottom: calc(72px + env(safe-area-inset-bottom));
    width: auto;
  }
}
@media (prefers-reduced-motion: reduce) {
  .uc-enter-active, .uc-leave-active, .uc-bar i { transition: none; }
}
</style>
