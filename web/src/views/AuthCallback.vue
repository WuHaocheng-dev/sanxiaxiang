<script setup>
/**
 * 魔法链接登录回跳页（/auth/callback）
 * supabase-js 的 detectSessionInUrl 会自动用 URL 中的 token 换取会话，
 * 本页等待会话写入 store 后跳转到目标页（?redirect= 或 /profile）。
 */
import { onMounted, ref } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useAuthStore } from '../stores/auth.js'
import { isRemoteMode } from '../services/internal.js'

const router = useRouter()
const route = useRoute()
const auth = useAuthStore()
const msg = ref('正在登录…')
const failed = ref(false)

/** 白名单：仅允许站内相对路径，防开放重定向钓鱼 */
function safeRedirect() {
  const r = String(route.query.redirect || '/profile')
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
      msg.value = '登录成功，正在跳转…'
      router.replace(target)
      return
    }
    await new Promise((r) => setTimeout(r, 300))
  }
  failed.value = true
  msg.value = '登录未完成：链接可能已过期。请回到发帖页重新发送登录邮件。'
})
</script>

<template>
  <div class="container page">
    <div class="card cb-card">
      <p class="cb-msg" :class="{ fail: failed }">{{ msg }}</p>
      <router-link v-if="failed" to="/forum/new" class="btn btn-ghost cb-btn">返回发帖页</router-link>
    </div>
  </div>
</template>

<style scoped>
.cb-card { max-width: 420px; margin: 48px auto 0; padding: 32px 24px; text-align: center; }
.cb-msg { font-size: 15px; line-height: 1.7; margin: 0 0 12px; }
.cb-msg.fail { color: var(--c-red); }
.cb-btn { display: inline-block; }
</style>
