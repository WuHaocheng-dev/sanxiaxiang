<script setup>
/**
 * AI 材料助手聊天页（移动原生聊天体验）
 * - 顶部标题 + 模式徽章（本地知识库模式 / 联网模式）
 * - 消息气泡流：用户右（中国红）、AI 左（白卡），AI 气泡带「仅供参考」小字
 * - 输入栏贴底（拇指热区 ≥48px），建议问题 chips 横排滚动
 * - 空态引导；本地模式下诚实标注联网配置方式
 * 数据一律走 api.ask()，页面不感知本地/联网模式。
 */
import { Bot } from 'lucide-vue-next'
import { ref, nextTick, onMounted } from 'vue'
import api from '../../services/api.js'

const messages = ref([]) // { role:'user'|'ai', text, source, error }
const input = ref('')
const loading = ref(false)
const mode = ref('local') // 'local' | 'proxy'
const suggestions = ref([])
const listRef = ref(null)

onMounted(async () => {
  const [st, sug] = await Promise.all([api.getAiStatus(), api.getSuggestionQuestions()])
  mode.value = st.mode
  suggestions.value = Array.isArray(sug) ? sug : []
})

async function scrollBottom() {
  await nextTick()
  const el = listRef.value
  if (el) el.scrollTop = el.scrollHeight
}

async function send(text) {
  const q = (text ?? input.value).trim()
  if (!q || loading.value) return
  input.value = ''
  messages.value.push({ role: 'user', text: q })
  loading.value = true
  await scrollBottom()
  try {
    const res = await api.ask(q)
    messages.value.push({
      role: 'ai',
      text: res.answer,
      source: res.source || '',
      error: res.error || ''
    })
  } catch (e) {
    messages.value.push({
      role: 'ai',
      text: '抱歉，回答生成失败，请稍后再试。',
      source: '',
      error: ''
    })
  } finally {
    loading.value = false
    await scrollBottom()
  }
}
</script>

<template>
  <div class="container ai-page">
    <!-- 头部：标题 + 模式徽章 -->
    <header class="ai-head">
      <div class="head-text">
        <h1 class="title">AI 材料助手</h1>
        <p class="mode-line">
          <span class="mode-badge" :class="mode === 'proxy' ? 'b-proxy' : 'b-local'">
            {{ mode === 'proxy' ? '联网模式' : '本地知识库模式' }}
          </span>
          <span class="mode-note" v-if="mode !== 'proxy'">
            当前为本地知识库模式；联网大模型需配置代理，见部署文档
          </span>
        </p>
      </div>
    </header>

    <!-- 消息流（内部滚动） -->
    <div ref="listRef" class="ai-list">
      <div v-if="messages.length === 0" class="empty card">
        <Bot :size="34" :stroke-width="1.3" class="empty-icon" />
        <p class="empty-title">你好，我是三下乡材料助手</p>
        <p class="empty-sub">
          可以问我申报书、新闻稿、官媒投稿、调研访谈、安全预案等问题；
          点下方建议问题快速开始。
        </p>
      </div>

      <div v-for="(m, i) in messages" :key="i" class="msg" :class="m.role">
        <div class="bubble">
          <p class="b-text">{{ m.text }}</p>
          <p v-if="m.error" class="b-error">{{ m.error }}</p>
          <p v-if="m.source" class="b-source">{{ m.source }}</p>
          <p v-if="m.role === 'ai'" class="b-note">仅供参考</p>
        </div>
      </div>

      <div v-if="loading" class="msg ai">
        <div class="bubble typing" aria-label="正在输入">
          <span></span><span></span><span></span>
        </div>
      </div>
    </div>

    <!-- 建议问题 chips（横排滚动） -->
    <div class="chips">
      <button
        v-for="s in suggestions"
        :key="s"
        class="chip"
        type="button"
        @click="send(s)"
      >{{ s }}</button>
    </div>

    <!-- 输入栏（贴底，拇指热区 ≥48px） -->
    <form class="ai-input" @submit.prevent="send()">
      <input
        v-model="input"
        class="ai-field"
        type="text"
        placeholder="输入你的问题…"
        aria-label="向 AI 材料助手提问"
      />
      <button class="send" type="submit" :disabled="loading">发送</button>
    </form>

    <p class="disclaimer">
      AI 回答仅供参考，涉及安全、补贴政策等请以学校团委与官方文件为准；本助手不收集个人隐私。
    </p>
  </div>
</template>

<style scoped>
.ai-page {
  display: flex;
  flex-direction: column;
  /* 移动端：减去顶栏 56px + 底部固定 Tab 栏 56px，输入栏恰好落在拇指热区 */
  height: 100vh;
  height: calc(100dvh - 56px - 56px);
  padding-top: 12px;
}
@media (min-width: 1024px) {
  /* 桌面端无顶栏/Tab 栏，聊天区占满视口高度 */
  .ai-page { height: 100vh; height: 100dvh; }
}

/* 头部 */
.ai-head { display: flex; align-items: center; padding: 4px 0 10px; }
.title { font-size: 20px; margin: 0; }
.mode-line { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 4px 0 0; }
.mode-badge {
  font-size: 12px;
  padding: 2px 10px;
  border-radius: 999px;
  white-space: nowrap;
}
.b-local { color: var(--c-green); background: rgba(46, 90, 67, 0.1); }
.b-proxy { color: #fff; background: var(--c-gold); }
.mode-note { font-size: 12px; color: var(--c-text-soft); }

/* 消息流 */
.ai-list { flex: 1; min-height: 0; overflow-y: auto; padding: 6px 0 12px; }
.empty { margin: 24px 0; text-align: center; padding: 28px 18px; }
.empty-icon { color: var(--c-green); opacity: 0.35; margin-bottom: 6px; }
.empty-title { font-weight: 700; margin: 8px 0 6px; }
.empty-sub { font-size: 13px; color: var(--c-text-soft); margin: 0; line-height: 1.8; }

.msg { display: flex; margin-bottom: 12px; }
.msg.user { justify-content: flex-end; }
.msg.ai { justify-content: flex-start; }
.bubble {
  max-width: 82%;
  padding: 10px 14px;
  border-radius: 14px;
  font-size: 14px;
  line-height: 1.75;
  box-shadow: var(--shadow);
}
.msg.user .bubble {
  background: var(--c-red);
  color: #fff;
  border-bottom-right-radius: 4px;
}
.msg.ai .bubble {
  background: var(--c-card);
  border: 1px solid var(--c-line);
  border-bottom-left-radius: 4px;
}
.b-text { margin: 0; white-space: pre-wrap; word-break: break-word; }
.b-source {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--c-green);
  border-top: 1px dashed var(--c-line);
  padding-top: 6px;
}
.b-error { margin: 6px 0 0; font-size: 12px; color: #8a5a12; }
.b-note { margin: 6px 0 0; font-size: 11.5px; color: var(--c-text-soft); opacity: 0.8; }

/* 打字中动效 */
.typing { display: flex; align-items: center; gap: 5px; min-width: 48px; }
.typing span {
  width: 7px; height: 7px; border-radius: 50%;
  background: var(--c-text-soft);
  animation: blink 1.2s infinite ease-in-out;
}
.typing span:nth-child(2) { animation-delay: 0.2s; }
.typing span:nth-child(3) { animation-delay: 0.4s; }
@keyframes blink { 0%, 80%, 100% { opacity: 0.25; } 40% { opacity: 1; } }

/* 建议 chips：横排滚动 */
.chips {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding: 8px 0;
  scrollbar-width: none;
}
.chips::-webkit-scrollbar { display: none; }
.chip {
  flex: 0 0 auto;
  white-space: nowrap;
  border: 1px solid var(--c-line);
  background: var(--c-card);
  color: var(--c-text);
  border-radius: 999px;
  padding: 8px 14px;
  min-height: 40px;
  font-size: 13px;
  cursor: pointer;
}
.chip:hover { border-color: var(--c-red); color: var(--c-red); }

/* 输入栏：贴底 + 拇指热区 */
.ai-input {
  display: flex;
  gap: 8px;
  padding: 8px 0 calc(10px + env(safe-area-inset-bottom));
}
.ai-field {
  flex: 1;
  min-height: 48px;
  padding: 10px 16px;
  border: 1px solid var(--c-line);
  border-radius: 999px;
  font-size: 15px;
  background: var(--c-card);
}
.ai-field:focus { outline: 2px solid rgba(200, 16, 46, 0.25); border-color: var(--c-red); }
.send {
  min-height: 48px;
  min-width: 72px;
  border: none;
  border-radius: 999px;
  background: var(--c-red);
  color: #fff;
  font-size: 15px;
  cursor: pointer;
}
.send:hover { background: var(--c-red-dark); }
.send:disabled { opacity: 0.6; cursor: default; }

.disclaimer {
  margin: 0;
  padding: 0 0 10px;
  font-size: 11.5px;
  color: var(--c-text-soft);
  text-align: center;
  line-height: 1.6;
}

@media (min-width: 768px) {
  .bubble { max-width: 60%; }
}
</style>
