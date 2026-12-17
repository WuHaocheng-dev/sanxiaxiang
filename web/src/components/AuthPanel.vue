<script setup>
/**
 * 登录/注册面板（邮箱+密码）：发帖 / 我的投稿 / 审核后台共用。
 * - 远端模式：注册即成功（Supabase 已开 autoconfirm，不发确认邮件），登录不发送任何邮件，无限流。
 *   另备「邮箱验证码/链接」登录作折叠备用通道（受内置邮件 2 封/小时限速）。
 * - 图片验证码：本地生成的算式 SVG，拦一拦脚本滥用（真正的防线在 Supabase 服务端）。
 * - 演示模式（未配置 .env）：一键进入演示身份。
 */
import { ref, computed, onBeforeUnmount, onMounted, watch } from 'vue'
import { Lock, UserRound, RotateCcw, Eye, EyeOff } from 'lucide-vue-next'
import { useAuthStore } from '../stores/auth.js'
import { isRemoteMode } from '../services/internal.js'
import { CONTACT_EMAIL, contactMailto } from '../config/site.js'
import bus from '../utils/bus.js'

const emit = defineEmits(['done'])

const auth = useAuthStore()

/* ---------- 模式切换 ---------- */
const mode = ref('login') // 'login' | 'register' | 'reset'

/* ---------- 注册开关 ----------
 * 2026-11-05 起站点改为邀请制：Supabase 端已 disable_signup=true，
 * 自助注册会被 422 signup_disabled 拒掉。前端必须同步隐藏入口，
 * 否则用户点了「注册」只会看到一句英文报错，以为站点坏了。
 * 将来若要重新开放：后端把 disable_signup 改回 false，这里改成 true 即可。
 */
const SIGNUP_OPEN = false
const email = ref('')
const password = ref('')
const showPw = ref(false)   // 一律密文：教室里、宿舍里输密码，旁人一眼就能记住
const captchaInput = ref('')
const busy = ref(false)
const error = ref('')
const notice = ref('')

/* ---------- 图片验证码（算式 + 干扰线，本地 SVG） ---------- */
const capA = ref(0)
const capB = ref(0)
const capOp = ref('+')
const capSalt = ref(0)
const capAnswer = computed(() => {
  const { a, b, op } = { a: capA.value, b: capB.value, op: capOp.value }
  return op === '+' ? a + b : a * b
})
function refreshCaptcha() {
  capA.value = 2 + Math.floor(Math.random() * 8)
  capB.value = 1 + Math.floor(Math.random() * 9)
  capOp.value = Math.random() < 0.5 ? '+' : '×'
  capSalt.value = Math.random()
  captchaInput.value = ''
}
const captchaSrc = computed(() => {
  const w = 132, h = 44
  const ops = { '+': '+', '×': '×' }
  const chars = `${capA.value} ${ops[capOp.value]} ${capB.value} = ?`
  const lines = Array.from({ length: 4 }, (_, i) => {
    const y = 6 + ((capSalt.value * 977 + i * 13) % 32)
    const x1 = (capSalt.value * 613 + i * 37) % 30
    const x2 = 100 + ((capSalt.value * 419 + i * 23) % 30)
    return `<line x1='${x1}' y1='${y}' x2='${x2}' y2='${44 - y}' stroke='#C8102E' stroke-opacity='0.22' stroke-width='1.4'/>`
  }).join('')
  const dots = Array.from({ length: 14 }, (_, i) => {
    const x = (capSalt.value * 1021 + i * 61) % w
    const y = (capSalt.value * 733 + i * 47) % h
    return `<circle cx='${x.toFixed(1)}' cy='${y.toFixed(1)}' r='1' fill='#6B665E' fill-opacity='0.3'/>`
  }).join('')
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'>
    <rect width='${w}' height='${h}' fill='#F7F4EE' rx='8'/>
    ${lines}${dots}
    <text x='${w / 2}' y='29' text-anchor='middle' font-family='Georgia,"Times New Roman",serif'
      font-size='20' font-style='italic' font-weight='700' fill='#3B362E'
      transform='rotate(${((capSalt.value * 6) - 3).toFixed(1)} ${w / 2} 22)'>${chars}</text>
  </svg>`
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg)
})
function captchaOk() {
  return Number(captchaInput.value.replace(/\D/g, '')) === capAnswer.value
}
refreshCaptcha()

/* ---------- 邮箱输入减负 ----------
 * 学生最常用 QQ 邮箱，但很多人记不住自己邮箱全称，只会输一串 QQ 号。
 * 这里不擅自改写用户输入（学号、自定义域名都可能被误伤），只在「没打 @」时
 * 给一个可点的补全建议，点一下才补 —— 零猜测成本，也零误改风险。
 */
const SUFFIXES = ['@qq.com', '@163.com', '@126.com']
const emailBare = computed(() => {
  const v = email.value.trim()
  return v && !v.includes('@') ? v : ''
})
const qqSuggestion = computed(() => (/^\d{5,12}$/.test(emailBare.value) ? `${emailBare.value}@qq.com` : ''))
function applySuffix(suffix) {
  if (!emailBare.value) return
  email.value = emailBare.value + suffix
}

/* 记住上次用的邮箱：登录页默认预填，第二次来不用再敲一遍 */
const LS_LAST_EMAIL = 'sx:last-email'
function rememberEmail() {
  try { localStorage.setItem(LS_LAST_EMAIL, email.value.trim()) } catch { /* 忽略 */ }
}
onMounted(() => {
  if (email.value) return
  try {
    const last = localStorage.getItem(LS_LAST_EMAIL)
    if (last && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(last)) email.value = last
  } catch { /* 隐私模式下 localStorage 可能不可用 */ }
  checkWx()
})

/* ---------- 微信扫码登录 ----------
 * 走「个人主体小程序当扫码确认器」的路线：网页拿 ticket + 小程序码，
 * 小程序里点一下确认，后端用 magiclink 的 hashed_token 换会话（不发任何邮件）。
 * 未配置 AppID/Secret 时后端返回 501，这里直接不显示入口，不影响邮箱登录。
 */
const wxAvailable = ref(false)
const wxQr = ref('')
const wxState = ref('idle') // idle | loading | ready | success | expired | error
const wxMsg = ref('')
let wxTicket = ''
let wxTimer = null

async function checkWx() {
  try {
    const r = await fetch('/api/wxlogin?action=status', { cache: 'no-store' })
    if (!r.ok) return
    const d = await r.json()
    wxAvailable.value = Boolean(d.enabled)
  } catch { /* 后端不可达就当没这个入口，邮箱登录照常 */ }
}

function stopWxPoll() {
  if (wxTimer) { clearInterval(wxTimer); wxTimer = null }
}

async function openWx() {
  mode.value = 'wx'
  wxState.value = 'loading'
  wxMsg.value = ''
  wxQr.value = ''
  error.value = ''
  notice.value = ''
  stopWxPoll()
  try {
    const r = await fetch('/api/wxlogin?action=create', { method: 'POST' })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) {
      wxState.value = 'error'
      wxMsg.value = d.error || '生成二维码失败，请稍后重试'
      return
    }
    wxTicket = d.ticket
    wxQr.value = d.qr
    wxState.value = 'ready'
    startWxPoll(d.expiresIn || 300)
  } catch {
    wxState.value = 'error'
    wxMsg.value = '网络异常，请稍后重试'
  }
}

function startWxPoll(ttl) {
  const deadline = Date.now() + ttl * 1000
  wxTimer = setInterval(async () => {
    if (Date.now() > deadline) { stopWxPoll(); wxState.value = 'expired'; return }
    try {
      const r = await fetch(`/api/wxlogin?action=poll&ticket=${wxTicket}`, { cache: 'no-store' })
      const d = await r.json().catch(() => ({}))
      if (d.status === 'confirmed' && d.token_hash) {
        stopWxPoll()
        wxState.value = 'success'
        const res = await auth.signInWithTokenHash(d.token_hash)
        if (res.demo) { bus.emit('notify', '演示身份已登录'); emit('done'); return }
        // 学生登录后若还没做学籍认证，明确提醒——否则非学生也能进来发帖
        if (auth.isStudent && !auth.isVerified) {
          bus.emit('notify', '微信登录成功，请先完成学籍认证再发帖')
        } else {
          bus.emit('notify', d.is_new_user ? '微信登录成功' : '欢迎回来')
        }
        emit('done')
      } else if (d.status === 'expired') {
        stopWxPoll()
        wxState.value = 'expired'
      }
    } catch { /* 单次轮询失败不打断，下一轮继续 */ }
  }, 2000)
}

function closeWx() {
  stopWxPoll()
  wxQr.value = ''
  wxState.value = 'idle'
  mode.value = 'login'
}

onBeforeUnmount(stopWxPoll)

/* 常见弱口令片段：Supabase 的 HIBP 校验要 Pro 计划，免费版用本地黑名单兜底。
   不追求穷举，只挡「password123 / abc1234567 / qwerty1234 / 1234567890」这类最常被撞库的。 */
const WEAK_PW = /(?:password|passw0rd|qwerty|abc123|123456|admin|iloveyou|welcome|letmein)/i
const pwOk = computed(() => {
  const pw = password.value
  return pw.length >= 10 &&
    /[A-Za-z]/.test(pw) && /\d/.test(pw) &&
    !WEAK_PW.test(pw) &&
    !/(.)\1{4,}/.test(pw) // 连续 5 个相同字符
})
/** 登录不校验图片验证码：它是本地 SVG，脚本可绕过，挡不住任何真实攻击，却会拦掉真用户 */
const canSubmit = computed(() => {
  if (busy.value) return false
  if (mode.value === 'reset') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value)) return false
  if (mode.value === 'register') return pwOk.value && captchaOk()
  return password.value.length > 0
})

/* ---------- 备用通道：邮箱验证码/链接 ---------- */
const altOpen = ref(false)
const code = ref('')
const sending = ref(false)
const verifying = ref(false)
const sent = ref(false)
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

async function sendAlt() {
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
    error.value = /rate/i.test(e?.message || '') ? '邮件发送已达上限（每小时 2 封），建议改用密码登录' : (e?.message || '发送失败，请稍后重试')
  } finally {
    sending.value = false
  }
}
async function verifyAlt() {
  error.value = ''
  const token = code.value.replace(/\s/g, '')
  if (token.length < 6) { error.value = '请输入邮件里显示的验证码'; return }
  verifying.value = true
  try {
    await auth.verifyEmailCode(email.value, token)
    bus.emit('notify', '登录成功')
    emit('done')
  } catch (e) {
    error.value = /expired/i.test(e?.message || '') ? '验证码已过期，请重新发送' : (e?.message || '验证失败')
  } finally {
    verifying.value = false
  }
}

/* ---------- 主流程 ---------- */
async function submit() {
  error.value = ''
  notice.value = ''
  if (mode.value === 'register' && !captchaOk()) {
    error.value = '图片验证码不对，看不清可点图换一张'
    refreshCaptcha()
    return
  }
  busy.value = true
  try {
    if (mode.value === 'register') {
      const res = await auth.signUpWithEmail(email.value, password.value)
      if (res.demo) { bus.emit('notify', '演示身份已登录'); emit('done'); return }
      rememberEmail()
      bus.emit('notify', '注册成功，已自动登录')
      emit('done')
    } else if (mode.value === 'login') {
      const res = await auth.signInWithPassword(email.value, password.value)
      if (res.demo) { bus.emit('notify', '演示身份已登录'); emit('done'); return }
      rememberEmail()
      bus.emit('notify', '登录成功')
      emit('done')
    } else {
      const res = await auth.sendPasswordReset(email.value)
      if (res.demo) {
        // 演示模式没有邮件服务：不给提示的话，点「发送」后页面毫无变化，像是按钮坏了
        notice.value = '演示模式：不会真的发送重置邮件，可直接用任意密码登录'
      } else {
        notice.value = `重置邮件已发送至 ${auth.linkSentTo}，请到邮箱里点链接设置新密码（每小时限 2 封）`
      }
    }
  } catch (e) {
    // 后端已关闭注册时，Supabase 会回 "Signups not allowed for this instance"。
    // 直接把英文甩给用户太糟，翻成人话并指出下一步。
    const msg = String(e?.message || '')
    if (/signups? not allowed|signup_disabled/i.test(msg)) {
      error.value = '本站不开放自助注册，需要账号请联系管理员开通'
    } else {
      error.value = msg || '操作失败，请稍后重试'
    }
    refreshCaptcha()
  } finally {
    busy.value = false
  }
}

function switchMode(m) {
  if (mode.value === 'wx') stopWxPoll()
  mode.value = m
  error.value = ''
  notice.value = ''
  showPw.value = false
  refreshCaptcha()
}
watch(altOpen, (v) => { if (v) { error.value = ''; notice.value = '' } })
</script>

<template>
  <div class="auth-panel">
    <!-- 顶部分类切换 -->
    <div v-if="!altOpen && mode !== 'wx'" class="seg" role="tablist">
      <button class="seg-btn" :class="{ on: mode === 'login' }" role="tab" :aria-selected="mode === 'login'" @click="switchMode('login')">登录</button>
      <button v-if="SIGNUP_OPEN" class="seg-btn" :class="{ on: mode === 'register' }" role="tab" :aria-selected="mode === 'register'" @click="switchMode('register')">注册</button>
      <button class="seg-btn" :class="{ on: mode === 'reset' }" role="tab" :aria-selected="mode === 'reset'" @click="switchMode('reset')">找回密码</button>
    </div>

    <!-- 微信扫码 -->
    <template v-if="mode === 'wx'">
      <h3 class="auth-title">微信扫码登录</h3>
      <div class="wx-box">
        <div v-if="wxState === 'loading'" class="wx-ph">正在生成二维码…</div>
        <img v-else-if="wxQr" class="wx-qr" :src="wxQr" alt="微信扫码登录二维码" />
        <div v-if="wxState === 'success'" class="wx-mask">已确认，正在进入…</div>
        <div v-else-if="wxState === 'expired'" class="wx-mask">二维码已过期</div>
      </div>
      <p class="auth-note wx-tip">
        <template v-if="wxState === 'error'">{{ wxMsg }}</template>
        <template v-else-if="wxState === 'expired'">请刷新二维码后再扫</template>
        <template v-else-if="wxState === 'success'">马上就进去了，稍等一秒</template>
        <template v-else>用微信「扫一扫」→ 在弹出的小程序里点<b>确认登录</b></template>
      </p>
      <button
        v-if="wxState === 'expired' || wxState === 'error'"
        class="btn auth-btn"
        @click="openWx"
      >刷新二维码</button>
      <button class="link-btn back" @click="closeWx">← 用邮箱登录</button>
    </template>

    <template v-if="!altOpen && mode !== 'wx'">
      <p v-if="mode === 'login'" class="auth-note">
        邮箱 + 密码直接进，<b>不用去收信</b>。邮箱只当账号名，不会公开显示。
      </p>
      <!-- 邀请制说明：注册入口已隐藏，这里告诉没有账号的人该怎么办，
           免得他们反复试注册、以为是网站坏了 -->
      <p v-if="!SIGNUP_OPEN && mode === 'login'" class="auth-note invite-note">
        本站不开放自助注册，账号由管理员开通。需要账号请发邮件至
        <a :href="contactMailto('乡土青行账号申请')">{{ CONTACT_EMAIL }}</a>。
      </p>
      <p v-else-if="mode === 'register'" class="auth-note">
        邮箱只当<b>账号名</b>：注册完直接进，<b>不用收邮件</b>；只有忘了密码才靠它找回。
      </p>
      <p v-else class="auth-note">
        输入注册邮箱，我们会发一封<b>重置密码</b>的邮件（每小时限 2 封，其他操作均不限）。
      </p>

      <label class="fld">
        <UserRound :size="16" class="fld-ic" />
        <input
          v-model="email"
          class="auth-input"
          type="email"
          inputmode="email"
          autocomplete="email"
          placeholder="邮箱，如 name@stu.xxx.edu.cn"
          @keyup.enter="submit"
        />
      </label>
      <!-- 没打 @ 时给补全建议：QQ 号可直接点成完整邮箱，其余给常用后缀 -->
      <div v-if="mode !== 'reset' && emailBare" class="suffix-row">
        <span class="suffix-label">补全</span>
        <button
          v-for="s in SUFFIXES"
          :key="s"
          type="button"
          class="suffix-chip"
          @click="applySuffix(s)"
        >{{ qqSuggestion && s === '@qq.com' ? qqSuggestion : s }}</button>
      </div>

      <template v-if="mode !== 'reset'">
        <label class="fld has-eye">
          <Lock :size="16" class="fld-ic" />
          <input
            v-model="password"
            class="auth-input"
            :type="showPw ? 'text' : 'password'"
            :autocomplete="mode === 'register' ? 'new-password' : 'current-password'"
            placeholder="密码（至少 10 位，含字母和数字）"
            @keyup.enter="submit"
          />
          <button
            type="button"
            class="pw-eye"
            :aria-label="showPw ? '隐藏密码' : '显示密码'"
            :title="showPw ? '隐藏密码' : '显示密码'"
            @click.prevent.stop="showPw = !showPw"
          >
            <EyeOff v-if="showPw" :size="16" />
            <Eye v-else :size="16" />
          </button>
        </label>
        <p v-if="mode === 'register' && password" class="pw-hint" :class="{ bad: !pwOk }">
          {{ pwOk ? '✓ 长度和字符类型达标' : '至少 10 位且含字母和数字；别用 password123、生日、手机号、学号' }}
        </p>

        <div v-if="mode === 'register'" class="cap-row">
          <img
            class="cap-img"
            :src="captchaSrc"
            alt="图片验证码，点击刷新"
            title="看不清？点一下换一张"
            @click="refreshCaptcha"
          />
          <button class="cap-refresh" type="button" title="换一张" @click="refreshCaptcha">
            <RotateCcw :size="15" />
          </button>
          <input
            v-model="captchaInput"
            class="auth-input cap-input"
            type="text"
            inputmode="numeric"
            maxlength="3"
            placeholder="计算结果"
            @keyup.enter="submit"
          />
        </div>
      </template>

      <button class="btn auth-btn" :disabled="!canSubmit" @click="submit">
        {{ busy ? '处理中…' : (mode === 'login' ? '登录' : mode === 'register' ? '注册并进入' : '发送重置邮件') }}
      </button>

      <p v-if="notice" class="auth-ok">{{ notice }}</p>
      <p v-if="error" class="auth-err">{{ error }}</p>

      <!-- 微信扫码：只有后端配好 AppID/Secret 才出现 -->
      <template v-if="wxAvailable">
        <div class="or"><span>或</span></div>
        <button class="wx-btn" type="button" @click="openWx">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M9.1 3C4.9 3 1.5 5.8 1.5 9.2c0 1.9 1.1 3.6 2.9 4.8l-.7 2.2 2.5-1.3c.8.2 1.6.4 2.4.4h.6a5.6 5.6 0 0 1-.2-1.5c0-3.2 3.1-5.8 6.9-5.8h.6C15.9 5.4 12.8 3 9.1 3Zm-2.5 3.1a.95.95 0 1 1 0 1.9.95.95 0 0 1 0-1.9Zm4.9 0a.95.95 0 1 1 0 1.9.95.95 0 0 1 0-1.9Z"/>
            <path d="M16.2 8.9c-3.4 0-6.1 2.2-6.1 4.9s2.7 4.9 6.1 4.9c.7 0 1.4-.1 2-.3l2.1 1.1-.6-1.8c1.5-1 2.4-2.4 2.4-3.9 0-2.7-2.7-4.9-5.9-4.9Zm-2 3.2a.8.8 0 1 1 0 1.6.8.8 0 0 1 0-1.6Zm4.1 0a.8.8 0 1 1 0 1.6.8.8 0 0 1 0-1.6Z"/>
          </svg>
          微信扫码登录
        </button>
      </template>

      <p v-if="!isRemoteMode" class="auth-note subtle">当前是演示模式：任意邮箱+密码即可进入演示身份。</p>
      <p class="auth-note subtle">
        以前只用邮件链接登录、没设过密码？
        <button class="link-btn" @click="altOpen = true">用邮箱验证码登录</button>，
        进去后到「我的 → 账号安全」设个密码，以后就不用收信了。
      </p>
    </template>

    <!-- 备用：邮箱验证码 -->
    <template v-else-if="altOpen">
      <template v-if="!sent">
        <h3 class="auth-title">邮箱验证码登录</h3>
        <p class="auth-note">输入邮箱，收到 6 位验证码后回来填入。⚠️ 内置邮件服务每小时限 2 封，日常建议用密码登录。</p>
        <input
          v-model="email"
          class="auth-input"
          type="email"
          inputmode="email"
          autocomplete="email"
          placeholder="你的邮箱"
          @keyup.enter="sendAlt"
        />
        <button class="btn auth-btn" :disabled="sending" @click="sendAlt">
          {{ sending ? '发送中…' : '发送验证码邮件' }}
        </button>
        <button class="link-btn back" @click="altOpen = false">← 返回密码登录</button>
      </template>
      <template v-else>
        <h3 class="auth-title">请查收邮箱</h3>
        <p class="auth-note">验证码已发送至 <b>{{ auth.linkSentTo }}</b>，点击邮件里的链接也能直接登录。</p>
        <div class="code-row">
          <input
            v-model="code"
            class="auth-input code-input"
            type="text"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="8"
            placeholder="验证码"
            @keyup.enter="verifyAlt"
          />
          <button class="btn auth-btn verify-btn" :disabled="verifying" @click="verifyAlt">
            {{ verifying ? '验证中…' : '登录' }}
          </button>
        </div>
        <div class="aux-row">
          <button class="link-btn" :disabled="cooldown > 0 || sending" @click="sendAlt">
            {{ cooldown > 0 ? `${cooldown}s 后可重新发送` : '重新发送' }}
          </button>
          <span class="dot">·</span>
          <button class="link-btn" @click="sent = false">换个邮箱</button>
          <span class="dot">·</span>
          <button class="link-btn" @click="altOpen = false">返回密码登录</button>
        </div>
      </template>
      <p v-if="error" class="auth-err">{{ error }}</p>
    </template>
  </div>
</template>

<style scoped>
.auth-panel { display: flex; flex-direction: column; gap: 10px; }
.seg {
  display: flex; gap: 4px; background: var(--c-bg, #F4F1EA);
  border: 1px solid var(--c-line); border-radius: 10px; padding: 4px;
}
.seg-btn {
  flex: 1; min-height: 34px; border: none; border-radius: 7px; cursor: pointer;
  background: transparent; color: var(--c-text-soft); font-size: 14px; font-family: inherit;
  transition: background .15s, color .15s;
}
.seg-btn.on { background: #fff; color: var(--c-text); font-weight: 600; box-shadow: 0 1px 3px rgba(0,0,0,.08); }
.auth-title { font-size: 17px; margin: 0; }
.auth-note { font-size: 13px; color: var(--c-text-soft); line-height: 1.7; margin: 0; }
.auth-note.subtle { color: var(--c-text-mute); font-size: 12px; }
.auth-note b { color: var(--c-text); }
/* 邀请制提示：比普通说明更弱一档，避免抢走「登录」的注意力，
   但要比 placeholder 显眼，否则等于没写。 */
.auth-note.invite-note {
  margin-top: -6px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--c-bg-soft, #f6f3ec);
  color: var(--c-text-mute);
  font-size: 12.5px;
}
.fld { position: relative; display: block; }
.fld-ic {
  position: absolute; left: 12px; top: 50%; transform: translateY(-50%);
  color: var(--c-text-mute); pointer-events: none;
}
.fld .auth-input { padding-left: 36px; }
.fld.has-eye .auth-input { padding-right: 42px; }
.pw-eye {
  position: absolute; right: 6px; top: 50%; transform: translateY(-50%);
  width: 32px; height: 32px; display: flex; align-items: center; justify-content: center;
  border: none; background: transparent; color: var(--c-text-mute); cursor: pointer; border-radius: 6px;
}
.pw-eye:hover { color: var(--c-text); background: rgba(0,0,0,.04); }
.suffix-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin: -2px 0 0; }
.suffix-label { font-size: 12px; color: var(--c-text-mute); }
.suffix-chip {
  font: inherit; font-size: 12px; line-height: 1; padding: 7px 10px; border-radius: 999px;
  border: 1px dashed var(--c-line); background: transparent; color: var(--c-text-soft);
  cursor: pointer; transition: all .15s;
}
.suffix-chip:hover { border-style: solid; border-color: var(--c-green, #2E6B4F); color: var(--c-green, #2E6B4F); background: rgba(46,107,79,.06); }
.auth-input {
  width: 100%; min-height: 46px; padding: 0 12px; font-size: 15px;
  border: 1px solid var(--c-line); border-radius: 8px; background: var(--c-bg);
}
.pw-hint { font-size: 12px; color: var(--c-green, #2E6B4F); margin: -4px 0 0; }
.pw-hint.bad { color: var(--c-red); }
.cap-row { display: flex; gap: 8px; align-items: stretch; }
.cap-img {
  height: 46px; width: 132px; border-radius: 8px; border: 1px solid var(--c-line);
  cursor: pointer; user-select: none; flex: none; display: block;
}
.cap-refresh {
  flex: none; width: 40px; border: 1px solid var(--c-line); border-radius: 8px;
  background: var(--c-bg); color: var(--c-text-soft); cursor: pointer;
  display: flex; align-items: center; justify-content: center;
}
.cap-refresh:hover { color: var(--c-red); }
.cap-input { flex: 1; min-width: 0; letter-spacing: 0.2em; text-align: center; font-weight: 600; }
.auth-btn { width: 100%; min-height: 46px; }
.auth-btn:disabled { opacity: .55; cursor: not-allowed; }
.code-row { display: flex; gap: 8px; }
.code-input { letter-spacing: 0.35em; text-align: center; font-size: 18px; font-weight: 600; }
.verify-btn { flex: none; width: auto; padding: 0 16px; }
.aux-row { display: flex; align-items: center; gap: 8px; font-size: 13px; flex-wrap: wrap; }
.link-btn {
  background: none; border: none; padding: 0; cursor: pointer;
  color: var(--c-red); font-size: 13px; font-family: inherit;
}
.link-btn:disabled { color: var(--c-text-mute); cursor: default; }
.link-btn.back { align-self: flex-start; }
.dot { color: var(--c-text-mute); }
.auth-ok { color: var(--c-green, #2E6B4F); font-size: 13px; margin: 0; line-height: 1.6; }
.auth-err { color: var(--c-red); font-size: 13px; margin: 0; }

/* 微信扫码 */
.or {
  display: flex; align-items: center; gap: 10px;
  color: var(--c-text-mute); font-size: 12px; margin: 2px 0 0;
}
.or::before, .or::after { content: ""; flex: 1; height: 1px; background: var(--c-line); }
.wx-btn {
  display: flex; align-items: center; justify-content: center; gap: 8px;
  width: 100%; min-height: 46px; border-radius: 8px; cursor: pointer;
  border: 1px solid #cfe0d4; background: var(--c-bg); color: #1f6b42;
  font-size: 15px; font-family: inherit; font-weight: 550; transition: .15s;
}
.wx-btn:hover { background: #eaf4ed; border-color: #a9cdb7; }
.wx-box {
  position: relative; width: 200px; height: 200px; margin: 4px auto 0;
  border: 1px solid var(--c-line); border-radius: 12px; background: #fff;
  display: flex; align-items: center; justify-content: center; overflow: hidden;
}
.wx-qr { width: 100%; height: 100%; display: block; }
.wx-ph { font-size: 12.5px; color: var(--c-text-mute); }
.wx-mask {
  position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  background: rgba(255, 255, 255, .9); font-size: 13px; font-weight: 600; color: var(--c-green, #2E6B4F);
}
.wx-tip { text-align: center; }
.wx-tip b { color: var(--c-text); }
</style>
