<script setup>
/**
 * 编辑资料（昵称 / 头像 / 学校 / 年级 / 身份 / 简介）
 *
 * 之前没有这个页面，用户只能被动接受注册时生成的「同学_3da5e8」，
 * 于是反馈成「不能改名字、不能换头像」。这里把两件事一次补齐：
 *   ① 昵称、学校等文本字段直接写 profiles（列级授权已放开 nickname）
 *   ② 头像走 Storage：压缩到 512px 再传 media/avatars/<uid>/，只存 URL 到库
 * 保存失败必须显性报错：以前的实现把异常吞掉，用户点完保存以为成功了。
 */
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowLeft, Camera, AlertTriangle, Check, Trash2 } from 'lucide-vue-next'
import { useAuthStore } from '../../stores/auth.js'
import { supabase } from '../../services/internal.js'
import { compressImage } from '../../utils/media.js'
import bus from '../../utils/bus.js'

const router = useRouter()
const auth = useAuthStore()

const form = ref({ nickname: '', school: '', grade: '', identity: '', bio: '', avatar_url: '' })
const IDENTITIES = ['本科生', '研究生', '指导教师', '团队负责人', '社会人士', '其他']
const saving = ref(false)
const uploading = ref(false)
const error = ref('')
const okMsg = ref('')

const avatarPreview = computed(() => form.value.avatar_url || '')
const letter = computed(() => (form.value.nickname || '同').slice(0, 1))

onMounted(async () => {
  if (!auth.profile) await auth.fetchProfile().catch(() => null)
  const p = auth.profile || {}
  form.value = {
    nickname: p.nickname || '',
    school: p.school || '',
    grade: p.grade || '',
    identity: p.identity || '',
    bio: p.bio || '',
    avatar_url: p.avatar_url || ''
  }
})

async function pickAvatar(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  error.value = ''
  uploading.value = true
  try {
    const { blob } = await compressImage(file, { maxEdge: 512, quality: 0.85 })
    if (!supabase) {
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
    // 同源改写：直连 supabase.co 在国内会被 RST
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
  okMsg.value = ''
  if (String(form.value.nickname).trim().length < 2) {
    error.value = '昵称至少 2 个字'
    return
  }
  saving.value = true
  try {
    await auth.updateProfile({
      nickname: form.value.nickname,
      school: form.value.school,
      grade: form.value.grade,
      identity: form.value.identity,
      bio: form.value.bio,
      avatar_url: form.value.avatar_url
    })
    bus.emit('notify', '资料已保存')
    okMsg.value = '已保存'
    setTimeout(() => router.back(), 600)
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
    <p class="page-sub">昵称和头像会显示在你的帖子、队伍和档案里。</p>

    <p v-if="error" class="err-bar"><AlertTriangle :size="15" />{{ error }}</p>
    <p v-if="okMsg" class="ok-bar"><Check :size="15" />{{ okMsg }}</p>

    <section class="card block">
      <div class="avatar-row">
        <div class="avatar">
          <img v-if="avatarPreview" :src="avatarPreview" alt="头像" />
          <span v-else>{{ letter }}</span>
        </div>
        <div class="avatar-ops">
          <label class="upload-btn">
            <Camera :size="15" />
            {{ uploading ? '上传中…' : '更换头像' }}
            <input type="file" accept="image/*" hidden @change="pickAvatar" />
          </label>
          <button v-if="avatarPreview" class="clear-btn" type="button" @click="form.avatar_url = ''">
            <Trash2 :size="13" />移除
          </button>
          <p class="avatar-tip">建议正面清晰照或队徽，会自动裁成方形。</p>
        </div>
      </div>

      <label class="field">
        <span class="label">昵称 <i>*</i></span>
        <input v-model="form.nickname" maxlength="20" placeholder="例：静宁实践团·小林" />
        <small class="hint">{{ form.nickname.length }}/20，可随时修改</small>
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
        <small class="hint">{{ form.bio.length }}/200</small>
      </label>

      <button class="btn-submit" :disabled="saving || uploading" @click="save">
        {{ saving ? '保存中…' : '保存' }}
      </button>
    </section>
  </div>
</template>

<style scoped>
.page.narrow { max-width: 640px; }
.back-link {
  display: inline-flex; align-items: center; gap: 4px;
  background: none; border: 0; padding: 0 0 10px; cursor: pointer;
  color: var(--c-text-soft); font-size: 13px;
}
.block { padding: 20px 18px 24px; }
.avatar-row { display: flex; gap: 16px; align-items: center; margin-bottom: 20px; }
.avatar {
  width: 72px; height: 72px; border-radius: 50%; flex-shrink: 0;
  background: var(--c-red); color: #fff; display: grid; place-items: center;
  font-size: 28px; overflow: hidden;
}
.avatar img { width: 100%; height: 100%; object-fit: cover; }
.avatar-ops { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.upload-btn {
  display: inline-flex; align-items: center; gap: 5px;
  border: 1px solid var(--c-line); border-radius: 999px; padding: 8px 14px;
  font-size: 13px; cursor: pointer; background: var(--c-card);
}
.clear-btn {
  display: inline-flex; align-items: center; gap: 3px;
  border: 0; background: none; color: var(--c-text-mute); font-size: 12.5px; cursor: pointer;
}
.avatar-tip { flex-basis: 100%; font-size: 12px; color: var(--c-text-mute); margin: 0; }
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
.err-bar, .ok-bar {
  display: flex; align-items: center; gap: 6px; border-radius: 10px;
  padding: 10px 12px; font-size: 13px; margin: 0 0 12px;
}
.err-bar { background: var(--c-red-soft); color: var(--c-red); }
.ok-bar { background: rgba(46, 107, 79, .1); color: var(--c-green); }
.btn-submit {
  width: 100%; border: 0; border-radius: 12px; padding: 13px;
  background: var(--c-red); color: #fff; font-size: 15px; font-weight: 600; cursor: pointer;
}
.btn-submit:disabled { opacity: .6; cursor: default; }
@media (max-width: 560px) { .row { grid-template-columns: 1fr; gap: 0; } }
</style>
