/**
 * 登录状态 store（Supabase 魔法链接）
 * - 远端模式：supabase.auth.signInWithOtp 邮箱魔法链接；会话持久化由 supabase-js 管理
 * - 本地演示模式（未配置 .env）：mock 会话，保证发帖全流程可演示
 */
import { defineStore } from 'pinia'
import { supabase, isRemoteMode } from '../services/internal.js'

const LS_MOCK_USER = 'sx:mock-user'
const LS_PROFILE = 'sx:profile'

export const useAuthStore = defineStore('auth', {
  state: () => ({
    user: null,            // { id, email } | null
    ready: false,          // 首次会话探测是否完成
    linkSentTo: '',        // 魔法链接已发送到的邮箱（UI 提示用）
    // profiles 表镜像：{ nickname, school, grade, identity, tags, role, avatar_url }
    // 远端模式读 public.profiles；演示模式落 localStorage
    profile: null,
    profileReady: false
  }),
  getters: {
    isAuthed: (s) => Boolean(s.user),
    /** 审核权限：远端看 profiles.role；演示模式放行（演示数据无风险） */
    canReview: (s) => (isRemoteMode ? ['moderator', 'admin'].includes(s.profile?.role) : true),
    isAdmin: (s) => (isRemoteMode ? s.profile?.role === 'admin' : true),
    /** 首次注册需补全资料（无昵称/学校即视为未 onboarding） */
    needsOnboarding: (s) => Boolean(s.user) && !s.profile?.nickname,
    displayName: (s) => s.profile?.nickname || s.user?.email?.split('@')[0] || '同学',
    schoolLabel: (s) => s.profile?.school || '未填写学校'
  },
  actions: {
    /**
     * 等待首次会话探测完成（ready 是布尔状态不是 Promise，调用方不得直接 await auth.ready）。
     * 最多等 5s；init 内部已 catch 全部异常，ready 终会被置位，不会死循环。
     */
    async waitReady() {
      for (let i = 0; i < 100 && !this.ready; i++) {
        await new Promise((r) => setTimeout(r, 50))
      }
      return this.ready
    },
    /** 应用启动时调用一次：恢复会话 + 订阅状态变化 */
    async init() {
      if (!isRemoteMode) {
        try {
          const raw = localStorage.getItem(LS_MOCK_USER)
          if (raw) this.user = JSON.parse(raw)
          const p = localStorage.getItem(LS_PROFILE)
          if (p) this.profile = JSON.parse(p)
        } catch { /* 忽略损坏数据 */ }
        this.profileReady = true
        this.ready = true
        return
      }
      try {
        const { data } = await supabase.auth.getSession()
        this.user = data?.session?.user
          ? { id: data.session.user.id, email: data.session.user.email }
          : null
        supabase.auth.onAuthStateChange((_e, session) => {
          this.user = session?.user
            ? { id: session.user.id, email: session.user.email }
            : null
          if (this.user) this.fetchProfile()
          else { this.profile = null; this.profileReady = false }
        })
        if (this.user) await this.fetchProfile()
      } catch (e) {
        console.warn('[auth] 会话恢复失败', e)
      }
      this.profileReady = true
      this.ready = true
    },

    /**
     * 读取当前用户的 profiles 行（远端）。容错：表不存在/RLS 拒绝一律降级为 null，
     * 不让「我的」页因为资料表缺失而白屏。
     */
    async fetchProfile() {
      if (!isRemoteMode) return this.profile
      if (!this.user?.id) return null
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, username, nickname, avatar_url, school, grade, identity, tags, role')
          .eq('id', this.user.id)
          .maybeSingle()
        if (error) throw error
        this.profile = data
          ? {
              nickname: data.nickname || data.username || '',
              avatar_url: data.avatar_url || '',
              school: data.school || '',
              grade: data.grade || '',
              identity: data.identity || '',
              tags: Array.isArray(data.tags) ? data.tags : [],
              role: data.role || 'user'
            }
          : null
      } catch (e) {
        console.warn('[auth] 资料读取失败，按未补全处理', e)
        this.profile = null
      }
      return this.profile
    },

    /**
     * 写入/更新资料（注册补全 & 个人页编辑共用）。
     * 远端缺失或非致命错误时降级写 localStorage，保证流程不断。
     * @param {{nickname?:string, school?:string, grade?:string, identity?:string, tags?:string[]}} patch
     */
    async updateProfile(patch = {}) {
      const next = {
        nickname: String(patch.nickname ?? this.profile?.nickname ?? '').trim().slice(0, 20),
        school: String(patch.school ?? this.profile?.school ?? '').trim().slice(0, 40),
        grade: String(patch.grade ?? this.profile?.grade ?? '').trim().slice(0, 20),
        identity: String(patch.identity ?? this.profile?.identity ?? '').trim().slice(0, 20),
        tags: Array.isArray(patch.tags) ? patch.tags.slice(0, 6) : (this.profile?.tags || []),
        role: this.profile?.role || 'user',
        avatar_url: this.profile?.avatar_url || ''
      }
      this.profile = next
      try { localStorage.setItem(LS_PROFILE, JSON.stringify(next)) } catch { /* 忽略 */ }
      // 未登录也能先填（提交前会被路由守卫拦去登录），不要在这里抛错
      if (!isRemoteMode || !this.user?.id) return next
      try {
        const { error } = await supabase
          .from('profiles')
          .upsert({
            id: this.user.id,
            nickname: next.nickname,
            username: next.nickname,
            school: next.school,
            updated_at: new Date().toISOString()
          }, { onConflict: 'id' })
        if (error) throw error
      } catch (e) {
        console.warn('[auth] 资料写库失败（已本地兜底）', e)
      }
      return next
    },

    /**
     * 发送魔法链接登录邮件
     * @param {string} email 用户邮箱
     * @param {string} redirectPath 登录成功后的落地路径，默认 /auth/callback
     */
    async sendMagicLink(email, redirectPath = '/auth/callback') {
      const trimmed = String(email || '').trim()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
        throw new Error('邮箱格式不正确')
      }
      if (!isRemoteMode) {
        // 演示模式：直接发一个固定 mock 身份
        this.user = { id: 'mock-user-001', email: trimmed }
        localStorage.setItem(LS_MOCK_USER, JSON.stringify(this.user))
        return { demo: true }
      }
      // 线上站点带分享码门禁：邮件链接落地时浏览器还没有 cookie 会被 403 拦住，
      // 所以把当前页的 sharecode 一起带进回跳地址，让落地页先种 cookie 再完成登录。
      let redirect = `${window.location.origin}${redirectPath}`
      const share = new URLSearchParams(window.location.search).get('sharecode')
      if (share) {
        redirect += (redirectPath.includes('?') ? '&' : '?') + 'sharecode=' + encodeURIComponent(share)
      }
      const { error } = await supabase.auth.signInWithOtp({
        email: trimmed,
        options: { emailRedirectTo: redirect }
      })
      if (error) throw error
      this.linkSentTo = trimmed
      return { demo: false }
    },

    /**
     * 输入邮件中的 6 位验证码完成登录（不依赖点击邮件链接）。
     * 新用户收到的是「Confirm signup」邮件（type=signup），老用户是「Magic Link」
     * （type=email）；两侧模板统一带 {{ .Token }}，这里两种类型都试一遍。
     */
    async verifyEmailCode(email, token) {
      if (!isRemoteMode) return { demo: true }
      const clean = String(token || '').replace(/\D/g, '')
      if (clean.length < 6) throw new Error('验证码应为 6 位数字')
      let lastError = null
      for (const type of ['email', 'signup']) {
        const { data, error } = await supabase.auth.verifyOtp({ email, token: clean, type })
        if (!error && data?.session) {
          this.user = { id: data.session.user.id, email: data.session.user.email }
          this.linkSentTo = ''
          await this.fetchProfile()
          return { ok: true }
        }
        if (error) lastError = error
      }
      throw lastError || new Error('验证失败，请确认验证码是否正确')
    },

    /** 退出登录 */
    async signOut() {
      if (isRemoteMode) {
        try { await supabase.auth.signOut() } catch { /* 忽略 */ }
      }
      this.user = null
      this.linkSentTo = ''
      this.profile = null
      this.profileReady = false
      localStorage.removeItem(LS_MOCK_USER)
      localStorage.removeItem(LS_PROFILE)
    }
  }
})
