<script setup>
/**
 * 小队资料录入（免注册）
 *
 * 设计取舍（来自「让别的小队真的愿意填」这件事本身）：
 *  1. 必填只有 3 项：标题、一句话简介、正文。其余（日期/人数/成果/踩坑/联系）都可留空，
 *     空着也能提交——先有材料，再谈完整度，比一上来 12 个红框友好得多。
 *  2. 顶部固定显示「你在给哪支队伍填」，避免队长把 A 队的材料录进 B 队的链接。
 *  3. 全部字段 800ms 防抖存 localStorage，误关页面不丢稿。
 *  4. 提交后不清空表单（很多人一次录多份），只在顶部给一条明确的「已进队列」回执。
 */
import { ref, reactive, computed, watch, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { compressImage } from '../../utils/media.js'

const route = useRoute()
const token = computed(() => String(route.params.token || ''))

const loading = ref(true)
const team = ref(null)
const invalid = ref('')
const submissions = ref([])
const submitting = ref(false)
const error = ref('')
const doneAt = ref('')

const THEMES = ['支教', '调研', '助农', '红色寻访', '其他']

const form = reactive({
  title: '',
  theme: '其他',
  location: '',
  start_date: '',
  end_date: '',
  member_count: '',
  duration_hours: '',
  summary: '',
  content: '',
  outputs: '',
  pitfalls: '',
  contact: '',
  note: '',
  photos: []
})

/* ---- 队伍信息补全：示例队伍缺学校/地区，档案挂到「未知学校」上就是不准确 ---- */
const meta = reactive({ school: '', province: '', city: '' })
const metaSaving = ref(false)
const metaDone = ref('')

const metaMissing = computed(() => !team.value?.school || !team.value?.province)

async function saveMeta() {
  if (metaSaving.value) return
  if (!meta.school.trim() && !meta.province.trim() && !meta.city.trim()) {
    metaDone.value = '先填一下学校或省市，再点保存'
    return
  }
  metaSaving.value = true
  metaDone.value = ''
  try {
    const res = await fetch('/api/intake', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: token.value, meta: { ...meta } })
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.ok) { metaDone.value = data.error || '保存失败，请重试'; return }
    if (team.value) {
      team.value.school = data.team?.school || team.value.school || meta.school
      team.value.province = data.team?.province || team.value.province || meta.province
      team.value.city = data.team?.city || team.value.city || meta.city
    }
    metaDone.value = '已更新，之后提交的档案都按这个学校归属'
  } catch {
    metaDone.value = '网络不太顺，稍后再点一次保存'
  } finally {
    metaSaving.value = false
  }
}

/* ---- 照片：手机拍的原图 3–8MB，必须先压缩再传，不然后端 6MB 闸门直接拦 ---- */
const uploading = ref(0)
const photoErr = ref('')
const MAX_PHOTOS = 6
const fileInput = ref(null)

async function onPickPhotos(e) {
  const files = Array.from(e.target.files || [])
  e.target.value = ''            // 允许重复选同一张
  photoErr.value = ''
  const room = MAX_PHOTOS - form.photos.length
  if (room <= 0) { photoErr.value = `最多 ${MAX_PHOTOS} 张，删一张再传`; return }

  for (const file of files.slice(0, room)) {
    uploading.value++
    try {
      const { blob } = await compressImage(file, { maxEdge: 1600, quality: 0.82, dataUrl: false })
      const fd = new FormData()
      fd.append('token', token.value)
      fd.append('file', new File([blob], 'photo.jpg', { type: 'image/jpeg' }))
      const res = await fetch('/api/intake', { method: 'POST', body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.ok) { photoErr.value = data.error || '这张没传上去，换一张试试'; continue }
      form.photos.push(data.url)
    } catch (err) {
      photoErr.value = err?.message || '图片处理失败'
    } finally {
      uploading.value--
    }
  }
}

function removePhoto(i) {
  form.photos.splice(i, 1)
}

const draftKey = computed(() => `intake:draft:${token.value}`)

/** 必填三件的完成度，用来给一个「可以提交了」的明确信号 */
const core = computed(() => {
  const a = form.title.trim().length >= 4
  const b = form.summary.trim().length >= 20
  const c = form.content.trim().length >= 20
  return { title: a, summary: b, content: c, ready: a && b && c, n: [a, b, c].filter(Boolean).length }
})

const statusText = (s) =>
  s === 'published' ? '已发布' : s === 'rejected' ? '需修改' : '审核中'

onMounted(async () => {
  // 先回填草稿，再拉队伍信息（网络差时也能开始写）
  try {
    const raw = localStorage.getItem(draftKey.value)
    if (raw) Object.assign(form, JSON.parse(raw))
  } catch { /* 草稿损坏就忽略 */ }

  try {
    const res = await fetch(`/api/intake?token=${encodeURIComponent(token.value)}`, {
      headers: { accept: 'application/json' }
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      invalid.value = data.error || '这个链接打不开，可能已经失效'
    } else {
      team.value = data.team
      submissions.value = data.submissions || []
      meta.school = data.team?.school || ''
      meta.province = data.team?.province || ''
      meta.city = data.team?.city || ''
      if (data.team?.theme && THEMES.includes(data.team.theme)) form.theme = data.team.theme
    }
  } catch {
    invalid.value = '网络不太顺，刷新一下试试'
  } finally {
    loading.value = false
  }
})

/* 草稿：800ms 防抖，切走/关闭前也会存一次 */
let draftTimer = 0
watch(
  form,
  () => {
    clearTimeout(draftTimer)
    draftTimer = setTimeout(() => {
      try { localStorage.setItem(draftKey.value, JSON.stringify({ ...form })) } catch { /* 满/隐私模式 */ }
    }, 800)
  },
  { deep: true }
)

async function submit() {
  if (submitting.value) return
  error.value = ''
  if (!core.value.ready) {
    error.value = `还差${core.value.n < 3 ? '几项必填' : ''}：标题≥4字、简介≥20字、正文≥20字`
    return
  }
  submitting.value = true
  try {
    const res = await fetch('/api/intake', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: token.value, ...form })
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.ok) {
      error.value = data.error || '提交失败，请稍后再试'
      return
    }
    doneAt.value = new Date().toLocaleString('zh-CN', { hour12: false })
    // 只清标题类字段，保留队伍/主题选择，方便连录多份
    form.title = ''
    form.summary = ''
    form.content = ''
    form.outputs = ''
    form.pitfalls = ''
    form.note = ''
    form.photos = []
    try { localStorage.removeItem(draftKey.value) } catch { /* 忽略 */ }
    // 刷新进度列表
    const r2 = await fetch(`/api/intake?token=${encodeURIComponent(token.value)}`)
    const d2 = await r2.json().catch(() => ({}))
    if (d2?.ok) submissions.value = d2.submissions || []
    window.scrollTo({ top: 0, behavior: 'smooth' })
  } catch {
    error.value = '网络中断了，内容还在，重连后再点一次提交即可'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="intake">
    <div v-if="loading" class="state">正在打开录入页…</div>

    <div v-else-if="invalid" class="state bad">
      <h2>链接无效</h2>
      <p>{{ invalid }}</p>
      <p class="hint">请找平台管理员要一条新的录入链接。链接里带着队伍信息，换一条就等于换一支队。</p>
    </div>

    <template v-else>
      <header class="head">
        <p class="kicker">三下乡实践材料 · 小队录入</p>
        <h1>{{ team.name }}</h1>
        <p class="meta">
          <span v-if="team.school">{{ team.school }}</span>
          <span v-if="team.province || team.city">· {{ team.province }}{{ team.city }}</span>
          <span v-if="team.season">· {{ team.season }}</span>
        </p>
        <p class="tip">填完提交即可，平台编辑会在 1–2 天内审核并发布。必填只有 3 项（标 *）。</p>
      </header>

      <div v-if="doneAt" class="receipt">
        <strong>已提交 · {{ doneAt }}</strong>
        <span>已进审核队列，审核通过后就会出现在「实践档案」里。可以继续录入下一份。</span>
      </div>

      <!-- 学校/地区是档案归属的唯一依据，缺了就变成「来源不明」 -->
      <section v-if="metaMissing" class="card meta-card">
        <h3>先确认一下你们队的信息</h3>
        <p class="meta-why">平台建档时只记了队名，学校/地区还空着。补一次，之后所有档案都会归到这所学校下。</p>
        <div class="row three">
          <label class="field">
            <span class="label">学校 / 单位</span>
            <input v-model="meta.school" maxlength="80" placeholder="内蒙古科技大学" />
          </label>
          <label class="field">
            <span class="label">省</span>
            <input v-model="meta.province" maxlength="40" placeholder="甘肃省" />
          </label>
          <label class="field">
            <span class="label">市 / 县</span>
            <input v-model="meta.city" maxlength="40" placeholder="平凉市静宁县" />
          </label>
        </div>
        <div class="meta-acts">
          <button class="ghost" :disabled="metaSaving" @click="saveMeta">
            {{ metaSaving ? '保存中…' : '保存队伍信息' }}
          </button>
          <span v-if="metaDone" class="meta-done">{{ metaDone }}</span>
        </div>
      </section>

      <section class="card">
        <label class="field">
          <span class="label">标题 <i>*</i></span>
          <input v-model="form.title" maxlength="100" placeholder="例如：甘肃静宁苹果产业调研与红色寻访" />
        </label>

        <div class="row">
          <label class="field">
            <span class="label">实践主题</span>
            <select v-model="form.theme">
              <option v-for="t in THEMES" :key="t" :value="t">{{ t }}</option>
            </select>
          </label>
          <label class="field">
            <span class="label">实践地点</span>
            <input v-model="form.location" maxlength="120" placeholder="静宁县界石铺镇" />
          </label>
        </div>

        <div class="row">
          <label class="field">
            <span class="label">开始日期</span>
            <input v-model="form.start_date" type="date" />
          </label>
          <label class="field">
            <span class="label">结束日期</span>
            <input v-model="form.end_date" type="date" />
          </label>
        </div>

        <div class="row">
          <label class="field">
            <span class="label">参与人数</span>
            <input v-model="form.member_count" type="number" min="0" max="500" placeholder="12" />
          </label>
          <label class="field">
            <span class="label">服务时长（小时）</span>
            <input v-model="form.duration_hours" type="number" min="0" max="5000" placeholder="293" />
          </label>
        </div>

        <label class="field">
          <span class="label">一句话简介 <i>*</i></span>
          <textarea
            v-model="form.summary"
            rows="2"
            maxlength="800"
            placeholder="最想让别人知道的一句话：你们做了什么、解决了什么问题、拿到了什么结果。"
          />
          <span class="count">{{ form.summary.length }}/800</span>
        </label>

        <label class="field">
          <span class="label">实践正文 <i>*</i></span>
          <textarea
            v-model="form.content"
            rows="8"
            maxlength="8000"
            placeholder="建议按「为什么去 → 怎么做的 → 遇到什么 → 结果如何」四段写。写具体的做法和数字，后来的人才能复用。"
          />
          <span class="count">{{ form.content.length }}/8000</span>
        </label>

        <label class="field">
          <span class="label">主要成果</span>
          <textarea v-model="form.outputs" rows="3" placeholder="一行一条，例如：&#10;完成 12 户果农深度访谈，形成 1.8 万字调研报告&#10;助农直播 2 场，帮 3 户果农卖出 1.2 万斤苹果" />
          <span class="hint">一行一条，最多 10 条</span>
        </label>

        <label class="field">
          <span class="label">踩过的坑</span>
          <textarea v-model="form.pitfalls" rows="3" placeholder="一行一条，例如：&#10;提前两周发函不够，乡镇需要更早对接&#10;苹果基地上午 9 点前不能进园访谈" />
          <span class="hint">这一段对后来队伍最有用，别省</span>
        </label>

        <label class="field">
          <span class="label">现场照片 <em class="opt">最多 {{ MAX_PHOTOS }} 张，手机拍的原图直接选，会自动压缩</em></span>
          <div class="photos">
            <div v-for="(u, i) in form.photos" :key="u" class="thumb">
              <img :src="u" alt="已上传照片" />
              <button class="del" type="button" @click="removePhoto(i)">×</button>
            </div>
            <button
              v-if="form.photos.length < MAX_PHOTOS"
              class="add-photo"
              type="button"
              :disabled="uploading > 0"
              @click="fileInput?.click()"
            >
              <span v-if="uploading > 0">上传中 {{ uploading }}…</span>
              <span v-else>＋ 照片</span>
            </button>
          </div>
          <input
            ref="fileInput"
            class="sr"
            type="file"
            accept="image/*"
            multiple
            @change="onPickPhotos"
          />
          <span v-if="photoErr" class="err-inline">{{ photoErr }}</span>
          <span v-else class="hint">有图更容易被引用；涉及未成年人请先征得同意。</span>
        </label>

        <div class="row">
          <label class="field">
            <span class="label">联系人 / 联系方式</span>
            <input v-model="form.contact" maxlength="60" placeholder="仅审核员可见，不公开展示" />
          </label>
          <label class="field">
            <span class="label">给编辑的备注</span>
            <input v-model="form.note" maxlength="300" placeholder="例如：照片在群里，需要可联系我" />
          </label>
        </div>

        <p v-if="error" class="err">{{ error }}</p>

        <div class="actions">
          <button class="primary" :disabled="submitting" @click="submit">
            {{ submitting ? '提交中…' : '提交，进入审核' }}
          </button>
          <span class="ready" :class="{ on: core.ready }">
            {{ core.ready ? '必填项已齐，可以提交' : `必填 ${core.n}/3` }}
          </span>
        </div>
      </section>

      <section v-if="submissions.length" class="card">
        <h3>本队最近提交</h3>
        <ul class="subs">
          <li v-for="(s, i) in submissions" :key="i">
            <span class="st" :class="s.status">{{ statusText(s.status) }}</span>
            <span class="ti">{{ s.title }}</span>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>

<style scoped>
.intake {
  max-width: 720px;
  margin: 0 auto;
  padding: 24px 16px 80px;
}
.state {
  padding: 60px 12px;
  text-align: center;
  color: var(--c-text-soft);
}
.state.bad h2 { color: var(--c-text); margin: 0 0 10px; font-size: 20px; }
.state .hint { font-size: 13px; color: var(--c-text-mute); margin-top: 12px; }

.head { margin-bottom: 16px; }
.kicker {
  font-size: 12px;
  letter-spacing: .08em;
  color: var(--c-green);
  margin: 0 0 6px;
}
.head h1 { font-size: 24px; margin: 0 0 6px; color: var(--c-text); }
.meta { font-size: 13px; color: var(--c-text-soft); margin: 0 0 10px; }
.tip {
  font-size: 13px;
  color: var(--c-text-mute);
  background: var(--c-fill);
  border-radius: var(--r-sm);
  padding: 8px 12px;
  margin: 0;
}

.receipt {
  display: flex;
  flex-direction: column;
  gap: 4px;
  background: rgba(46, 90, 67, .08);
  border: 1px solid rgba(46, 90, 67, .18);
  color: var(--c-green);
  border-radius: var(--r-md);
  padding: 12px 14px;
  margin-bottom: 16px;
  font-size: 13px;
}
.receipt strong { font-size: 14px; }

.card {
  background: var(--c-card);
  border: 1px solid var(--c-line);
  border-radius: var(--r-lg);
  padding: 18px;
  margin-bottom: 16px;
  box-shadow: var(--shadow-xs);
}
.card h3 { font-size: 15px; margin: 0 0 10px; color: var(--c-text); }

.field { display: block; margin-bottom: 14px; }
.label {
  display: block;
  font-size: 13px;
  color: var(--c-text-soft);
  margin-bottom: 6px;
}
.label i { color: var(--c-red); font-style: normal; }

input, select, textarea {
  width: 100%;
  box-sizing: border-box;
  font: inherit;
  font-size: 16px;           /* 移动端 <16px 会触发 iOS 自动放大 */
  color: var(--c-text);
  background: #fff;
  border: 1px solid var(--c-line);
  border-radius: var(--r-sm);
  padding: 10px 12px;
  outline: none;
  transition: border-color .15s;
}
input:focus, select:focus, textarea:focus { border-color: var(--c-green); }
textarea { resize: vertical; line-height: 1.65; }

.row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
@media (max-width: 520px) { .row { grid-template-columns: 1fr; gap: 0; } }

.count { display: block; text-align: right; font-size: 12px; color: var(--c-text-mute); margin-top: 4px; }
.hint { display: block; font-size: 12px; color: var(--c-text-mute); margin-top: 4px; }

.err {
  background: var(--c-red-soft);
  color: var(--c-red-dark);
  border-radius: var(--r-sm);
  padding: 8px 12px;
  font-size: 13px;
  margin: 0 0 12px;
}

.actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.primary {
  min-height: 44px;
  padding: 0 22px;
  border: none;
  border-radius: var(--r-sm);
  background: var(--c-red);
  color: #fff;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
}
.primary:disabled { opacity: .6; cursor: default; }
.ready { font-size: 13px; color: var(--c-text-mute); }
.ready.on { color: var(--c-green); }

.subs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.subs li { display: flex; align-items: center; gap: 10px; font-size: 13px; }
.st {
  flex: none;
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--c-fill);
  color: var(--c-text-soft);
}
.st.published { background: rgba(46, 90, 67, .1); color: var(--c-green); }
.st.rejected { background: var(--c-red-soft); color: var(--c-red-dark); }
.ti { color: var(--c-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* 队伍信息补全 */
.meta-card { border-color: rgba(200, 16, 46, .22); background: var(--c-red-soft); }
.meta-card h3 { color: var(--c-text); }
.meta-why { font-size: 13px; color: var(--c-text-soft); margin: 0 0 12px; line-height: 1.6; }
.meta-card input { background: #fff; }
.row.three { grid-template-columns: 2fr 1fr 1fr; }
@media (max-width: 620px) { .row.three { grid-template-columns: 1fr; gap: 0; } }
.meta-acts { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.ghost {
  min-height: 38px;
  padding: 0 16px;
  border: 1px solid var(--c-line);
  border-radius: var(--r-sm);
  background: #fff;
  color: var(--c-text);
  font-size: 14px;
  cursor: pointer;
}
.ghost:disabled { opacity: .6; cursor: default; }
.meta-done { font-size: 13px; color: var(--c-green); }

/* 照片 */
.opt { font-style: normal; font-size: 12px; color: var(--c-text-mute); margin-left: 6px; }
.photos { display: flex; flex-wrap: wrap; gap: 10px; }
.thumb { position: relative; width: 84px; height: 84px; border-radius: var(--r-sm); overflow: hidden; }
.thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.thumb .del {
  position: absolute;
  top: 2px; right: 2px;
  width: 22px; height: 22px;
  border: none;
  border-radius: 50%;
  background: rgba(0, 0, 0, .55);
  color: #fff;
  font-size: 14px;
  line-height: 22px;
  padding: 0;
  cursor: pointer;
}
.add-photo {
  width: 84px; height: 84px;
  border: 1px dashed var(--c-line);
  border-radius: var(--r-sm);
  background: #fff;
  color: var(--c-text-soft);
  font-size: 13px;
  cursor: pointer;
}
.add-photo:disabled { opacity: .6; cursor: default; }
.sr { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
.err-inline { display: block; font-size: 12px; color: var(--c-red); margin-top: 6px; }
</style>
