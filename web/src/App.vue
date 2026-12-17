<script setup>
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue'
import { useRoute } from 'vue-router'
import router, { modules } from './router'
// 离线队列全局常驻：挂载 online/offline 监听并暴露 window.__offlineTest 供测试
import './utils/offline.js'
import BrandLogo from './components/BrandLogo.vue'
import RightRail from './components/ui/RightRail.vue'
import SpotlightSearch from './components/ui/SpotlightSearch.vue'
import ReleaseNotesDialog from './components/ui/ReleaseNotesDialog.vue'
import RecoveryGate from './components/ui/RecoveryGate.vue'
import ErrorBoundary from './components/ui/ErrorBoundary.vue'
import PublicNotice from './components/ui/PublicNotice.vue'
import WelcomeIntro from './components/ui/WelcomeIntro.vue'
import { useAuthStore } from './stores/auth.js'
import { useNavStore } from './stores/nav.js'
import api from './services/api.js'
import { CONTACT_EMAIL, contactMailto } from './config/site.js'
import bus from './utils/bus.js'
import haptics from './utils/haptics.js'
import {
  FolderOpen, Images,
  ArrowUp, LayoutDashboard, Bot, Wrench,
  Plus, Search, Bell, PenLine, NotebookText, Newspaper, X, ClipboardList,
  MessageCircle, Menu, Sprout, HelpCircle, GraduationCap, School
} from 'lucide-vue-next'

// 主导航：5 个。判据不是"哪个模块开发得早"，而是"学生进来最常要去哪"。
// 实践档案是三下乡最核心的资产（别人怎么做成的），组队是最高频的诉求，
// 这两块此前一个没入口、一个被标成"筹备中"，属于信息架构错误，不是取舍问题。
// 图标用自绘乡土线稿（fieldIcons.js）——导航是平台的脸面，lucide 的通用语讲不出乡土。
import { VillageHome, ArchiveBook, TeamFlags, VillageBoard, LetterPost, SealMe, FieldCompass } from './components/ui/fieldIcons.js'
const TAB_DEFS = [
  { id: 'home', label: '首页', icon: VillageHome, path: '/' },
  { id: 'practices', label: '实践档案', icon: ArchiveBook, path: '/practices' },
  { id: 'teams', label: '组队大厅', icon: TeamFlags, path: '/teams' },
  // 需求对接放在一级：这里是「村有需求、队有缺口」的唯一撮合口，
  // 也是本平台区别于普通校园论坛的地方——藏进"更多"就等于没有。
  { id: 'demands', label: '乡约', icon: VillageBoard, path: '/demands' },
  { id: 'forum', label: '交流社区', icon: LetterPost, path: '/forum' },
  { id: 'profile', label: '我的', short: '我的', icon: SealMe, path: '/profile' }
]
// 「更多」里的模块同样是完整功能，正常可点。
// 早前这里叫「筹备中」并灰显，但组队/大屏/资料库/AI 四个模块其实都实现并测过了——
// 把做完的东西说成没做完，比不做更伤信任。
const MORE_DEFS = [
  { id: 'newcomer', label: '新人专区', icon: Sprout, path: '/newcomer' },
  { id: 'guide', label: '立项指南', icon: FieldCompass, path: '/guide' },
  { id: 'campus', label: '校园查询', icon: School, path: '/campus' },
  { id: 'articles', label: '实践动态', icon: Newspaper, path: '/articles' },
  { id: 'gallery', label: '成果展厅', icon: Images, path: '/gallery' },
  { id: 'dashboard', label: '数据大屏', icon: LayoutDashboard, path: '/dashboard' },
  { id: 'resources', label: '资料库', icon: Wrench, path: '/resources' },
  { id: 'help', label: '帮助与资源', icon: HelpCircle, path: '/help' },
  { id: 'ai', label: 'AI 助手', icon: Bot, path: '/ai' }
]

const toNavItem = (t) => {
  const mod = modules.find((m) => m.id === t.id)
  const label = mod?.navTitle || t.label
  // 侧栏用模块全名（个人中心），底部 Tab 用短名（我的）——Tab 宽度有限，四个字会挤
  return { id: t.id, label, short: t.short || label, icon: t.icon, path: mod?.routes?.[0]?.path || t.path }
}

const pinItems = TAB_DEFS.map(toNavItem)
const moreItems = MORE_DEFS.map(toNavItem)
const tabItems = [...pinItems, ...moreItems]

// 移动端底部 Tab：4 个主入口 + 中间凸起的发布钮（乡约/交流社区等收进 ☰ 抽屉）
// 组队是平台最高频的诉求，必须进 Tab；交流社区仍在抽屉与首页快捷入口里。
const MOBILE_TABS = ['home', 'practices', 'teams', 'profile']
const mobileTabItems = tabItems.filter((t) => MOBILE_TABS.includes(t.id))
const drawerItems = [...pinItems.map((t) => ({ ...t, group: '主要' })), ...moreItems.map((t) => ({ ...t, group: '更多' }))]

const drawerOpen = ref(false)
const showBackTop = ref(false)

/* ---------------- 命令面板与键盘快捷键 ----------------
   桌面效率的核心：Cmd/Ctrl+K 打开搜索，Esc 关闭。
   只在输入框未聚焦时响应，避免抢走正常打字。 */
const spotlightOpen = ref(false)
const nav = useNavStore()
const auth = useAuthStore()
// 页面自带底部主操作时（如需求详情页的"申请对接"），全局发布凸起钮要收起：
// 两个红按钮叠在同一处拇指热区，用户必点错。
const pageRoute = useRoute()
const hideFab = computed(() => Boolean(pageRoute.meta?.hideFab))
// noFab：只收起发布凸起钮，保留顶部栏与底部 tabbar。
// 个人中心这类页面既不需要"发一条"，又必须留着 tabbar —— 而 hideFab 会把两者一起藏掉，
// 于是那个红圆钮常常压在「身份认证」这行字上（实测遮住了一半文案）。
const noFab = computed(() => Boolean(pageRoute.meta?.noFab))
// 管理后台是工作台，不是阅读页：右侧「推荐 / 热榜」在这里只会分散注意力，
// 还挤掉了一半队列宽度。这类路径收起右栏并放开内容区上限。
const adminChrome = computed(() => String(pageRoute.path || '').startsWith('/profile/admin'))
// 任务页不展示「附近 / 推荐 / 热榜」右栏：发帖、登录、新建、个人中心都把注意力留给当前动作。
const NO_RAIL_PREFIXES = [
  '/login', '/onboarding', '/auth', '/forum/new', '/practices/new',
  '/teams/new', '/teams/mine', '/demands/new', '/demands/mine',
  '/guide', '/newcomer', '/ai', '/profile'
]
const noRail = computed(() => {
  const path = String(pageRoute.path || '')
  return NO_RAIL_PREFIXES.some((p) => path === p || path.startsWith(p + '/'))
})
const showRail = computed(() => !adminChrome.value && !noRail.value)
// bare 路由（如 /intake 小队录入页）是发给外部小队的工具页：
// 站内导航和发布钮只会挡住表单、误导点击，整条隐藏
const bareChrome = computed(() => Boolean(pageRoute.meta?.bare) || hideFab.value)
const onlineCount = computed(() => nav.online || 0)
const unread = computed(() => nav.unread || 0)

function openSpotlight() { spotlightOpen.value = true }
function onKeydown(e) {
  const tag = (e.target?.tagName || '').toLowerCase()
  const typing = tag === 'input' || tag === 'textarea' || e.target?.isContentEditable
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    spotlightOpen.value = !spotlightOpen.value
    return
  }
  if (typing) return
  if (e.key === '/') {
    e.preventDefault()
    openSpotlight()
  } else if (e.key === 'Escape' && spotlightOpen.value) {
    spotlightOpen.value = false
  } else if (e.key === 'Escape' && pubOpen.value) {
    pubOpen.value = false
  }
}
/** 未读通知数：进入应用与每次收到站内事件时刷新一次（失败静默降级为 0） */
async function refreshUnread() {
  try {
    const list = await api.getNotifications?.()
    if (Array.isArray(list)) nav.setUnread(list.filter((n) => !n.read).length)
  } catch { /* 通知不可读不影响主流程 */ }
}
/** 未读私信数：会话存本机（演示）或远端，读失败静默为 0 */
async function refreshDm() {
  try {
    const n = await api.totalUnread?.()
    nav.setDm(n || 0)
  } catch { /* 私信读不到不影响主流程 */ }
}

let offNotify = null
let offDmRoute = null
onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  refreshUnread()
  refreshDm()
  offNotify = bus.on('notify', refreshUnread)
  bus.on('dm:unread', (n) => nav.setDm(n))
  // 每次路由切换后重读私信未读数：进过私信页回来，角标要跟上
  offDmRoute = router.afterEach(() => { refreshDm() })
})
onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  offNotify?.()
  offDmRoute?.()
})

/* 路由转场方向感知：
   - 同一一级模块内，路径段数变多 = 进入下一级（列表→详情）→ page-forward
   - 同一一级模块内，路径段数变少 = 返回上一级 → page-back
   - 跨一级模块 / 同层级切换 = Tab 平级 → page-fade（不做位移，避免"整页平移"的廉价感）
   转场样式定义在 styles/motion.css，本组件只负责挑选 name。 */
const transitionName = ref('page-fade')
const segs = (p) => String(p || '').split('/').filter(Boolean)
router.beforeEach((to, from) => {
  const t = segs(to.path)
  const f = segs(from.path)
  if (f.length && t.length && t[0] === f[0]) {
    transitionName.value =
      t.length > f.length ? 'page-forward' : t.length < f.length ? 'page-back' : 'page-fade'
  } else {
    transitionName.value = 'page-fade'
  }
})
function onScroll() { showBackTop.value = window.scrollY > 400 }
onMounted(() => window.addEventListener('scroll', onScroll, { passive: true }))
onUnmounted(() => window.removeEventListener('scroll', onScroll))
function backTop() { window.scrollTo({ top: 0, behavior: 'smooth' }); haptics.tap() }
function closeDrawer() { drawerOpen.value = false }

/* 移动抽屉的焦点管理：打开后把焦点移入第一项，Tab 在抽屉内循环，Esc 关闭并回到汉堡按钮。
   之前只补了 aria-expanded，键盘用户仍会 Tab 到被遮住的后台内容。 */
const drawerEl = ref(null)
function onDrawerKeydown(e) {
  if (!drawerOpen.value) return
  if (e.key === 'Escape') {
    e.preventDefault()
    closeDrawer()
    nextTick(() => document.querySelector('.hamburger')?.focus())
    return
  }
  if (e.key !== 'Tab') return
  const items = [...(drawerEl.value?.querySelectorAll('a[href], button:not([disabled])') || [])]
  if (!items.length) return
  const first = items[0]
  const last = items[items.length - 1]
  const active = document.activeElement
  if (e.shiftKey && (active === first || !drawerEl.value?.contains(active))) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && active === last) {
    e.preventDefault()
    first.focus()
  }
}
watch(drawerOpen, async (open) => {
  if (!open) return
  await nextTick()
  drawerEl.value?.querySelector('a[href]')?.focus()
})

/* 导航触感：一级入口切换给一次极短震动，让"换页"在手里有落点。
   桌面鼠标点击不会有任何反应（haptics 内部只对触摸设备生效）。
   Tab 图标的上弹动画由 CSS 在 .active 出现时自动播放，不需要 JS 参与。 */
function onNavTap() { haptics.tap() }
/* 发布是重动作：给一次更明显的触感（14ms），和普通切 Tab 区分开。
   点开后先问"发什么"再跳转：平台现在有三类可发的内容（动态 / 实践档案 / 需求），
   直接跳发帖页会让"我要发需求"的人以为这里只能发帖。 */
const pubOpen = ref(false)
function onFabTap() {
  haptics.hold()
  pubOpen.value = true
}
function goPublish(path) {
  pubOpen.value = false
  router.push(path)
}

// 页脚「平台说明」：重新打开开站告示，方便老用户随时核对
function openNotice() {
  window.dispatchEvent(new Event('sx:show-notice'))
}

// 网页/PWA 的更新检测信号（sx:sw-update）由 ReleaseNotesDialog 消费——
// 它负责公告展示与「立即更新 / 继续用旧版」的选择。SW 注册仍在 main.js。
</script>

<template>
  <div class="app-shell" :class="{ 'admin-wide': adminChrome, 'no-rail': noRail && !adminChrome }">
    <a class="skip-link" href="#main-content">跳到主内容</a>
    <!-- 桌面左侧导航（≥1024px） -->
    <aside class="sidebar">
      <router-link to="/" class="brand" @click="closeDrawer">
        <BrandLogo :size="30" />
        <span class="sidebar-brand">
          <b>乡土青行</b>
          <small>三下乡实践交流</small>
        </span>
      </router-link>
      <nav class="side-nav">
        <router-link
          v-for="t in pinItems"
          :key="t.id"
          :to="t.path"
          class="side-link"
          active-class="active"
        >
          <component :is="t.icon" :size="18" />{{ t.label }}
        </router-link>
        <div class="side-soon-label">更多</div>
        <router-link
          v-for="t in moreItems"
          :key="t.id"
          :to="t.path"
          class="side-link sub"
          active-class="active"
        >
          <component :is="t.icon" :size="18" />{{ t.label }}
        </router-link>
      </nav>
    </aside>

    <!-- 桌面顶栏（≥1024px）：搜索 + 通知 + 发布 + 在线 -->
    <header class="dtop">
      <div class="dtop-search" @click="openSpotlight">
        <Search :size="16" class="sp-icon" />
        <input :value="''" readonly placeholder="搜索档案、队伍、乡约、交流帖…" aria-label="打开搜索" />
        <span class="sp-kbd"><kbd>⌘</kbd><kbd>K</kbd></span>
      </div>
      <div class="dtop-actions">
        <span v-if="onlineCount > 1" class="dtop-online">
          <span class="dot"></span>{{ onlineCount }} 人在线
        </span>
        <router-link to="/messages" class="dtop-iconbtn" aria-label="我的私信">
          <MessageCircle :size="17" />
          <span v-if="nav.dm" class="dtop-dot">{{ nav.dm > 99 ? '99+' : nav.dm }}</span>
        </router-link>
        <router-link to="/notifications" class="dtop-iconbtn" aria-label="我的通知">
          <Bell :size="17" />
          <span v-if="unread" class="dtop-dot">{{ unread > 99 ? '99+' : unread }}</span>
        </router-link>
        <router-link to="/forum/new" class="dtop-btn primary">
          <PenLine :size="15" />发布
        </router-link>
        <router-link v-if="!auth.isAuthed" to="/login" class="dtop-btn">登录</router-link>
        <router-link v-else to="/profile" class="dtop-btn">{{ auth.displayName }}</router-link>
      </div>
    </header>

    <!-- 移动端顶栏（<1024px） -->
    <header class="topbar">
      <div class="container topbar-inner">
        <router-link to="/" class="brand" @click="closeDrawer">
          <BrandLogo :size="26" />
          <span class="brand-text">乡土青行</span>
        </router-link>
        <div class="topbar-right">
          <button class="topbar-icon" type="button" aria-label="搜索" @click="openSpotlight">
            <Search :size="18" />
          </button>
          <router-link to="/messages" class="topbar-icon" aria-label="我的私信">
            <MessageCircle :size="18" />
            <span v-if="nav.dm" class="topbar-dot">{{ nav.dm > 9 ? '9+' : nav.dm }}</span>
          </router-link>
          <router-link to="/notifications" class="topbar-icon" aria-label="我的通知">
            <Bell :size="18" />
            <span v-if="unread" class="topbar-dot">{{ unread > 9 ? '9+' : unread }}</span>
          </router-link>
          <button
            class="hamburger"
            aria-label="更多菜单"
            aria-controls="mobile-drawer"
            :aria-expanded="drawerOpen"
            @click="drawerOpen = !drawerOpen"
          ><Menu :size="20" /></button>
        </div>
      </div>
      <transition name="fade">
        <nav v-if="drawerOpen" id="mobile-drawer" ref="drawerEl" class="drawer" @keydown="onDrawerKeydown">
          <template v-for="(group, gi) in ['主要', '更多']" :key="group">
            <div v-if="gi > 0" class="drawer-soon-label">{{ group }}</div>
            <router-link
              v-for="t in drawerItems.filter((d) => d.group === group)"
              :key="t.id"
              :to="t.path"
              class="drawer-link"
              @click="closeDrawer"
            >{{ t.label }}</router-link>
          </template>
        </nav>
      </transition>
    </header>

    <div class="content-row">
      <main id="main-content" class="main" tabindex="-1">
        <ErrorBoundary :key="pageRoute.fullPath">
          <router-view v-slot="{ Component, route }">
            <transition :name="transitionName" mode="out-in">
              <component :is="Component" :key="route.fullPath" />
            </transition>
          </router-view>
        </ErrorBoundary>
      </main>

      <!-- 桌面右信息栏（≥1360px；任务页隐藏，内部自持数据，不占据主内容流） -->
      <RightRail v-if="showRail" class="rail-slot" />
    </div>

    <!-- 移动端底部 Tab 栏（<1024px）：4 tab + 中间凸起发布钮 -->
    <nav v-if="!bareChrome" class="tabbar">
      <router-link
        v-for="t in mobileTabItems.slice(0, 2)"
        :key="t.id"
        :to="t.path"
        class="tab-item"
        active-class="active"
        @click="onNavTap"
      >
        <component :is="t.icon" :size="20" class="tab-icon" />
        <span class="tab-label">{{ t.short }}</span>
      </router-link>
      <span class="tab-slot" aria-hidden="true"></span>
      <router-link
        v-for="t in mobileTabItems.slice(2)"
        :key="t.id"
        :to="t.path"
        class="tab-item"
        active-class="active"
        @click="onNavTap"
      >
        <component :is="t.icon" :size="20" class="tab-icon" />
        <span class="tab-label">{{ t.short }}</span>
      </router-link>
    </nav>

    <!-- 移动端凸起发布钮：三下乡内容 90% 是照片，入口必须在拇指热区 -->
    <button v-if="!bareChrome && !noFab" class="fab-publish" aria-label="发布内容" @click="onFabTap">
      <Plus :size="26" />
    </button>

    <!-- 发布动作面板：三类内容一目了然，避免"发布 = 发帖"的误解 -->
    <transition name="fade">
      <div v-if="pubOpen" class="pub-mask" @click.self="pubOpen = false">
        <div class="pub-sheet" role="dialog" aria-modal="true" aria-label="选择发布内容">
          <div class="pub-head">
            <b>要发布什么</b>
            <button class="pub-x" aria-label="关闭" @click="pubOpen = false"><X :size="18" /></button>
          </div>
          <button class="pub-item" @click="goPublish('/forum/new')">
            <span class="pi-ic"><PenLine :size="18" /></span>
            <span class="pi-body"><b>实践动态</b><small>一段文字 + 最多九张图，记录正在发生的事</small></span>
          </button>
          <button class="pub-item" @click="goPublish('/practices/new')">
            <span class="pi-ic"><NotebookText :size="18" /></span>
            <span class="pi-body"><b>实践档案</b><small>完整的一次实践：过程、产出、踩过的坑</small></span>
          </button>
          <button class="pub-item" @click="goPublish('/demands/new')">
            <span class="pi-ic"><ClipboardList :size="18" /></span>
            <span class="pi-body"><b>实践地需求</b><small>村里缺什么人、要办什么事，让队伍来接</small></span>
          </button>
        </div>
      </div>
    </transition>

    <SpotlightSearch :open="spotlightOpen" @close="spotlightOpen = false" />

    <!-- 返回顶部悬浮按钮 -->
    <transition name="fade">
      <button v-if="showBackTop" class="back-top" aria-label="返回顶部" @click="backTop">
        <ArrowUp :size="20" />
      </button>
    </transition>

    <!-- 网页/PWA 更新公告：带更新说明、可选立即更新或继续用旧版。
         旧的裸 toast（「点击刷新」四个字说不清更新了啥）已被它取代。
         桌面外壳与安卓包只嵌入同一份网页，不再维护第二套更新通道。 -->
    <ReleaseNotesDialog />

    <!-- 开站告示：公益属性 + 三下乡参加形式；首次自动弹，页脚可重看 -->
    <PublicNotice />

    <!-- 重置密码兜底：链接落到任何页面都能设新密码（不依赖 Redirect 白名单） -->
    <RecoveryGate />

    <footer class="footer">
      <div class="container footer-inner">
        <div class="foot-mark" aria-hidden="true">
          <span class="foot-seal">乡</span>
          <span class="foot-brand">乡土青行</span>
        </div>
        <p class="foot-line">
          大学生三下乡实践交流平台 · 公益项目，不向学生与乡村收取任何费用
        </p>
        <p class="foot-line muted">
          社区动态先发后审（敏感词前置、人工抽检），实践档案审核后展示；违规内容可举报下架，处置留痕，如有差错将更正删除
        </p>
        <p class="foot-line muted">
          当前为校内试点，尚未完成 ICP/公安备案，暂不对外推广
        </p>
        <p class="foot-links">
          <router-link to="/newcomer">新人专区</router-link>
          <i aria-hidden="true">·</i>
          <router-link to="/help">帮助与资源</router-link>
          <i aria-hidden="true">·</i>
          <router-link to="/privacy">隐私政策</router-link>
          <i aria-hidden="true">·</i>
          <router-link to="/agreement">用户协议</router-link>
          <i aria-hidden="true">·</i>
          <button class="foot-linkbtn" type="button" @click="openNotice">平台说明</button>
          <i aria-hidden="true">·</i>
          <a :href="contactMailto('乡土青行联系与申诉')">联系与申诉 · {{ CONTACT_EMAIL }}</a>
          <i aria-hidden="true">·</i>
          <span>© 2026</span>
        </p>
      </div>
    </footer>

    <!-- 首次进入的三屏引导：自带"仅首次显示"判断，无 props -->
    <WelcomeIntro />
  </div>
</template>

<style scoped>
.app-shell { min-height: 100vh; }
.main { min-height: 60vh; }

.sidebar {
  display: none;
  position: fixed;
  top: 0; left: 0; bottom: 0;
  width: var(--layout-sidebar, 240px);
  background: var(--c-card);
  border-right: 1px solid var(--c-line);
  padding: 20px 12px;
  z-index: 90;
}
.brand { display: flex; align-items: center; gap: 8px; padding: 4px 8px; }
.brand-mark {
  background: var(--c-red); color: #fff;
  border-radius: 8px; padding: 2px 10px; font-weight: 700;
}
.brand-text { font-weight: 600; color: var(--c-text); }
.brand:hover { text-decoration: none; }
.side-nav { margin-top: 24px; display: flex; flex-direction: column; gap: 2px; }
.side-link {
  position: relative;
  min-height: 40px;
  display: flex; align-items: center; gap: 10px;
  padding: 0 12px;
  border-radius: 8px;
  color: var(--ink-2);
  font-size: 14px;
  transition: background 0.15s ease, color 0.15s ease;
}
.side-link:hover { background: rgba(31, 29, 26, 0.04); text-decoration: none; color: var(--ink-1); }
/* 当前页：一块 7% 的粉底在米白侧栏里像贴了张便签。
   改成"左侧一小段红线 + 极淡底色"——定位明确，但不会喧宾夺主。 */
.side-link.active {
  background: rgba(200, 16, 46, 0.05);
  color: var(--c-red);
  font-weight: 600;
}
.side-link.active::before {
  content: '';
  position: absolute;
  left: 0; top: 50%;
  width: 2.5px; height: 16px;
  border-radius: 0 3px 3px 0;
  background: var(--c-red);
  transform: translateY(-50%);
}
/* 「更多」里的入口：同一套交互，只降一档字重与图标尺寸，
   让它读起来是次级而不是不可用 */
.side-link.sub {
  min-height: 36px;
  font-size: 13.5px;
  color: var(--ink-3);
}
.side-link.sub.active { color: var(--c-red); }
.side-link.soon { color: var(--ink-4); cursor: default; }
.side-link.soon:hover { background: transparent; color: var(--ink-4); }
.soon-dot {
  margin-left: auto;
  width: 5px; height: 5px;
  border-radius: 50%;
  background: var(--ink-5);
}
.side-soon-label {
  margin: 18px 0 6px;
  padding: 0 12px;
  font-size: 11.5px;
  letter-spacing: 0.12em;
  color: var(--ink-5);
}
.soon-badge {
  font-size: 11.5px; color: var(--ink-4);
  border: 1px solid var(--c-line); border-radius: 4px; padding: 0 5px; margin-left: auto;
}

.topbar {
  position: sticky; top: 0; z-index: 100;
  background: var(--c-card);
  border-bottom: 1px solid var(--c-line);
}
.topbar-inner { display: flex; align-items: center; justify-content: space-between; height: 56px; }
.hamburger {
  background: none; border: none; cursor: pointer; color: var(--c-text);
  min-width: var(--touch-target); min-height: var(--touch-target);
}
.drawer { background: var(--c-card); border-bottom: 1px solid var(--c-line); padding: 8px 16px 16px; }
.drawer-link {
  display: flex; align-items: center;
  min-height: var(--touch-target);
  color: var(--c-text);
  border-bottom: 1px solid var(--c-line);
}
.drawer-link.soon { color: var(--ink-4); }
.drawer-soon-label {
  margin: 14px 0 4px;
  font-size: 11.5px;
  letter-spacing: 0.12em;
  color: var(--ink-5);
}

.tabbar {
  position: fixed; left: 0; right: 0; bottom: 0;
  z-index: 100;
  display: flex;
  background: var(--c-card);
  border-top: 1px solid var(--c-line);
  padding-bottom: env(safe-area-inset-bottom);
  /* 毛玻璃：滚动内容从底部穿过时半透出，比纯色块更有层次（iOS/安卓新版都支持） */
  background: color-mix(in srgb, var(--c-card) 88%, transparent);
  backdrop-filter: saturate(180%) blur(12px);
  -webkit-backdrop-filter: saturate(180%) blur(12px);
}
.tab-item {
  position: relative;
  flex: 1;
  min-height: 56px;
  display: flex; flex-direction: column;
  align-items: center; justify-content: center;
  gap: 2px;
  color: var(--c-text-soft);
  font-size: 11.5px;
  -webkit-tap-highlight-color: transparent;
  transition: color var(--dur-2) var(--ease-standard);
}
/* 激活指示条：贴在 Tab 顶部的一小段红线，从中间展开 */
.tab-item::before {
  content: '';
  position: absolute;
  top: 0;
  left: 50%;
  width: 0;
  height: 2.5px;
  border-radius: 0 0 3px 3px;
  background: var(--c-red);
  transform: translateX(-50%);
  transition: width var(--dur-3) var(--ease-spring);
}
.tab-item.active::before { width: 22px; }
.tab-item.active { color: var(--c-red); font-weight: 600; }
/* 激活瞬间图标上弹一次（class 变化触发，不循环） */
.tab-item.active .tab-icon { animation: mx-tab-pop 420ms var(--ease-spring) both; }
.tab-item:active .tab-icon { transform: scale(0.9); }
.tab-icon { transition: transform var(--dur-1) var(--ease-standard); }

.back-top {
  position: fixed; right: 16px; bottom: calc(72px + env(safe-area-inset-bottom));
  width: var(--touch-target); height: var(--touch-target);
  border-radius: 50%;
  border: none;
  background: var(--c-red); color: #fff;
  cursor: pointer;
  box-shadow: var(--shadow);
  z-index: 95;
  display: flex; align-items: center; justify-content: center;
}

/* 页脚：安静的「纸尾」，不再是整块绿底。
   收尾要像一页纸的末行——浅底、细线、小字、一枚小印，读完内容自然落到这里，
   不抢戏也不压迫。合规信息（公益、免费、审核口径与试点状态）保留但降为一行小字。 */
.footer {
  background: var(--c-card);
  border-top: 1px solid var(--c-line);
  color: var(--ink-3);
  margin-top: 48px;
  padding: 28px 0 calc(28px + env(safe-area-inset-bottom));
  font-size: 12.5px;
}
/* 移动端底部有固定 Tab 栏，部分页面还有固定操作条（队伍详情、需求详情）。
   页脚是文档最后一屏，不留出这段高度就会被压在固定栏下面，永远读不到。 */
@media (max-width: 1023px) {
  .footer { padding-bottom: calc(28px + env(safe-area-inset-bottom) + 76px); }
}
.foot-mark { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.foot-seal {
  display: inline-flex; align-items: center; justify-content: center;
  width: 24px; height: 24px;
  background: var(--c-red); color: #FAF7F2;
  border-radius: 5px;
  font-family: var(--font-serif, 'SX Serif', serif);
  font-size: 14px; font-weight: 600;
  transform: rotate(-3deg);
}
.foot-brand { font-family: var(--font-serif, 'SX Serif', serif); font-size: 14px; font-weight: 600; color: var(--ink-1); letter-spacing: 0.08em; }
.foot-line { margin: 0 0 5px; }
.foot-line.muted { opacity: 0.72; }
.foot-links { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 8px 0 0; opacity: 0.85; }
.foot-links i { font-style: normal; opacity: 0.5; }
.foot-links a { color: var(--ink-2); text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--c-line); }
.foot-links a:hover { color: var(--c-red); text-decoration-color: var(--c-red); }
.foot-linkbtn {
  padding: 0;
  background: transparent;
  color: var(--ink-2);
  font: inherit;
  text-decoration: underline;
  text-underline-offset: 3px;
  text-decoration-color: var(--c-line);
  cursor: pointer;
}
.foot-linkbtn:hover { color: var(--c-red); text-decoration-color: var(--c-red); }

.fade-enter-active, .fade-leave-active { transition: opacity 0.2s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

/* 页面级转场样式统一定义在 styles/motion.css（page-forward / page-back / page-fade），
   本组件只通过 :name 切换，避免样式与逻辑分散。 */

.main { padding-bottom: 88px; }

/* 移动端顶栏右侧：通知 + 汉堡 */
.topbar-right { display: flex; align-items: center; gap: 4px; }
.topbar-icon {
  position: relative;
  display: inline-flex; align-items: center; justify-content: center;
  width: 40px; height: 40px; color: var(--c-text);
  /* 搜索是 <button>，私信/通知是 <router-link>；不显式清掉，按钮会带浏览器原生灰底圆角，
     和旁边两个图标对不齐。 */
  padding: 0; border: 0; background: transparent; cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.topbar-dot {
  position: absolute; top: 4px; right: 5px;
  min-width: 14px; height: 14px; border-radius: 7px;
  background: var(--c-red); color: #fff;
  font-size: 11.5px; line-height: 14px; text-align: center;
  border: 2px solid var(--c-card);
}
/* 底部 Tab 中间为凸起发布钮让位 */
.tab-slot { flex: 0 0 72px; }

/* 桌面顶栏默认隐藏，≥1024px 由 desktop.css 接管 */
.dtop { display: none; }
.sidebar-brand { display: flex; flex-direction: column; line-height: 1.25; margin-left: 2px; }
.sidebar-brand b { font-size: 14px; color: var(--c-text); }
.sidebar-brand small { font-size: 11.5px; color: var(--c-text-soft); }
.rail-slot { display: none; }

/* ---------- 桌面 / 宽屏：三栏（左导航 + 内容 + 右信息栏） ---------- */
@media (min-width: 1024px) {
  .topbar, .tabbar, .fab-publish { display: none; }
  .dtop, .sidebar { display: flex; }
  .sidebar { flex-direction: column; }
  /* 顶栏避开固定侧栏，与内容区左边界对齐 */
  .dtop { margin-left: var(--layout-sidebar); }
  /* 1024–1359 先不显示右栏：把 300px 还给正文，避免列表三列被压成窄条 */
  .rail-slot { display: none; }

  .content-row {
    display: flex;
    align-items: flex-start;
    gap: var(--layout-gap);
    margin-left: var(--layout-sidebar);
    padding: 24px;
    max-width: calc(
      var(--layout-sidebar) + var(--layout-content) + var(--layout-gap) * 2 + var(--layout-pad) * 2
    );
  }
  /* 内容区恒定 max-width：宽屏下也不拉成"一望无际的文字墙" */
  .main {
    flex: 1 1 var(--layout-content);
    max-width: var(--layout-content);
    min-width: 0;
    padding-bottom: 0;
  }

  /* 审核台 / 管理后台：让内容区吃满原本给右栏的空间 */
  .admin-wide .content-row {
    max-width: calc(var(--layout-sidebar) + 1160px + var(--layout-gap) * 3);
  }
  .admin-wide .main { max-width: 1160px; }

  /* 登录、发帖、新建、个人中心等任务页：收起推荐位，专注当前任务 */
  .no-rail .rail-slot { display: none !important; }

  .footer { margin-left: var(--layout-sidebar); }
  .back-top { bottom: 24px; }
}

/* 1360 起才恢复右信息栏：240 + 48 + 720 + 24 + 300 = 1332，留出 28px 余量 */
@media (min-width: 1360px) {
  .content-row {
    max-width: calc(
      var(--layout-sidebar) + var(--layout-content) + var(--layout-rail) + var(--layout-gap) + var(--layout-pad) * 2
    );
  }
  .rail-slot { display: block; flex: 0 0 var(--layout-rail); width: var(--layout-rail); }
}

/* 平板：单列但卡片转双列，底部 Tab 保留 */

/* ---------------- 发布动作面板（移动端 FAB 点开） ---------------- */
.pub-mask {
  position: fixed; inset: 0; z-index: 130;
  background: rgba(31, 29, 26, 0.42);
  display: flex; align-items: flex-end;
  padding: 0 10px calc(10px + env(safe-area-inset-bottom));
}
.pub-sheet {
  width: 100%; max-width: 520px; margin: 0 auto;
  background: var(--c-card); border-radius: 18px;
  padding: 8px 8px 10px;
  box-shadow: 0 -10px 40px rgba(31, 29, 26, 0.24);
  animation: pub-up 220ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
@keyframes pub-up {
  from { transform: translateY(18px); opacity: 0; }
  to { transform: translateY(0); opacity: 1; }
}
.pub-head {
  display: flex; align-items: center; justify-content: space-between;
  padding: 6px 8px 10px; font-size: 13px; color: var(--c-text-mute);
}
.pub-x {
  border: none; background: var(--c-fill); color: var(--ink-2);
  width: 30px; height: 30px; border-radius: 50%;
  display: grid; place-items: center; cursor: pointer;
}
.pub-item {
  width: 100%; display: flex; align-items: center; gap: 12px;
  padding: 12px 10px; border: none; border-radius: 12px;
  background: transparent; text-align: left; cursor: pointer;
  transition: background 0.15s;
}
.pub-item:hover, .pub-item:active { background: var(--c-fill); }
.pi-ic {
  flex: none; width: 38px; height: 38px; border-radius: 11px;
  display: grid; place-items: center;
  color: var(--c-red); background: rgba(200, 16, 46, 0.07);
}
.pi-body { min-width: 0; display: block; }
.pi-body b { display: block; font-size: 14.5px; color: var(--c-text); font-weight: 600; }
.pi-body small { display: block; font-size: 11.8px; color: var(--c-text-mute); margin-top: 2px; line-height: 1.5; }

@media (min-width: 768px) and (max-width: 1023px) {
  .main { padding-bottom: 88px; }
}
</style>
