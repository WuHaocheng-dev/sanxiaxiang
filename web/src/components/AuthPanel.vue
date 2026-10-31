<script setup>
/**
 * 登录面板（邮箱验证码）：发帖 / 我的投稿 / 审核后台共用。
 * - 远端模式：输入邮箱 → 收到 6 位验证码邮件 → 在本页输入即完成登录。
 *   不再依赖「点击邮件链接回跳」——线上域名有访问门禁，链接落地页打不开。
 * - 演示模式（未配置 .env）：一键进入演示身份。
 */
import { ref, onBeforeUnmount } from 'vue'
import { Mail, ShieldCheck } from 'lucide-vue-next'
import { useAuthStore } from '../stores/auth.js'
import { isRemoteMode } from '../services/internal.js'
import bus from '../utils/bus.js'

const emit = defineEmits(['done'])

const auth = useAuthStore()
const email = ref('')
const code = ref('')
const sending = ref(false)
const verifying = ref(false)
const sent = ref(false)
const error = ref('')

/* 重发倒计时（60s 冷却，防止频繁触发限流） */
const RESEND_COOLDOWN = 60
const cooldown = ref(0)
let timer = null
function startCooldown() {
  cooldown.value = RESEND_COOLDOWN
  timer = setInterval(() => {
    cooldown.value -= 1
    if (cooldown.value <= 0) clearInterval(timer)
  }, 1000)
}
onBeforeUnmount(() => timer && clearInterval(timer))

async function send() {
  error.value = ''
  sending.value = true
  try {
    const res = await auth.sendMagicLink(email.value)
    if (res.demo) {
      bus.emit('notify', '演示身份已登录')
      emit('done')
    } else {
      sent.value = true
      code.value = ''
      startCooldown()
    }
  } catch (e) {
    error.value = e?.message || '发送失败，请稍后重试'
  } finally {
    sending.value = false
  }
}

async function verify() {
  error.value = ''
  const token = code.value.replace(/\s/g, '')
  if (token.length < 6) {
    error.value = '请输入邮件里显示的验证码'
    return
  }
  verifying.value = true
  try {
    await auth.verifyEmailCode(email.value, token)
    bus.emit('notify', '登录成功')
    emit('done')
  } catch (e) {
    error.value = /expired/i.test(e?.message || '')
      ? '验证码已过期，请点「重新发送」获取新验证码'
      : (e?.message || '验证失败，请确认验证码是否正确')
  } finally {
    verifying.value = false
  }
}

async function resend() {
  if (cooldown.value > 0 || sending.value) return
  await send()
}
</script>

<template>
  <div class="auth-panel">
    <template v-if="!sent">
      <h3 class="auth-title">登录后发布</h3>
      <p class="auth-note">
        无需注册、无需密码：输入邮箱收到<b>登录邮件</b>，点邮件里的链接即完成登录。仅用于身份标识与投稿管理，不会公开。
      </p>
      <input
        v-model="email"
        class="auth-input"
        type="email"
        inputmode="email"
        autocomplete="email"
        placeholder="你的邮箱，如 name@stu.xxx.edu.cn"
        @keyup.enter="send"
      />
      <button class="btn auth-btn" :disabled="sending" @click="send">
        {{ sending ? '发送中…' : (isRemoteMode ? '发送登录邮件' : '一键进入演示身份') }}
      </button>
      <p v-if="error" class="auth-err">{{ error }}</p>
    </template>
    <template v-else>
      <h3 class="auth-title"><Mail :size="18" class="ic" />请查收邮箱</h3>
      <p class="auth-note">
        登录邮件已发送至 <b>{{ auth.linkSentTo }}</b
        >。<b>点击邮件里的链接</b>即可完成登录，完成后自动回到本页。
      </p>
      <details class="code-fold" :open="false">
        <summary>邮件里显示的是 6 位验证码？在这里输入</summary>
        <div class="code-row">
          <input
            v-model="code"
            class="auth-input code-input"
            type="text"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="8"
            placeholder="验证码"
            @keyup.enter="verify"
          />
          <button class="btn auth-btn verify-btn" :disabled="verifying" @click="verify">
            <ShieldCheck :size="16" class="ic" />{{ verifying ? '验证中…' : '登录' }}
          </button>
        </div>
      </details>
      <div class="aux-row">
        <button class="link-btn" :disabled="cooldown > 0 || sending" @click="resend">
          {{ cooldown > 0 ? `${cooldown}s 后可重新发送` : '重新发送' }}
        </button>
        <span class="dot">·</span>
        <button class="link-btn" @click="sent = false">换个邮箱</button>
      </div>
      <p class="auth-note subtle">没收到？翻一下垃圾邮件；或稍后点「重新发送」。</p>
      <p v-if="error" class="auth-err">{{ error }}</p>
    </template>
  </div>
</template>

<style scoped>
.auth-panel { display: flex; flex-direction: column; gap: 10px; }
.auth-title { font-size: 17px; margin: 0; }
.auth-note { font-size: 13px; color: var(--c-text-soft); line-height: 1.7; margin: 0; }
.auth-note.subtle { color: var(--c-text-mute); font-size: 12px; }
.auth-note b { color: var(--c-text); }
.auth-input {
  width: 100%; min-height: 46px; padding: 0 12px; font-size: 15px;
  border: 1px solid var(--c-line); border-radius: 8px; background: var(--c-bg);
}
.code-input { letter-spacing: 0.35em; text-align: center; font-size: 18px; font-weight: 600; }
.code-row { display: flex; gap: 8px; }
.code-fold summary {
  font-size: 13px; color: var(--c-text-soft); cursor: pointer;
  padding: 6px 0; user-select: none;
}
.code-fold summary:hover { color: var(--c-text); }
.code-fold[open] summary { margin-bottom: 8px; }
.verify-btn { flex: none; }
.auth-btn { width: 100%; min-height: 46px; }
.code-row .verify-btn { width: auto; padding: 0 16px; }
.aux-row { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.link-btn {
  background: none; border: none; padding: 0; cursor: pointer;
  color: var(--c-red); font-size: 13px; font-family: inherit;
}
.link-btn:disabled { color: var(--c-text-mute); cursor: default; }
.dot { color: var(--c-text-mute); }
.ic { vertical-align: -2px; margin-right: 6px; }
.auth-err { color: var(--c-red); font-size: 13px; margin: 0; }
</style>
