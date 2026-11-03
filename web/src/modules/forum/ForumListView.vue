<script setup>
/**
 * 交流社区列表：话题分栏 + 排序（最新/最热/精华）+ 置顶标记 + 离线横幅。
 * 移动端单列信息流卡片（整卡可点），>=1024px 双列网格。
 * 下拉刷新为本站自实现（触摸驱动），只在触摸设备上挂监听。
 */
import { ref, onMounted, onUnmounted } from 'vue'
import { Bell, Pin, MessageCircle, Flame, BadgeCheck } from 'lucide-vue-next'
import api from '../../services/api.js'
import Skeleton from '../../components/Skeleton.vue'
import OfflineBanner from './components/OfflineBanner.vue'
import ToastHost from './components/ToastHost.vue'
import UserCard from '../../components/UserCard.vue'
import { useReloadCurrent } from '../../utils/useReloadCurrent.js'

const topics = ['全部', '筹备期', '进行中', '复盘期', '其他']
const sorts = [
  { key: 'new', label: '最新' },
  { key: 'hot', label: '最热' },
  { key: 'featured', label: '精华' }
]

const topic = ref('')
const sort = ref('new')
const list = ref([])
const loading = ref(true)
const unread = ref(0)

/* 用户卡片：点头像/昵称看对方是谁、哪个小队（整卡是链接，必须 stop+prevent 防跳转） */
const ucOpen = ref(false)
const ucUser = ref({})
function openUser(u, e) {
  if (e) { e.stopPropagation(); e.preventDefault() }
  ucUser.value = u || {}
  ucOpen.value = true
}

async function load() {
  loading.value = true
  const rows = await api.getForumPosts({
    topic: topic.value,
    sort: sort.value
  })
  list.value = Array.isArray(rows) ? rows : []
  loading.value = false
}
async function loadUnread() {
  const ns = await api.getNotifications()
  unread.value = (Array.isArray(ns) ? ns : []).filter((n) => !n.read).length
}
function setTopic(t) {
  topic.value = t === '全部' ? '' : t
  load()
}
function setSort(s) {
  sort.value = s
  load()
}

// ---------- 轻量下拉刷新（移动端触摸；桌面自然不触发） ----------
const ptr = ref(0)
const ptrReady = ref(false)
const refreshing = ref(false)
let startY = 0
let touching = false
function onTouchStart(e) {
  if (window.scrollY > 0 || refreshing.value) return
  startY = e.touches[0].clientY
  touching = true
}
function onTouchMove(e) {
  if (!touching || window.scrollY > 0 || refreshing.value) return
  const dy = e.touches[0].clientY - startY
  if (dy > 0) ptr.value = Math.min(dy * 0.45, 80)
  ptrReady.value = ptr.value >= 60
}
async function onTouchEnd() {
  if (!touching) return
  touching = false
  if (ptrReady.value) {
    refreshing.value = true
    await load()
    await loadUnread()
  }
  ptr.value = 0
  ptrReady.value = false
  refreshing.value = false
}

useReloadCurrent(load)
onMounted(() => { load(); loadUnread() })
onUnmounted(() => { touching = false })
</script>

<template>
  <div
    class="container page"
    @touchstart="onTouchStart"
    @touchmove="onTouchMove"
    @touchend="onTouchEnd"
  >
    <!-- 刷新指示器 -->
    <div class="ptr" :style="{ height: (refreshing ? 56 : ptr) + 'px' }">
      <span v-if="refreshing">刷新中…</span>
      <span v-else>{{ ptrReady ? '松开刷新' : '下拉刷新' }}</span>
    </div>

    <div class="head">
      <h1 class="page-title">交流社区</h1>
      <div class="head-actions">
        <router-link to="/notifications" class="bell" aria-label="通知中心">
          <Bell :size="20" :stroke-width="1.5" />
          <em v-if="unread > 0" class="badge">{{ unread > 99 ? '99+' : unread }}</em>
        </router-link>
        <router-link to="/forum/new" class="btn publish">发布帖子</router-link>
      </div>
    </div>

    <OfflineBanner />

    <!-- 话题分栏 -->
    <div class="tabs topic-tabs" role="tablist">
      <button
        v-for="t in topics"
        :key="t"
        class="tab"
        :class="{ on: (topic || '全部') === t }"
        @click="setTopic(t)"
      >{{ t }}</button>
    </div>

    <!-- 排序 -->
    <div class="tabs sort-tabs">
      <button
        v-for="s in sorts"
        :key="s.key"
        class="tab sort-tab"
        :class="{ on: sort === s.key }"
        @click="setSort(s.key)"
      >{{ s.label }}</button>
    </div>

    <div v-if="loading" class="feed" aria-hidden="true">
      <div v-for="i in 3" :key="i" class="card post-skel">
        <Skeleton height="12px" width="50px" radius="4px" style="margin-bottom: 10px" />
        <Skeleton height="18px" style="margin-bottom: 10px" />
        <Skeleton :rows="2" height="12px" style="margin-bottom: 12px" />
        <Skeleton height="12px" width="40%" />
      </div>
    </div>
    <p v-else-if="list.length === 0" class="card state">
      这里还没有帖子，来抢沙发吧～
    </p>

    <!-- 信息流卡片：整卡可点，桌面双列 -->
    <div v-else class="feed">
      <router-link
        v-for="p in list"
        :key="p.id"
        :to="`/forum/${p.id}`"
        class="card post-card"
      >
        <div class="badges">
          <span v-if="p.pinned" class="b b-pin"><Pin :size="11" :stroke-width="1.5" />置顶</span>
          <span v-if="p.featured" class="b b-gold">精华</span>
          <span v-if="p.status === 'pending'" class="b b-wait">待审核</span>
          <span class="b b-topic">{{ p.topic }}</span>
        </div>
        <h2 class="title">{{ p.title }}</h2>
        <p class="excerpt">{{ (p.content || '').slice(0, 72) }}</p>
        <div class="foot">
          <span
            class="byline clickable"
            role="button"
            tabindex="0"
            :aria-label="`查看 ${(p.authorName || p.author)} 的资料`"
            @click="openUser({
              userId: p.authorId,
              name: p.authorName || p.author,
              team: p.author,
              verifyStatus: p.authorVerified ? 'verified' : '',
              avatar: p.authorAvatar,
              school: p.authorSchool
            }, $event)"
            @keydown.enter="openUser({
              userId: p.authorId,
              name: p.authorName || p.author,
              team: p.author,
              verifyStatus: p.authorVerified ? 'verified' : '',
              avatar: p.authorAvatar,
              school: p.authorSchool
            }, $event)"
          >
            <span class="avatar-mini">
              <img v-if="p.authorAvatar" :src="p.authorAvatar" alt="" />
              <i v-else>{{ [...(p.authorName || p.author || '乡')][0] }}</i>
            </span>
            <span class="author">{{ p.authorName || p.author }}</span>
            <BadgeCheck v-if="p.authorVerified" :size="13" class="vfy" title="已完成校园认证" />
            <span v-else-if="p.authorName" class="unvfy" title="未完成校园认证，内容由其本人负责">未认证</span>
          </span>
          <span class="dot-sep">·</span>
          <span>{{ p.date }}</span>
          <span class="dot-sep">·</span>
          <span class="ic"><MessageCircle :size="13" :stroke-width="1.5" />{{ (p.replies || []).length }}</span>
          <span class="dot-sep">·</span>
          <span class="ic"><Flame :size="13" :stroke-width="1.5" />{{ p.heat }}</span>
        </div>
      </router-link>
    </div>

    <!-- 悬浮发布按钮已由 App.vue 全局 FAB 提供（移动端 Tab 栏中间凸起钮 + 桌面顶栏「发布」），
         此处不再重复，避免双按钮堆叠 -->
    <ToastHost />

    <!-- 用户卡片：点头像/昵称弹出 -->
    <UserCard
      v-model:open="ucOpen"
      :user-id="ucUser.userId"
      :name="ucUser.name"
      :team="ucUser.team"
      :identity="ucUser.identity"
      :verify-status="ucUser.verifyStatus"
      :avatar="ucUser.avatar"
      :school="ucUser.school"
    />
  </div>
</template>

<style scoped>
.page { padding-top: 24px; padding-bottom: 40px; }
.page-title { font-size: 24px; margin: 0; }
.head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 14px; }
.head-actions { display: flex; align-items: center; gap: 12px; }

/* 桌面端顶栏已经有「发布」和「通知」，页面里再放一份就是两个同款红按钮抢焦点。
   只在移动端保留（移动端没有顶栏发布入口）。 */
@media (min-width: 1024px) {
  .head-actions { display: none; }
}
.bell {
  position: relative;
  font-size: 20px;
  min-width: 44px;
  min-height: 44px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
}
.bell:hover { text-decoration: none; background: rgba(46, 90, 67, 0.08); }
.badge {
  position: absolute;
  top: 4px;
  right: 0;
  background: var(--c-red);
  color: #fff;
  font-style: normal;
  font-size: 11px;
  line-height: 1;
  padding: 3px 6px;
  border-radius: 999px;
}
.publish { padding: 10px 18px; }

.ptr {
  overflow: hidden;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  color: var(--c-text-soft);
  font-size: 13px;
  transition: height 0.15s;
}

/* 话题：下划线式标签。两排同款药丸按钮是"信息噪音"的典型来源，
   这里让「话题」走下划线、「排序」走右侧分段，两者一眼能分出层级。 */
.tabs { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 4px; }
.topic-tabs {
  gap: 22px;
  border-bottom: 1px solid var(--c-line);
  margin-bottom: 12px;
  overflow-x: auto;
  scrollbar-width: none;
}
.topic-tabs::-webkit-scrollbar { display: none; }
.tab {
  position: relative;
  border: none;
  background: transparent;
  border-radius: 0;
  padding: 0 2px;
  min-height: 44px;
  cursor: pointer;
  color: var(--ink-3);
  font-size: 14px;
  white-space: nowrap;
  transition: color 0.16s ease;
}
.tab:hover { color: var(--ink-1); }
.topic-tabs .tab.on { color: var(--c-red); font-weight: 600; }
.topic-tabs .tab.on::after {
  content: '';
  position: absolute;
  left: 0; right: 0; bottom: -1px;
  height: 2px;
  border-radius: 2px;
  background: var(--c-red);
}

.sort-tabs { justify-content: flex-end; gap: 2px; margin-bottom: 14px; }
.sort-tabs .tab {
  min-height: 30px;
  padding: 0 12px;
  font-size: 12.5px;
  border-radius: 7px;
  color: var(--ink-4);
}
.sort-tabs .tab.on {
  background: var(--fill, #F5F1EA);
  color: var(--ink-1);
  font-weight: 500;
}
.sort-tabs .tab.on::after { display: none; }

.state { color: var(--c-text-soft); text-align: center; padding: 32px 16px; }

.feed { display: grid; gap: 14px; grid-template-columns: 1fr; }
.post-card { color: var(--c-text); display: block; padding: 18px; transition: border-color 0.18s ease, box-shadow 0.18s ease; }
.post-card:hover { text-decoration: none; border-color: var(--ink-5); box-shadow: var(--shadow-sm); }
.badges { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.b { font-size: 12px; padding: 2px 8px; border-radius: 4px; }
.b-topic { color: var(--c-green); background: rgba(46, 90, 67, 0.08); }
.b-gold { color: #8a5a12; background: rgba(232, 163, 61, 0.18); }
.b-pin { color: var(--c-red); background: rgba(200, 16, 46, 0.08); }
.b-wait { color: var(--c-text-soft); background: rgba(107, 107, 107, 0.12); }
.title { font-size: 17px; margin: 0 0 6px; line-height: 1.45; }
.excerpt {
  font-size: 14px; color: var(--c-text-soft); margin: 0 0 12px;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.foot { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; font-size: 12px; color: var(--c-text-soft); }
.foot .ic { display: inline-flex; align-items: center; gap: 3px; }
/* 作者署名：小头像 + 昵称 + 认证状态。三样凑齐，读者才知道这是谁说的 */
.byline { display: inline-flex; align-items: center; gap: 5px; }
.byline.clickable { cursor: pointer; border-radius: 6px; }
.byline.clickable:hover .author { text-decoration: underline; }
.avatar-mini {
  width: 19px; height: 19px; border-radius: 50%; overflow: hidden; flex: none;
  display: grid; place-items: center; background: linear-gradient(135deg, var(--c-red), var(--c-gold));
  color: #fff; font-size: 10px; font-style: normal;
}
.avatar-mini img { width: 100%; height: 100%; object-fit: cover; }
.avatar-mini i { font-style: normal; font-weight: 600; }
.vfy { color: var(--c-green); flex: none; }
.unvfy {
  font-size: 10.5px; color: var(--c-text-mute); border: 1px solid var(--c-line);
  border-radius: 4px; padding: 0 4px; line-height: 1.5;
}
.dot-sep { opacity: 0.5; }
.b-pin { display: inline-flex; align-items: center; gap: 3px; }

.fab { /* 已由全局 FAB 取代，样式保留空壳以防旧缓存引用 */
  display: none;
}

@media (min-width: 1024px) {
  .feed { grid-template-columns: 1fr 1fr; }
}
</style>
