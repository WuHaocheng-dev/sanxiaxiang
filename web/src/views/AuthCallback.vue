<script setup>
/**
 * 邮件回跳页（/auth/callback），承接三类落地：
 * 1. 魔法链接/验证码链接登录 → 换会话后跳目标页
 * 2. 重置密码链接（PASSWORD_RECOVERY）→ 展示「设置新密码」表单
 * 3. 演示模式 → 直接跳转
 * supabase-js 的 detectSessionInUrl 会自动用 URL 中的 code 换取会话。
 */
import { onMounted, ref, computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useAuthStore } from '../stores/auth.js'
import { isRemoteMode } from '../services/internal.js'
import bus from '../utils/bus.js'

const router = useRouter()
const route = useRoute()
const auth = useAuthStore()
const msg = ref('正在登录…')
const failed = ref(false)

/* 重置密码落地 */
const isRecovery = computed(() => auth.recoveryMode || route.query.type === 'recovery')
const pw1 = ref('')
const pw2 = ref('')
const pwErr = ref('')
const pwBusy = ref(false)
const pwDone = ref(false)

/** 白名单：仅允许站内相对路径，防开放重定向钓鱼 */
function safeRedirect() {
  const r = String(route.query.redirect || route.query.next || '/profile')
  return r.startsWith('/') && !r.startsWith('//') ? r : '/profile'
}

onMounted(async () => {
  const target = safeRedirect()
  if (!isRemoteMode) {
    router.replace(target)
    return
  }
  // 先等首次会话探测完成（auth.ready 是布尔状态，需经 waitReady 轮询等待），
  // 否则慢网络下 init 未完成就会误判「链接已过期」
  await auth.waitReady()
  // ready 后再给 onAuthStateChange 一个短窗口（慢网络下 token 交换可能稍晚触发）
  for (let i = 0; i < 10; i++) {
    if (auth.isAuthed) {
      if (isRecovery.value) {
        msg.value = '身份已确认，请设置新密码'
        return
      }
      msg.value = '登录成功，正在跳转…'
      router.replace(target)
      return
    }
    await new Promise((r) => setTimeout(r, 300))
  }
  failed.value = true
  msg.value = '登录未完成：链接可能已过期。请回到登录面板重新操作。'
})

async function savePw() {
  pwErr.value = ''
  if (pw1.value.length < 8) { pwErr.value = '密码至少 8 位'; return }
  if (pw1.value !== pw2.value) { pwErr.value = '两次输入的密码不一致'; return }
  pwBusy.value = true
  try {
    await auth.updatePassword(pw1.value)
    pwDone.value = true
    msg.value = '新密码已保存，以后用邮箱+密码登录即可'
    bus.emit('notify', '密码已设置')
    setTimeout(() => router.replace('/profile'), 1200)
  } catch (e) {
    pwErr.value = e?.message || '保存失败，请重试'
  } finally {
    pwBusy.value = false
  }
}
</script>

<template>
  <div class="container page">
    <div class="card cb-card">
      <p class="cb-msg" :class="{ fail: failed }">{{ msg }}</p>

      <!-- 重置密码：设新密码表单 -->
      <template v-if="isRecovery && auth.isAuthed && !pwDone">
        <input
          v-model="pw1"
          class="cb-input"
          type="password"
          autocomplete="new-password"
          placeholder="新密码（至少 8 位）"
          @keyup.enter="savePw"
        />
        <input
          v-model="pw2"
          class="cb-input"
          type="password"
          autocomplete="new-password"
          placeholder="再输一遍新密码"
          @keyup.enter="savePw"
        />
        <p v-if="pwErr" class="cb-err">{{ pwErr }}</p>
        <button class="btn cb-btn" :disabled="pwBusy" @click="savePw">
          {{ pwBusy ? '保存中…' : '保存新密码' }}
        </button>
      </template>

      <router-link v-if="failed" to="/profile" class="btn btn-ghost cb-btn">返回登录</router-link>
    </div>
  </div>
</template>

<style scoped>
.cb-card { max-width: 420px; margin: 48px auto 0; padding: 32px 24px; }
.cb-card { display: flex; flex-direction: column; gap: 10px; align-items: stretch; text-align: center; }
.cb-msg { font-size: 15px; line-height: 1.7; margin: 0 0 4px; }
.cb-msg.fail { color: var(--c-red); }
.cb-input {
  width: 100%; min-height: 46px; padding: 0 12px; font-size: 15px;
  border: 1px solid var(--c-line); border-radius: 8px; background: var(--c-bg);
}
.cb-err { color: var(--c-red); font-size: 13px; margin: 0; }
.cb-btn { display: inline-block; min-height: 44px; }
</style>
