/**
 * 登录状态 store（Supabase 魔法链接）
 * - 远端模式：supabase.auth.signInWithOtp 邮箱魔法链接；会话持久化由 supabase-js 管理
 * - 本地演示模式（未配置 .env）：mock 会话，保证发帖全流程可演示
 */
import { defineStore } from 'pinia'
import { supabase, isRemoteMode } from '../services/internal.js'

/**
 * 审核角色（管理员 / 版主）：后端 is_verified() 已对其免认证，
 * 前端这些「能不能发 / 能不能建队」的预判必须同步放开，
 * 否则按钮被 v-if 藏起来，人以为功能没了。
 */
const isReviewerProfile = (s) => ['admin', 'moderator'].includes(s.profile?.role)

const LS_MOCK_USER = 'sx:mock-user'
const LS_PROFILE = 'sx:profile'

export const useAuthStore = defineStore('auth', {
  state: () => ({
    user: null,            // { id, email } | null
    ready: false,          // 首次会话探测是否完成
    linkSentTo: '',        // 魔法链接已发送到的邮箱（UI 提示用）
    recoveryMode: false,   // 重置密码邮件落地时置位（AuthCallback 据此展示设新密码表单）
    // profiles 表镜像：{ nickname, school, grade, identity, tags, role, avatar_url }
    // 远端模式读 public.profiles；演示模式落 localStorage
    profile: null,
    profileReady: false,
    // 用户身份：student 大学生 / villager 村干部 / teacher 指导老师（默认 student）。
    // 学生发帖/发需求必须完成学籍认证；村干部和老师走轻量规则（见 canPost / canPublishDemand）。
    // 主要存 localStorage（设备级），user_kind 列迁移就绪后也会回写，跨设备才一致。
    userKind: (() => { try { return localStorage.getItem('sx:user-kind') || 'student' } catch { return 'student' } })()
  }),
  getters: {
    isAuthed: (s) => Boolean(s.user),
    /**
     * 是否通过校园认证。
     * 演示模式放行，否则本地无 profile 时整个站会变成只读。
     */
    isVerified: (s) => (isRemoteMode ? s.profile?.verifyStatus === 'verified' : true),

    /**
     * 发帖 / 发需求的准入：登录 + 填了昵称。
     * v1.7.0 起认证不再是硬门票 —— 内容本身有审核与举报兜底，
     * 把「认证」当成「准入证」只会让 16/17 的普通用户一篇都发不出来。
     */
    /**
     * 发帖准入：
     *   学生（默认）→ 必须完成学籍认证（verifyStatus==='verified'），否则就是"非学生进来冒充学生发帖"；
     *   村干部 / 老师 → 按授权走轻量规则：登录 + 填了昵称即可（认证只是加分项）。
     * 演示模式放行。
     */
    canPost: (s) => {
      if (!s.user) return false
      if (!isRemoteMode) return true
      const kind = s.userKind || 'student'
      if (isReviewerProfile(s)) return true
      if (kind === 'student') return s.profile?.verifyStatus === 'verified'
      return Boolean(String(s.profile?.nickname || '').trim())
    },

    /** 身份判断：微信登录后据此决定是否逼着做学籍认证 */
    isStudent: (s) => (s.userKind || 'student') === 'student',
    isVillager: (s) => (s.userKind || 'student') === 'villager',
    isTeacher: (s) => (s.userKind || 'student') === 'teacher',

    /**
     * 建队 / 发布需求的准入：必须已认证。
     *
     * 与 canPost 的区别是本轮刻意做出来的（v1.9.0）：
     *   发帖 → 谁都能写，靠额度（未认证 3 条/天）和举报兜底，内容量大是好事；
     *   建队/发需求 → 代表学校对外招募、约村委，影响面大，必须先把「你是这个学校的学生」证掉。
     * 后端的 can_write('team'/'demand') 是同一套判定，前端这里只是提前把话说清楚，
     * 免得用户填完一屏表单才被 RLS 拒掉。
     */
    canCreateTeam: (s) => {
      if (!s.user) return false
      if (!isRemoteMode) return true
      if (isReviewerProfile(s)) return true
      return s.profile?.verifyStatus === 'verified'
    },

    /**
     * 发布需求：
     *   学生 → 必须学籍认证（代表学校对外招募/约村委，先证明你是这个学校的学生）；
     *   村干部 / 老师 → 轻量：登录 + 昵称即可（村庄需求本来就是他们发出来的）。
     */
    canPublishDemand: (s) => {
      if (!s.user) return false
      if (!isRemoteMode) return true
      const kind = s.userKind || 'student'
      if (isReviewerProfile(s)) return true
      if (kind === 'student') return s.profile?.verifyStatus === 'verified'
      return Boolean(String(s.profile?.nickname || '').trim())
    },

    /** 资料是否还没填完整（引导去 onboarding / 编辑资料） */
    profileIncomplete: (s) => {
      if (!s.user) return false
      if (!isRemoteMode) return false
      return !String(s.profile?.nickname || '').trim() || !String(s.profile?.school || '').trim()
    },
    /** 审核权限：远端看 profiles.role；演示模式放行（演示数据无风险） */
    canReview: (s) => (isRemoteMode ? ['moderator', 'admin'].includes(s.profile?.role) : true),
    isAdmin: (s) => (isRemoteMode ? s.profile?.role === 'admin' : true),
    /**
     * 首次注册需补全资料。
     * 注意：注册触发器会给一个「同学_d9fd42」式的占位昵称，所以不能只看 nickname 是否为空
     * —— 那会让所有新用户跳过引导，顶着一串乱码名字用一整个学期。
     */
    needsOnboarding: (s) => {
      if (!s.user) return false
      const n = String(s.profile?.nickname || '').trim()
      if (!n) return true
      return /^同学[_-][0-9a-z]{3,}$/i.test(n)
    },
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
        supabase.auth.onAuthStateChange((event, session) => {
          this.user = session?.user
            ? { id: session.user.id, email: session.user.email }
            : null
          // 重置密码邮件落地会以 PASSWORD_RECOVERY 事件进来，标记给回调页
          if (event === 'PASSWORD_RECOVERY') this.recoveryMode = true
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
     * 读取 profiles 行（远端）。容错：表不存在/RLS 拒绝一律降级为 null，
     * 不让「我的」页因为资料表缺失而白屏。
     *
     * @param {string} [uid] 显式指定用户 id。登录流程要靠它「先取资料、再置 user」，
     *   否则 isAuthed 先变成 true 而 profile 仍是 null，路由守卫会把老用户当成新用户
     *   塞进引导页重填一遍昵称。
     */
    async fetchProfile(uid = '') {
      if (!isRemoteMode) return this.profile
      const id = uid || this.user?.id
      if (!id) return null
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, username, nickname, avatar_url, school, grade, identity, tags, bio, role, verify_status, verify_level')
          .eq('id', id)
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
              bio: data.bio || '',
              role: data.role || 'user',
              verifyStatus: data.verify_status || 'none',
              verifyLevel: data.verify_level || 'l1'
            }
          : null
        // user_kind 独立容错读取：放进主 select 后，列缺失会导致整条资料读取失败（误判未完善资料）
        try {
          const { data: kindRow } = await supabase
            .from('profiles')
            .select('user_kind')
            .eq('id', id)
            .maybeSingle()
          if (kindRow?.user_kind) {
            this.userKind = kindRow.user_kind
            try { localStorage.setItem('sx:user-kind', kindRow.user_kind) } catch { /* 忽略 */ }
          }
        } catch { /* 列尚未迁移 */ }
        // 联系方式只回读「本人」。收口迁移执行后整表 select 已撤销，只能走 RPC；
        // 迁移未执行的老环境 RPC 会报错，退回直读表，保证不白屏。
        try {
          let cd = null
          const { data: mine, error: rpcErr } = await supabase.rpc('get_my_contacts')
          if (!rpcErr) cd = Array.isArray(mine) ? mine[0] : mine
          if (!cd) {
            // 收口迁移尚未执行（函数不存在）时退回直读，此时整表 select 仍开放
            const { data: row } = await supabase
              .from('profiles')
              .select('wechat, qq, contact_public')
              .eq('id', id)
              .maybeSingle()
            cd = row || null
          }
          if (cd) {
            this.profile = {
              ...this.profile,
              wechat: cd.wechat || '',
              qq: cd.qq || '',
              contactPublic: Boolean(cd.contact_public)
            }
          }
        } catch { /* 联系方式读取失败不影响主资料 */ }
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
        // identity 有 CHECK 约束（枚举值或 NULL），空字符串会整单被拒 → 转成 null
        identity: String(patch.identity ?? this.profile?.identity ?? '').trim().slice(0, 20) || null,
        tags: Array.isArray(patch.tags) ? patch.tags.slice(0, 6) : (this.profile?.tags || []),
        role: this.profile?.role || 'user',
        avatar_url: patch.avatar_url ?? this.profile?.avatar_url ?? '',
        bio: String(patch.bio ?? this.profile?.bio ?? '').trim().slice(0, 200),
        // 联系方式：即便迁移未执行，内存状态也先记着，UI 不丢
        wechat: String(patch.wechat ?? this.profile?.wechat ?? '').trim().slice(0, 40),
        qq: String(patch.qq ?? this.profile?.qq ?? '').trim().slice(0, 40),
        contactPublic: Boolean(patch.contactPublic ?? this.profile?.contactPublic ?? false)
      }

      // 未登录也能先填（提交前会被路由守卫拦去登录），不要在这里抛错
      if (!isRemoteMode || !this.user?.id) {
        this.profile = next
        try { localStorage.setItem(LS_PROFILE, JSON.stringify(next)) } catch { /* 忽略 */ }
        return next
      }

      // 只写白名单列：profiles 做了列级授权，多带一列（role/updated_at）会整单 403。
      //
      // 不写 username：profiles_username_key 是唯一约束，而 nickname 是「显示名」——
      // 全国叫「张伟」的学生成千上万，把显示名塞进唯一列的结果是：
      // 第二个取同名的人整单 update 失败，学校、简介、头像一个都存不进去
      // （duplicate key value violates unique constraint "profiles_username_key"）。
      // username 由注册触发器用 同学_<uid前6位> 生成，天然唯一，此后不再改动；
      // 它只在 nickname 为空时兜底展示，不作为用户标识。
      const row = {
        nickname: next.nickname,
        school: next.school,
        grade: next.grade,
        identity: next.identity,
        tags: next.tags,
        bio: next.bio,
        avatar_url: next.avatar_url
      }
      // .select('id') 是关键：supabase-js 在 UPDATE 命中 0 行时既不改数据也不报错，
      // 只返回空数组。旧实现据此当成功，把 this.profile 改成新值、给用户弹「已保存」，
      // 刷新后打回原形 —— 这是「改不了昵称」最隐蔽的一层。
      const { data, error } = await supabase
        .from('profiles')
        .update(row)
        .eq('id', this.user.id)
        .select('id')

      if (error) {
        throw new Error(error.message || '保存失败，请稍后重试')
      }

      if (!data?.length) {
        // 行不存在（注册触发器没跑成功）：补插一行，插完再算成功。
        // username 是 NOT NULL 且唯一，这里用 uid 后缀保证一定不与任何人撞。
        const { error: insErr } = await supabase
          .from('profiles')
          .insert({
            id: this.user.id,
            ...row,
            username: `${row.nickname || '同学'}_${String(this.user.id).replace(/-/g, '').slice(0, 6)}`
          })
        if (insErr) throw new Error(insErr.message || '资料保存失败，请稍后重试')
      }

      // 写库确认成功之后才更新内存状态，避免 UI 与数据库不一致
      this.profile = next
      try { localStorage.setItem(LS_PROFILE, JSON.stringify(next)) } catch { /* 忽略 */ }

      // 联系方式：独立容错写入。列不存在（迁移未执行）时静默跳过，
      // 核心资料已在上一步保存，不会因此失败；内存状态 next 已含联系方式。
      try {
        await supabase
          .from('profiles')
          .update({ wechat: next.wechat, qq: next.qq, contact_public: next.contactPublic })
          .eq('id', this.user.id)
          .select('id')
      } catch { /* 列可能尚未迁移，本地内存状态已更新 */ }
      return next
    },

    /**
     * 设置用户身份（学生 / 村干部 / 老师）。
     * 主写 localStorage（设备级持久）；user_kind 列存在时一并回写（缺失则静默忽略，
     * 不影响引导流程——前端闸门以本地值为准）。
     */
    async setUserKind(kind) {
      this.userKind = kind
      try { localStorage.setItem('sx:user-kind', kind) } catch { /* 隐私模式忽略 */ }
      if (isRemoteMode && this.user?.id) {
        try {
          await supabase.from('profiles').update({ user_kind: kind }).eq('id', this.user.id).select('id')
        } catch { /* 列可能尚未迁移，本地值已生效 */ }
      }
    },

    /**
     * 邮箱+密码注册（Supabase 已开 mailer_autoconfirm：注册不发确认邮件，立即可登录）。
     * @returns {{demo?:boolean, ok?:boolean}}
     */
    async signUpWithEmail(email, password) {
      const trimmed = String(email || '').trim()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
        throw new Error('邮箱格式不正确')
      }
      if (String(password || '').length < 8) {
        throw new Error('密码至少 8 位')
      }
      if (!isRemoteMode) {
        this.user = { id: 'mock-user-001', email: trimmed }
        localStorage.setItem(LS_MOCK_USER, JSON.stringify(this.user))
        return { demo: true }
      }
      const { data, error } = await supabase.auth.signUp({ email: trimmed, password })
      if (error) {
        if (/already registered|User already/i.test(error.message || '')) {
          throw new Error('该邮箱已注册，请直接登录或用「忘记密码」')
        }
        throw error
      }
      // autoconfirm 开启时 signUp 直接返回 session
      if (data?.session?.user) {
        // 先取资料再置 user：顺序反了会让路由守卫把新用户误判成"资料为空"
        await this.fetchProfile(data.session.user.id)
        this.user = { id: data.session.user.id, email: data.session.user.email }
        return { ok: true }
      }
      // 理论上走不到（autoconfirm 关闭确认邮件），兜底提示
      throw new Error('注册成功，请直接登录')
    },

    /** 邮箱+密码登录（不发送任何邮件，无限流） */
    async signInWithPassword(email, password) {
      const trimmed = String(email || '').trim()
      if (!trimmed || !password) throw new Error('请输入邮箱和密码')
      if (!isRemoteMode) {
        this.user = { id: 'mock-user-001', email: trimmed }
        localStorage.setItem(LS_MOCK_USER, JSON.stringify(this.user))
        return { demo: true }
      }
      const { data, error } = await supabase.auth.signInWithPassword({ email: trimmed, password })
      if (error) {
        const msg = error.message || ''
        if (/Invalid login/i.test(msg)) throw new Error('邮箱或密码不正确')
        if (/not confirmed/i.test(msg)) throw new Error('该账号未确认，请用「忘记密码」重置后登录')
        throw error
      }
      if (data?.session?.user) {
        await this.fetchProfile(data.session.user.id)
        this.user = { id: data.session.user.id, email: data.session.user.email }
        return { ok: true }
      }
      throw new Error('登录失败，请稍后重试')
    },

    /**
     * 发送重置密码邮件（低频操作，内置邮件 2 封/小时的限速足够用）。
     * 回跳落地 /auth/callback?next=/profile/security 由回调页引导设置新密码。
     */
    async sendPasswordReset(email) {
      const trimmed = String(email || '').trim()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
        throw new Error('邮箱格式不正确')
      }
      if (!isRemoteMode) return { demo: true }
      let redirect = `${window.location.origin}/auth/callback`
      const share = new URLSearchParams(window.location.search).get('sharecode')
      if (share) redirect += '?sharecode=' + encodeURIComponent(share)
      const { error } = await supabase.auth.resetPasswordForEmail(trimmed, {
        redirectTo: redirect
      })
      if (error) {
        if (/rate/i.test(error.message || '')) {
          throw new Error('邮件发送已达上限（每小时 2 封），请 1 小时后再试')
        }
        throw error
      }
      this.linkSentTo = trimmed
      return { demo: false }
    },

    /** 邮箱+密码登录后重置新密码（从重置链接进入时） */
    async updatePassword(newPassword) {
      if (String(newPassword || '').length < 8) throw new Error('密码至少 8 位')
      if (!isRemoteMode) return { demo: true }
      const { error } = await supabase.auth.updateUser({ password: newPassword })
      if (error) throw error
      return { ok: true }
    },

    /**
     * 发送魔法链接登录邮件（备用通道；主通道为邮箱+密码）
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
          this.linkSentTo = ''
          await this.fetchProfile(data.session.user.id)
          this.user = { id: data.session.user.id, email: data.session.user.email }
          return { ok: true }
        }
        if (error) lastError = error
      }
      throw lastError || new Error('验证失败，请确认验证码是否正确')
    },

    /**
     * 微信扫码登录：把后端签好的一次性 token_hash 兑换成会话。
     * 走的是和邮件魔法链接同一条通道，只是 token 由服务端直接给，不经过邮箱。
     */
    async signInWithTokenHash(tokenHash) {
      if (!isRemoteMode) {
        this.user = { id: 'mock-user-wx', email: 'wx@demo.local' }
        localStorage.setItem(LS_MOCK_USER, JSON.stringify(this.user))
        return { demo: true }
      }
      const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' })
      if (error) throw new Error(/expired/i.test(error.message || '') ? '二维码已过期，请刷新后重试' : (error.message || '登录失败'))
      if (data?.session?.user) {
        await this.fetchProfile(data.session.user.id)
        this.user = { id: data.session.user.id, email: data.session.user.email }
        return { ok: true }
      }
      throw new Error('登录失败，请稍后重试')
    },

    /** 退出登录 */
    async signOut() {
      if (isRemoteMode) {
        try { await supabase.auth.signOut() } catch { /* 忽略 */ }
      }
      this.user = null
      this.linkSentTo = ''
      this.recoveryMode = false
      this.profile = null
      this.profileReady = false
      localStorage.removeItem(LS_MOCK_USER)
      localStorage.removeItem(LS_PROFILE)
    }
  }
})
