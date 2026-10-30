<script setup>
/**
 * 登录 / 注册页（/login）
 *
 * 产品取舍：大学生场景「注册即流失」，因此采用邮箱魔法链接（无密码、无验证码画图），
 * 一步完成注册与登录。首屏把"为什么需要登录"讲清楚（不然用户会觉得被拦路收费）。
 *
 * 流程：输入邮箱 → 勾选协议 → 发链接 → 邮件点击 → 回跳 /auth/callback → 会话建立
 *      → 未补全资料自动进 /onboarding → 回到来时页面（redirect）
 */
import { ref, computed, watch, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '../stores/auth.js'
import { isRemoteMode } from '../services/internal.js'
import BrandLogo from '../components/BrandLogo.vue'
import AppSpinner from '../components/ui/AppSpinner.vue'
import bus from '../utils/bus.js'
import { PenLine, Bell, ShieldCheck, MailCheck } from 'lucide-vue-next'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const email = ref('')
const agreed = ref(false)
const agreeError = ref('')
const error = ref('')
const sending = ref(false)
const sent = ref(false)
const countdown = ref(0)
let timer = null

// 常见高校/常用邮箱后缀一键补全，减少移动端输入成本
const DOMAINS = ['@stu.', '@163.com', '@qq.com', '@gmail.com', '@edu.cn']
const inputMail = computed(() => email.value.trim())
const mailValid = computed(() => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inputMail.value))

/** 防开放重定向：只接受站内相对路径 */
const redirect = computed(() => {
  const r = String(route.query.redirect || '')
  return r.startsWith('/') && !r.startsWith('//') ? r : '/profile'
})

function fillDomain(d) {
  const cur = email.value
  const at = cur.indexOf('@')
  email.value = at >= 0 ? cur.slice(0, at) + d : cur + d
}

function startCountdown(sec = 60) {
  countdown.value = sec
  clearInterval(timer)
  timer = setInterval(() => {
    countdown.value -= 1
    if (countdown.value <= 0) clearInterval(timer)
  }, 1000)
}
onUnmounted(() => clearInterval(timer))

async function send() {
  error.value = ''
  agreeError.value = ''
  if (!mailValid.value) {
    error.value = '请填写正确的邮箱地址'
    return
  }
  if (!agreed.value) {
    agreeError.value = '请先阅读并同意《用户协议》与《隐私政策》'
    return
  }
  sending.value = true
  try {
    const res = await auth.sendMagicLink(inputMail.value, `/auth/callback?redirect=${encodeURIComponent(redirect.value)}`)
    if (res.demo) {
      bus.emit('notify', '演示身份已登录')
      afterLogin()
      return
    }
    sent.value = true
    startCountdown()
  } catch (e) {
    error.value = e?.message || '发送失败，请稍后重试'
  } finally {
    sending.value = false
  }
}

function afterLogin() {
  target.value && router.replace(target.value)
}

// 魔法链接回跳在同一个页面完成会话建立时也能自动续走
const target = ref('')
watch(
  () => auth.isAuthed,
  (v) => {
    if (!v) return
    const dest = auth.needsOnboarding ? '/onboarding' : redirect.value
    target.value = dest
    router.replace(dest)
  }
)
</script>

<template>
  <div class="container page">
    <div class="card login-card">
      <!-- 品牌头部：首次春出现做一次呼吸动画，强化记忆点 -->
      <div class="lg-head">
        <BrandLogo :size="56" variant="full" animate />
        <h1 class="lg-title">用邮箱开启你的实践主页</h1>
        <p class="lg-sub">
          免密码、免验证码。邮箱只用于身份识别与投稿通知，<b>不会公开显示</b>。
        </p>
      </div>

      <!-- 价值点：回答"我为什么要登录" -->
      <ul class="lg-benefits">
        <li><span class="bft-icon"><PenLine :size="16" :stroke-width="1.8" /></span><span><b>发布实践档案</b>与图文动态</span></li>
        <li><span class="bft-icon"><Bell :size="16" :stroke-width="1.8" /></span><span>投稿审核结果、新回复<b>实时通知</b></span></li>
        <li><span class="bft-icon"><ShieldCheck :size="16" :stroke-width="1.8" /></span><span>全程<b>先审后发</b>，内容由你掌控</span></li>
      </ul>

      <template v-if="!sent">
        <label class="lg-label">邮箱地址</label>
        <input
          v-model="email"
          class="lg-input"
          type="email"
          inputmode="email"
          autocomplete="email"
          placeholder="例如：zhangsan@stu.xxx.edu.cn"
          @keyup.enter="send"
        />
        <div class="lg-domains">
          <button v-for="d in DOMAINS" :key="d" class="dm-chip" type="button" @click="fillDomain(d)">{{ d }}</button>
        </div>

        <label class="lg-agree">
          <input v-model="agreed" type="checkbox" />
          <span>我已阅读并同意 <router-link to="/agreement" target="_blank">《用户协议》</router-link> 与 <router-link to="/privacy" target="_blank">《隐私政策》</router-link></span>
        </label>
        <p v-if="agreeError" class="lg-err">{{ agreeError }}</p>
        <p v-if="error" class="lg-err">{{ error }}</p>

        <button class="btn lg-btn u-press" :disabled="sending" @click="send">
          <AppSpinner v-if="sending" :size="15" color="#fff" />
          <span>{{ sending ? '发送中…' : (isRemoteMode ? '发送登录链接' : '一键进入演示身份') }}</span>
        </button>

        <div class="lg-foot">
          <router-link to="/" class="lg-guest">先以游客身份逛逛 →</router-link>
        </div>
      </template>

      <!-- 已发送：给出明确下一步动作，别让用户干等 -->
      <template v-else>
        <div class="sent-box">
          <div class="sent-icon"><MailCheck :size="40" :stroke-width="1.4" /></div>
          <h2 class="sent-title">登录链接已发送</h2>
          <p class="sent-desc">
            请到 <b>{{ auth.linkSentTo }}</b> 查收邮件，点击其中的按钮即可完成登录。
          </p>
          <ul class="sent-tips">
            <li>没收到？看看<b>垃圾邮件</b>或稍等一分钟</li>
            <li>链接 24 小时内有效，仅限本人使用</li>
          </ul>
          <a class="btn btn-ghost lg-btn" :href="`https://mail.${String(auth.linkSentTo).split('@')[1] || ''}`" target="_blank" rel="noopener">打开我的邮箱</a>
          <button class="lg-resend" :disabled="countdown > 0" @click="sent = false">
            {{ countdown > 0 ? `${countdown}s 后可重新发送` : '换个邮箱' }}
          </button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.page { padding: 24px 16px 60px; }
.login-card { max-width: 460px; margin: 0 auto; padding: 28px 22px; animation: mx-fade-up var(--dur-3) var(--ease-decelerate) both; }
.lg-head { text-align: center; margin-bottom: 18px; }
.lg-title { font-size: 20px; margin: 14px 0 6px; }
.lg-sub { font-size: 13px; color: var(--c-text-soft); margin: 0; line-height: 1.7; }

.lg-benefits { list-style: none; padding: 14px; margin: 0 0 18px; background: var(--c-bg); border-radius: 10px; }
.lg-benefits li { display: flex; align-items: center; gap: 8px; font-size: 13.5px; color: var(--c-text-soft); padding: 4px 0; }
.bft-icon { display: inline-flex; align-items: center; color: var(--c-green); }
.lg-benefits b { color: var(--c-text); font-weight: 600; }

.lg-label { display: block; font-size: 13px; color: var(--c-text-soft); margin-bottom: 6px; }
.lg-input {
  width: 100%; min-height: 48px; padding: 0 14px; font-size: 16px; /* ≥16px 防 iOS 聚焦缩放 */
  border: 1px solid var(--c-line); border-radius: 10px; background: #fff;
  transition: border-color var(--dur-1) var(--ease-standard), box-shadow var(--dur-1) var(--ease-standard);
}
.lg-domains { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0 14px; }
.dm-chip {
  border: 1px solid var(--c-line); background: #fff; color: var(--c-text-soft);
  border-radius: 999px; padding: 4px 10px; min-height: 32px; font-size: 12px; cursor: pointer;
}
.dm-chip:active { background: var(--c-bg); }

.lg-agree { display: flex; align-items: flex-start; gap: 8px; font-size: 12.5px; color: var(--c-text-soft); margin-bottom: 10px; min-height: var(--touch-target); }
.lg-agree input { margin-top: 4px; }
.lg-err { color: var(--c-red); font-size: 12.5px; margin: 0 0 8px; }

.lg-btn {
  width: 100%; min-height: 48px;
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  font-size: 15.5px;
  text-decoration: none;
}
.lg-foot { text-align: center; margin-top: 14px; }
.lg-guest { font-size: 13px; color: var(--c-text-soft); }

.sent-box { text-align: center; padding: 6px 0; animation: mx-fade-up var(--dur-3) var(--ease-decelerate) both; }
.sent-icon { display: flex; justify-content: center; color: var(--c-green); }
.sent-title { font-size: 18px; margin: 8px 0; }
.sent-desc { font-size: 13.5px; color: var(--c-text-soft); margin: 0 0 10px; line-height: 1.75; }
.sent-tips { list-style: none; padding: 0; margin: 0 0 14px; font-size: 12.5px; color: var(--c-text-soft); }
.sent-tips li { padding: 2px 0; }
.lg-resend {
  display: block; width: 100%; margin-top: 10px; min-height: var(--touch-target);
  background: none; border: none; color: var(--c-text-soft); font-size: 13px; cursor: pointer;
}
.lg-resend:disabled { opacity: 0.6; cursor: not-allowed; }
</style>
