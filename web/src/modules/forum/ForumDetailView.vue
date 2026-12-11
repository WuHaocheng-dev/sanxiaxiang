<script setup>
/**
 * 帖子详情：正文 + 回帖流（@提及高亮）+ 点赞/收藏/关注作者 + 举报弹窗。
 * 回帖栏移动端 sticky 底部（拇指热区），桌面端随流布局。
 */
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Pin, Eye, ThumbsUp, Star, UserPlus, UserCheck, Flag, Share2, CornerDownRight, ChevronDown, X, BadgeCheck } from 'lucide-vue-next'
import api from '../../services/api.js'
import * as rec from '../../services/domains/recommend.js'
import bus from '../../utils/bus.js'
import ToastHost from './components/ToastHost.vue'
import Lightbox from '../gallery/components/Lightbox.vue'
import MediaGrid from '../../components/ui/MediaGrid.vue'
import UserCard from '../../components/UserCard.vue'

const route = useRoute()
const post = ref(null)
const notFound = ref(false)
const replyText = ref('')
const sending = ref(false)

/* 用户卡片（点头像/昵称弹出：看对方是谁、哪个小队、换微信/QQ 联系） */
const ucOpen = ref(false)
const ucUser = ref({})
function openUser(u) {
  ucUser.value = u || {}
  ucOpen.value = true
}

const liked = ref(false)
const collected = ref(false)
const followed = ref(false)

const showReport = ref(false)
const reportReasons = ['内容不实', '广告垃圾', '人身攻击', '其他']
const reportReason = ref('')
const reportNote = ref('')

async function load(id) {
  post.value = await api.getForumPost(id)
  notFound.value = !post.value
  // 兴趣画像埋点：仅记录粗粒度标签（主题/地区），本地存储，可一键清除
  if (post.value) {
    // 恢复「我对这篇帖子的动作状态」。
    // 不恢复的话刷新后点赞/收藏按钮会回到未选中，用户以为自己刚才没点上，
    // 于是再点一次——反而把已有的赞取消了。
    try {
      const r = await api.getPostReactions(post.value.id)
      liked.value = Boolean(r.liked)
      collected.value = Boolean(r.collected)
      if (Number.isFinite(Number(r.likes))) post.value.likes = Number(r.likes)
      if (r.collects !== null && r.collects !== undefined) post.value.collects = r.collects
      followed.value = await api.isFollowing(post.value.author)
    } catch { /* 状态恢复失败不影响阅读 */ }

    try {
      rec.learn('view', {
        theme: post.value.topic || post.value.theme,
        province: post.value.province || post.value.province_code,
        school: post.value.school || post.value.team_name,
        authorId: post.value.author_id
      })
    } catch { /* 画像学习失败不影响阅读 */ }
  }
}
onMounted(() => {
  load(route.params.id)
  window.addEventListener('scroll', onScroll, { passive: true })
  onScroll()
})
onUnmounted(() => window.removeEventListener('scroll', onScroll))
watch(() => route.params.id, (id) => load(id))

/* ---------------- 图文/视频混排数据 ----------------
   优先取结构化 media（含视频/图注），其次把 images 数组包成图片项，向后兼容旧帖 */
const detailMedia = computed(() => {
  if (Array.isArray(post.value?.media) && post.value.media.length) return post.value.media
  return (post.value?.images || []).map((src) => ({ type: 'image', src }))
})

/* ---------------- 图片灯箱（复用 gallery Lightbox：左右切换 + ESC/遮罩关闭） ---------------- */
const lbIndex = ref(-1)
const lbList = computed(() =>
  detailMedia.value
    .filter((m) => m.type !== 'video')
    .map((m, i) => ({
      image: m.src,
      title: `${post.value.title} · 配图 ${i + 1}`,
      category: post.value.topic,
      date: post.value.date
    }))
)

/** MediaGrid 的打开回调 → 灯箱索引（混排里跳过视频项） */
function onMediaOpen(mediaIndex) {
  const m = detailMedia.value[mediaIndex]
  if (!m || m.type === 'video') return
  const imgIdx = detailMedia.value.slice(0, mediaIndex + 1).filter((x) => x.type !== 'video').length - 1
  lbIndex.value = Math.max(0, imgIdx)
}

/** 分享：优先系统分享（标题+摘要+URL），不支持降级复制链接 toast */
async function onShare() {
  if (!post.value) return
  const text = `${post.value.title}｜${String(post.value.content || '').slice(0, 80)}`
  const url = window.location.href
  if (navigator.share) {
    try {
      await navigator.share({ title: post.value.title, text, url })
    } catch { /* 用户取消分享，不提示 */ }
  } else {
    try {
      await navigator.clipboard.writeText(`${text} ${url}`)
      bus.emit('notify', '链接已复制，快去粘贴分享吧')
    } catch {
      bus.emit('notify', '复制失败，请手动复制地址栏链接')
    }
  }
}

/* ---------------- 楼层与引用回复 ----------------
   借鉴高校 BBS（水木/未名）的楼层制 + 现代论坛（Discourse）的楼中楼：
   - 顶层回帖按时间顺序编楼层号，楼主回复带「楼主」标识
   - 每个楼层可"回复"，形成楼中楼（两级，不再无限嵌套 —— 深度一多就不可读）
   - 父楼被删时子回复提升为顶层，而不是整段消失
   - 超过 2 条子回复折叠，避免单楼吃掉整屏 */
const replyTarget = ref(null) // { id, author, floor }
const expanded = ref({})      // { [topReplyId]: true }
const replyInput = ref(null)

const allReplies = computed(() => post.value?.replies || [])

const topReplies = computed(() => {
  const ids = new Set(allReplies.value.map((r) => String(r.id)))
  return allReplies.value.filter((r) => !r.parentId || !ids.has(String(r.parentId)))
})

function childrenOf(topId) {
  return allReplies.value.filter((r) => r.parentId != null && String(r.parentId) === String(topId))
}

/** 楼层号：只在顶层排行，楼中楼不占楼层（与 BBS 一致） */
function floorOf(reply) {
  return topReplies.value.findIndex((t) => String(t.id) === String(reply.id)) + 1
}

function isAuthorReply(reply) {
  return Boolean(post.value?.author) && reply.author === post.value.author
}

function startReply(reply) {
  replyTarget.value = { id: String(reply.id), author: reply.author, floor: floorOf(reply) }
  // 楼中楼里回复某条子回复时，挂到它的父楼下面，保持两级结构
  if (reply.parentId) {
    replyTarget.value.id = String(reply.parentId)
    replyTarget.value.floor = floorOf({ id: reply.parentId })
  }
  requestAnimationFrame(() => {
    replyInput.value?.focus()
    replyInput.value?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  })
}

function cancelReply() {
  replyTarget.value = null
}

function toggleExpand(id) {
  expanded.value = { ...expanded.value, [String(id)]: !expanded.value[String(id)] }
}

const visibleChildren = (top) => {
  const list = childrenOf(top.id)
  return expanded.value[String(top.id)] ? list : list.slice(0, 2)
}

/* ---------------- 正文排版（轻量标记，不引第三方库） ----------------
   投稿人习惯写"1. …""- …""> 引用"，全塞进一个 <p> 里会连成一片，
   读起来就是"没排版"。这里只认四种最常见写法，其余原样输出 —— 宁可少渲染，不要猜错。 */
function inlineParts(text) {
  const parts = []
  const re = /(\*\*[^*]+\*\*)|(@[A-Za-z0-9_一-龥·]{2,20})/g
  let last = 0
  let m
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push({ kind: 'text', value: text.slice(last, m.index) })
    if (m[1]) parts.push({ kind: 'bold', value: m[1].slice(2, -2) })
    else parts.push({ kind: 'mention', value: m[2] })
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push({ kind: 'text', value: text.slice(last) })
  return parts.length ? parts : [{ kind: 'text', value: text }]
}

function renderBody(text) {
  const lines = String(text || '').split('\n')
  const blocks = []
  let para = []
  let list = null
  const flushPara = () => {
    if (para.length) {
      blocks.push({ type: 'p', text: para.join('\n') })
      para = []
    }
  }
  const flushList = () => {
    if (list) {
      blocks.push(list)
      list = null
    }
  }
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '')
    if (!line.trim()) { flushPara(); flushList(); continue }

    const quote = line.match(/^\s*>\s?(.*)$/)
    if (quote) {
      flushPara(); flushList()
      const prev = blocks[blocks.length - 1]
      // 连续的 > 行合并成一个引用块，别拆成一堆单行引用
      if (prev && prev.type === 'quote') prev.text += '\n' + quote[1]
      else blocks.push({ type: 'quote', text: quote[1] })
      continue
    }

    const ol = line.match(/^\s*(\d{1,2})[.、)]\s+(.*)$/)
    const ul = line.match(/^\s*[-*·]\s+(.*)$/)
    if (ol || ul) {
      flushPara()
      const kind = ol ? 'ol' : 'ul'
      if (!list || list.kind !== kind) { flushList(); list = { type: 'list', kind, items: [] } }
      list.items.push(ol ? ol[2] : ul[1])
      continue
    }

    flushList()
    para.push(line)
  }
  flushPara(); flushList()
  return blocks.length ? blocks : [{ type: 'p', text: '' }]
}

/* 阅读进度：长帖读到哪里，顶部一条细线（知乎 / 微信读书都有，成本极低但很"有数"） */
const readProgress = ref(0)
function onScroll() {
  const el = document.documentElement
  const max = el.scrollHeight - el.clientHeight
  readProgress.value = max > 0 ? Math.min(100, Math.max(0, (el.scrollTop / max) * 100)) : 0
}

async function sendReply() {
  const c = replyText.value.trim()
  if (!c || !post.value || sending.value) return
  sending.value = true
  try {
    await api.addReply(post.value.id, { content: c, parentId: replyTarget.value?.id || null })
    try { rec.learn('reply', { theme: post.value.topic || post.value.theme }) } catch { /* 忽略 */ }
    replyText.value = ''
    // 刚回复的那一楼保持展开，否则用户看不到自己发的这条
    if (replyTarget.value?.id) expanded.value = { ...expanded.value, [replyTarget.value.id]: true }
    replyTarget.value = null
    bus.emit('notify', '回复已发送')
    await load(post.value.id)
  } catch (e) {
    // 此前没有 catch：未登录/命中敏感词/网络失败时用户点了「发送」毫无反应，
    // 只在控制台留下一条未处理的 Promise 拒绝
    bus.emit('notify', e?.message || '回复失败，请稍后重试')
  } finally {
    sending.value = false
  }
}

async function onLike() {
  if (!post.value) return
  try {
    const r = await api.toggleLike(post.value.id)
    liked.value = r.liked
    post.value.likes = r.likes
    if (r.liked) {
      try { rec.learn('like', { theme: post.value.topic || post.value.theme }) } catch { /* 忽略 */ }
    }
  } catch (e) {
    // 未登录 / 网络失败时此前是未处理的 Promise 拒绝：点了完全没反应
    bus.emit('notify', e?.message || '点赞失败，请稍后重试')
  }
}
async function onCollect() {
  if (!post.value) return
  try {
    const r = await api.toggleCollect(post.value.id)
    collected.value = r.collected
    post.value.collects = r.collects
    bus.emit('notify', r.collected ? '已加入收藏' : '已取消收藏')
  } catch (e) {
    bus.emit('notify', e?.message || '收藏失败，请稍后重试')
  }
}
async function onFollow() {
  if (!post.value) return
  try {
    // social.toggleFollow 返回 { following }，不是 { followed }
    const r = await api.toggleFollow(post.value.author)
    followed.value = r.following
    bus.emit('notify', r.following ? `已关注 ${post.value.authorName || post.value.author}` : '已取消关注')
  } catch (e) {
    bus.emit('notify', e?.message || '关注失败，请稍后重试')
  }
}
async function submitReport() {
  if (!post.value) return
  await api.reportPost(post.value.id, reportReason.value + (reportNote.value ? '：' + reportNote.value : ''))
  showReport.value = false
  reportReason.value = ''
  reportNote.value = ''
  bus.emit('notify', '举报已提交')
}
</script>

<template>
  <div class="container page">
    <div class="read-progress" :style="{ transform: `scaleX(${readProgress / 100})` }" aria-hidden="true"></div>
    <router-link to="/forum" class="back">← 返回社区</router-link>

    <div v-if="notFound" class="card state">
      <h2>未找到该帖子</h2>
      <p>它可能已被删除，或链接有误。</p>
    </div>

    <template v-else-if="post">
      <!-- 正文卡片 -->
      <article class="card detail">
        <div class="badges">
          <span v-if="post.pinned" class="b b-pin"><Pin :size="11" :stroke-width="1.5" />置顶</span>
          <span v-if="post.featured" class="b b-gold">精华</span>
          <span v-if="post.status === 'pending'" class="b b-wait">待审核</span>
          <span class="b b-topic">{{ post.topic }}</span>
        </div>
        <h1 class="title">{{ post.title }}</h1>
        <button
          class="byline is-btn"
          @click="openUser({
            userId: post.authorId,
            name: post.authorName || post.author,
            team: post.author,
            verifyStatus: post.authorVerified ? 'verified' : '',
            avatar: post.authorAvatar,
            school: post.authorSchool
          })"
        >
          <span class="by-avatar">
            <img v-if="post.authorAvatar" :src="post.authorAvatar" alt="" />
            <i v-else>{{ [...(post.authorName || post.author || '乡')][0] }}</i>
          </span>
          <span class="by-main">
            <span class="by-name">
              {{ post.authorName || post.author }}
              <BadgeCheck v-if="post.authorVerified" :size="14" class="vfy" />
              <em v-else-if="post.authorName" class="unvfy">未认证</em>
            </span>
            <span class="by-sub">
              <template v-if="post.authorSchool">{{ post.authorSchool }} · </template>
              <template v-if="post.authorName">{{ post.date }} · </template>
              <span class="ic"><Eye :size="12" :stroke-width="1.5" />{{ post.views }}</span>
            </span>
          </span>
        </button>
        <div class="content body">
          <template v-for="(b, i) in renderBody(post.content)" :key="i">
            <p v-if="b.type === 'p'">
              <template v-for="(part, j) in inlineParts(b.text)" :key="j">
                <strong v-if="part.kind === 'bold'">{{ part.value }}</strong>
                <span v-else-if="part.kind === 'mention'" class="mention">{{ part.value }}</span>
                <template v-else>{{ part.value }}</template>
              </template>
            </p>
            <blockquote v-else-if="b.type === 'quote'">{{ b.text }}</blockquote>
            <ol v-else-if="b.type === 'list' && b.kind === 'ol'">
              <li v-for="(it, k) in b.items" :key="k">{{ it }}</li>
            </ol>
            <ul v-else-if="b.type === 'list' && b.kind === 'ul'">
              <li v-for="(it, k) in b.items" :key="k">{{ it }}</li>
            </ul>
          </template>
          <!-- 图文/视频混排：1 大图、2 两列、3 一大两小、4 田字、5+ 九宫格 -->
          <MediaGrid :media="detailMedia" @open="onMediaOpen" />
        </div>

        <!-- 操作栏：≥44px 触控区 -->
        <div class="actions">
          <button class="act" :class="{ on: liked }" @click="onLike">
            <ThumbsUp :size="16" :stroke-width="1.5" />{{ post.likes || 0 }}
          </button>
          <button class="act" :class="{ on: collected }" @click="onCollect" :title="collected ? '已收藏' : '收藏'">
            <Star :size="16" :stroke-width="1.5" /><span v-if="post.collects">{{ post.collects }}</span>
          </button>
          <button class="act" :class="{ on: followed }" @click="onFollow">
            <UserCheck v-if="followed" :size="16" :stroke-width="1.5" />
            <UserPlus v-else :size="16" :stroke-width="1.5" />
            {{ followed ? '已关注' : '关注作者' }}
          </button>
          <button class="act" @click="onShare">
            <Share2 :size="16" :stroke-width="1.5" />分享
          </button>
          <button class="act act-warn" @click="showReport = true">
            <Flag :size="16" :stroke-width="1.5" />举报
          </button>
        </div>
      </article>

      <!-- 回帖流：楼层制 -->
      <h2 class="reply-title">
        全部回帖（{{ allReplies.length }}）
        <span v-if="allReplies.length" class="reply-sub">按时间正序 · 楼层号固定</span>
      </h2>
      <p v-if="!topReplies.length" class="card state">还没有回帖，来抢沙发～</p>
      <div v-else class="replies">
        <div
          v-for="r in topReplies"
          :id="`floor-${r.id}`"
          :key="r.id"
          class="card reply"
        >
          <div class="floor-head">
            <span class="floor-no">{{ floorOf(r) }}</span>
            <span
              class="author clickable"
              @click="openUser({ userId: r.authorId, name: r.author, team: isAuthorReply(r) ? post.author : '' })"
            >{{ r.author }}</span>
            <span v-if="isAuthorReply(r)" class="lz">楼主</span>
            <span class="floor-date">{{ r.date }}</span>
          </div>
          <p class="reply-content">
            <template v-for="(part, i) in inlineParts(r.content)" :key="i">
              <strong v-if="part.kind === 'bold'">{{ part.value }}</strong>
              <span v-else-if="part.kind === 'mention'" class="mention">{{ part.value }}</span>
              <template v-else>{{ part.value }}</template>
            </template>
          </p>
          <div class="floor-acts">
            <button class="act-mini" @click="startReply(r)">
              <CornerDownRight :size="13" :stroke-width="1.6" />回复
            </button>
            <span v-if="childrenOf(r.id).length" class="floor-count">
              {{ childrenOf(r.id).length }} 条回复
            </span>
          </div>

          <!-- 楼中楼：两级为止，超过 2 条折叠 -->
          <div v-if="childrenOf(r.id).length" class="sub-replies">
            <div v-for="c in visibleChildren(r)" :key="c.id" class="sub-reply">
              <div class="sub-head">
                <span
                  class="author clickable"
                  @click="openUser({ userId: c.authorId, name: c.author, team: isAuthorReply(c) ? post.author : '' })"
                >{{ c.author }}</span>
                <span v-if="isAuthorReply(c)" class="lz">楼主</span>
                <span class="floor-date">{{ c.date }}</span>
                <button class="act-mini ghost" @click="startReply(c)">回复</button>
              </div>
              <p class="sub-content">
                <template v-for="(part, i) in inlineParts(c.content)" :key="i">
                  <strong v-if="part.kind === 'bold'">{{ part.value }}</strong>
                  <span v-else-if="part.kind === 'mention'" class="mention">{{ part.value }}</span>
                  <template v-else>{{ part.value }}</template>
                </template>
              </p>
            </div>
            <button
              v-if="childrenOf(r.id).length > 2"
              class="expand-btn"
              @click="toggleExpand(r.id)"
            >
              <ChevronDown :size="13" :stroke-width="1.6" :class="{ flip: expanded[String(r.id)] }" />
              {{ expanded[String(r.id)] ? '收起' : `展开另外 ${childrenOf(r.id).length - 2} 条` }}
            </button>
          </div>
        </div>
      </div>

      <!-- 回帖输入：移动端 sticky 底部 -->
      <div class="reply-bar">
        <div v-if="replyTarget" class="quote-bar">
          <span class="quote-txt">回复 #{{ replyTarget.floor }} 楼 · {{ replyTarget.author }}</span>
          <button class="quote-x" aria-label="取消引用" @click="cancelReply"><X :size="13" /></button>
        </div>
        <textarea
          ref="replyInput"
          v-model="replyText"
          rows="2"
          :placeholder="replyTarget ? `回复 #${replyTarget.floor} 楼…` : '写下你的回复，@他人可提醒对方'"
        ></textarea>
        <button class="btn send" :disabled="sending || !replyText.trim()" @click="sendReply">
          {{ sending ? '发送中' : '发送' }}
        </button>
      </div>

      <!-- 举报弹窗 -->
      <div v-if="showReport" class="mask" @click.self="showReport = false">
        <div class="card modal">
          <h3>举报帖子</h3>
          <div class="reason-row">
            <button
              v-for="r in reportReasons"
              :key="r"
              class="tab"
              :class="{ on: reportReason === r }"
              @click="reportReason = r"
            >{{ r }}</button>
          </div>
          <textarea v-model="reportNote" rows="3" placeholder="补充说明（可选）"></textarea>
          <div class="modal-actions">
            <button class="btn btn-ghost" @click="showReport = false">取消</button>
            <button class="btn" :disabled="!reportReason" @click="submitReport">提交举报</button>
          </div>
        </div>
      </div>
    </template>

    <div v-else class="card state">加载中…</div>

    <!-- 帖子配图灯箱（内嵌预览，不再 window.open） -->
    <Lightbox v-if="post" :list="lbList" :index="lbIndex" @update:index="lbIndex = $event" />
    <ToastHost />

    <!-- 用户卡片：点头像/昵称弹出，看对方是谁、哪个小队、换微信/QQ 联系 -->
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
.page { padding-top: 24px; padding-bottom: 48px; max-width: 820px; }
.back { font-size: 14px; }
.detail { margin-top: 14px; padding: 22px; }
.badges { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.b { font-size: 12px; padding: 2px 8px; border-radius: 4px; }
.b-topic { color: var(--c-green); background: rgba(46, 90, 67, 0.08); }
.b-gold { color: #8a5a12; background: rgba(232, 163, 61, 0.18); }
.b-pin { color: var(--c-red); background: rgba(200, 16, 46, 0.08); }
.b-wait { color: var(--c-text-soft); background: rgba(107, 107, 107, 0.12); }
.title { font-size: 22px; margin: 0 0 10px; line-height: 1.4; }
.meta { display: flex; gap: 14px; font-size: 13px; color: var(--c-text-soft); flex-wrap: wrap; align-items: center; }
.meta .ic { display: inline-flex; align-items: center; gap: 3px; }
.b-pin { display: inline-flex; align-items: center; gap: 3px; }
.author { color: var(--c-green); font-weight: 600; }

/* 作者署名块：头像 + 昵称 + 认证状态 + 学校/时间，替代原来只有一串名字的一行 */
.byline { display: flex; align-items: center; gap: 10px; margin-top: 2px; }
/* 点头像/昵称看对方资料：把署名块变成按钮，但保留原有排布 */
.byline.is-btn {
  background: none; border: none; padding: 0; margin: 2px 0 0;
  font: inherit; color: inherit; text-align: left; cursor: pointer; width: fit-content;
  border-radius: 10px;
}
.byline.is-btn:hover .by-name { text-decoration: underline; }
.author.clickable { cursor: pointer; }
.author.clickable:hover { text-decoration: underline; opacity: .85; }
.by-avatar {
  width: 38px; height: 38px; border-radius: 50%; flex: none; overflow: hidden;
  display: grid; place-items: center; color: var(--c-text-soft); font-size: 16px; font-weight: 600;
  background: var(--c-line-soft); border: 1px solid var(--c-line);
}
.by-avatar img { width: 100%; height: 100%; object-fit: cover; }
.by-avatar i { font-style: normal; }
.by-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.by-name {
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 14px; font-weight: 600; color: var(--c-text);
}
.vfy { color: var(--c-green); flex: none; }
.unvfy {
  font-size: 11.5px; font-weight: 400; color: var(--c-text-mute);
  border: 1px solid var(--c-line); border-radius: 4px; padding: 0 4px; font-style: normal;
}
.by-sub {
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 12px; color: var(--c-text-mute);
}
.by-sub .ic { display: inline-flex; align-items: center; gap: 3px; }
.content { margin-top: 14px; font-size: 15px; }
.content p { margin: 0 0 10px; }

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 18px;
  padding-top: 16px;
  border-top: 1px solid var(--c-line);
}
.act {
  min-height: 44px;
  padding: 8px 16px;
  border-radius: 999px;
  border: 1px solid var(--c-line);
  background: var(--c-card);
  color: var(--c-text-soft);
  font-size: 14px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.act.on { border-color: var(--c-red); color: var(--c-red); background: rgba(200, 16, 46, 0.06); }
.act-warn { margin-left: auto; }

.reply-title { font-size: 17px; margin: 22px 0 12px; display: flex; align-items: baseline; gap: 10px; }
.reply-sub { font-size: 12px; font-weight: 400; color: var(--c-text-soft); }
.replies { display: flex; flex-direction: column; gap: 12px; }
.reply { padding: 14px 16px; }
.reply-meta { display: flex; gap: 10px; font-size: 12px; color: var(--c-text-soft); margin-bottom: 6px; }
.reply-content { margin: 0; font-size: 14px; line-height: 1.7; white-space: pre-wrap; }
.mention { color: var(--c-red); font-weight: 600; }

/* ---- 楼层头：楼层号做视觉锚点，作者名与楼主标识紧跟其后 ---- */
.floor-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.floor-no {
  min-width: 22px;
  height: 22px;
  padding: 0 6px;
  display: inline-flex; align-items: center; justify-content: center;
  border-radius: 6px;
  background: rgba(31, 29, 26, 0.05);
  color: var(--ink-3);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}
.floor-head .author { font-size: 13.5px; }
.lz {
  font-size: 11.5px;
  padding: 1px 5px;
  border-radius: 3px;
  color: var(--c-red);
  background: rgba(200, 16, 46, 0.08);
  font-weight: 600;
}
.floor-date { margin-left: auto; font-size: 12px; color: var(--ink-4); }
.floor-acts { display: flex; align-items: center; gap: 10px; margin-top: 8px; }
.act-mini {
  display: inline-flex; align-items: center; gap: 4px;
  min-height: 28px;
  padding: 0 8px;
  border: 0; background: none;
  border-radius: 6px;
  color: var(--ink-3);
  font-size: 12px;
  font-family: inherit;
  cursor: pointer;
}
.act-mini:hover { background: rgba(31, 29, 26, 0.05); color: var(--ink-1); }
.act-mini.ghost { min-height: 24px; padding: 0 4px; margin-left: auto; }
.floor-count { font-size: 12px; color: var(--ink-4); }

/* ---- 楼中楼：左侧一条竖线表示从属关系，缩进克制（移动端也放得下） ---- */
.sub-replies {
  margin: 8px 0 0 10px;
  padding-left: 12px;
  border-left: 2px solid var(--c-line);
  display: flex; flex-direction: column; gap: 8px;
}
.sub-reply { padding: 2px 0; }
.sub-head { display: flex; align-items: center; gap: 7px; }
.sub-head .author { font-size: 12.5px; }
.sub-head .floor-date { margin-left: 0; font-size: 11.5px; }
.sub-content { margin: 2px 0 0; font-size: 13px; line-height: 1.65; color: var(--ink-2); white-space: pre-wrap; }
.expand-btn {
  align-self: flex-start;
  display: inline-flex; align-items: center; gap: 4px;
  min-height: 28px; padding: 0 6px;
  border: 0; background: none;
  color: var(--c-green);
  font-size: 12px; font-family: inherit;
  cursor: pointer;
}
.expand-btn .flip { transform: rotate(180deg); }
.expand-btn :deep(svg) { transition: transform 0.18s ease; }

/* ---- 引用条：告诉用户这段话会挂在哪一楼下面 ---- */
.quote-bar {
  flex-basis: 100%;
  display: flex; align-items: center; gap: 8px;
  margin-bottom: 8px;
  padding: 6px 10px;
  border-radius: 7px;
  background: rgba(46, 90, 67, 0.06);
  color: var(--c-green);
  font-size: 12px;
}
.quote-txt { flex: 1; }
.quote-x {
  border: 0; background: none; padding: 2px;
  color: var(--ink-3); cursor: pointer; line-height: 0;
}

/* ---- 阅读进度：长帖读到哪里一目了然 ---- */
.read-progress {
  position: fixed;
  top: 0; left: 0;
  width: 100%; height: 2px;
  transform-origin: 0 50%;
  background: var(--c-red);
  z-index: 60;
  transition: transform 0.08s linear;
}

/* ---- 正文排版：分段、引用块、有序/无序列表 ---- */
.body p { margin: 0 0 12px; font-size: 15px; line-height: 1.85; white-space: pre-wrap; }
.body p:last-child { margin-bottom: 0; }
.body blockquote {
  margin: 0 0 12px;
  padding: 8px 14px;
  border-left: 3px solid var(--c-green);
  background: rgba(46, 90, 67, 0.045);
  border-radius: 0 6px 6px 0;
  color: var(--ink-2);
  font-size: 14.5px;
  line-height: 1.8;
  white-space: pre-wrap;
}
.body ol, .body ul { margin: 0 0 12px; padding-left: 22px; font-size: 15px; line-height: 1.85; }
.body li { margin-bottom: 4px; }
.body strong { font-weight: 700; }

.state { color: var(--c-text-soft); text-align: center; padding: 28px 16px; }

/* 桌面走普通文档流：这里空间够，吸底反而会盖住最后一层楼；
   移动端才吸底，让拇指随时能写字。 */
.reply-bar {
  margin-top: 18px;
  background: var(--c-card);
  border: 1px solid var(--c-line);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  padding: 10px;
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: flex-end;
  z-index: 30;
}
@media (max-width: 900px) {
  .reply-bar {
    position: sticky;
    /* 底栏 56px + 安全区，否则吸底时输入框会被 Tab 栏盖住 */
    bottom: calc(56px + env(safe-area-inset-bottom) + 8px);
  }
}
.reply-bar textarea {
  flex: 1 1 240px;
  min-width: 0;
  border: 1px solid var(--c-line);
  border-radius: 8px;
  padding: 10px 12px;
  font-size: 15px;
  font-family: inherit;
  background: var(--c-bg);
  resize: vertical;
}
.send { min-height: 44px; padding: 10px 20px; }

.mask {
  position: fixed;
  inset: 0;
  background: rgba(43, 43, 43, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 400;
  padding: 16px;
}
.modal { width: 100%; max-width: 420px; }
.modal h3 { margin: 0 0 12px; font-size: 17px; }
.reason-row { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.tab {
  border: 1px solid var(--c-line);
  background: var(--c-card);
  border-radius: 999px;
  padding: 6px 14px;
  min-height: 40px;
  cursor: pointer;
  font-size: 13px;
  color: var(--c-text-soft);
}
.tab.on { background: var(--c-red); border-color: var(--c-red); color: #fff; }
.modal textarea {
  width: 100%;
  border: 1px solid var(--c-line);
  border-radius: 8px;
  padding: 10px 12px;
  font-family: inherit;
  font-size: 14px;
  background: var(--c-bg);
}
.modal-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 14px; }
</style>
