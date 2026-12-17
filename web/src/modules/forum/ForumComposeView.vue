<script setup>
/**
 * 发帖 v1（登录制 + 图片）：
 *  - 登录：邮箱魔法链接（AuthPanel），未登录可先写内容与选图，点发布时引导登录
 *  - 图片：≤9 张；选择即压缩（长边 1600/q0.82），已登录并在线时立即上传 Storage，
 *          未登录/离线时先本地预览，发布时补传；离线仅支持纯文字（入队重放）
 *  - 草稿：文本字段 800ms 防抖自动保存（IndexedDB），进入页面自动恢复
 *  - 记忆：团队名称 / 联系方式 localStorage 记住上次填写
 *  - 提交：动态按「先发后审」立即发布；敏感词前置、举报下架与每日额度兜底
 */
import { ref, reactive, computed, watch, onMounted, onUnmounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { CheckCircle2, MessageSquare } from 'lucide-vue-next'
import api from '../../services/api.js'
import bus from '../../utils/bus.js'
import { enqueue, isOffline, saveDraft, loadDraft, clearDraft } from '../../utils/offline.js'
import { compressImage, uploadImagesToStorage, LOCAL_COMPRESS_OPT, probeVideo, uploadVideosToStorage, isVideoFile, MAX_VIDEO_BYTES } from '../../utils/media.js'
import { useAuthStore } from '../../stores/auth.js'
import { track } from '../../utils/track.js'
import { useUnsavedGuard } from '../../utils/useUnsavedGuard.js'
import { isRemoteMode } from '../../services/internal.js'
import AuthPanel from '../../components/AuthPanel.vue'
import VerifyBanner from '../../components/VerifyBanner.vue'

const router = useRouter()
const route = useRoute()
const auth = useAuthStore()
/** 从实践档案跳来提问时，记住来源，正文里带上出处，答主才知道在回哪份档案 */
const askFrom = ref(null)
const topics = ['筹备期', '进行中', '复盘期', '其他']
const DRAFT_KEY = 'forum-compose'
const MAX_PICS = 9
const MAX_VIDEOS = 2 // 视频重资源：限 2 条，防长传卡顿与恶意大文件

const team = ref(localStorage.getItem('forum:lastTeam') || '')
const contact = ref(localStorage.getItem('forum:lastContact') || '')
const title = ref('')
const content = ref('')
const topic = ref('其他')
const error = ref('')
const submitting = ref(false)
const done = ref(false)
const doneOffline = ref(false)
const showLogin = ref(false)

useUnsavedGuard(
  () => !done.value && Boolean(title.value.trim() || content.value.trim() || pics.value.length),
  '帖子还没发布，离开会丢掉当前内容（草稿已自动保存，可在回来时恢复）。确定离开？'
)

/* ---------------- 图片九宫格 ---------------- */
// status 语义：processing(压缩中) → uploading(上传中) → done(已传 Storage)
//             local(已压缩待上传：未登录/离线时选图，登录后提交时由 flushLocalPics 补传) / error
// blob 留存压缩产物（仅内存，不序列化），补传时直接复用，避免二次压缩损失画质
//
// 关键：每张图必须入列即 reactive。此前的写法是 push 原始字面量、之后再改那个原始对象，
// 等于绕过 Vue 的 set trap——图其实压好了，但 picsBusy computed 缓存永不失效，
// 提交按钮一直禁用、方格停在「处理中…」，要等别的字段触发重渲染才恢复。
const pics = ref([]) // { id, file, status, url, preview, blob, progress, errMsg }
const fileInput = ref(null)
const MAX_CONCURRENT_COMPRESS = 3
// 仅「压缩中 / 上传中」阻塞提交；「待上传 local」不阻塞，提交时统一补传
const picsBusy = computed(() => pics.value.some((p) => p.status === 'uploading' || p.status === 'processing'))
const offline = ref(isOffline())

function pick() {
  if (offline.value) {
    error.value = '离线状态暂不支持添加图片，联网后再试'
    return
  }
  fileInput.value?.click()
}

/* ---------------- 写作模板 + 粘贴发图 ---------------- */
// 三下乡的人多半只想「把事说清楚」，不想学怎么起标题写正文。
// 给三个骨架，点一下就有结构，比空白框友好；已有内容时不覆盖，只追加。
const TEMPLATES = [
  {
    k: '提问',
    body: '背景：\n\n我卡在哪：\n\n已经试过什么：\n\n希望得到什么样的答案：'
  },
  {
    k: '经验',
    body: '背景（哪支队、在哪、什么时候）：\n\n我们怎么做的：\n\n结果（有数字最好）：\n\n踩过的坑：'
  },
  {
    k: '招募',
    body: '我们是谁：\n\n想找什么伙伴 / 资源：\n\n时间与地点：\n\n怎么联系我：'
  }
]

function applyTemplate(t) {
  if (content.value.trim()) {
    if (!confirm('正文已经有内容了，模板会追加在末尾，继续？')) return
    content.value = `${content.value.trimEnd()}\n\n${t.body}`
  } else {
    content.value = t.body
  }
}

/** 粘贴截图直接进九宫格：手机和桌面都常这么干，比「点 + 再翻相册」快得多 */
function onPaste(e) {
  const items = e.clipboardData?.items || []
  const files = []
  for (const it of items) {
    if (it.kind === 'file' && String(it.type).startsWith('image/')) {
      const f = it.getAsFile()
      if (f) files.push(f)
    }
  }
  if (!files.length) return
  e.preventDefault()
  if (offline.value) {
    error.value = '离线状态暂不支持添加图片，联网后再试'
    return
  }
  onFiles({ target: { files, value: '' } })
}

/** 并发池：最多 limit 个任务同时跑。9 张图串行压缩是 3~5 秒的纯等待，用户只会以为"卡住了" */
async function runPool(items, limit, worker) {
  let cursor = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const item = items[cursor++]
      await worker(item)
    }
  })
  await Promise.all(runners)
}

/** 压缩单张并写回响应式项（item 是 reactive 代理，直接赋值才会触发视图/计算属性） */
async function processPic(item) {
  item.status = 'processing'
  item.errMsg = ''
  try {
    const c = isRemoteMode
      ? await compressImage(item.file, { objectUrl: true, dataUrl: false }) // 远端只要 blob，预览用 blob: 地址
      : await compressImage(item.file, LOCAL_COMPRESS_OPT)
    item.blob = c.blob
    item.preview = c.previewUrl
    if (isRemoteMode && auth.isAuthed && !offline.value) {
      await uploadPic(item)
    } else if (isRemoteMode) {
      // 未登录/弱网时选图：先本地预览，保持「待上传」，提交时统一补传 Storage
      item.status = 'local'
    } else {
      // 本地演示模式：dataURL 直接展示并作为提交内容
      item.url = c.previewUrl
      item.status = 'done'
    }
  } catch (err) {
    item.status = 'error'
    item.errMsg = err?.message || '图片处理失败'
  }
}

async function uploadPic(item) {
  item.status = 'uploading'
  item.progress = 0
  const [res] = await uploadImagesToStorage([{ blob: item.blob }], auth.user.id, (d, t) => {
    item.progress = Math.round((d / t) * 100)
  })
  item.url = res.url
  item.status = 'done'
}

/** 视频处理：本地抽封面 → 已登录在线立即上传，否则保持 local 待提交时补传 */
async function processVideo(item) {
  item.status = 'processing'
  item.errMsg = ''
  try {
    const probe = await probeVideo(item.file)
    item.duration = probe.duration
    item.posterBlob = probe.posterBlob
    item.preview = URL.createObjectURL(item.posterBlob) // 封面做预览，不占内存放原视频帧
    if (isRemoteMode && auth.isAuthed && !offline.value) {
      await uploadVideo(item)
    } else {
      item.url = ''
      item.status = 'local'
    }
  } catch (err) {
    item.status = 'error'
    item.errMsg = err?.message || '视频处理失败'
  }
}

async function uploadVideo(item) {
  item.status = 'uploading'
  item.progress = 0
  const [res] = await uploadVideosToStorage(
    [{ file: item.file, posterBlob: item.posterBlob, duration: item.duration }],
    auth.user.id,
    (d, t) => { item.progress = Math.round((d / t) * 100) }
  )
  item.url = res.url
  item.poster = res.poster
  item.status = 'done'
}

async function onFiles(e) {
  error.value = ''
  const list = Array.from(e.target.files || [])
  e.target.value = ''
  if (!list.length) return
  const room = MAX_PICS - pics.value.length
  if (room <= 0) {
    error.value = `最多 ${MAX_PICS} 个图文/视频`
    return
  }
  if (list.length > room) error.value = `最多 ${MAX_PICS} 个，已忽略多出的 ${list.length - room} 个`
  // 先整批占位、再并行压缩：缩略图位一次性铺满，用户立即看到「都收到了」，而不是一张一张往外蹦
  const videoCount = pics.value.filter((p) => p.kind === 'video').length
  let videoRoom = MAX_VIDEOS - videoCount
  const items = []
  for (const f of list.slice(0, room)) {
    if (isVideoFile(f) && videoRoom <= 0) continue // 视频超上限直接忽略，不报错打断流程
    if (isVideoFile(f)) videoRoom -= 1
    items.push(reactive({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      kind: isVideoFile(f) ? 'video' : 'image',
      file: f,
      status: 'processing',
      url: '',
      preview: '',
      blob: null,
      posterBlob: null,
      poster: '',
      duration: 0,
      progress: 0,
      errMsg: ''
    }))
  }
  pics.value.push(...items)
  // 图片进并发池压缩；视频各自独立处理（探测+上传本身是 IO 密集，不适合再压缩）
  const imgs = items.filter((i) => i.kind === 'image')
  const vids = items.filter((i) => i.kind === 'video')
  await Promise.all([
    runPool(imgs, MAX_CONCURRENT_COMPRESS, processPic),
    ...vids.map(processVideo)
  ])
}

/** 失败重试：失败不一定要删掉重选，点一下重来更省事 */
function retryPic(item) {
  if (item.status !== 'error' || !item.file) return
  error.value = ''
  if (item.kind === 'video') processVideo(item)
  else processPic(item)
}

function revokePreview(p) {
  if (p?.preview?.startsWith('blob:')) URL.revokeObjectURL(p.preview)
}

function removePic(id) {
  const hit = pics.value.find((p) => p.id === id)
  if (hit) revokePreview(hit)
  pics.value = pics.value.filter((p) => p.id !== id)
}

/** 把「待上传 local」状态的图片补传 Storage（发布前调用，需已登录且在线）。
 *  单张失败必须落回 error 状态：否则它会永远停在 'uploading'，
 *  picsBusy 恒为 true → 提交按钮永久禁用，用户只能刷新页面重写内容。 */
async function flushLocalPics() {
  let failed = 0
  for (const item of pics.value) {
    if (item.status !== 'local') continue
    try {
      if (item.kind === 'video') await uploadVideo(item)
      else await uploadPic(item)
    } catch (err) {
      failed += 1
      item.status = 'error'
      item.errMsg = err?.message || '上传失败'
    }
  }
  if (failed) throw new Error(`${failed} 个文件上传失败，可点重试，或删除后重新选择`)
}

/* ---------------- 草稿 ---------------- */
let draftTimer = null
watch([title, content, topic, team, contact], () => {
  clearTimeout(draftTimer)
  draftTimer = setTimeout(() => {
    saveDraft(DRAFT_KEY, {
      title: title.value,
      content: content.value,
      topic: topic.value,
      team: team.value,
      contact: contact.value
    })
  }, 800)
})

onMounted(async () => {
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOfflineEvt)
  const d = await loadDraft(DRAFT_KEY)
  if (d && (d.title || d.content)) {
    title.value = d.title || ''
    content.value = d.content || ''
    topic.value = topics.includes(d.topic) ? d.topic : '其他'
    team.value = d.team || team.value
    contact.value = d.contact || contact.value
    bus.emit('notify', '已恢复上次未发布的草稿')
  }
  // 从实践档案带过来的提问：必须放在草稿恢复之后，
  // 否则会被上次的草稿覆盖掉，用户点了"向队伍提问"却看到一篇无关旧文
  const q = route.query
  if (q.askTitle) {
    title.value = String(q.askTitle).slice(0, 60)
    topic.value = '筹备期'
    content.value = String(q.askBody || '').slice(0, 500)
    askFrom.value = { id: String(q.ask || ''), label: String(q.askLabel || '') }
  }
})

function onOnline() {
  offline.value = false
}
function onOfflineEvt() {
  offline.value = true
}

/* ---------------- 提交 ---------------- */
async function submit() {
  // 防重：下方存在 await（敏感词检测），期间按钮尚未 disabled，双击会重复发布
  if (submitting.value) return
  error.value = ''
  if (!auth.isAuthed) {
    showLogin.value = true
    error.value = '内容可以先写着；点下面的「登录 / 注册」登录后再发布'
    setTimeout(() => document.querySelector('.login-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
    return
  }
  // v1.7.0：认证不再是发帖门票。真正的防线是「内容审核 + 举报 + 日限额」。
  // 这里只拦两件真拦得住的事：没登录、没填名字。其余交给提交后的分流。
  if (!auth.canPost) {
    error.value = auth.profileIncomplete
      ? '先花 10 秒填个昵称，就能发帖了'
      : '需要先登录才能发帖，内容已自动存草稿'
    if (auth.profileIncomplete) {
      router.push({ path: '/onboarding', query: { redirect: '/forum/new' } })
    }
    return
  }
  const t = title.value.trim()
  const c = content.value.trim()
  const tm = team.value.trim()
  if (!tm) { error.value = '请填写团队名称'; return }
  if (t.length < 4) { error.value = '标题至少 4 个字'; return }
  if (!c) { error.value = '正文不能为空'; return }
  if (picsBusy.value) { error.value = '图片/视频还在处理或上传中，请稍候'; return }
  if (pics.value.some((p) => p.status === 'error')) {
    error.value = '有文件处理/上传失败：点一下失败的格子可重试，或删除后重新选择'
    return
  }
  // 本地演示模式没有对象存储：视频无法持久化（localStorage 装不下），图片可以 dataURL 演示
  if (!isRemoteMode && pics.value.some((p) => p.kind === 'video')) {
    error.value = '演示模式暂不支持视频提交：视频需要联网账号发布（视频本身不落本地存储）'
    return
  }
  const hit = await api.containsSensitive(`${tm} ${t} ${c}`)
  if (hit) { error.value = `内容包含敏感词「${hit}」，请修改后再发布`; return }

  submitting.value = true
  try {
    localStorage.setItem('forum:lastTeam', tm)
    if (contact.value.trim()) localStorage.setItem('forum:lastContact', contact.value.trim())

    // 未登录时已选好的本地图片，此刻补传
    if (isRemoteMode && !offline.value) {
      await flushLocalPics()
    }
    const images = pics.value.filter((p) => p.kind !== 'video').map((p) => p.url).filter(Boolean)
    // 结构化媒体：图文/视频混排（含封面、时长），详情页 MediaGrid 渲染；
    // 本地演示模式允许 objectURL 直存（仅本机演示用）
    const media = pics.value
      .map((p) =>
        p.kind === 'video'
          ? { type: 'video', src: p.url || p.videoUrl || '', poster: p.poster || '', duration: p.duration || 0 }
          : { type: 'image', src: p.url }
      )
      .filter((m) => m.src)
    // 提问来源写进正文：帖子会流到社区里，没有出处的话答主不知道在回哪份档案
    const body = askFrom.value
      ? `${c}\n\n—— 提问来源：实践档案《${askFrom.value.label || askFrom.value.id}》`
      : c
    const payload = { title: t, content: body, topic: topic.value, team: tm, contact: contact.value.trim(), images, media }

    if (offline.value) {
      const hasFiles = pics.value.length > 0
      if (hasFiles && isRemoteMode) {
        error.value = '离线状态暂不支持带图/视频发布：请联网后发布，或先删掉媒体以纯文字排队提交'
        return
      }
      await enqueue({ type: 'forum.createPost', payload }) // 必须 await：IndexedDB 未落盘前关页会丢
      await clearDraft(DRAFT_KEY)
      doneOffline.value = true
      done.value = true
      bus.emit('notify', '离线模式：已排队，联网后自动提交')
      return
    }

    await api.createForumPost(payload)
    await clearDraft(DRAFT_KEY)
    doneOffline.value = false
    done.value = true
    track('post_create', { topic: topic.value || '', share: pics.value.filter((p) => p.kind === 'video').length || pics.value.length })
  } catch (e) {
    error.value = e?.message || '发布失败，请稍后重试'
  } finally {
    submitting.value = false
  }
}

function resetForm() {
  done.value = false
  doneOffline.value = false
  title.value = ''
  content.value = ''
  topic.value = '其他'
  pics.value.forEach(revokePreview)
  pics.value = []
}

onUnmounted(() => {
  window.removeEventListener('online', onOnline)
  window.removeEventListener('offline', onOfflineEvt)
  clearTimeout(draftTimer)
  // blob: 预览地址不 revoke 会一直占着原图内存，反复进出发布页会累积
  pics.value.forEach(revokePreview)
})
</script>

<template>
  <div class="container page">
    <router-link to="/forum" class="back">← 返回社区</router-link>

    <!-- 成功态 -->
    <div v-if="done" class="card success-card">
      <div class="success-icon"><CheckCircle2 :size="44" :stroke-width="1.6" /></div>
      <h1 class="success-title">
        {{ doneOffline ? '已离线排队，联网后自动提交' : '已发布，去社区看看吧' }}
      </h1>
      <p class="success-note">
        帖子已经出现在交流社区。违规内容会在接到举报后下架；
        完成校园认证后，你的名字旁会多一枚徽章，队友更容易信任你。
      </p>
      <div class="success-actions">
        <router-link to="/forum" class="btn">回社区看看</router-link>
        <router-link to="/profile/my-posts" class="btn btn-ghost">我的投稿</router-link>
        <button class="btn btn-ghost" @click="resetForm">再发一篇</button>
      </div>
    </div>

    <!-- 编辑态 -->
    <template v-else>
      <h1 class="page-title">发布帖子</h1>

      <p class="notice">
        登录后即可发布，帖子会立刻出现在社区。违规内容会被下架，请写真实经历。
      </p>

      <!-- 未登录：先给一条轻提示，不把整块登录卡挡在编辑器前面 -->
      <div v-if="!auth.isAuthed" class="login-hint">
        <span>未登录也可以先把内容写好；发布时再登录，草稿不丢。</span>
        <button type="button" class="link-btn" @click="showLogin = !showLogin">
          {{ showLogin ? '收起登录' : '登录 / 注册' }}
        </button>
      </div>
      <div v-if="!auth.isAuthed && showLogin" class="card login-card">
        <AuthPanel @done="showLogin = false" />
      </div>
      <div v-else-if="auth.isAuthed" class="login-state-line">
        已登录：{{ auth.user?.email }}
        <button class="link-btn" @click="auth.signOut()">退出</button>
      </div>

      <VerifyBanner
        v-if="auth.isAuthed && !auth.isVerified"
        action="发帖"
        :pending="auth.profile?.verifyStatus === 'pending'"
        :need-profile="!auth.canPost"
        :required="auth.isStudent"
      />

      <div class="card form">
        <!-- 从实践档案跳来提问：说清楚这是在问谁，否则用户会以为是普通发帖 -->
        <div v-if="askFrom" class="ask-from">
          <span class="af-t"><MessageSquare :size="14" class="inline-ic" />正在向「{{ askFrom.label || '该实践团队' }}」提问</span>
          <router-link v-if="askFrom.id" :to="`/practices/${askFrom.id}`">回到档案</router-link>
        </div>

        <!-- 图文/视频九宫格 -->
        <div class="field">
          <span class="label">图文/视频（最多 {{ MAX_PICS }} 个；视频 ≤2 条、≤5 分钟、≤50MB，图片自动压缩）</span>
          <div v-if="offline" class="pics-offline">离线状态暂不支持媒体上传，联网后可用</div>
          <div v-else class="pic-grid">
            <div
              v-for="p in pics"
              :key="p.id"
              class="pic-cell"
              :class="{ err: p.status === 'error', retryable: p.status === 'error' }"
              @click="p.status === 'error' && retryPic(p)"
            >
              <img v-if="p.preview" :src="p.preview" alt="" />
              <span v-if="p.kind === 'video'" class="video-flag">视频</span>
              <span v-if="p.kind === 'video' && p.duration" class="video-duration">
                {{ Math.floor(p.duration / 60) }}:{{ String(p.duration % 60).padStart(2, '0') }}
              </span>
              <span v-if="p.status === 'processing'" class="pic-mask">处理中…</span>
              <span v-else-if="p.status === 'uploading'" class="pic-mask">{{ p.progress || 0 }}%</span>
              <span v-else-if="p.status === 'local'" class="pic-mask">待上传</span>
              <span v-else-if="p.status === 'error'" class="pic-mask fail" :title="p.errMsg">失败 · 点击重试</span>
              <button class="pic-del" :aria-label="`删除${p.kind === 'video' ? '视频' : '图片'}`" @click.stop="removePic(p.id)">×</button>
            </div>
            <button v-if="pics.length < MAX_PICS" class="pic-add" @click="pick">＋</button>
          </div>
          <span v-if="pics.length" class="pic-hint">
            {{ picsBusy ? '媒体处理中，可先填写文字内容' : `已选 ${pics.length}/${MAX_PICS} 个，发布时自动压缩上传` }}
          </span>
          <input ref="fileInput" type="file" accept="image/*,video/mp4,video/webm,video/quicktime" multiple hidden @change="onFiles" />
        </div>

        <div class="row">
          <label class="field grow">
            <span class="label">团队名称 <i class="req">*</i></span>
            <input v-model="team" class="input-team" maxlength="30" placeholder="如：静宁苹果实践团" />
          </label>
          <label class="field grow">
            <span class="label">联系方式（选填）</span>
            <input v-model="contact" class="input-contact" maxlength="50" placeholder="手机号 / 微信，仅管理员可见" />
          </label>
        </div>

        <label class="field">
          <span class="label">标题 <i class="req">*</i></span>
          <input v-model="title" class="input-title" maxlength="60" placeholder="一句话说清楚你的问题或分享" />
        </label>

        <div class="field">
          <span class="label">话题</span>
          <div class="topic-row">
            <button
              v-for="t in topics"
              :key="t"
              class="tab"
              :class="{ on: topic === t }"
              type="button"
              @click="topic = t"
            >{{ t }}</button>
          </div>
        </div>

        <label class="field">
          <span class="label">正文 <i class="req">*</i></span>
          <div class="tpl-row">
            <span class="tpl-label">套个模板：</span>
            <button
              v-for="t in TEMPLATES"
              :key="t.k"
              class="tpl-chip"
              type="button"
              @click="applyTemplate(t)"
            >{{ t.k }}</button>
            <span class="tpl-tip">支持直接粘贴截图</span>
          </div>
          <textarea
            v-model="content"
            class="input-content"
            rows="7"
            placeholder="补充细节：背景、做了什么、遇到的问题、想分享的经验…"
            @paste="onPaste"
          ></textarea>
        </label>

        <p v-if="error" class="error">{{ error }}</p>
      </div>

      <!-- 拇指热区：移动端底部固定发布栏 -->
      <div class="bar">
        <button class="btn submit" :disabled="submitting || picsBusy" @click="submit">
          {{ submitting ? '提交中…' : picsBusy ? '图片处理中…' : (auth.isAuthed ? '发布动态' : '登录后发布') }}
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.page { padding-top: 24px; padding-bottom: 96px; max-width: 760px; }
.back { font-size: 14px; }
.page-title { font-size: 22px; margin: 10px 0 12px; }
.notice {
  background: rgba(232, 163, 61, 0.14);
  color: #8a5a12;
  font-size: 13px;
  padding: 10px 14px;
  border-radius: var(--radius);
  margin: 0 0 14px;
}
.login-hint {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  margin: 0 0 10px; padding: 8px 12px; border: 1px dashed var(--c-line);
  color: var(--c-text-soft); font-size: 12.5px; line-height: 1.5;
}
.login-hint .link-btn { flex: none; min-height: 32px; }
.login-card { margin-bottom: 14px; padding: 18px; }
.login-state-line {
  display: flex; align-items: center; gap: 6px; margin: 0 0 8px;
  color: var(--c-text-soft); font-size: 12.5px;
}
.link-btn {
  border: none; background: none; color: var(--c-text-soft); cursor: pointer;
  font-size: 13px; text-decoration: underline; min-height: 44px; padding: 0 8px;
}

.form { display: flex; flex-direction: column; gap: 16px; padding: 20px; }
.row { display: flex; flex-direction: column; gap: 16px; }
@media (min-width: 640px) {
  .row { flex-direction: row; }
  .grow { flex: 1; }
}
.field { display: flex; flex-direction: column; gap: 6px; }
.tpl-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 2px;
}
.tpl-label { font-size: 12px; color: var(--c-text-mute); }
.tpl-chip {
  font-size: 12px;
  padding: 3px 10px;
  border: 1px solid var(--c-line);
  border-radius: 999px;
  background: var(--c-card);
  color: var(--c-text-soft);
  cursor: pointer;
}
.tpl-chip:hover { border-color: var(--c-green); color: var(--c-green); }
.tpl-tip { font-size: 12px; color: var(--c-text-mute); margin-left: auto; }
.label { font-size: 13px; color: var(--c-text-soft); }
.req { color: var(--c-red); font-style: normal; }
.field input, .field textarea {
  width: 100%;
  border: 1px solid var(--c-line);
  border-radius: 8px;
  padding: 10px 12px;
  font-size: 15px;
  font-family: inherit;
  background: var(--c-bg);
}
.field input { min-height: 44px; }
.ask-from {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 13px;
  color: var(--c-green);
  background: rgba(46, 90, 67, 0.07);
  border: 1px solid rgba(46, 90, 67, 0.18);
  border-radius: 8px;
  padding: 9px 12px;
  margin-bottom: 14px;
}
.ask-from a { color: var(--c-green); text-decoration: underline; }
.af-t { display: inline-flex; align-items: center; }
.af-t { display: inline-flex; align-items: center; }
.topic-row { display: flex; flex-wrap: wrap; gap: 8px; }
.tab {
  border: 1px solid var(--c-line);
  background: var(--c-card);
  border-radius: 999px;
  padding: 8px 16px;
  min-height: 44px;
  cursor: pointer;
  color: var(--c-text-soft);
}
.tab.on { background: var(--c-red); border-color: var(--c-red); color: #fff; }
.error { color: var(--c-red); font-size: 14px; margin: 0; }

/* 图片九宫格 */
.pics-offline { font-size: 13px; color: var(--c-text-soft); background: var(--c-bg); border-radius: 8px; padding: 12px; }
.pic-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
@media (min-width: 640px) { .pic-grid { grid-template-columns: repeat(5, 1fr); } }
.pic-cell {
  position: relative; aspect-ratio: 1/1; border-radius: 8px; overflow: hidden;
  border: 1px solid var(--c-line); background: var(--c-bg);
}
.pic-cell.err { border-color: var(--c-red); }
.pic-cell img { width: 100%; height: 100%; object-fit: cover; display: block; }
.pic-mask {
  position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  background: rgba(0, 0, 0, 0.45); color: #fff; font-size: 13px;
}
.pic-mask.fail { background: rgba(158, 11, 35, 0.6); }
.pic-del {
  position: absolute; top: 4px; right: 4px; width: 24px; height: 24px;
  border: none; border-radius: 50%; background: rgba(0, 0, 0, 0.55); color: #fff;
  font-size: 14px; line-height: 1; cursor: pointer;
}
.pic-add {
  aspect-ratio: 1/1; border: 1.5px dashed var(--c-line); border-radius: 8px;
  background: var(--c-bg); color: var(--c-text-soft); font-size: 26px; cursor: pointer;
}
.pic-cell.retryable { cursor: pointer; }
.pic-hint { font-size: 12px; color: var(--c-text-soft); }
.video-flag {
  position: absolute; left: 6px; top: 6px;
  background: rgba(28, 25, 23, 0.72); color: #fff;
  font-size: 11.5px; padding: 1px 6px; border-radius: 4px;
}
.video-duration {
  position: absolute; right: 6px; bottom: 6px;
  background: rgba(28, 25, 23, 0.72); color: #fff;
  font-size: 11.5px; padding: 1px 6px; border-radius: 4px;
  font-variant-numeric: tabular-nums;
}

.bar {
  position: fixed;
  left: 0; right: 0; bottom: 0;
  background: var(--c-card);
  border-top: 1px solid var(--c-line);
  padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
  display: flex;
  justify-content: center;
  z-index: 200;
}
.submit { min-width: 200px; min-height: 48px; }

/* 成功态 */
.success-card { max-width: 520px; margin: 40px auto 0; padding: 32px 24px; text-align: center; }
.success-icon { font-size: 44px; }
.success-title { font-size: 20px; margin: 12px 0 8px; }
.success-note { font-size: 14px; color: var(--c-text-soft); line-height: 1.8; margin: 0 0 18px; }
.success-actions { display: flex; flex-wrap: wrap; gap: 10px; justify-content: center; }

@media (min-width: 768px) {
  .bar { position: static; background: transparent; border-top: none; padding: 0; justify-content: flex-start; }
  .page { padding-bottom: 24px; }
}
</style>
