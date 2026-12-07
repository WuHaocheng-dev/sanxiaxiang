<script setup>
/**
 * 登录页（/login）—— 2026-11 起自助注册关闭，账号由管理员开通
 *
 * 历史：这里原本是「邮箱魔法链接」登录 —— 点邮件里的按钮才完成登录。
 * 2026-11 起统一改为邮箱 + 密码（AuthPanel），原因很实际：
 *   ① Supabase 内置邮件每小时只发 2 封，用户多点两次就被限流；
 *   ② 邮件里的确认链接在部分邮箱客户端会被改写/预取，点开直接报错；
 *   ③ 密码登录零邮件、瞬时完成，失败原因也看得懂。
 * 魔法链接（验证码 / 链接）退化为 AuthPanel 里的折叠备用通道。
 *
 * 页面职责只剩三件事：讲清「为什么要登录」、放面板、登录后按 redirect 回跳。
 */
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '../stores/auth.js'
import BrandLogo from '../components/BrandLogo.vue'
import AuthPanel from '../components/AuthPanel.vue'
import { PenLine, Bell, ShieldCheck } from 'lucide-vue-next'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

/** 防开放重定向：只接受站内相对路径 */
const redirect = computed(() => {
  const r = String(route.query.redirect || '')
  return r.startsWith('/') && !r.startsWith('//') ? r : '/profile'
})

/* 登录成功后决定去哪儿。
 * 必须等 profiles 真正读回来再判断 —— user 一被赋值 isAuthed 就变 true，
 * 此刻 profile 还是 null，needsOnboarding 会误判为「新用户」，
 * 于是老用户每次登录都被扔进引导页重填一遍昵称。
 */
async function afterLogin() {
  if (!auth.profile) await auth.fetchProfile().catch(() => null)
  router.replace(auth.needsOnboarding ? '/onboarding' : redirect.value)
}

// 魔法链接回跳（/auth/callback）建立会话后也会走到这里，自动续走
watch(() => auth.isAuthed, (v) => { if (v) afterLogin() }, { immediate: true })
</script>

<template>
  <div class="container page">
    <div class="card login-card">
      <!-- 品牌头部：首次出现做一次呼吸动画，强化记忆点 -->
      <div class="lg-head">
        <BrandLogo :size="56" variant="full" animate />
        <h1 class="lg-title">登录后，你的实践就有了主页</h1>
        <p class="lg-sub">
          邮箱只当账号名用，<b>不用去收信</b>，也不会公开显示。
        </p>
      </div>

      <!-- 价值点：回答"我为什么要登录" -->
      <ul class="lg-benefits">
        <li><span class="bft-icon"><PenLine :size="16" :stroke-width="1.8" /></span><span><b>发布实践档案</b>与图文动态</span></li>
        <li><span class="bft-icon"><Bell :size="16" :stroke-width="1.8" /></span><span>投稿审核结果、新回复<b>实时通知</b></span></li>
        <li><span class="bft-icon"><ShieldCheck :size="16" :stroke-width="1.8" /></span><span><b>动态先发后审</b>（敏感词前置、举报下架），实践档案审核后展示</span></li>
      </ul>

      <AuthPanel @done="afterLogin" />

      <p class="lg-consent">
        登录即表示你已阅读并同意
        <router-link to="/agreement">《用户协议》</router-link>与
        <router-link to="/privacy">《隐私政策》</router-link>
      </p>

      <div class="lg-foot">
        <router-link to="/" class="lg-guest">先以游客身份逛逛 →</router-link>
      </div>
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

.lg-consent { margin: 12px 0 0; text-align: center; font-size: 12px; line-height: 1.7; color: var(--c-text-soft); }
.lg-consent a { color: var(--c-text-soft); text-decoration: underline; text-underline-offset: 2px; }
.lg-consent a:hover { color: var(--c-green); }

.lg-foot { margin-top: 16px; text-align: center; }
.lg-guest { font-size: 13px; color: var(--c-text-soft); }
.lg-guest:hover { color: var(--c-green); }
</style>
