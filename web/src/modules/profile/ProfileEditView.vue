<script setup>
/**
 * 编辑资料（昵称 / 头像 / 学校 / 年级 / 身份 / 简介）
 *
 * 这个页面承担了用户最直接的「我是谁」诉求，之前有三个问题：
 *   ① 保存按钮排在表单末尾，手机上一屏看不完，实测落在 844px 视口之外，
 *      旁边只有一个悬浮的红圆钮 —— 用户以为「没有保存按钮」。
 *   ② 昵称预填成注册时生成的「同学_d9fd42」，用户不知道那是可以改的。
 *   ③ 保存后立刻 router.back()，用户还没看到那句「已保存」就跳走了，
 *      回到个人页又因为展示层读的是邮箱，看起来像「改了没用」。
 *
 * 现在的做法：
 *   - 底部固定保存栏，任何时候都能点到，并且显示未保存状态
 *   - 整块头像可点，不用去找「更换头像」这四个字
 *   - 保存成功后留在本页，明确显示「已保存」，回到个人页由用户自己决定
 */
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowLeft, Camera, AlertTriangle, Check, Trash2, Loader2 } from 'lucide-vue-next'
import { useAuthStore } from '../../stores/auth.js'
import { supabase, isRemoteMode } from '../../services/internal.js'
import { compressImage } from '../../utils/media.js'
import bus from '../../utils/bus.js'

const router = useRouter()
const auth = useAuthStore()

const EMPTY = { nickname: '', school: '', grade: '', identity: '', bio: '', avatar_url: '', wechat: '', qq: '', contactPublic: false }
const form = ref({ ...EMPTY })
const snapshot = ref({ ...EMPTY })   // 用于判断「有没有改动」
const IDENTITIES = ['本科生', '研究生', '指导教师', '团队负责人', '社会人士', '其他']

const saving = ref(false)
const uploading = ref(false)
const error = ref('')
const saved = ref(false)

const DEFAULT_NICK = /^同学[_-][0-9a-z]{3,}$/i

const avatarPreview = computed(() => form.value.avatar_url || '')
const letter = computed(() => {
  const n = String(form.value.nickname || '').trim()
  return n ? [...n][0] : '同'
})

const dirty = computed(() =>
  Object.keys(EMPTY).some((k) => String(form.value[k] || '') !== String(snapshot.value[k] || ''))
)

/* 资料完整度：昵称 + 学校 + 身份 + 头像 + 简介，五项。
   不是打卡游戏，是告诉用户「还差什么别人才更容易找到你」。 */
const completeness = computed(() => {
  const checks = [
    Boolean(String(form.value.nickname).trim()),
    Boolean(String(form.value.school).trim()),
    Boolean(form.value.identity),
    Boolean(form.value.avatar_url),
    String(form.value.bio).trim().length >= 10
  ]
  return { done: checks.filter(Boolean).length, total: checks.length }
})

onMounted(async () => {
  if (!auth.profile) await auth.fetchProfile().catch(() => null)
  const p = auth.profile || {}
  const rawNick = String(p.nickname || '').trim()
  const filled = {
    // 默认昵称不预填：让它看起来像「待填写」，而不是「已经填好了」
    nickname: DEFAULT_NICK.test(rawNick) ? '' : rawNick,
    school: p.school || '',
    grade: p.grade || '',
    identity: p.identity || '',
    bio: p.bio || '',
    avatar_url: p.avatar_url || '',
    wechat: p.wechat || '',
    qq: p.qq || '',
    contactPublic: Boolean(p.contactPublic)
  }
  form.value = { ...filled }
  snapshot.value = { ...filled }
})

async function pickAvatar(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  error.value = ''
  saved.value = false
  uploading.value = true
  try {
    const { blob } = await compressImage(file, { maxEdge: 512, quality: 0.85 })
    if (!isRemoteMode || !supabase) {
      // 演示模式：本地预览即可
      form.value.avatar_url = URL.createObjectURL(blob)
      return
    }
    const uid = auth.user?.id
    if (!uid) throw new Error('请先登录')
    const path = `avatars/${uid}/${Date.now()}.jpg`
    const { error: upErr } = await supabase.storage
      .from('media')
      .upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: true })
    if (upErr) throw upErr
    const { data } = supabase.storage.from('media').getPublicUrl(path)
    const { rewriteRemoteUrl } = await import('../../services/internal.js')
    form.value.avatar_url = rewriteRemoteUrl(data.publicUrl)
  } catch (e2) {
    error.value = e2?.message || '头像上传失败，请换个图片试试'
  } finally {
    uploading.value = false
  }
}

async function save() {
  error.value = ''
  saved.value = false
  const nick = String(form.value.nickname).trim()
  if (nick.length < 2) {
    error.value = '昵称至少 2 个字'
    return
  }
  if (nick.length > 20) {
    error.value = '昵称最多 20 个字'
    return
  }
  saving.value = true
  try {
    await auth.updateProfile({
      nickname: nick,
      school: form.value.school,
      grade: form.value.grade,
      identity: form.value.identity,
      bio: form.value.bio,
      avatar_url: form.value.avatar_url,
      wechat: form.value.wechat,
      qq: form.value.qq,
      contactPublic: form.value.contactPublic
    })
    snapshot.value = { ...form.value, nickname: nick }
    saved.value = true
    bus.emit('notify', '资料已保存')
    // 不自动返回：让「已保存」这三个字真的被看见
    setTimeout(() => { saved.value = false }, 4000)
  } catch (e) {
    error.value = e?.message || '保存失败，请稍后重试'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="container page narrow">
    <button class="back-link" @click="router.back()"><ArrowLeft :size="15" /> 返回</button>
    <h1 class="page-title">编辑资料</h1>
    <p class="page-sub">昵称和头像会出现在你的帖子、队伍和档案里，随时可改。</p>

    <p v-if="error" class="err-bar"><AlertTriangle :size="15" />{{ error }}</p>

    <section class="card block">
      <!-- 头像：整块可点，不用去找「更换头像」四个字 -->
      <label class="avatar-row">
        <span class="avatar" :class="{ loading: uploading }">
          <img v-if="avatarPreview" :src="avatarPreview" alt="头像预览" />
          <span v-else class="avatar-letter">{{ letter }}</span>
          <span class="avatar-mask">
            <Loader2 v-if="uploading" :size="18" class="spin" />
            <Camera v-else :size="18" />
          </span>
        </span>
        <span class="avatar-ops">
          <span class="avatar-cta">{{ uploading ? '上传中…' : (avatarPreview ? '换一张头像' : '上传头像') }}</span>
          <span class="avatar-tip">点这里选图，会自动压成方形</span>
        </span>
        <input type="file" accept="image/*" hidden @change="pickAvatar" />
      </label>
      <button v-if="avatarPreview" class="clear-btn" type="button" @click="form.avatar_url = ''">
        <Trash2 :size="13" />移除头像
      </button>

      <!-- 完整度 -->
      <div class="meter">
        <div class="meter-head">
          <span>资料完整度</span>
          <b>{{ completeness.done }}/{{ completeness.total }}</b>
        </div>
        <div class="meter-track">
          <i :style="{ width: (completeness.done / completeness.total) * 100 + '%' }"></i>
        </div>
      </div>

      <label class="field">
        <span class="label">昵称 <i>*</i></span>
        <input v-model="form.nickname" maxlength="20" placeholder="例：静宁实践团·小林" />
        <small class="hint">{{ form.nickname.length }}/20 · 昵称随意起；真实姓名在学籍认证时登记，公开只显示「王＊」</small>
      </label>

      <div class="row">
        <label class="field">
          <span class="label">学校</span>
          <input v-model="form.school" maxlength="40" placeholder="例：内蒙古科技大学" />
        </label>
        <label class="field">
          <span class="label">年级</span>
          <input v-model="form.grade" maxlength="20" placeholder="例：2024 级本科" />
        </label>
      </div>

      <div class="field">
        <span class="label">身份</span>
        <div class="chips">
          <button
            v-for="id in IDENTITIES"
            :key="id"
            type="button"
            class="chip"
            :class="{ on: form.identity === id }"
            @click="form.identity = form.identity === id ? '' : id"
          >{{ id }}</button>
        </div>
      </div>

      <label class="field">
        <span class="label">一句话介绍</span>
        <textarea v-model="form.bio" rows="3" maxlength="200" placeholder="例：跑过 3 个省 7 个村，擅长访谈提纲和口述史整理"></textarea>
        <small class="hint">{{ form.bio.length }}/200 · 写满 10 个字更容易被队友选中</small>
      </label>

      <!-- 联系方式：用于「换微信/QQ 聊」；站内私信仍存数据库、仅双方可见；默认不公开 -->
      <div class="contact-box">
        <div class="cb-head">
          <span class="label">联系方式</span>
          <label class="switch">
            <input type="checkbox" v-model="form.contactPublic" />
            <span class="track"><i></i></span>
            <span class="switch-text">允许他人看到</span>
          </label>
        </div>
        <p class="cb-tip">开启后，队友点开你的头像资料卡就能看到，方便加微信 / QQ 沟通，省去站内来回。</p>
        <div class="row">
          <label class="field">
            <span class="label">微信号</span>
            <input v-model="form.wechat" maxlength="40" placeholder="选填，例：xiaolin_2026" />
          </label>
          <label class="field">
            <span class="label">QQ</span>
            <input v-model="form.qq" maxlength="40" placeholder="选填，例：123456789" />
          </label>
        </div>
      </div>
    </section>

    <!-- 底部固定保存栏：任何滚动位置都能点到 -->
    <div class="save-bar">
      <span class="save-state">
        <template v-if="saved"><Check :size="14" /> 已保存</template>
        <template v-else-if="dirty">有未保存的改动</template>
        <template v-else>资料已是最新</template>
      </span>
      <button class="btn-submit" :disabled="saving || uploading || (!dirty && !saved)" @click="save">
        {{ saving ? '保存中…' : '保存' }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.page.narrow { max-width: 640px; padding-bottom: 96px; }
.back-link {
  display: inline-flex; align-items: center; gap: 4px;
  background: none; border: 0; padding: 0 0 10px; cursor: pointer;
  color: var(--c-text-soft); font-size: 13px;
}
.block { padding: 20px 18px 24px; }

.avatar-row {
  display: flex; gap: 16px; align-items: center; cursor: pointer;
  border: 0; background: none; padding: 0; margin-bottom: 14px; width: 100%;
}
.avatar {
  position: relative; width: 76px; height: 76px; border-radius: 50%; flex-shrink: 0;
  background: linear-gradient(135deg, var(--c-red), var(--c-gold));
  color: #fff; display: grid; place-items: center;
  font-size: 30px; overflow: hidden; font-family: var(--font-display, inherit);
}
.avatar img { width: 100%; height: 100%; object-fit: cover; }
.avatar-letter { font-weight: 600; }
.avatar-mask {
  position: absolute; inset: 0; display: grid; place-items: center;
  background: rgba(0, 0, 0, .38); color: #fff; opacity: 0; transition: opacity .18s;
}
.avatar-row:hover .avatar-mask, .avatar.loading .avatar-mask { opacity: 1; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.avatar-ops { display: flex; flex-direction: column; gap: 4px; text-align: left; }
.avatar-cta {
  font-size: 14px; font-weight: 600; color: var(--c-text);
  text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--c-line);
}
.avatar-tip { font-size: 12px; color: var(--c-text-mute); }
.clear-btn {
  display: inline-flex; align-items: center; gap: 3px; margin: -4px 0 12px;
  border: 0; background: none; color: var(--c-text-mute); font-size: 12.5px; cursor: pointer;
}

.meter { margin: 6px 0 18px; }
.meter-head {
  display: flex; justify-content: space-between; align-items: baseline;
  font-size: 12.5px; color: var(--c-text-soft); margin-bottom: 6px;
}
.meter-head b { color: var(--c-text); font-size: 13px; }
.meter-track { height: 5px; background: var(--c-line); border-radius: 999px; overflow: hidden; }
.meter-track i {
  display: block; height: 100%; border-radius: 999px;
  background: linear-gradient(90deg, var(--c-gold), var(--c-red));
  transition: width .35s var(--ease-standard, ease);
}

.field { display: block; margin-bottom: 14px; }
.label { display: block; font-size: 13px; color: var(--c-text-soft); margin-bottom: 6px; }
.label i { color: var(--c-red); font-style: normal; }
.row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
input, textarea {
  width: 100%; box-sizing: border-box; border: 1px solid var(--c-line); border-radius: 10px;
  padding: 10px 12px; font-size: 14px; background: var(--c-card); color: var(--c-text); font-family: inherit;
}
input:focus, textarea:focus { outline: none; border-color: var(--c-red); }
.hint { display: block; font-size: 12px; color: var(--c-text-mute); margin-top: 4px; }
.chips { display: flex; flex-wrap: wrap; gap: 8px; }
.chip {
  border: 1px solid var(--c-line); background: var(--c-card); border-radius: 999px;
  padding: 7px 13px; font-size: 13px; color: var(--c-text-soft); cursor: pointer;
}
.chip.on { border-color: var(--c-red); color: var(--c-red); background: var(--c-red-soft); }

/* 联系方式区块 */
.contact-box { margin-top: 4px; padding: 14px 14px 16px; border: 1px solid var(--c-line); border-radius: 12px; background: var(--c-fill); }
.cb-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.cb-tip { margin: 6px 0 12px; font-size: 12.5px; line-height: 1.6; color: var(--c-text-soft); }
/* 开关：纯 CSS 切换，无第三方依赖 */
.switch { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; font-size: 13px; color: var(--c-text-soft); }
.switch input { position: absolute; opacity: 0; width: 0; height: 0; }
.switch .track {
  width: 40px; height: 22px; border-radius: 999px; background: var(--c-line);
  position: relative; transition: background .18s ease; flex: none;
}
.switch .track i {
  position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%;
  background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.2); transition: transform .18s ease;
}
.switch input:checked + .track { background: var(--c-green); }
.switch input:checked + .track i { transform: translateX(18px); }
.switch input:focus-visible + .track { outline: 2px solid var(--c-red); outline-offset: 2px; }
.err-bar {
  display: flex; align-items: center; gap: 6px; border-radius: 10px;
  padding: 10px 12px; font-size: 13px; margin: 0 0 12px;
  background: var(--c-red-soft); color: var(--c-red);
}

.save-bar {
  position: fixed; left: 0; right: 0; bottom: 0; z-index: 40;
  display: flex; align-items: center; gap: 12px;
  padding: 10px 16px calc(10px + env(safe-area-inset-bottom, 0px));
  background: color-mix(in srgb, var(--c-bg) 92%, transparent);
  backdrop-filter: blur(10px);
  border-top: 1px solid var(--c-line);
}
.save-state {
  flex: 1; display: inline-flex; align-items: center; gap: 4px;
  font-size: 12.5px; color: var(--c-text-mute);
}
.save-state svg { color: var(--c-green); }
.btn-submit {
  flex: none; min-width: 132px; border: 0; border-radius: 12px; padding: 13px 18px;
  background: var(--c-red); color: #fff; font-size: 15px; font-weight: 600; cursor: pointer;
}
.btn-submit:disabled { opacity: .45; cursor: default; }

@media (min-width: 700px) {
  .save-bar { position: sticky; bottom: 12px; border-radius: 14px; border: 1px solid var(--c-line); margin-top: 4px; }
}
@media (max-width: 560px) { .row { grid-template-columns: 1fr; gap: 0; } }
</style>
