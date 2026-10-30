<script setup>
/**
 * 登录面板（魔法链接）：发帖 / 我的投稿 / 审核后台共用。
 * - 远端模式：输入邮箱 → 收到登录邮件 → 点击链接回跳 /auth/callback 完成登录
 * - 演示模式（未配置 .env）：一键进入演示身份
 */
import { ref } from 'vue'
import { Mail } from 'lucide-vue-next'
import { useAuthStore } from '../stores/auth.js'
import { isRemoteMode } from '../services/internal.js'
import bus from '../utils/bus.js'

const emit = defineEmits(['done'])

const auth = useAuthStore()
const email = ref('')
const sending = ref(false)
const sent = ref(false)
const error = ref('')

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
    }
  } catch (e) {
    error.value = e?.message || '发送失败，请稍后重试'
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <div class="auth-panel">
    <template v-if="!sent">
      <h3 class="auth-title">登录后发布</h3>
      <p class="auth-note">
        无需注册、无需密码：输入邮箱收到「魔法链接」，点击即完成登录。仅用于身份标识与投稿管理，不会公开。
      </p>
      <input
        v-model="email"
        class="auth-input"
        type="email"
        inputmode="email"
        placeholder="你的邮箱，如 name@stu.xxx.edu.cn"
        @keyup.enter="send"
      />
      <button class="btn auth-btn" :disabled="sending" @click="send">
        {{ sending ? '发送中…' : (isRemoteMode ? '发送登录链接' : '一键进入演示身份') }}
      </button>
      <p v-if="error" class="auth-err">{{ error }}</p>
    </template>
    <template v-else>
      <h3 class="auth-title"><Mail :size="18" style="vertical-align:-2px;margin-right:6px" />请查收邮箱</h3>
      <p class="auth-note">
        登录链接已发送至 <b>{{ auth.linkSentTo }}</b
        >，请在手机/电脑上打开邮件并点击链接。完成后会自动回到本页继续发布。
      </p>
      <button class="btn btn-ghost auth-btn" @click="sent = false">换个邮箱</button>
    </template>
  </div>
</template>

<style scoped>
.auth-panel { display: flex; flex-direction: column; gap: 10px; }
.auth-title { font-size: 17px; margin: 0; }
.auth-note { font-size: 13px; color: var(--c-text-soft); line-height: 1.7; margin: 0; }
.auth-input {
  width: 100%; min-height: 46px; padding: 0 12px; font-size: 15px;
  border: 1px solid var(--c-line); border-radius: 8px; background: var(--c-bg);
}
.auth-btn { width: 100%; min-height: 46px; }
.auth-err { color: var(--c-red); font-size: 13px; margin: 0; }
</style>
