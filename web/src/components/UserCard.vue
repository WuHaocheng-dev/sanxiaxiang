<script setup>
/**
 * 用户卡片（点头像/昵称弹出）
 * ------------------------------------------------------------------
 * 解决两件事：
 *   1) 「发言时点头像就知道是哪个小队的」——卡片里明确给出 所属小队；
 *   2) 「削减私信」——联系主路径是「签文明公约 → 看对方微信/QQ，去站外聊」，
 *      站内私信降级为次要按钮。平台不再托管聊天记录，压力小。
 *
 * 数据：优先用 getUserCard(uid) 拉取（含真实队伍/认证/联系方式）；
 *       uid 缺失或 RPC 未部署时，退回调用方传入的已知字段（昵称/队伍）兜底。
 */
import { ref, computed, watch } from 'vue'
import { useRouter } from 'vue-router'
import { X, Copy, Check, ShieldCheck, ShieldAlert, MessageCircle, UserRound } from 'lucide-vue-next'
import { getUserCard } from '../services/domains/contact.js'
import { useAuthStore } from '../stores/auth.js'
import bus from '../utils/bus.js'

const props = defineProps({
  open: { type: Boolean, default: false },
  userId: { type: String, default: '' },
  // 调用方已知、可兜底展示的字段
  name: { type: String, default: '' },
  team: { type: String, default: '' },
  identity: { type: String, default: '' },
  verifyStatus: { type: String, default: '' },
  avatar: { type: String, default: '' },
  school: { type: String, default: '' }
})
const emit = defineEmits(['update:open'])

const auth = useAuthStore()
const router = useRouter()

const card = ref(null)
const loading = ref(false)
const agreed = ref(false)
const copied = ref('')
const AGREE_KEY = 'sx:contact-agreed'

const isSelf = computed(() => Boolean(props.userId) && props.userId === auth.user?.id)
const displayName = computed(() => card.value?.nickname || props.name || '同学')
const displayTeam = computed(() => card.value?.team || props.team || '')
const displayIdentity = computed(() => card.value?.identity || props.identity || '')
const displayVerify = computed(() => card.value?.verifyStatus || props.verifyStatus || 'none')
const displayAvatar = computed(() => card.value?.avatar || props.avatar || '')
const displaySchool = computed(() => card.value?.school || props.school || '')
const displayMaskedName = computed(() => card.value?.maskedName || '')
const initial = computed(() => [...displayName.value][0] || '乡')

const identityLabel = computed(() => {
  return { student: '学生', teacher: '指导老师', leader: '村干部 / 队长', other: '成员' }[displayIdentity.value] || ''
})
const verified = computed(() => displayVerify.value === 'verified')

async function fetchCard() {
  if (!props.userId) { card.value = null; return }
  loading.value = true
  try {
    card.value = await getUserCard(props.userId)
  } catch {
    card.value = null
  } finally {
    loading.value = false
  }
}

watch(
  () => props.open,
  (v) => {
    if (v) {
      agreed.value = localStorage.getItem(AGREE_KEY) === '1'
      copied.value = ''
      fetchCard()
    }
  }
)

function close() { emit('update:open', false) }

function onAgree() {
  if (!agreed.value) return
  localStorage.setItem(AGREE_KEY, '1')
}

async function copy(text, key) {
  try {
    await navigator.clipboard.writeText(text)
    copied.value = key
    setTimeout(() => { if (copied.value === key) copied.value = '' }, 1500)
  } catch {
    bus.emit('notify', '复制失败，请手动长按选择')
  }
}

function goMessage() {
  close()
  if (!auth.isAuthed) {
    router.push({ path: '/login', query: { redirect: '/messages' } })
    return
  }
  router.push({ path: '/messages', query: props.userId ? { peer: props.userId } : {} })
}

// 对方公开且提供了联系方式 → 揭示微信/QQ；否则引导站内私信
const showContact = computed(() => {
  const c = card.value
  if (!c) return false
  return c.contactPublic && (c.wechat || c.qq)
})
</script>

<template>
  <div v-if="open" class="mask" @click.self="close">
    <div class="card modal" role="dialog" aria-label="用户资料">
      <button class="x" aria-label="关闭" @click="close"><X :size="18" /></button>

      <div class="uc-head">
        <span class="uc-avatar">
          <img v-if="displayAvatar" :src="displayAvatar" alt="" />
          <i v-else>{{ initial }}</i>
        </span>
        <div class="uc-id">
          <b class="uc-name">{{ displayName }}</b>
          <span class="uc-tags">
            <span v-if="identityLabel" class="role-tag">{{ identityLabel }}</span>
            <span class="seal" :class="verified ? 'is-green' : ''">
              <component :is="verified ? ShieldCheck : ShieldAlert" :size="11" />
              {{ verified ? '已认证' : '未认证' }}
            </span>
          </span>
        </div>
      </div>

      <dl class="uc-meta">
        <div v-if="displayTeam" class="uc-row">
          <dt>所属小队</dt>
          <dd>{{ displayTeam }}</dd>
        </div>
        <div v-else class="uc-row">
          <dt>所属小队</dt>
          <dd class="muted">未加入队伍</dd>
        </div>
        <div v-if="displaySchool" class="uc-row">
          <dt>学校</dt>
          <dd>{{ displaySchool }}</dd>
        </div>
        <!-- 半实名：已认证且登记过真名 → 展示打码姓名，可信但不裸奔 -->
        <div v-if="verified && displayMaskedName" class="uc-row">
          <dt>认证姓名</dt>
          <dd>{{ displayMaskedName }}</dd>
        </div>
      </dl>

      <!-- 自己看自己：提示去资料页补全联系方式 -->
      <p v-if="isSelf" class="uc-self">这是你自己的资料。去「我的」补全微信 / QQ，队友才好联系你。</p>

      <!-- 联系主路径：签公约 → 看微信/QQ（站外聊） -->
      <template v-else>
        <div v-if="!agreed" class="pact">
          <p class="pact-title"><ShieldCheck :size="14" /> 文明交流公约</p>
          <p class="pact-text">
            交换联系方式后，沟通可移至微信 / QQ；站内私信仍保存在平台数据库，仅双方可见，账号注销时删除。
            我承诺：不发送骚扰、广告、诈骗信息；如遭骚扰可随时举报。
          </p>
          <label class="pact-check">
            <input type="checkbox" v-model="agreed" />
            <span>我已阅读并同意上述公约</span>
          </label>
        </div>

        <div v-else class="contact">
          <p v-if="showContact" class="contact-hint">已交换联系方式，去微信 / QQ 聊更方便：</p>
          <p v-else class="contact-hint">对方未公开联系方式，可站内私信联系：</p>

          <div v-if="showContact" class="contact-list">
            <div v-if="card.wechat" class="citem">
              <span class="ck">微信</span>
              <code>{{ card.wechat }}</code>
              <button class="copy" @click="copy(card.wechat, 'wx')">
                <component :is="copied === 'wx' ? Check : Copy" :size="14" />
              </button>
            </div>
            <div v-if="card.qq" class="citem">
              <span class="ck">QQ</span>
              <code>{{ card.qq }}</code>
              <button class="copy" @click="copy(card.qq, 'qq')">
                <component :is="copied === 'qq' ? Check : Copy" :size="14" />
              </button>
            </div>
          </div>

          <button class="btn msg-btn" @click="goMessage">
            <MessageCircle :size="15" /> 站内私信
          </button>
          <p class="msg-note">站内私信为次要联系方式，建议优先微信 / QQ。</p>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.mask {
  position: fixed; inset: 0; z-index: 400;
  background: rgba(43, 43, 43, 0.45);
  display: flex; align-items: center; justify-content: center; padding: 16px;
}
.modal {
  position: relative; width: 100%; max-width: 380px; padding: 22px;
  animation: pop .16s ease;
}
@keyframes pop { from { transform: scale(.96); opacity: .6 } to { transform: none; opacity: 1 } }
.x {
  position: absolute; top: 12px; right: 12px; border: none; background: none;
  color: var(--c-text-soft); cursor: pointer; padding: 4px; line-height: 0;
}
.uc-head { display: flex; align-items: center; gap: 12px; padding-right: 24px; }
.uc-avatar {
  width: 52px; height: 52px; border-radius: 50%; flex: none; overflow: hidden;
  display: grid; place-items: center; color: #fff; font-size: 21px; font-weight: 600;
  background: linear-gradient(135deg, var(--c-red), var(--c-gold));
}
.uc-avatar img { width: 100%; height: 100%; object-fit: cover; }
.uc-avatar i { font-style: normal; }
.uc-id { min-width: 0; }
.uc-name { font-size: 17px; display: block; }
.uc-tags { display: inline-flex; align-items: center; gap: 6px; margin-top: 4px; flex-wrap: wrap; }
.role-tag {
  font-size: 11.5px; padding: 1px 7px; border-radius: 4px;
  color: var(--c-green); background: rgba(46, 90, 67, 0.08);
}
.seal { display: inline-flex; align-items: center; gap: 3px; }
.uc-meta { margin: 16px 0 0; display: flex; flex-direction: column; gap: 10px; }
.uc-row { display: flex; gap: 12px; align-items: baseline; }
.uc-row dt { width: 60px; flex: none; color: var(--c-text-mute); font-size: 13px; }
.uc-row dd { margin: 0; font-size: 14px; color: var(--c-text); }
.uc-row .muted { color: var(--c-text-mute); }
.uc-self {
  margin: 16px 0 0; font-size: 13px; color: var(--c-text-soft);
  background: rgba(46, 90, 67, 0.06); border-radius: 8px; padding: 10px 12px;
}
.pact { margin-top: 16px; border: 1px solid var(--c-line); border-radius: 10px; padding: 12px 14px; background: var(--c-fill); }
.pact-title { display: flex; align-items: center; gap: 5px; margin: 0 0 6px; font-size: 13.5px; font-weight: 600; }
.pact-text { margin: 0; font-size: 12.5px; line-height: 1.7; color: var(--c-text-soft); }
.pact-check { display: flex; align-items: center; gap: 8px; margin-top: 10px; font-size: 13px; cursor: pointer; }
.pact-check input { width: 16px; height: 16px; accent-color: var(--c-red); }
.contact { margin-top: 16px; }
.contact-hint { margin: 0 0 10px; font-size: 13px; color: var(--c-text-soft); }
.contact-list { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; }
.citem {
  display: flex; align-items: center; gap: 8px;
  border: 1px solid var(--c-line); border-radius: 8px; padding: 8px 10px; background: var(--c-card);
}
.ck { font-size: 12px; color: var(--c-text-mute); flex: none; width: 28px; }
.citem code { flex: 1; font-size: 14px; color: var(--c-text); word-break: break-all; }
.copy { border: none; background: none; cursor: pointer; color: var(--c-green); padding: 2px; line-height: 0; }
.msg-btn { width: 100%; }
.msg-note { margin: 8px 0 0; font-size: 11.5px; color: var(--c-text-mute); text-align: center; }
</style>
