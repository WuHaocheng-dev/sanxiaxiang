<script setup>
/**
 * 重置密码兜底入口
 * ------------------------------------------------------------------
 * 为什么要有它：邮件里的重置链接如果没落在 /auth/callback（比如项目的
 * Redirect URL 白名单还没配全，Supabase 会退回 Site URL），用户会直接
 * 落到首页。supabase-js 仍然会从 URL 里认出 recovery 会话并置位
 * recoveryMode，但首页原本没有人展示「设新密码」表单 —— 用户看到的就是
 * 「点链接回来了，却什么也没发生」。
 *
 * 这里在任意页面盯着 recoveryMode：一旦为真就浮出设置新密码的卡片，
 * 不管链接落在哪个路由。这样即使白名单暂时没配，找回密码也能走完。
 */
import { ref, computed } from 'vue'
import { useAuthStore } from '../../stores/auth'
import { KeyRound, X } from 'lucide-vue-next'

const auth = useAuthStore()
const pw1 = ref('')
const pw2 = ref('')
const err = ref('')
const busy = ref(false)
const done = ref(false)
const dismissed = ref(false)

const open = computed(() => auth.recoveryMode && !done.value && !dismissed.value)

function close() {
  // 关掉只是不再挡屏，会话仍然是 recovery 态；用户可从「账号安全」再改
  dismissed.value = true
}

async function save() {
  err.value = ''
  if (pw1.value.length < 8) { err.value = '密码至少 8 位'; return }
  if (pw1.value !== pw2.value) { err.value = '两次输入的密码不一致'; return }
  busy.value = true
  try {
    await auth.updatePassword(pw1.value)
    done.value = true
    auth.recoveryMode = false
    pw1.value = pw2.value = ''
  } catch (e) {
    err.value = e?.message || '保存失败，请重试'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Transition name="rg">
    <div v-if="open" class="rg-mask" @click.self="close">
      <section class="rg" role="dialog" aria-modal="true" aria-labelledby="rg-title">
        <button class="rg-x" type="button" aria-label="关闭" @click="close"><X :size="16" /></button>
        <header class="rg-head">
          <span class="rg-ic"><KeyRound :size="18" /></span>
          <div>
            <p class="rg-kicker">密码找回</p>
            <h2 id="rg-title">设置一个新密码</h2>
          </div>
        </header>

        <p class="rg-lead">链接已经验证过身份，设完就能继续用邮箱 + 密码登录。</p>
        <input v-model="pw1" class="rg-input" type="password" autocomplete="new-password" placeholder="新密码（至少 8 位）" @keyup.enter="save" />
        <input v-model="pw2" class="rg-input" type="password" autocomplete="new-password" placeholder="再输一遍新密码" @keyup.enter="save" />
        <p v-if="err" class="rg-err">{{ err }}</p>
        <p v-if="done" class="rg-ok">新密码已保存，以后用邮箱 + 密码登录即可。</p>

        <footer class="rg-foot">
          <button class="rg-btn ghost" type="button" @click="close">稍后再说</button>
          <button class="rg-btn primary" type="button" :disabled="busy || done" @click="save">
            {{ busy ? '保存中…' : done ? '已保存' : '保存新密码' }}
          </button>
        </footer>
      </section>
    </div>
  </Transition>
</template>

<style scoped>
.rg-mask {
  position: fixed; inset: 0; z-index: 940;
  display: flex; align-items: flex-end; justify-content: center;
  padding: 16px 14px calc(18px + env(safe-area-inset-bottom));
  background: rgba(24, 20, 16, 0.46); backdrop-filter: blur(3px);
}
.rg {
  position: relative; width: min(420px, 100%);
  background: var(--c-card, #FFFDF8); border: 1px solid var(--c-line, #E6DED0);
  border-radius: var(--r-xl, 22px); padding: 20px 20px 16px;
  box-shadow: 0 30px 80px -20px rgba(24, 20, 16, 0.55);
  color: var(--c-text, #1C1A17);
}
.rg-x {
  position: absolute; top: 12px; right: 12px; width: 30px; height: 30px;
  display: grid; place-items: center; border-radius: 8px;
  color: var(--c-text-mute, #918A7E); background: transparent;
  border: 0; padding: 0; cursor: pointer;
}
.rg-head { display: flex; align-items: center; gap: 11px; padding-right: 26px; }
.rg-ic {
  flex: none; width: 38px; height: 38px; display: grid; place-items: center;
  border-radius: 11px; background: rgba(200, 16, 46, 0.08); color: var(--c-red, #C8102E);
}
.rg-kicker { margin: 0 0 2px; font-size: 11.5px; letter-spacing: .1em; color: var(--c-text-mute, #918A7E); }
.rg-head h2 { margin: 0; font-size: 19px; font-weight: 650; }
.rg-lead { margin: 14px 0 12px; font-size: 12.5px; line-height: 1.65; color: var(--c-text-soft, #675F55); }
.rg-input {
  width: 100%; min-height: 44px; margin-bottom: 9px; padding: 0 12px;
  font-size: 14.5px; border: 1px solid var(--c-line, #E6DED0); border-radius: 9px;
  background: #fff; color: var(--c-text, #1C1A17);
}
.rg-err { margin: 2px 0 0; font-size: 12.5px; color: var(--c-red, #C8102E); }
.rg-ok { margin: 2px 0 0; font-size: 12.5px; color: #1f6b42; }
.rg-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }
.rg-btn {
  height: 40px; padding: 0 18px; border-radius: 10px; border: 0; cursor: pointer;
  font-size: 13.5px; font-weight: 550;
}
.rg-btn.ghost { background: transparent; color: var(--c-text-soft, #675F55); }
.rg-btn.primary { background: var(--c-red, #C8102E); color: #fff; box-shadow: 0 8px 18px -8px rgba(200, 16, 46, .6); }
.rg-btn:disabled { opacity: .55; cursor: default; }
.rg-enter-active { transition: opacity 220ms ease, transform 260ms cubic-bezier(.22,1,.36,1); }
.rg-leave-active { transition: opacity 160ms ease; }
.rg-enter-from { opacity: 0; }
.rg-enter-from .rg { transform: translateY(16px); }
.rg-leave-to { opacity: 0; }
@media (min-width: 640px) { .rg-mask { align-items: center; padding-bottom: 16px; } }
@media (prefers-reduced-motion: reduce) { .rg-enter-active, .rg-leave-active { transition: none; } }
</style>
