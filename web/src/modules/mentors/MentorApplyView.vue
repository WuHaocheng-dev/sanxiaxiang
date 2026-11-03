<script setup>
/**
 * 师者同行——指导教师 / 团委入驻申请。
 *
 * 三方平台缺的一端：老师要的是「知道学生去了哪、安不安全、干得怎么样、评优材料」，
 * 团委要的是「管学生实践不再靠微信群接龙」。这一页只做一件事：让老师留下
 * 真实身份与联系方式，由平台人工核实后开通指导教师角色。
 *
 * 设计沿用乡约计划发布页的三条原则：一屏一事、真实性前置（并解释为什么）、手机优先。
 * 免登录——老师大概率没注册过，先表后账。
 */
import { ref } from 'vue'
import {
  GraduationCap, ArrowLeft, ShieldCheck, Phone, School, UserRound, Mail,
  CheckCircle2, Info, Users
} from 'lucide-vue-next'
import api from '../../services/api.js'

const ROLES = [
  { v: 'advisor', label: '指导教师', desc: '带队伍下乡，关注学生安全与成果' },
  { v: 'youth', label: '校团委 / 院系团委', desc: '管理全校实践立项、审核与评优' },
  { v: 'func', label: '职能部门（教务 / 学工等）', desc: '分管社会实践的报表与考核' }
]

const form = ref({
  name: '', school: '', role: 'advisor', title: '',
  phone: '', email: '', teamsText: '', note: ''
})
const agreed = ref(false)
const errors = ref({})
const submitting = ref(false)
const submitError = ref('')
const done = ref(null)

function setRole(r) { form.value.role = r }

function validate() {
  const e = {}
  if (form.value.name.trim().length < 2) e.name = '请填写真实姓名'
  if (!form.value.school.trim()) e.school = '请填写学校 / 单位全称'
  if (!/^1\d{10}$/.test(form.value.phone.replace(/[\s-]/g, ''))) e.phone = '请填写 11 位手机号'
  return e
}

async function submit() {
  errors.value = validate()
  if (Object.keys(errors.value).length) {
    submitError.value = '还有没填对的地方，看下面的红字提示'
    return
  }
  if (!agreed.value) {
    submitError.value = '请先勾选「信息仅用于身份核实」的承诺'
    return
  }
  submitting.value = true
  submitError.value = ''
  const res = await api.applyMentor(form.value)
  submitting.value = false
  if (!res.ok) {
    submitError.value = res.message || '提交失败，请稍后再试'
    return
  }
  done.value = res
}

function goHome() { location.href = '/' }
</script>

<template>
  <div class="container page mentor-apply">
    <header class="head">
      <button class="back" aria-label="返回" @click="$router.back()"><ArrowLeft :size="20" /></button>
      <div class="brand">
        <GraduationCap :size="22" class="brand-icon" />
        <div>
          <h1 class="page-title">师者同行 · 入驻申请</h1>
          <p class="page-sub">老师陪学生一起实践——知道学生去了哪、安不安全、干得怎么样</p>
        </div>
      </div>
    </header>

    <!-- 成功态 -->
    <section v-if="done" class="card done-card" role="status">
      <CheckCircle2 :size="40" class="done-icon" />
      <h2>申请已收到</h2>
      <p>
        工作人员会在 3 个工作日内来电核实教工身份，核实通过后为您开通
        <b>指导教师</b> 视角：查看学生队伍的实践动态、安全打卡与成果归档，
        评优材料一键导出。
      </p>
      <p v-if="done.pendingSync" class="demo-note">
        <Info :size="14" /> 网络一直没连上，申请先存在这台设备里，<b>还没有送到平台</b>。请连上网络后再提交一次。
      </p>
      <p v-else-if="done.demo" class="demo-note">
        <Info :size="14" /> 当前为演示环境：申请暂存本机，接入正式审核后自动进入流程。
      </p>
      <button class="btn primary" @click="goHome">回到首页</button>
    </section>

    <!-- 表单 -->
    <form v-else class="card form" novalidate @submit.prevent="submit">
      <!-- ① 您是谁 -->
      <fieldset>
        <legend>① 您是谁</legend>
        <label class="fld">
          <span class="lbl"><UserRound :size="15" /> 真实姓名</span>
          <input v-model="form.name" maxlength="20" placeholder="如：王建国" :class="{ bad: errors.name }" />
          <em v-if="errors.name" class="err">{{ errors.name }}</em>
        </label>
        <label class="fld">
          <span class="lbl"><School :size="15" /> 学校 / 单位全称</span>
          <input v-model="form.school" maxlength="40" placeholder="如：静宁县文汇中学" :class="{ bad: errors.school }" />
          <em v-if="errors.school" class="err">{{ errors.school }}</em>
        </label>
        <label class="fld">
          <span class="lbl">职务 / 职称（选填）</span>
          <input v-model="form.title" maxlength="30" placeholder="如：团委副书记 / 农学院辅导员" />
        </label>
      </fieldset>

      <!-- ② 身份 -->
      <fieldset>
        <legend>② 您的身份</legend>
        <div class="role-grid" role="radiogroup" aria-label="身份选择">
          <button
            v-for="r in ROLES" :key="r.v" type="button" class="role"
            :class="{ on: form.role === r.v }" role="radio" :aria-checked="form.role === r.v"
            @click="setRole(r.v)"
          >
            <b>{{ r.label }}</b>
            <span>{{ r.desc }}</span>
          </button>
        </div>
      </fieldset>

      <!-- ③ 联系方式 -->
      <fieldset>
        <legend>③ 怎么联系您</legend>
        <label class="fld">
          <span class="lbl"><Phone :size="15" /> 手机号</span>
          <input
            v-model="form.phone" inputmode="tel" maxlength="13"
            placeholder="用于核实身份，不会公开展示" :class="{ bad: errors.phone }"
          />
          <em v-if="errors.phone" class="err">{{ errors.phone }}</em>
        </label>
        <label class="fld">
          <span class="lbl"><Mail :size="15" /> 邮箱（选填）</span>
          <input v-model="form.email" inputmode="email" maxlength="50" placeholder="接收评优材料与年度报告" />
        </label>
      </fieldset>

      <!-- ④ 您的学生 -->
      <fieldset>
        <legend>④ 您的学生（选填）</legend>
        <label class="fld">
          <span class="lbl"><Users :size="15" /> 今年带了哪些队伍 / 打算带谁去</span>
          <textarea
            v-model="form.teamsText" rows="3" maxlength="200"
            placeholder="如：农学院「苹果提质」实践团，暑假去甘沟镇；写不完整没关系，入驻后再补"
          />
        </label>
        <label class="fld">
          <span class="lbl">最想让平台帮您解决什么（选填）</span>
          <textarea v-model="form.note" rows="2" maxlength="120" placeholder="如：安全日报、评优材料汇总、立项审批进度" />
        </label>
      </fieldset>

      <!-- 承诺 + 提交 -->
      <div class="pledge">
        <label class="agree">
          <input v-model="agreed" type="checkbox" />
          <span>我确认以上信息真实，仅用于平台身份核实；平台承诺不向任何第三方提供。</span>
        </label>
      </div>
      <p v-if="submitError" class="form-error" role="alert">{{ submitError }}</p>
      <button class="btn primary submit" type="submit" :disabled="submitting">
        {{ submitting ? '正在提交…' : '提交入驻申请' }}
      </button>
      <p class="foot-note">
        <ShieldCheck :size="14" />
        提交即进入人工核实队列——为什么要人工核实？老师身份造假成本太低，核实后全平台才敢信「指导教师」三个字。
      </p>
    </form>
  </div>
</template>

<style scoped>
.mentor-apply { max-width: 640px; padding-bottom: 48px; }
.head { display: flex; gap: 12px; align-items: flex-start; margin: 8px 0 18px; }
.back { border: 0; background: none; padding: 6px; margin-top: 4px; cursor: pointer; color: var(--c-text); border-radius: 8px; }
.back:hover { background: var(--c-hover); }
.brand { display: flex; gap: 10px; align-items: flex-start; }
.brand-icon { color: var(--c-primary); margin-top: 4px; flex: none; }
.page-title { font-size: 24px; margin: 0; letter-spacing: -0.01em; }
.page-sub { font-size: 13.5px; color: var(--c-text-soft); margin: 6px 0 0; line-height: 1.6; }

.form { padding: 22px; display: flex; flex-direction: column; gap: 22px; }
fieldset { border: 0; padding: 0; margin: 0; }
legend { font-size: 16px; font-weight: 700; margin-bottom: 12px; }
.fld { display: block; margin-bottom: 14px; }
.lbl { display: flex; align-items: center; gap: 6px; font-size: 13.5px; color: var(--c-text-soft); margin-bottom: 6px; }
.fld input, .fld textarea {
  width: 100%; min-height: 46px; padding: 12px 14px; font-size: 15px;
  border: 1.5px solid var(--c-border); border-radius: 10px; background: var(--c-bg-card);
  box-sizing: border-box; font-family: inherit;
}
.fld textarea { min-height: 0; resize: vertical; line-height: 1.6; }
.fld input:focus, .fld textarea:focus { outline: none; border-color: var(--c-primary); }
.fld input.bad { border-color: var(--c-error); }
.err { display: block; color: var(--c-error); font-size: 12.5px; margin-top: 4px; font-style: normal; }

.role-grid { display: flex; flex-direction: column; gap: 10px; }
.role {
  text-align: left; padding: 14px 16px; border: 1.5px solid var(--c-border);
  border-radius: 12px; background: var(--c-bg-card); cursor: pointer; display: flex; flex-direction: column; gap: 4px;
}
.role b { font-size: 15px; }
.role span { font-size: 12.5px; color: var(--c-text-soft); }
.role.on { border-color: var(--c-primary); background: color-mix(in srgb, var(--c-primary) 6%, var(--c-bg-card)); }

.pledge { border-top: 1px dashed var(--c-border); padding-top: 16px; }
.agree { display: flex; gap: 10px; font-size: 13px; color: var(--c-text-soft); line-height: 1.6; cursor: pointer; }
.agree input { width: 18px; height: 18px; margin-top: 2px; flex: none; accent-color: var(--c-primary); }

.form-error { color: var(--c-error); font-size: 13.5px; margin: 0; }
.submit { min-height: 50px; font-size: 16px; }
.foot-note { display: flex; gap: 6px; align-items: flex-start; font-size: 12px; color: var(--c-text-faint); margin: 0; line-height: 1.6; }
.foot-note svg { flex: none; margin-top: 2px; }

.done-card { padding: 40px 24px; text-align: center; display: flex; flex-direction: column; gap: 14px; align-items: center; }
.done-icon { color: var(--c-ok); }
.done-card h2 { margin: 0; font-size: 20px; }
.done-card p { margin: 0; font-size: 14.5px; color: var(--c-text-soft); line-height: 1.7; max-width: 34em; }
.demo-note { display: flex; gap: 6px; align-items: center; font-size: 12.5px !important; color: var(--c-text-faint) !important; }
.btn { border: 0; border-radius: 10px; padding: 12px 24px; cursor: pointer; font-size: 15px; }
.btn.primary { background: var(--c-primary); color: #fff; min-height: 50px; width: 100%; max-width: 320px; }
</style>
