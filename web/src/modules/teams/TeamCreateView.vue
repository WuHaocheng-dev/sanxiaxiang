<script setup>
/**
 * 创建队伍（组队大厅的入口动作）
 *
 * 为什么单独一页而不是弹窗：
 * 组队是「一次填完、长期复用」的事，字段多（队名/学校/地区/主题/人数/简介/联系方式），
 * 弹窗里填会被键盘顶飞；分页填可以中途保存草稿，也和档案新建页保持同一套手感。
 *
 * 关键约定：建队成功后自己就是队长——这条由数据库触发器写 team_members.role='leader'，
 * 前端不重复插成员表（否则撞 unique(team_id,user_id)）。
 */
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { AlertTriangle, Users, MapPin, Check, ArrowLeft } from 'lucide-vue-next'
import api from '../../services/api.js'
import { useAuthStore } from '../../stores/auth.js'
import { seasonOfDate } from '../../services/domains/teams.js'
import VerifyBanner from '../../components/VerifyBanner.vue'

const router = useRouter()
const auth = useAuthStore()

const THEMES = ['支教助学', '产业调研', '助农电商', '红色寻访', '文化记录', '生态环保', '医疗服务', '其他']
const SEASONS = ['申报季', '实践季', '成果季', '展示季']
/* 技能缺口：三下乡队伍缺的往往不是"人"，而是"会某件事的人"。
   把最常见的八种能力做成标签，队长勾选后大厅卡片就能直接按能力筛。 */
const SKILLS = ['摄影摄像', '视频剪辑', '文案写作', '数据可视化', '美术设计', '田野访谈', '主持宣讲', '后勤统筹']
const LS_DRAFT = 'teams:create-draft'

const form = ref({
  name: '',
  school: '',
  province: '',
  city: '',
  themes: [],
  skillNeeds: [],
  season: seasonOfDate(new Date().toISOString().slice(0, 10)),
  maxMembers: 10,
  joinPolicy: 'open',
  intro: '',
  contact: ''
})
const errors = ref({})
const submitting = ref(false)
const submitError = ref('')
const provinces = ref([])

onMounted(async () => {
  // 学校/地区默认值来自个人资料，少填两项
  if (auth.profile?.school) form.value.school = auth.profile.school
  try {
    const raw = JSON.parse(localStorage.getItem(LS_DRAFT) || 'null')
    if (raw && typeof raw === 'object') form.value = { ...form.value, ...raw }
  } catch { /* 忽略损坏草稿 */ }

  const rows = await api.getRegions().catch(() => null)
  if (Array.isArray(rows) && rows.length) {
    const { groupRegions } = await import('../practices/regions.js')
    const { provinces: ps } = groupRegions(rows)
    provinces.value = ps
  }
})

const canSubmit = computed(() => !submitting.value)

function toggleTheme(t) {
  const arr = form.value.themes
  const i = arr.indexOf(t)
  if (i >= 0) arr.splice(i, 1)
  else if (arr.length < 3) arr.push(t)
}
function toggleSkill(s) {
  const arr = form.value.skillNeeds
  const i = arr.indexOf(s)
  if (i >= 0) arr.splice(i, 1)
  else if (arr.length < 6) arr.push(s)
}

function saveDraft() {
  try { localStorage.setItem(LS_DRAFT, JSON.stringify(form.value)) } catch { /* 忽略 */ }
}

function validate() {
  const e = {}
  if (String(form.value.name).trim().length < 2) e.name = '队伍名称至少 2 个字'
  if (!String(form.value.school).trim()) e.school = '填一下学校，方便同校同学找到你'
  if (!String(form.value.province).trim()) e.province = '选一下实践省份'
  if (String(form.value.intro).trim().length < 10) e.intro = '简介至少 10 个字：做什么、招什么人'
  errors.value = e
  return Object.keys(e).length === 0
}

async function submit() {
  submitError.value = ''
  // v1.9.0：建队收回认证后面（代表学校对外招募，影响面比发帖大）。
  // 资料不全先补资料，资料齐了但没认证就去认证 —— 两条路别混，否则用户跑去补资料还是建不了。
  if (!auth.canCreateTeam) {
    if (auth.profileIncomplete) {
      submitError.value = '先补上昵称和学校，再回来建队'
      router.push({ path: '/onboarding', query: { redirect: '/teams/new' } })
    } else {
      submitError.value = '建队需要先完成认证：有学校邮箱 30 秒，没有就交学生证'
      router.push({ path: '/verify', query: { redirect: '/teams/new' } })
    }
    return
  }
  if (!validate()) return
  submitting.value = true
  try {
    const team = await api.createTeam({
      name: form.value.name,
      school: form.value.school,
      province: form.value.province,
      city: form.value.city,
      themes: form.value.themes,
      skillNeeds: form.value.skillNeeds,
      season: form.value.season,
      maxMembers: form.value.maxMembers,
      joinPolicy: form.value.joinPolicy,
      intro: form.value.intro,
      contact: form.value.contact
    })
    try { localStorage.removeItem(LS_DRAFT) } catch { /* 忽略 */ }
    router.replace(`/teams/${team.id}`)
  } catch (e) {
    if (e?.code === 'NEED_AUTH') {
      router.push({ path: '/login', query: { redirect: '/teams/new' } })
      return
    }
    submitError.value = e?.message || '创建失败，请稍后重试'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="container page narrow">
    <button class="back-link" @click="router.back()"><ArrowLeft :size="15" /> 返回组队大厅</button>
    <h1 class="page-title">创建队伍</h1>
    <p class="page-sub">建完你就是队长。把队伍链接发给同学，他们点进来就能加入。</p>

    <VerifyBanner
      v-if="auth.isAuthed && !auth.isVerified"
      action="建队"
      :pending="auth.profile?.verifyStatus === 'pending'"
      :need-profile="auth.profileIncomplete"
      required
    />

    <p v-if="submitError" class="err-bar"><AlertTriangle :size="15" />{{ submitError }}</p>

    <section class="card block">
      <h2 class="block-title">队伍信息</h2>

      <label class="field">
        <span class="label">队伍名称 <i>*</i></span>
        <input v-model="form.name" maxlength="40" placeholder="例：静宁苹果产业调研团" @blur="saveDraft" />
        <small v-if="errors.name" class="err">{{ errors.name }}</small>
        <small v-else class="hint">同一所学校里不能有同名队伍，换个更有辨识度的名字更好找</small>
      </label>

      <div class="row">
        <label class="field">
          <span class="label">学校 <i>*</i></span>
          <input v-model="form.school" maxlength="40" placeholder="例：内蒙古科技大学" @blur="saveDraft" />
          <small v-if="errors.school" class="err">{{ errors.school }}</small>
        </label>
        <label class="field">
          <span class="label">招募人数</span>
          <input v-model.number="form.maxMembers" type="number" min="1" max="60" />
        </label>
      </div>

      <div class="row">
        <label class="field">
          <span class="label">实践省份 <i>*</i></span>
          <select v-if="provinces.length" v-model="form.province" @change="saveDraft">
            <option value="">请选择省份</option>
            <option v-for="p in provinces" :key="p.code" :value="p.name">{{ p.name }}</option>
          </select>
          <input v-else v-model="form.province" placeholder="例：甘肃" @blur="saveDraft" />
          <small v-if="errors.province" class="err">{{ errors.province }}</small>
        </label>
        <label class="field">
          <span class="label">市 / 县</span>
          <input v-model="form.city" maxlength="20" placeholder="例：平凉·静宁" @blur="saveDraft" />
        </label>
      </div>

      <div class="field">
        <span class="label">实践主题 <small>（最多选 3 个）</small></span>
        <div class="chips">
          <button
            v-for="t in THEMES"
            :key="t"
            type="button"
            class="chip"
            :class="{ on: form.themes.includes(t) }"
            @click="toggleTheme(t)"
          >
            <Check v-if="form.themes.includes(t)" :size="13" />{{ t }}
          </button>
        </div>
      </div>

      <div class="field">
        <span class="label">缺什么样的队友 <small>（最多选 6 个，可跳过）</small></span>
        <div class="chips">
          <button
            v-for="s in SKILLS"
            :key="s"
            type="button"
            class="chip skill"
            :class="{ on: form.skillNeeds.includes(s) }"
            @click="toggleSkill(s)"
          >
            <Check v-if="form.skillNeeds.includes(s)" :size="13" />{{ s }}
          </button>
        </div>
        <small class="hint">队伍经常会卡在「没人会剪片子」「没人懂数据」——勾出来，会的人一眼就知道你需要他。</small>
      </div>

      <div class="field">
        <span class="label">加入方式</span>
        <div class="policy-row">
          <button
            type="button"
            class="policy"
            :class="{ on: form.joinPolicy === 'open' }"
            @click="form.joinPolicy = 'open'"
          >
            <b>直接加入</b>
            <small>同学点链接就到队里，适合班级、社团内部组队</small>
          </button>
          <button
            type="button"
            class="policy"
            :class="{ on: form.joinPolicy === 'approval' }"
            @click="form.joinPolicy = 'approval'"
          >
            <b>申请制</b>
            <small>对方写一句自我介绍，你确认后才进队</small>
          </button>
        </div>
      </div>

      <div class="row">
        <label class="field">
          <span class="label">实践季节</span>
          <select v-model="form.season" @change="saveDraft">
            <option v-for="s in SEASONS" :key="s" :value="s">{{ s }}</option>
          </select>
        </label>
        <label class="field">
          <span class="label">联系方式 <small>（队员能看到）</small></span>
          <input v-model="form.contact" maxlength="40" placeholder="微信号 / QQ / 手机任一" @blur="saveDraft" />
        </label>
      </div>

      <label class="field">
        <span class="label">队伍简介 <i>*</i></span>
        <textarea
          v-model="form.intro"
          rows="5"
          maxlength="600"
          placeholder="做什么、去哪做、缺什么人。写清楚这三件事，来问的人会少一半。"
          @blur="saveDraft"
        ></textarea>
        <small v-if="errors.intro" class="err">{{ errors.intro }}</small>
        <small v-else class="hint">{{ form.intro.length }}/600</small>
      </label>

      <div class="tip">
        <Users :size="16" />
        <p>建队后你会自动成为<b>队长</b>。在队伍页可以复制邀请链接、把队员设为副队长或移出队伍。</p>
      </div>

      <!-- 没认证时按钮照样能点：点了直接去认证页，而不是让人对着灰按钮发呆 -->
      <button class="btn-submit" :disabled="auth.canCreateTeam && !canSubmit" @click="submit">
        {{ submitting ? '正在创建…' : (auth.canCreateTeam ? '创建队伍' : '去认证后建队') }}
      </button>
      <p class="foot-note"><MapPin :size="13" /> 省份只用于组队大厅的地区筛选，不会显示你的精确位置。</p>
    </section>
  </div>
</template>

<style scoped>
.page.narrow { max-width: 720px; }
.back-link {
  display: inline-flex; align-items: center; gap: 4px;
  background: none; border: 0; padding: 0 0 10px; cursor: pointer;
  color: var(--c-text-soft); font-size: 13px;
}
.back-link:hover { color: var(--c-text); }
.block { padding: 20px 18px 24px; }
.block-title { font-size: 16px; margin: 0 0 16px; }
.field { display: block; margin-bottom: 14px; }
.label { display: block; font-size: 13px; color: var(--c-text-soft); margin-bottom: 6px; }
.label i { color: var(--c-red); font-style: normal; }
.label small { color: var(--c-text-mute); }
.row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
input, select, textarea {
  width: 100%; box-sizing: border-box;
  border: 1px solid var(--c-line); border-radius: 10px;
  padding: 10px 12px; font-size: 14px; background: var(--c-card); color: var(--c-text);
  font-family: inherit;
}
input:focus, select:focus, textarea:focus { outline: none; border-color: var(--c-red); }
textarea { resize: vertical; line-height: 1.6; }
.err { color: var(--c-red); font-size: 12px; margin-top: 4px; display: block; }
.hint { color: var(--c-text-mute); font-size: 12px; margin-top: 4px; display: block; }
.chips { display: flex; flex-wrap: wrap; gap: 8px; }
.chip {
  display: inline-flex; align-items: center; gap: 4px;
  border: 1px solid var(--c-line); background: var(--c-card);
  border-radius: 999px; padding: 7px 13px; font-size: 13px; color: var(--c-text-soft);
  cursor: pointer;
}
.chip.on { border-color: var(--c-red); color: var(--c-red); background: var(--c-red-soft); }
.chip.skill { border-radius: 8px; }
.chip.skill.on { border-color: var(--c-green); color: var(--c-green); background: rgba(46, 90, 67, .08); }
.policy-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.policy {
  text-align: left; padding: 11px 12px; border-radius: 10px;
  border: 1px solid var(--c-line); background: var(--c-card); cursor: pointer;
}
.policy b { display: block; font-size: 13.5px; color: var(--c-text); }
.policy small { display: block; font-size: 11.5px; color: var(--c-text-mute); margin-top: 3px; line-height: 1.5; }
.policy.on { border-color: var(--c-red); background: var(--c-red-soft); }
.policy.on b { color: var(--c-red); }
.err-bar {
  display: flex; align-items: center; gap: 6px;
  background: var(--c-red-soft); color: var(--c-red);
  border-radius: 10px; padding: 10px 12px; font-size: 13px; margin: 0 0 12px;
}
.tip {
  display: flex; gap: 8px; align-items: flex-start;
  background: var(--c-fill); border-radius: 10px; padding: 12px;
  font-size: 12.5px; color: var(--c-text-soft); line-height: 1.6; margin: 6px 0 16px;
}
.tip p { margin: 0; }
.btn-submit {
  width: 100%; border: 0; border-radius: 12px; padding: 13px;
  background: var(--c-red); color: #fff; font-size: 15px; font-weight: 600; cursor: pointer;
}
.btn-submit:disabled { opacity: .6; cursor: default; }
.foot-note {
  display: flex; align-items: center; gap: 4px; justify-content: center;
  color: var(--c-text-mute); font-size: 12px; margin: 12px 0 0;
}
@media (max-width: 560px) {
  .row { grid-template-columns: 1fr; gap: 0; }
}
</style>
