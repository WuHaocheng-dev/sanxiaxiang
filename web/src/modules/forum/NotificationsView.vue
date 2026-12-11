<script setup>
/**
 * 通知中心：被回复 / 被点赞 / @提及 / 举报处理结果。
 *
 * 修掉的三处硬伤：
 *   ① 模板读的是 n.text，而服务层返回的是 { title, body } —— 于是每一条通知
 *      都只剩一个图标和日期，正文永远空白，用户以为「没人回复我」。
 *   ② 通知不可点，看到了也回不到那条帖子。
 *   ③ 一进页面就全部标记已读，红点消失得莫名其妙，用户还没看清是哪条。
 *
 * 现在：标题 + 摘录两行、整条可点回帖、按「今天/更早」分组，读不读由用户决定。
 */
import { ref, computed, onMounted } from 'vue'
import { todayISO } from '../../utils/date.js'
import { useRouter } from 'vue-router'
import { MessageCircle, ThumbsUp, AtSign, ShieldCheck, Bell, CheckCheck, ArrowRight } from 'lucide-vue-next'
import api from '../../services/api.js'
import bus from '../../utils/bus.js'
import ToastHost from './components/ToastHost.vue'

const router = useRouter()
const list = ref([])
const loading = ref(true)

const ICONS = { reply: MessageCircle, like: ThumbsUp, mention: AtSign, report: ShieldCheck }
const LABELS = { reply: '回复', like: '点赞', mention: '提到你', report: '举报处理' }

const unreadCount = computed(() => list.value.filter((n) => !n.read).length)

/** 按自然日分组，比一长串同样格式的日期好扫 */
const groups = computed(() => {
  const today = todayISO()
  const g = [
    { key: 'today', label: '今天', items: [] },
    { key: 'earlier', label: '更早', items: [] }
  ]
  list.value.forEach((n) => {
    const d = String(n.date || '').slice(0, 10)
    if (d === today) g[0].items.push(n)
    else g[1].items.push(n)
  })
  return g.filter((x) => x.items.length)
})

async function load() {
  loading.value = true
  const rows = await api.getNotifications().catch(() => [])
  list.value = Array.isArray(rows) ? rows : []
  loading.value = false
}

async function open(n) {
  if (!n.read) {
    n.read = true
    api.markOneRead?.(n.id).catch(() => {})
  }
  if (n.postId) router.push(`/forum/${n.postId}`)
}

async function markAll() {
  if (!unreadCount.value) return
  list.value.forEach((n) => { n.read = true })
  await api.markNotificationsRead().catch(() => {})
  bus.emit('notify', '已全部标为已读')
}

onMounted(load)
</script>

<template>
  <div class="container page">
    <router-link to="/forum" class="back">← 返回社区</router-link>

    <div class="head-row">
      <h1 class="page-title">
        通知中心
        <span v-if="unreadCount" class="unread-pill">{{ unreadCount }} 条未读</span>
      </h1>
      <button v-if="unreadCount" class="mark-all" @click="markAll">
        <CheckCheck :size="15" />全部已读
      </button>
    </div>

    <p v-if="loading" class="card state">加载中…</p>

    <div v-else-if="!list.length" class="card empty">
      <span class="empty-ic"><Bell :size="26" :stroke-width="1.4" /></span>
      <h2>还没有通知</h2>
      <p>有人回复你的帖子、给你的内容点赞，或提到你时，会出现在这里。</p>
      <router-link to="/forum" class="btn">去社区看看<ArrowRight :size="15" /></router-link>
    </div>

    <template v-else>
      <section v-for="g in groups" :key="g.key" class="group">
        <h2 class="group-label">{{ g.label }}</h2>
        <div class="notif-list">
          <button
            v-for="n in g.items"
            :key="n.id"
            class="card notif"
            :class="{ unread: !n.read }"
            @click="open(n)"
          >
            <span class="icon" :class="'ic-' + n.type">
              <component :is="ICONS[n.type] || Bell" :size="18" :stroke-width="1.6" />
            </span>
            <span class="body">
              <span class="line1">
                <b class="text">{{ n.title || LABELS[n.type] || '新通知' }}</b>
                <span class="date">{{ n.date }}</span>
              </span>
              <span v-if="n.body" class="excerpt">{{ n.body }}</span>
            </span>
            <span v-if="!n.read" class="dot" aria-label="未读"></span>
          </button>
        </div>
      </section>
    </template>

    <ToastHost />
  </div>
</template>

<style scoped>
.page { padding-top: 24px; padding-bottom: 48px; max-width: 720px; }
.back { font-size: 14px; }
.head-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 10px 0 16px; }
.page-title { font-size: 22px; margin: 0; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.unread-pill {
  font-family: var(--font-body, inherit); font-size: 12px; font-weight: 500;
  color: var(--c-red); background: var(--c-red-soft);
  border-radius: 999px; padding: 2px 9px;
}
.mark-all {
  display: inline-flex; align-items: center; gap: 4px; flex: none;
  border: 1px solid var(--c-line); background: var(--c-card); border-radius: 999px;
  padding: 7px 12px; font-size: 12.5px; color: var(--c-text-soft); cursor: pointer;
}
.mark-all:hover { color: var(--c-text); border-color: var(--c-text-mute); }

.state { color: var(--c-text-soft); text-align: center; padding: 28px 16px; }

.empty { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 44px 24px; gap: 8px; }
.empty-ic {
  width: 56px; height: 56px; border-radius: 50%; display: grid; place-items: center;
  background: rgba(46, 107, 79, .08); color: var(--c-green); margin-bottom: 4px;
}
.empty h2 { font-size: 17px; margin: 0; }
.empty p { font-size: 13px; color: var(--c-text-soft); margin: 0 0 10px; max-width: 300px; line-height: 1.7; }
.empty .btn { display: inline-flex; align-items: center; gap: 5px; font-size: 13.5px; }

.group { margin-bottom: 18px; }
.group-label {
  font-size: 12.5px; font-weight: 600; color: var(--c-text-mute);
  letter-spacing: .06em; margin: 0 0 8px 2px;
}
.notif-list { display: flex; flex-direction: column; gap: 8px; }
.notif {
  display: flex; align-items: flex-start; gap: 12px; padding: 13px 15px;
  text-align: left; width: 100%; cursor: pointer;
  background: var(--c-card); border: 1px solid var(--c-line); border-radius: 12px;
  transition: border-color .16s, box-shadow .16s;
}
.notif:hover { border-color: var(--c-text-mute); box-shadow: var(--shadow-sm, 0 2px 8px rgba(0,0,0,.05)); }
.notif.unread { background: linear-gradient(0deg, rgba(200,16,46,.035), rgba(200,16,46,.035)), var(--c-card); }
.icon {
  width: 36px; height: 36px; flex: none; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  background: rgba(46, 107, 79, .08); color: var(--c-green);
}
.ic-like { background: rgba(200, 16, 46, .08); color: var(--c-red); }
.ic-mention { background: rgba(180, 130, 40, .12); color: #8A6212; }
.ic-report { background: rgba(107, 107, 107, .1); color: var(--c-text-soft); }
.body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.line1 { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.text { font-size: 14px; color: var(--c-text); font-weight: 600; }
.date { font-size: 11.5px; color: var(--c-text-mute); flex: none; }
.excerpt {
  font-size: 13px; color: var(--c-text-soft); line-height: 1.55;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--c-red); margin-top: 14px; flex: none; }
</style>
