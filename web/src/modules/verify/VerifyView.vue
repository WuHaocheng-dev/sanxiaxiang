<script setup>
/**
 * 校园身份认证（/verify）
 *
 * 为什么需要这一步：平台只面向在校大学生三下乡，但注册只要一个邮箱。
 * 没有门槛的结果是发帖/建队里混进广告和非目标用户，运营既无法分辨也无法拒绝。
 *
 * 设计原则（三选一，都踩过坑）：
 *  1. 不做「注册即审核」——先让人进来看，想动手做事时再认证，转化损失最小
 *  2. 不做「真·实名」——公安核验 API 需企业资质且按次计费，学信网无开放接口；
 *     个人主体能做且等效的是「学校 + 学号 + 学生证照片」人工核验
 *  3. 材料绝不进公开表——profiles 是公开可读的，证件照只进私有桶 + 申请单
 */
import { ref, computed, onMounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import {
  ArrowLeft, ShieldCheck, BadgeCheck, Clock3, XCircle, Upload,
  Loader2, Info, Trash2, LogIn, MailCheck
} from 'lucide-vue-next'
import api from '../../services/api.js'
import { useAuthStore } from '../../stores/auth.js'
import bus from '../../utils/bus.js'

const router = useRouter()
const route = useRoute()
const auth = useAuthStore()

// 身份自适应：学生走「学籍认证」（学校邮箱秒过 + 学生证），村干部/老师走各自的任职认证。
// 后端 verify_submit 字段是通用的（school/college/studentNo/contact），前端按身份换标签即可，无需改表。
const KIND = computed(() => {
  const k = String(route.query.kind || 'student')
  return ['student', 'villager', 'teacher'].includes(k) ? k : 'student'
})
const KIND_META = {
  student: {
    title: '学籍认证',
    sub: '认证后可以建队、发布需求、认领需求，发帖也需先完成学籍认证——让同路的伙伴知道彼此的身份。材料只用于核实在校身份。',
    okText: '已完成学籍认证',
    mailTitle: '用学校邮箱认证',
    schoolLabel: '学校全称',
    schoolPh: '例如：西北农林科技大学',
    idLabel: '学号',
    idPh: '例如 2023014567',
    docLabel: '学生证 / 校园卡照片',
    showMail: true
  },
  villager: {
    title: '村干部认证',
    sub: '认证后你发布的村庄需求会带「已认证」标识，队伍更信任、对接更顺畅。材料只用于核实你的任职身份。',
    okText: '已完成村干部认证',
    schoolLabel: '村镇 / 单位全称',
    schoolPh: '例如：XX 县 XX 镇 XX 村村委会',
    idLabel: '任职编号 / 工号',
    idPh: '例如 6201XXXX',
    docLabel: '工作证 / 任职证明照片',
    showMail: false
  },
  teacher: {
    title: '指导老师认证',
    sub: '认证后你可作为指导老师发布招募、带队指导。材料只用于核实你的任教身份。',
    okText: '已完成指导老师认证',
    schoolLabel: '学校全称',
    schoolPh: '例如：兰州大学',
    idLabel: '工号',
    idPh: '例如 T202301',
    docLabel: '工作证 / 任教证明照片',
    showMail: false
  }
}
const meta = computed(() => KIND_META[KIND.value])

// 从建队/发需求页被引过来的，认证完要能自己走回去，否则用户得重新找一遍入口
const redirectTo = computed(() =>
  typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
    ? route.query.redirect
    : ''
)

const loading = ref(true)
const state = ref({ status: 'none', level: 'l1', request: null })
const saving = ref(false)
const error = ref('')

const form = ref({
  realName: '',
  school: '',
  college: '',
  major: '',
  grade: '',
  enrollYear: '',
  studentNo: '',
  schoolEmail: '',
  contact: ''
})

const docFile = ref(null)
const docPreview = ref('')
const existingDocPath = ref('')

const GRADES = ['大一', '大二', '大三', '大四', '研一', '研二', '研三', '博士', '教师']
const YEARS = Array.from({ length: 11 }, (_, i) => String(new Date().getFullYear() + 1 - i))

const status = computed(() => state.value.status || 'none')
const isVerified = computed(() => status.value === 'verified')
const isPending = computed(() => status.value === 'pending')
const isRejected = computed(() => status.value === 'rejected')
const showForm = computed(() => !isVerified.value && !isPending.value)

const canSubmit = computed(() => {
  const f = form.value
  const needSchool = KIND.value === 'student' ? 4 : 2
  return (
    f.realName.trim().length >= 2 &&
    f.school.trim().length >= needSchool &&
    (f.studentNo.trim().length >= 4 || Boolean(docFile.value) || Boolean(existingDocPath.value)) &&
    !saving.value
  )
})

onMounted(async () => {
  await auth.waitReady()
  if (!auth.isAuthed) {
    loading.value = false
    return
  }
  await load()
  loading.value = false
})

async function load() {
  try {
    state.value = await api.fetchMyStatus()
    const r = state.value.request
    if (r) {
      form.value = {
        realName: r.realName || '',
        school: r.school || '',
        college: r.college || '',
        major: r.major || '',
        grade: r.grade || '',
        enrollYear: r.enrollYear ? String(r.enrollYear) : '',
        studentNo: r.studentNo || '',
        schoolEmail: '',
        contact: r.contact || ''
      }
      existingDocPath.value = r.docPath || ''
    } else if (auth.profile?.school) {
      form.value.school = auth.profile.school
      form.value.grade = auth.profile.grade || ''
    }
  } catch (e) {
    // 状态读不到时不要弹红条：用户此刻只是想看看自己认证到哪一步了，
    // 网络抖一下就报错只会让人以为账号出问题。提交时再如实报错。
    console.warn('[verify] 状态读取失败，按未认证展示', e)
  }
}

function pickDoc(e) {
  const file = e.target?.files?.[0]
  if (!file) return
  if (!/^image\//.test(file.type)) {
    error.value = '请上传图片（JPG / PNG / WebP）'
    return
  }
  if (file.size > 10 * 1024 * 1024) {
    error.value = '图片超过 10MB，请压缩后再试'
    return
  }
  error.value = ''
  docFile.value = file
  if (docPreview.value) URL.revokeObjectURL(docPreview.value)
  docPreview.value = URL.createObjectURL(file)
}

function clearDoc() {
  docFile.value = null
  existingDocPath.value = ''
  if (docPreview.value) URL.revokeObjectURL(docPreview.value)
  docPreview.value = ''
}

async function submit() {
  error.value = ''
  if (form.value.realName.trim().length < 2) { error.value = '请填写真实姓名'; return }
  if (form.value.school.trim().length < 4) { error.value = '请填写学校全称，例如「西北农林科技大学」'; return }
  if (form.value.studentNo && !/^[A-Za-z0-9]{4,24}$/.test(form.value.studentNo.trim())) {
    error.value = '学号应为 4~24 位字母或数字'
    return
  }
  if (!form.value.studentNo && !docFile.value && !existingDocPath.value) {
    error.value = '学号和学生证照片至少填一项，否则我们无法核实'
    return
  }

  saving.value = true
  try {
    let docPath = existingDocPath.value || null
    if (docFile.value) {
      const up = await api.uploadDoc(docFile.value)
      docPath = up.path
    }
    const res = await api.submit({ ...form.value, docPath })
    if (!res.ok) {
      error.value = res.message || '提交失败'
      return
    }
    bus.emit('notify', res.message || '已提交，等待审核')
    state.value = await api.fetchMyStatus()
    await auth.fetchProfile()
  } catch (e) {
    error.value = e?.message || '提交失败，请稍后重试'
  } finally {
    saving.value = false
  }
}

function goLogin() {
  router.push({ path: '/login', query: { redirect: '/verify' } })
}

/* ---------------- 学校邮箱秒过 ----------------
   为什么放在人工表单前面：这条路 30 秒能走完，人工审核要等 1 天。
   先给最快的路，没邮箱的再往下填学生证。 */
const mailStep = ref('input')      // input | code
const mailEmail = ref('')
const mailRealName = ref('')
const mailCode = ref('')
const mailMasked = ref('')
const mailSending = ref(false)
const mailError = ref('')
const mailReady = ref(false)       // 发信通道是否已配置
const mailProbing = ref(true)

const MAIL_REASON = {
  'bad-domain': '只支持学校邮箱（@ 后面是 xx.edu.cn）。没有学校邮箱的话，用下面的学生证认证。',
  'too-frequent': '刚发过一封，10 分钟后再试。',
  'daily-limit': '今天的发送次数用完了，明天再来，或者用下面的学生证认证。',
  'email-taken': '这个邮箱已经绑定到另一个账号了。一个邮箱只能认证一个账号。',
  'already-verified': '这个邮箱已经验证过了。',
  'mail-not-configured': '邮箱验证通道还没开通，请用下面的学生证认证。',
  'ip-limit': '请求太频繁了，过一会儿再试。',
  auth: '登录状态已失效，请重新登录。',
  network: '网络不太好，稍后重试。',
  server: '服务端出错了，稍后重试，或者改用学生证认证。'
}

onMounted(async () => {
  mailReady.value = await api.mailChannelReady()
  mailProbing.value = false
})

async function sendMailCode() {
  mailError.value = ''
  const addr = mailEmail.value.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) {
    mailError.value = '邮箱格式不对，检查一下有没有漏掉 @'
    return
  }
  // 半实名：真名必填，公开只展示打码（王＊）
  const name = mailRealName.value.trim()
  if (!/^[\u4e00-\u9fa5·]{2,20}$/.test(name) && !/^[A-Za-z·' -]{2,30}$/.test(name)) {
    mailError.value = '请填写真实姓名（2 字以上，与学生证一致）'
    return
  }
  mailSending.value = true
  try {
    const res = await api.sendSchoolEmailCode(addr, name)
    if (!res.ok) {
      if (res.reason === 'mail-not-configured') { mailReady.value = false; return }
      mailError.value = MAIL_REASON[res.reason] || '发送失败，稍后重试'
      return
    }
    mailMasked.value = res.masked || addr
    mailStep.value = 'code'
    mailCode.value = ''
  } catch {
    mailError.value = '发送失败，检查网络后重试'
  } finally {
    mailSending.value = false
  }
}

async function confirmMailCode() {
  mailError.value = ''
  const code = mailCode.value.trim()
  if (!/^\d{6}$/.test(code)) {
    mailError.value = '请输入 6 位数字验证码'
    return
  }
  mailSending.value = true
  try {
    const res = await api.confirmSchoolEmailCode(mailEmail.value, code)
    if (!res.ok) {
      if (res.reason === 'wrong-code') {
        mailError.value = res.left != null
          ? `验证码不对，还能再试 ${res.left} 次`
          : '验证码不对'
        return
      }
      mailError.value = MAIL_REASON[res.reason] || '验证失败，稍后重试'
      return
    }
    bus.emit('notify', '学校邮箱验证通过，已完成认证')
    await auth.fetchProfile()
    state.value = await api.fetchMyStatus()
    // 是被建队/发需求页引过来的，就送他回去——30 秒认证，不该再让他自己找路
    if (redirectTo.value) {
      setTimeout(() => router.replace(redirectTo.value), 1000)
    }
  } catch {
    mailError.value = '验证失败，稍后重试'
  } finally {
    mailSending.value = false
  }
}

function resetMail() {
  mailStep.value = 'input'
  mailCode.value = ''
  mailError.value = ''
}
</script>

<template>
  <div class="container page narrow">
    <button class="back-link" @click="router.back()">
      <ArrowLeft :size="15" />返回
    </button>

    <header class="head">
      <h1 class="page-title">{{ meta.title }}</h1>
      <p class="page-sub">{{ meta.sub }}</p>
    </header>

    <div v-if="loading" class="state-box">
      <Loader2 :size="20" class="spin" />
      <span>正在读取认证状态…</span>
    </div>

    <div v-else-if="!auth.isAuthed" class="state-box col">
      <ShieldCheck :size="28" />
      <b>登录后才能认证</b>
      <p>认证结果跟着账号走，换设备也不用重做。</p>
      <button class="btn-primary" @click="goLogin"><LogIn :size="15" />去登录</button>
    </div>

    <template v-else>
      <!-- 已认证 -->
      <section v-if="isVerified" class="card ok-card">
        <div class="ok-top">
          <BadgeCheck :size="26" class="ok-ic" />
          <div>
            <b>{{ meta.okText }}</b>
            <p>{{ state.school || auth.profile?.school || '在校学生' }} · 可发帖、建队、发布需求</p>
          </div>
        </div>
        <p v-if="state.verifiedAt" class="ok-time">
          认证时间 {{ String(state.verifiedAt).slice(0, 10) }}
        </p>
      </section>

      <!-- 审核中 -->
      <section v-else-if="isPending" class="card pending-card">
        <div class="ok-top">
          <Clock3 :size="26" class="pending-ic" />
          <div>
            <b>材料已提交，正在审核</b>
            <p>通常 1 个工作日内出结果，通过后会收到站内通知。</p>
          </div>
        </div>
        <dl v-if="state.request" class="kv">
          <div><dt>姓名</dt><dd>{{ state.request.realName }}</dd></div>
          <div><dt>学校</dt><dd>{{ state.request.school }}</dd></div>
          <div v-if="state.request.college"><dt>学院</dt><dd>{{ state.request.college }}</dd></div>
          <div v-if="state.request.studentNo"><dt>学号</dt><dd>{{ state.request.studentNo }}</dd></div>
          <div><dt>提交时间</dt><dd>{{ String(state.request.createdAt || '').slice(0, 10) }}</dd></div>
        </dl>
        <p class="pending-hint">材料填错了？等这次结果出来后可以重新提交。</p>
      </section>

      <!-- 表单 -->
      <template v-if="showForm">
        <div v-if="isRejected" class="reject-bar">
          <XCircle :size="16" />
          <div>
            <b>上次没有通过</b>
            <p v-if="state.request?.reviewNote">{{ state.request.reviewNote }}</p>
            <p v-else>材料无法核实。补充清晰的学生证照片或正确学号后再提交一次。</p>
          </div>
        </div>

        <!-- 学校邮箱秒过：30 秒走完，不用等人工。放在人工表单前面是有意的——
             先给最快的路，没邮箱的再往下填学生证。
             发信通道没开通时不隐藏这张卡，而是明说「还没开通、先用学生证」——
             静默消失会让人以为这个功能不存在。 -->
        <section v-if="meta.showMail" class="card mail-card" :class="{ 'mc-off-state': !mailReady && !mailProbing }">
          <div class="mc-head">
            <span class="mc-ic"><MailCheck :size="18" /></span>
            <div>
              <b>{{ meta.mailTitle }}</b>
              <p>发一个 6 位码到你学校邮箱，填回来就通过，不用等人工审核。</p>
            </div>
          </div>

          <p v-if="mailProbing" class="mc-pending"><Loader2 :size="14" class="spin" />正在检查通道…</p>

          <p v-else-if="!mailReady" class="mc-off-note">
            这条通道还没开通（需要配置发信服务）。先用下面的学生证认证，一样是 1 个工作日内出结果。
          </p>

          <template v-else-if="mailStep === 'input'">
            <label class="field">
              <span class="label">真实姓名 <i>*</i></span>
              <input
                v-model="mailRealName"
                type="text"
                maxlength="20"
                placeholder="与学生证一致"
                @keyup.enter="sendMailCode"
              />
              <small class="hint">认证通过后公开显示为「王＊」，审核员核对材料时可看全名。</small>
            </label>
            <label class="field">
              <span class="label">学校邮箱</span>
              <input
                v-model="mailEmail"
                type="email"
                inputmode="email"
                maxlength="80"
                placeholder="name@xx.edu.cn"
                @keyup.enter="sendMailCode"
              />
              <small class="hint">
                只支持 @xx.edu.cn 学校邮箱。这个邮箱不会用于登录，也不会展示给别人，其他人只看到你的学校名。
              </small>
            </label>
            <button class="btn-primary mc-btn" :disabled="mailSending || mailProbing" @click="sendMailCode">
              <Loader2 v-if="mailSending" :size="15" class="spin" />
              {{ mailProbing ? '检查通道…' : '发送验证码' }}
            </button>
          </template>

          <template v-else>
            <p class="mc-sent">验证码已发到 <b>{{ mailMasked }}</b>，15 分钟内有效。</p>
            <label class="field">
              <span class="label">6 位验证码</span>
              <input
                v-model="mailCode"
                class="code-input"
                type="text"
                inputmode="numeric"
                maxlength="6"
                placeholder="000000"
                @keyup.enter="confirmMailCode"
              />
            </label>
            <div class="mc-actions">
              <button class="btn-primary" :disabled="mailSending" @click="confirmMailCode">
                <Loader2 v-if="mailSending" :size="15" class="spin" />确认
              </button>
              <button class="btn-ghost" :disabled="mailSending" @click="resetMail">换个邮箱</button>
            </div>
            <p class="mc-tip">
              没收到？翻一下垃圾邮件，或等一两分钟再试。发件人显示的是平台合作的验证邮箱，不是学校教务。
            </p>
          </template>

          <p v-if="mailError" class="mc-err">{{ mailError }}</p>
        </section>

        <p v-if="meta.showMail && mailReady" class="or-line"><span>没有学校邮箱？用学生证认证</span></p>

        <section class="card block">
          <h2 class="block-title">在校信息</h2>

          <label class="field">
            <span class="label">真实姓名 <i>*</i></span>
            <input v-model="form.realName" type="text" maxlength="20" placeholder="与学生证一致" />
            <small class="hint">用于核对身份；认证通过后公开只显示「王＊」，审核员可看全名</small>
          </label>

          <label class="field">
            <span class="label">{{ meta.schoolLabel }} <i>*</i></span>
            <input v-model="form.school" type="text" maxlength="60" :placeholder="meta.schoolPh" />
          </label>

          <div class="row">
            <label class="field">
              <span class="label">学院 <small>（选填）</small></span>
              <input v-model="form.college" type="text" maxlength="40" placeholder="信息工程学院" />
            </label>
            <label class="field">
              <span class="label">专业 <small>（选填）</small></span>
              <input v-model="form.major" type="text" maxlength="40" placeholder="计算机科学与技术" />
            </label>
          </div>

          <div class="row">
            <label class="field">
              <span class="label">年级 <small>（选填）</small></span>
              <select v-model="form.grade">
                <option value="">不填</option>
                <option v-for="g in GRADES" :key="g" :value="g">{{ g }}</option>
              </select>
            </label>
            <label class="field">
              <span class="label">入学年份 <small>（选填）</small></span>
              <select v-model="form.enrollYear">
                <option value="">不填</option>
                <option v-for="y in YEARS" :key="y" :value="y">{{ y }} 年</option>
              </select>
            </label>
          </div>
        </section>

        <section class="card block">
          <h2 class="block-title">证明材料</h2>
          <p class="tip">
            <Info :size="15" />
            <span>编号能查到就只填编号；查不到就传一张证明照片。<b>两者至少一项。</b></span>
          </p>

          <label class="field">
            <span class="label">{{ meta.idLabel }}</span>
            <input
              v-model="form.studentNo"
              type="text"
              maxlength="24"
              inputmode="text"
              :placeholder="meta.idPh"
              @input="form.studentNo = form.studentNo.replace(/[^A-Za-z0-9]/g, '')"
            />
          </label>

          <label class="field">
            <span class="label">学校邮箱 <small>（选填，edu.cn 通过更快）</small></span>
            <input v-model="form.schoolEmail" type="email" maxlength="80" placeholder="name@xx.edu.cn" />
          </label>

          <div class="field">
            <span class="label">{{ meta.docLabel }} <small>（选填）</small></span>

            <div v-if="docPreview || existingDocPath" class="doc-box">
              <img v-if="docPreview" :src="docPreview" alt="证件预览" />
              <div v-else class="doc-kept">
                <BadgeCheck :size="18" />
                <span>已上传过照片，无需重复上传</span>
              </div>
              <button class="doc-remove" type="button" @click="clearDoc"><Trash2 :size="14" /></button>
            </div>

            <label v-else class="upload-box">
              <Upload :size="20" />
              <b>选择照片</b>
              <small>能看清姓名、学校、照片页即可</small>
              <input type="file" accept="image/jpeg,image/png,image/webp" hidden @change="pickDoc" />
            </label>
          </div>

          <label class="field">
            <span class="label">联系方式 <small>（选填，方便审核员核对）</small></span>
            <input v-model="form.contact" type="text" maxlength="40" placeholder="手机号或微信号" />
          </label>
        </section>

        <p v-if="error" class="err-bar"><XCircle :size="15" />{{ error }}</p>

        <button class="btn-submit" :disabled="!canSubmit" @click="submit">
          <Loader2 v-if="saving" :size="16" class="spin" />
          {{ saving ? '提交中…' : '提交认证' }}
        </button>

        <p class="privacy-note">
          <ShieldCheck :size="13" />
          提交即表示你同意我们按<router-link to="/privacy">《隐私政策》</router-link>处理上述认证材料。
          证件照存放在私有空间，只有审核员能查看，通过后仅展示「已认证」标识。
        </p>
      </template>
    </template>
  </div>
</template>

<style scoped>
.page.narrow { max-width: 720px; padding-bottom: 48px; }
.back-link {
  display: inline-flex; align-items: center; gap: 4px;
  background: none; border: 0; padding: 0 0 10px; cursor: pointer;
  color: var(--c-text-soft); font-size: 13px;
}
.back-link:hover { color: var(--c-text); }
.head { margin-bottom: 16px; }
.page-title { font-size: 24px; margin: 0 0 6px; }
.page-sub { font-size: 13px; color: var(--c-text-soft); margin: 0; line-height: 1.6; }

.state-box {
  display: flex; align-items: center; gap: 8px;
  background: var(--c-fill); border-radius: 12px; padding: 20px;
  color: var(--c-text-soft); font-size: 14px;
}
.state-box.col { flex-direction: column; align-items: flex-start; gap: 8px; }
.state-box b { color: var(--c-text); font-size: 15px; }
.state-box p { margin: 0; font-size: 13px; }
.btn-primary {
  display: inline-flex; align-items: center; gap: 6px;
  margin-top: 6px; border: 0; border-radius: 10px; padding: 10px 16px;
  background: var(--c-red); color: #fff; font-size: 14px; font-weight: 600; cursor: pointer;
}

.card {
  background: var(--c-card); border: 1px solid var(--c-line);
  border-radius: 14px; margin-bottom: 14px;
}
.block { padding: 20px 18px 22px; }
.block-title { font-size: 16px; margin: 0 0 14px; }

.ok-card { padding: 18px; border-color: rgba(46, 90, 67, .3); background: rgba(46, 90, 67, .05); }
.pending-card { padding: 18px; border-color: rgba(180, 130, 40, .3); background: rgba(180, 130, 40, .05); }
.ok-top { display: flex; gap: 12px; align-items: flex-start; }
.ok-ic { color: var(--c-green); flex: none; }
.pending-ic { color: var(--c-gold, #B48228); flex: none; }
.ok-top b { display: block; font-size: 15.5px; margin-bottom: 4px; }
.ok-top p { margin: 0; font-size: 13px; color: var(--c-text-soft); line-height: 1.6; }
.ok-time { margin: 10px 0 0; font-size: 12px; color: var(--c-text-mute); }
.pending-hint { margin: 12px 0 0; font-size: 12px; color: var(--c-text-mute); }

.kv { margin: 14px 0 0; padding: 12px; background: var(--c-card); border-radius: 10px; }
.kv > div { display: flex; gap: 10px; font-size: 13px; padding: 3px 0; }
.kv dt { color: var(--c-text-mute); min-width: 64px; margin: 0; }
.kv dd { margin: 0; color: var(--c-text); }

.reject-bar {
  display: flex; gap: 10px; align-items: flex-start;
  background: var(--c-red-soft); color: var(--c-red);
  border-radius: 12px; padding: 12px 14px; margin-bottom: 14px;
}
.reject-bar b { display: block; font-size: 14px; margin-bottom: 3px; }
.reject-bar p { margin: 0; font-size: 12.5px; line-height: 1.6; color: var(--c-red); opacity: .9; }

/* —— 学校邮箱秒过 —— */
.mail-card { padding: 18px; border-color: rgba(46, 90, 67, .28); background: rgba(46, 90, 67, .045); }
.mc-head { display: flex; gap: 11px; align-items: flex-start; margin-bottom: 14px; }
.mc-ic {
  display: grid; place-items: center; width: 34px; height: 34px; flex: none;
  border-radius: 10px; background: var(--c-card); color: var(--c-green);
  border: 1px solid rgba(46, 90, 67, .22);
}
.mc-head b { display: block; font-size: 15.5px; margin-bottom: 3px; }
.mc-head p { margin: 0; font-size: 13px; line-height: 1.65; color: var(--c-text-soft); }
.mail-card .field { margin-bottom: 12px; }
.mc-btn { width: 100%; }
.mc-sent { margin: 0 0 12px; font-size: 13.5px; color: var(--c-text-soft); line-height: 1.7; }
.mc-sent b { color: var(--c-text); font-weight: 600; }
.code-input {
  letter-spacing: .5em; font-size: 20px; text-align: center;
  font-variant-numeric: tabular-nums; font-weight: 600;
}
.mc-actions { display: flex; gap: 10px; }
.mc-actions .btn-primary { flex: 1; }
.mc-actions .btn-ghost {
  flex: none; padding: 0 16px; height: 44px; border-radius: 10px;
  border: 1px solid var(--c-line); background: var(--c-card);
  color: var(--c-text); font-size: 14px; cursor: pointer;
}
.mc-tip { margin: 10px 0 0; font-size: 12px; color: var(--c-text-mute); }
.mc-pending {
  display: flex; align-items: center; gap: 6px;
  margin: 0; font-size: 12.5px; color: var(--c-text-mute);
}
/* 通道未开通：整卡降饱和，一眼看出"这条路现在走不了"，但仍然在页面上 */
.mc-off-state { background: var(--c-fill, rgba(0, 0, 0, .02)); border-color: var(--c-line); }
.mc-off-state .mc-ic { color: var(--c-text-mute); border-color: var(--c-line); }
.mc-off-note {
  margin: 0; font-size: 12.5px; line-height: 1.7; color: var(--c-text-soft);
  background: var(--c-card); border: 1px dashed var(--c-line);
  border-radius: 9px; padding: 10px 12px;
}
.mc-err {
  margin: 12px 0 0; font-size: 12.5px; line-height: 1.65;
  color: var(--c-red); background: var(--c-red-soft);
  border-radius: 9px; padding: 9px 11px;
}
.or-line {
  display: flex; align-items: center; gap: 12px;
  margin: 20px 0 14px; font-size: 12px; color: var(--c-text-mute);
}
.or-line::before, .or-line::after {
  content: ''; flex: 1; height: 1px; background: var(--c-line);
}
.or-line span { flex: none; }

.field { display: block; margin-bottom: 14px; }
.label { display: block; font-size: 13px; color: var(--c-text-soft); margin-bottom: 6px; }
.label i { color: var(--c-red); font-style: normal; }
.label small { color: var(--c-text-mute); font-weight: 400; }
.row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
input, select {
  width: 100%; box-sizing: border-box;
  border: 1px solid var(--c-line); border-radius: 10px;
  padding: 10px 12px; font-size: 14px; background: var(--c-card); color: var(--c-text);
  font-family: inherit;
}
input:focus, select:focus { outline: none; border-color: var(--c-red); }
.hint { display: block; color: var(--c-text-mute); font-size: 12px; margin-top: 4px; }

.tip {
  display: flex; gap: 8px; align-items: flex-start;
  background: var(--c-fill); border-radius: 10px; padding: 12px;
  font-size: 12.5px; color: var(--c-text-soft); line-height: 1.6; margin: 0 0 16px;
}
.tip svg { flex: none; margin-top: 2px; }

.upload-box {
  display: flex; flex-direction: column; align-items: center; gap: 4px;
  border: 1px dashed var(--c-line); border-radius: 12px;
  padding: 22px 16px; cursor: pointer; color: var(--c-text-soft);
  background: var(--c-fill);
}
.upload-box:hover { border-color: var(--c-red); color: var(--c-red); }
.upload-box b { font-size: 13.5px; }
.upload-box small { font-size: 11.5px; color: var(--c-text-mute); }

.doc-box { position: relative; border-radius: 12px; overflow: hidden; border: 1px solid var(--c-line); }
.doc-box img { display: block; width: 100%; max-height: 260px; object-fit: cover; }
.doc-kept {
  display: flex; align-items: center; justify-content: center; gap: 6px;
  padding: 22px; font-size: 13px; color: var(--c-green);
  background: rgba(46, 90, 67, .05);
}
.doc-remove {
  position: absolute; top: 8px; right: 8px;
  display: inline-flex; align-items: center; justify-content: center;
  width: 30px; height: 30px; border-radius: 50%; border: 0;
  background: rgba(0, 0, 0, .55); color: #fff; cursor: pointer;
}

.err-bar {
  display: flex; align-items: center; gap: 6px;
  background: var(--c-red-soft); color: var(--c-red);
  border-radius: 10px; padding: 10px 12px; font-size: 13px; margin: 0 0 12px;
}

.btn-submit {
  width: 100%; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  border: 0; border-radius: 12px; padding: 13px;
  background: var(--c-red); color: #fff; font-size: 15px; font-weight: 600; cursor: pointer;
}
.btn-submit:disabled { opacity: .55; cursor: default; }

.privacy-note {
  display: flex; align-items: center; gap: 5px; justify-content: center;
  color: var(--c-text-mute); font-size: 11.5px; margin: 12px 0 0; line-height: 1.5;
}
.privacy-note a { color: var(--c-text-mute); text-decoration: underline; text-underline-offset: 2px; }
.privacy-note a:hover { color: var(--c-green); }

.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

@media (max-width: 560px) {
  .row { grid-template-columns: 1fr; gap: 0; }
}
</style>
