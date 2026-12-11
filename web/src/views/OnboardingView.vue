<script setup>
/**
 * 首次注册资料补全（/onboarding）
 *
 * 三步 15 秒完成：昵称 → 学校 → 身份与关注方向。
 * 资料有两个真实用途（不是摆设）：
 *  1. 主帖/档案卡片展示「某校某团」，审核员据此判断真实性（动态先发后审，档案审核后展示）
 *  2. 推荐流按 tags 做个性化分发（ tags 落 profiles.tags）
 * 完成后回到来时页面；允许"稍后再说"，但会在「我的」页保留入口。
 */
import { ref, computed, onMounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useAuthStore } from '../stores/auth.js'
import BrandLogo from '../components/BrandLogo.vue'
import AppSpinner from '../components/ui/AppSpinner.vue'
import * as rec from '../services/domains/recommend.js'
import bus from '../utils/bus.js'
import { track } from '../utils/track.js'

const router = useRouter()
const route = useRoute()
const auth = useAuthStore()

const step = ref(0)
const nickname = ref('')
const school = ref('')
const identity = ref('')
const tags = ref([])

// 用户身份：决定发帖规则（学生必须学籍认证；村干部/老师轻量）。默认大学生。
const USER_KINDS = [
  { k: 'student', label: '大学生', desc: '我要参加三下乡 / 组队' },
  { k: 'villager', label: '村干部', desc: '我要发布村庄需求' },
  { k: 'teacher', label: '指导老师', desc: '我要带队 / 指导实践' }
]
const userKind = ref(auth.userKind || 'student')
const saving = ref(false)
const error = ref('')

const IDENTITIES = ['本科生', '研究生', '指导教师', '团队负责人', '社会人士']
const TAG_POOL = ['支教助学', '乡村调研', '助农电商', '红色寻访', '环境保护', '非遗传承', '卫生健康', '科技支农']
const THEMES = ['支教助学', '乡村调研', '助农电商', '红色寻访', '非遗传承']
const THEME_COLOR = {
  支教助学: 'var(--c-red)',
  乡村调研: 'var(--c-green)',
  助农电商: 'var(--c-gold)',
  红色寻访: '#9E0B23',
  非遗传承: '#7A5230'
}

const redirect = computed(() => {
  const r = String(route.query.redirect || '')
  return r.startsWith('/') && !r.startsWith('//') ? r : '/profile'
})

/**
 * 注册触发器给的默认昵称形如「同学_d9fd42」。
 * 以前这里会把它原样预填进输入框，用户顺手点「下一步」，
 * 于是全站都是「同学_xxxx」——他本人再也没机会改，也记不住自己叫什么。
 * 识别出这种默认值就直接留空，让这一步真的在问「怎么称呼你」。
 */
const DEFAULT_NICK = /^同学[_-][0-9a-z]{3,}$/i

const canNext = computed(() => {
  if (step.value === 0) return nickname.value.trim().length >= 2
  // 学校名短到 2 个字也是真实存在的（北大、复旦、川大），门槛设在 2 而不是 4
  if (step.value === 1) return school.value.trim().length >= 2
  return true
})

onMounted(() => {
  const p = auth.profile
  if (p) {
    const n = String(p.nickname || '').trim()
    nickname.value = DEFAULT_NICK.test(n) ? '' : n
    school.value = p.school || ''
    identity.value = p.identity || ''
    tags.value = p.tags || []
    userKind.value = auth.userKind || 'student'
  }
})

function toggleTag(t) {
  const i = tags.value.indexOf(t)
  if (i >= 0) tags.value.splice(i, 1)
  else if (tags.value.length < 5) tags.value.push(t)
}

async function finish() {
  error.value = ''
  saving.value = true
  try {
    await auth.updateProfile({
      nickname: nickname.value,
      school: school.value,
      identity: identity.value,
      tags: tags.value
    })
    await auth.setUserKind(userKind.value)
    // 同步推荐画像：兴趣标签 + 学校（本地存储，可在设置一键清除）
    try {
      rec.setProfile({ interests: tags.value, school: school.value })
    } catch { /* 画像同步失败不影响资料保存 */ }
    bus.emit('notify', '资料已保存，开始你的实践记录吧')
    track('profile_complete', { role: userKind.value })
    router.replace(redirect.value)
  } catch (e) {
    error.value = e?.message || '保存失败，请重试'
  } finally {
    saving.value = false
  }
}

function skip() {
  bus.emit('notify', '已跳过，可在「我的」继续完善')
  router.replace(redirect.value)
}
</script>

<template>
  <div class="container page">
    <div class="card ob-card">
      <!-- 步骤指示 -->
      <div class="ob-steps" role="progressbar" :aria-valuenow="step + 1" aria-valuemin="1" aria-valuemax="3">
        <span v-for="(s, i) in ['你是谁', '来自哪所学校', '关注什么']" :key="s"
              class="ob-dot" :class="{ on: i <= step, cur: i === step }"></span>
      </div>

      <div class="ob-head">
        <BrandLogo :size="40" />
        <h1 class="ob-title">
          {{ ['怎么称呼你？', '你来自哪所学校？', '你想重点关注什么？'][step] }}
        </h1>
        <p class="ob-sub">
          {{ ['昵称会展示在你的帖子与档案上', '仅用于标注团队归属，审核员据此核验', '用于首页推荐，最多选 5 个'][step] }}
        </p>
      </div>

      <div class="ob-body" :key="step">
        <!-- Step 1 昵称 -->
        <template v-if="step === 0">
          <input
            v-model="nickname" class="ob-input" maxlength="20" placeholder="例如：萤火小林"
            @keyup.enter="canNext && step++"
          />
          <div class="ob-quick">
            <button v-for="n in ['萤火小林', '青行队长', '乡野观察员']" :key="n" class="chip-btn" type="button" @click="nickname = n">{{ n }}</button>
          </div>
        </template>

        <!-- Step 2 学校 -->
        <template v-else-if="step === 1">
          <input
            v-model="school" class="ob-input" maxlength="40" placeholder="例如：兰州大学"
            @keyup.enter="canNext && step++"
          />
          <div class="ob-quick">
            <button v-for="s in ['兰州大学', '西北师范大学', '兰州交通大学']" :key="s" class="chip-btn" type="button" @click="school = s">{{ s }}</button>
          </div>
          <label class="ob-label">我的身份</label>
          <div class="ob-tags">
            <button
              v-for="i in IDENTITIES" :key="i" class="tag-btn" type="button"
              :class="{ on: identity === i }" @click="identity = identity === i ? '' : i"
            >{{ i }}</button>
          </div>
          <label class="ob-label">你是？</label>
          <div class="ob-tags">
            <button
              v-for="u in USER_KINDS" :key="u.k" class="tag-btn" type="button"
              :class="{ on: userKind === u.k }" @click="userKind = userKind === u.k ? 'student' : u.k"
            >{{ u.label }}</button>
          </div>
          <p class="ob-kind-desc">{{ (USER_KINDS.find((u) => u.k === userKind) || USER_KINDS[0]).desc }}</p>
        </template>

        <!-- Step 3 关注方向 -->
        <template v-else>
          <div class="ob-tags">
            <button
              v-for="t in TAG_POOL" :key="t" class="tag-btn" type="button"
              :class="{ on: tags.includes(t) }" @click="toggleTag(t)"
            >{{ t }}</button>
          </div>
          <div class="ob-preview">
            <span class="pv-label">这张名片会出现在你的内容里：</span>
            <div class="pv-card">
              <span class="pv-av">{{ nickname.trim().slice(0, 1) || '萤' }}</span>
              <div class="pv-meta">
                <b>{{ nickname || '未命名' }}</b>
                <span class="pv-school">{{ school || '未填写学校' }} · {{ identity || '未选择身份' }}</span>
              </div>
              <div class="pv-tags">
                <span v-for="t in (tags.length ? tags : THEMES.slice(0, 2))" :key="t"
                      class="pv-tag" :style="{ color: THEME_COLOR[t] || 'var(--c-green)' }">{{ t }}</span>
              </div>
            </div>
          </div>
        </template>
      </div>

      <p v-if="error" class="ob-err">{{ error }}</p>

      <div class="ob-actions">
        <button v-if="step > 0" class="btn btn-ghost ob-back" type="button" @click="step--">上一步</button>
        <button v-if="step < 2" class="btn ob-next u-press" :disabled="!canNext" @click="step++">下一步</button>
        <button v-else class="btn ob-next u-press" :disabled="saving" @click="finish">
          <AppSpinner v-if="saving" :size="15" color="#fff" />
          <span>{{ saving ? '保存中…' : '开启实践之旅' }}</span>
        </button>
      </div>
      <button class="ob-skip" type="button" @click="skip">稍后再说 →</button>
    </div>
  </div>
</template>

<style scoped>
.page { padding: 24px 16px 60px; }
.ob-card { max-width: 460px; margin: 0 auto; padding: 26px 22px; animation: mx-fade-up var(--dur-3) var(--ease-decelerate) both; }
.ob-steps { display: flex; gap: 6px; justify-content: center; margin-bottom: 18px; }
.ob-dot { width: 26px; height: 4px; border-radius: 999px; background: var(--c-line); transition: background var(--dur-2) var(--ease-standard), width var(--dur-2) var(--ease-standard); }
.ob-dot.on { background: var(--c-gold); }
.ob-dot.cur { width: 40px; background: var(--c-red); }

.ob-head { text-align: center; margin-bottom: 16px; }
.ob-title { font-size: 19px; margin: 10px 0 4px; }
.ob-sub { font-size: 12.5px; color: var(--c-text-soft); margin: 0; }

.ob-body { animation: mx-fade-in var(--dur-2) var(--ease-decelerate) both; }
.ob-input {
  width: 100%; min-height: 48px; padding: 0 14px; font-size: 16px;
  border: 1px solid var(--c-line); border-radius: 10px; background: #fff; text-align: center;
}
.ob-quick { display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; margin-top: 10px; }
.chip-btn {
  border: 1px solid var(--c-line); background: #fff; border-radius: 999px;
  padding: 5px 12px; min-height: 34px; font-size: 12.5px; color: var(--c-text-soft); cursor: pointer;
}
.ob-label { display: block; font-size: 13px; color: var(--c-text-soft); margin: 16px 0 8px; }
.ob-kind-desc { margin: 8px 0 0; font-size: 12.5px; color: var(--c-text-mute); text-align: center; }
.ob-tags { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; margin-top: 12px; }
.tag-btn {
  border: 1px solid var(--c-line); background: #fff; border-radius: 999px;
  padding: 7px 14px; min-height: var(--touch-target); font-size: 13.5px; cursor: pointer; color: var(--c-text);
  transition: all var(--dur-1) var(--ease-standard);
}
.tag-btn.on { border-color: var(--c-red); background: rgba(200, 16, 46, 0.08); color: var(--c-red); font-weight: 600; }

.ob-preview { margin-top: 22px; }
.pv-label { font-size: 12.5px; color: var(--c-text-soft); }
.pv-card {
  margin-top: 8px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  background: var(--c-bg); border: 1px dashed var(--c-line); border-radius: 10px; padding: 12px;
}
.pv-av {
  width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center;
  background: linear-gradient(135deg, var(--c-red), var(--c-gold)); color: #fff; font-weight: 700;
}
.pv-meta { display: flex; flex-direction: column; line-height: 1.4; }
.pv-school { font-size: 12px; color: var(--c-text-soft); }
.pv-tags { margin-left: auto; display: flex; gap: 6px; flex-wrap: wrap; }
.pv-tag { font-size: 11.5px; background: #fff; border: 1px solid currentColor; border-radius: 999px; padding: 1px 8px; }

.ob-err { color: var(--c-red); font-size: 12.5px; margin: 10px 0 0; }
.ob-actions { display: flex; gap: 10px; margin-top: 22px; }
.ob-back { flex: 0 0 auto; }
.ob-next { flex: 1; min-height: 48px; display: inline-flex; align-items: center; justify-content: center; gap: 8px; }
.ob-skip {
  display: block; width: 100%; margin-top: 10px; min-height: var(--touch-target);
  background: none; border: none; color: var(--c-text-soft); font-size: 13px; cursor: pointer;
}
</style>
