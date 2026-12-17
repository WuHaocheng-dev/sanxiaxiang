<script setup>
/**
 * 私信中心
 * ------------------------------------------------------------------
 * 双栏（≥900px）：左会话列表、右聊天窗；窄屏：列表 → 进会话推一级。
 * 与抖音/微信一致的取舍：会话列表只讲「谁、最后一句、几条未读」，
 * 聊天窗只讲「话」——不塞个人主页卡片，那点信息放到队伍空间去看。
 *
 * 演示模式说明会话里明示：消息存本机、对方不会真的收到——
 * 诚实比假装"已送达"更体面，等远端模式接上就自动消失这行字。
 */
import { ref, computed, onMounted, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ChevronLeft, SendHorizontal, MessageCircle, Users as UsersIcon, X, ShieldCheck } from 'lucide-vue-next'
import api from '../../services/api.js'
import { useAuthStore } from '../../stores/auth.js'
import bus from '../../utils/bus.js'
import Skeleton from '../../components/Skeleton.vue'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const threads = ref([])
const activeId = ref('')
const loading = ref(true)
const draft = ref('')
const scroller = ref(null)

/* 削减私信：首次发送需先签《文明交流公约》（与「换微信/QQ」同一份，全局记一次）。
   签过之后发消息不再打扰；没签过则弹公约，确认后才真正发出。 */
const dmAgreed = ref(localStorage.getItem('sx:contact-agreed') === '1')
const showPact = ref(false)
const pactChecked = ref(false)

const active = computed(() => threads.value.find((t) => t.id === activeId.value) || null)
const totalUnread = computed(() => threads.value.reduce((s, t) => s + (t.unread || 0), 0))

async function load(keepActive = true) {
  loading.value = true
  try {
    threads.value = await api.listThreads()
    // ?team=队伍名：从队伍空间「私信队长」跳进来，直接定位/建会话
    if (!keepActive && route.query.team) {
      try {
        const th = await api.openThread(String(route.query.team))
        if (th) {
          activeId.value = th.id
          if (!threads.value.some((t) => t.id === th.id)) threads.value.push(th)
        }
      } catch (e) {
        // 队伍没有创建人、对方就是自己、网络失败——都要说清楚是哪一种，
        // 否则用户看到的是一个空白会话页，以为私信坏了
        console.warn('[dm] openThread 失败：', e?.message || e)
        bus.emit('notify', e?.message || '打不开这个会话，请稍后再试')
      }
    }
    if (!activeId.value && threads.value.length && window.innerWidth >= 900) {
      activeId.value = threads.value[0].id
    }
  } catch (e) {
    // 没有这层兜底时，listThreads 一抛错 loading 就永远是 true，
    // 页面停在骨架屏上，看起来像「私信页坏了」。
    console.warn('[dm] 加载会话失败：', e?.message || e)
    bus.emit('notify', '会话加载失败，请刷新重试')
  } finally {
    loading.value = false
  }
  if (activeId.value) enter(activeId.value, { silent: true })
}

async function enter(id, { silent = false } = {}) {
  activeId.value = id
  await api.markRead(id)
  const th = threads.value.find((t) => t.id === id)
  if (th) th.unread = 0
  nextTick(() => {
    if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight
  })
  if (!silent) publishUnread()
}

async function publishUnread() {
  const n = await api.totalUnread()
  bus.emit('dm:unread', n)
}

async function send() {
  const text = draft.value.trim()
  if (!text || !active.value) return
  // 发送要求登录：私信是写操作，跟发帖同一道闸
  if (!auth.isAuthed) {
    router.push({ path: '/login', query: { redirect: route.fullPath } })
    return
  }
  // 削减私信：首条消息前先签《文明交流公约》（与「换微信/QQ」同一份，全局只签一次）
  if (!dmAgreed.value) {
    showPact.value = true
    return
  }
  // 乐观更新：先把气泡放上去，再等服务器确认。
  // 这条链路要经过 pages.dev 反代，弱网下单次往返能到十几秒；
  // 不这么做的话，用户点完发送盯着「还没有消息」十几秒，会以为坏了而重复点击。
  const target = active.value
  const optimistic = {
    sender: 'me',
    text,
    at: new Date().toISOString(),
    pending: true
  }
  target.messages.push(optimistic)
  target.lastText = text.slice(0, 40)
  target.lastAt = optimistic.at
  draft.value = ''
  nextTick(() => {
    if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight
  })

  const th = await api.sendMessage(target.id, text).catch((e) => {
    // 失败不要静默：把这条标红，让用户能看见哪条没出去
    optimistic.pending = false
    optimistic.failed = true
    bus.emit('notify', e?.message || '发送失败，请检查网络后重试')
    return null
  })
  if (th) {
    Object.assign(target, th)
  }
}

async function confirmPact() {
  if (!pactChecked.value) return
  localStorage.setItem('sx:contact-agreed', '1')
  dmAgreed.value = true
  showPact.value = false
  pactChecked.value = false
  await send()
}

const timeOf = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  const today = new Date().toDateString()
  return d.toDateString() === today
    ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    : `${d.getMonth() + 1}/${d.getDate()}`
}

onMounted(() => { load(false); publishUnread() })
</script>

<template>
  <div class="msg-page">
    <!-- 左：会话列表 -->
    <section class="threads" :class="{ 'm-hidden': activeId }">
      <h1 class="page-title">私信</h1>
      <p v-if="totalUnread" class="unread-line">{{ totalUnread }} 条未读</p>
      <Skeleton v-if="loading" :rows="4" />
      <template v-else-if="threads.length">
        <button
          v-for="t in threads"
          :key="t.id"
          class="thread"
          :class="{ on: t.id === activeId }"
          @click="enter(t.id)"
        >
          <span class="avatar" aria-hidden="true"><UsersIcon :size="20" /></span>
          <span class="thread-main">
            <span class="thread-top">
              <b class="thread-name">{{ t.peerName }}</b>
              <time class="thread-time">{{ timeOf(t.lastAt) }}</time>
            </span>
            <span class="thread-preview">{{ t.lastText || '打个招呼吧' }}</span>
          </span>
          <span v-if="t.unread" class="thread-dot">{{ t.unread > 9 ? '9+' : t.unread }}</span>
        </button>
      </template>
      <div v-else class="empty">
        <MessageCircle :size="34" />
        <p>还没有会话。</p>
        <p class="empty-sub">去<a :href="'/teams'" @click.prevent="router.push('/teams')">队伍空间</a>点「私信队长」，或者关注一支队伍蹲它的下一份档案。</p>
      </div>
    </section>

    <!-- 右：聊天窗 -->
    <section class="chat" :class="{ 'm-hidden': !activeId }">
      <template v-if="active">
        <header class="chat-head">
          <button class="back" aria-label="返回会话列表" @click="activeId = ''"><ChevronLeft :size="20" /></button>
          <div>
            <b>{{ active.peerName }}</b>
            <small v-if="active.peerSchool">{{ active.peerSchool }}</small>
          </div>
        </header>
        <p class="chat-tip">
          私信仅双方可见，账号注销时删除 · 加微信 / QQ 聊更方便（点对方头像资料卡里的「联系TA」）
        </p>

        <div ref="scroller" class="chat-body">
          <p v-if="active.demo" class="demo-note">演示环境：消息保存在这台设备上，对方还看不到。正式版上线后这里会实时送达。</p>
          <p v-if="!active.messages.length" class="empty-msg">还没有消息。问选题、约走访时间、要联系方式都可以。</p>
          <div
            v-for="(m, i) in active.messages"
            :key="i"
            class="bubble-row"
            :class="{ mine: m.sender === 'me', pending: m.pending, failed: m.failed }"
          >
            <span class="bubble">{{ m.text }}</span>
            <time class="bubble-time">{{ timeOf(m.at) }}</time>
          </div>
        </div>

        <footer class="chat-foot">
          <input
            v-model="draft"
            class="chat-input"
            placeholder="输入消息…"
            maxlength="500"
            @keydown.enter="send"
          />
          <button class="send" :disabled="!draft.trim()" aria-label="发送" @click="send">
            <SendHorizontal :size="17" />
          </button>
        </footer>
      </template>
      <div v-else class="chat-blank">
        <MessageCircle :size="40" />
        <p>选择一个会话，或从队伍空间发起私信</p>
      </div>
    </section>

    <!-- 首条消息前的《文明交流公约》闸（削减私信：签过一次即不再打扰） -->
    <div v-if="showPact" class="mask" @click.self="showPact = false">
      <div class="card pact-modal">
        <button class="x" aria-label="关闭" @click="showPact = false"><X :size="18" /></button>
        <p class="pact-title"><ShieldCheck :size="15" /> 文明交流公约</p>
        <p class="pact-text">
          私信保存在平台数据库中，仅你和对方可以读取，账号注销时删除；请勿发送身份证号、银行卡号等敏感信息。
          交换微信 / QQ 后，沟通移至站外更方便。我承诺：不发送骚扰、广告、诈骗信息；如遭骚扰可随时举报。
        </p>
        <label class="pact-check">
          <input type="checkbox" v-model="pactChecked" />
          <span>我已阅读并同意上述公约</span>
        </label>
        <div class="pact-actions">
          <button class="btn btn-ghost" @click="showPact = false">暂不发送</button>
          <button class="btn" :disabled="!pactChecked" @click="confirmPact">同意并发送</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.msg-page { display: grid; grid-template-columns: 1fr; min-height: calc(100vh - 140px); }
.threads { min-width: 0; }
.page-title { font-size: 20px; margin: 0 0 4px; }
.unread-line { margin: 0 0 10px; color: var(--c-red); font-size: 13px; }
.thread {
  display: flex; align-items: center; gap: 12px; width: 100%;
  padding: 12px; border: 1px solid var(--c-line); border-radius: 12px;
  background: var(--c-card); margin-bottom: 8px; cursor: pointer; text-align: left;
}
.thread.on { border-color: var(--c-green); }
.avatar {
  flex: none; width: 42px; height: 42px; border-radius: 50%;
  display: grid; place-items: center; color: var(--c-green);
  background: color-mix(in srgb, var(--c-green) 10%, transparent);
}
.thread-main { flex: 1; min-width: 0; display: block; }
.thread-top { display: flex; justify-content: space-between; gap: 8px; }
.thread-name { font-size: 14px; }
.thread-time { font-size: 12px; color: var(--c-text-soft); }
.thread-preview {
  display: block; margin-top: 3px; font-size: 13px; color: var(--c-text-soft);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.thread-dot {
  flex: none; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px;
  background: var(--c-red); color: #fff; font-size: 11.5px;
  display: grid; place-items: center;
}
.empty { text-align: center; color: var(--c-text-soft); padding: 60px 0; }
.empty p { margin: 8px 0 0; }
.empty-sub a { color: var(--c-green); }

.chat { display: flex; flex-direction: column; min-height: 0; }
.chat-head { display: flex; align-items: center; gap: 8px; padding: 10px 0; }
.chat-head b { font-size: 15px; display: block; }
.chat-head small { color: var(--c-text-soft); }
.chat-tip {
  margin: 0 0 8px; font-size: 12px; line-height: 1.6; color: var(--c-text-soft);
  background: rgba(46, 90, 67, 0.06); border-radius: 8px; padding: 8px 10px;
}
.mask {
  position: fixed; inset: 0; z-index: 400;
  background: rgba(43, 43, 43, 0.45);
  display: flex; align-items: center; justify-content: center; padding: 16px;
}
.pact-modal { position: relative; width: 100%; max-width: 380px; padding: 22px; }
.pact-modal .x {
  position: absolute; top: 12px; right: 12px; border: none; background: none;
  color: var(--c-text-soft); cursor: pointer; padding: 4px; line-height: 0;
}
.pact-title { display: flex; align-items: center; gap: 5px; margin: 0 0 8px; font-size: 15px; font-weight: 600; }
.pact-text { margin: 0; font-size: 13px; line-height: 1.7; color: var(--c-text-soft); }
.pact-check { display: flex; align-items: center; gap: 8px; margin-top: 12px; font-size: 13px; cursor: pointer; }
.pact-check input { width: 16px; height: 16px; accent-color: var(--c-red); }
.pact-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 16px; }
.back { border: none; background: none; cursor: pointer; padding: 4px; color: var(--c-text); }
.chat-body {
  flex: 1; overflow-y: auto; padding: 8px 2px; min-height: 300px;
  display: flex; flex-direction: column; gap: 10px;
}
.demo-note {
  margin: 0 0 4px; font-size: 12px; color: var(--c-text-soft);
  background: color-mix(in srgb, var(--c-green) 7%, transparent);
  border-radius: 8px; padding: 8px 10px;
}
.empty-msg { color: var(--c-text-soft); text-align: center; margin: auto 0; font-size: 13px; }
.bubble-row { display: flex; flex-direction: column; align-items: flex-start; }
.bubble-row.mine { align-items: flex-end; }
.bubble {
  max-width: 78%; padding: 9px 12px; border-radius: 14px; font-size: 14px;
  background: var(--c-card); border: 1px solid var(--c-line);
  white-space: pre-wrap; word-break: break-word;
}
.mine .bubble { background: var(--c-green); border-color: var(--c-green); color: #fff; border-bottom-right-radius: 4px; }
.bubble-row:not(.mine) .bubble { border-bottom-left-radius: 4px; }
.bubble-time { font-size: 11.5px; color: var(--c-text-soft); margin-top: 2px; }

/* 还没收到服务器确认：半透明，别让人以为已经送达 */
.bubble-row.pending .bubble { opacity: .55; }
.bubble-row.pending .bubble-time { opacity: .45; }

/* 发送失败：标红，用户能看见哪条没出去 */
.bubble-row.failed .bubble { background: var(--c-red-soft); color: var(--c-red); }
.bubble-row.failed .bubble-time { color: var(--c-red); opacity: .8; }
.chat-foot { display: flex; gap: 8px; padding: 10px 0 4px; }
.chat-input {
  flex: 1; border: 1px solid var(--c-line); border-radius: 10px;
  padding: 10px 12px; font-size: 14px; background: var(--c-card); color: var(--c-text);
}
.send {
  flex: none; width: 42px; border-radius: 10px; border: none; cursor: pointer;
  background: var(--c-green); color: #fff; display: grid; place-items: center;
}
.send:disabled { opacity: 0.4; cursor: default; }
.chat-blank {
  margin: auto; text-align: center; color: var(--c-text-soft); padding: 60px 0;
}
.chat-blank p { margin-top: 10px; font-size: 13px; }

@media (min-width: 900px) {
  .msg-page { grid-template-columns: 320px 1fr; gap: 24px; }
  .back { display: none; }
}
@media (max-width: 899.5px) {
  .m-hidden { display: none; }
}
</style>
