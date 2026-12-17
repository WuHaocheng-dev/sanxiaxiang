<script setup>
/**
 * 命令面板 / 全局搜索（Cmd + K 或 Ctrl + K）
 *
 * 桌面效率的核心：不用鼠标就能到达任何地方。
 * 设计要点：
 *   - 输入即搜：本地索引（路由 + 已加载内容）+ 远端关键词搜索（防抖 300ms）
 *   - 键盘全流程：↑↓ 选择、Enter 跳转、Esc 关闭，鼠标只是备选
 *   - 焦点陷阱：打开时锁 body 滚动，关闭后把焦点还给触发元素
 *   - 结果分组：导航 / 内容 / 动作，一眼看清是哪一类
 */
import { ref, computed, nextTick, onUnmounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import api from '../../services/api.js'
import { useAuthStore } from '../../stores/auth.js'
import {
  Search, CornerDownLeft, Home, NotebookText, MessagesSquare, Images, User,
  PenLine, MessageSquarePlus, ShieldCheck, Sprout, GraduationCap, School
} from 'lucide-vue-next'
// 乡约 / 师者同行用自绘线稿，跟底部导航、首页入口同一套图标语言
import { VillageBoard, MentorPath } from './fieldIcons.js'

const props = defineProps({
  open: { type: Boolean, default: false }
})
const emit = defineEmits(['close'])

const router = useRouter()
const auth = useAuthStore()
const q = ref('')
const active = ref(0)
const remote = ref([])
const inputEl = ref(null)
let timer = null

const NAV = [
  { group: '导航', label: '首页', to: '/', icon: Home },
  { group: '导航', label: '新人专区', to: '/newcomer', icon: Sprout },
  { group: '导航', label: '实践档案', to: '/practices', icon: NotebookText },
  { group: '导航', label: '乡约（需求对接）', to: '/demands', icon: VillageBoard },
  { group: '导航', label: '师者同行（老师入驻）', to: '/mentors/apply', icon: MentorPath },
  { group: '导航', label: '交流社区', to: '/forum', icon: MessagesSquare },
  { group: '导航', label: '成果展厅', to: '/gallery', icon: Images },
  { group: '导航', label: '考证导航', to: '/cert', icon: GraduationCap },
  { group: '导航', label: '校园查询（办事与经验）', to: '/campus', icon: School },
  { group: '导航', label: '我的', to: '/profile', icon: User },
  { group: '动作', label: '发布实践档案', to: '/practices/new', icon: PenLine },
  { group: '动作', label: '发布交流帖', to: '/forum/new', icon: MessageSquarePlus }
]

// 审核台只给真正的审核员看，不在公开搜索里暴露入口
const ADMIN_NAV = { group: '动作', label: '审核台', to: '/profile/admin', icon: ShieldCheck }
const navItems = computed(() => (auth.canReview ? [...NAV, ADMIN_NAV] : NAV))

const navHits = computed(() => {
  const kw = q.value.trim().toLowerCase()
  if (!kw) return navItems.value.slice(0, 6)
  return navItems.value.filter((n) => n.label.toLowerCase().includes(kw))
})

const remoteHits = computed(() =>
  remote.value.slice(0, 6).map((r) => ({
    group: '内容',
    label: r.title,
    to: r.kind === 'practice' ? `/practices/${r.id}` : `/forum/${r.id}`,
    icon: r.kind === 'practice' ? NotebookText : MessagesSquare,
    hint: r.theme || ''
  }))
)

const all = computed(() => [...navHits.value, ...remoteHits.value])

function onInput() {
  active.value = 0
  clearTimeout(timer)
  const kw = q.value.trim()
  if (kw.length < 2) {
    remote.value = []
    return
  }
  // 关键词已由 services/internal.js 的 sanitizeKeyword 清洗（远端侧），此处只做防抖
  timer = setTimeout(async () => {
    try {
      // 优先走库端检索：只搜已发布内容、按相关度排序
      const hits = await api.searchGlobal(kw, 12)
      if (Array.isArray(hits)) {
        remote.value = hits.map((h) => ({ ...h, kind: h.kind === 'practice' ? 'practice' : 'post' }))
        return
      }
      // 远端不可用（未配 Supabase / 迁移未执行）→ 回落列表接口关键词过滤
      const [ps, posts] = await Promise.all([
        api.getPractices({ keyword: kw }).catch(() => []),
        api.getForumPosts({ keyword: kw }).catch(() => [])
      ])
      remote.value = [
        ...(Array.isArray(ps) ? ps : []).map((p) => ({ ...p, kind: 'practice' })),
        ...(Array.isArray(posts) ? posts : []).map((p) => ({ ...p, kind: 'post' }))
      ]
    } catch {
      remote.value = []
    }
  }, 300)
}

function move(delta) {
  const n = all.value.length
  if (!n) return
  active.value = (active.value + delta + n) % n
}

function choose(i = active.value) {
  const item = all.value[i]
  if (!item) return
  emit('close')
  router.push(item.to)
}

function onKey(e) {
  if (e.key === 'ArrowDown') { e.preventDefault(); move(1) }
  else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) }
  else if (e.key === 'Enter') { e.preventDefault(); choose() }
  else if (e.key === 'Escape') { e.preventDefault(); emit('close') }
}

function focusInput() {
  nextTick(() => inputEl.value?.focus())
}
// 打开即聚焦 + 重置状态；关闭时把键盘焦点还给页面（无障碍）
watch(() => props.open, (v) => {
  if (v) {
    q.value = ''
    active.value = 0
    remote.value = []
    focusInput()
    document.body.style.overflow = 'hidden'
  } else {
    document.body.style.overflow = ''
  }
})
defineExpose({ focusInput })
onUnmounted(() => {
  clearTimeout(timer)
  document.body.style.overflow = ''
})
</script>

<template>
  <transition name="fade">
    <div v-if="open" class="spotlight-mask" @click.self="emit('close')">
      <div class="spotlight" role="dialog" aria-modal="true" aria-label="全局搜索" @keydown="onKey">
        <div style="position: relative">
          <Search :size="16" class="sp-icon" style="position: absolute; left: 14px; top: 18px; color: var(--c-text-soft)" />
          <input
            ref="inputEl"
            v-model="q"
            class="spotlight-input"
            placeholder="搜索档案、队伍、乡约、交流帖，或跳转到页面…"
            style="padding-left: 40px"
            @input="onInput"
            @keydown="onKey"
          />
        </div>

        <div class="spotlight-list">
          <template v-for="(g, gi) in ['导航', '动作', '内容']" :key="g">
            <template v-if="all.some((a) => a.group === g)">
              <div class="spotlight-group">{{ g }}</div>
              <button
                v-for="(item, idx) in all.filter((a) => a.group === g)"
                :key="g + idx"
                class="spotlight-item"
                :data-active="all.indexOf(item) === active ? '1' : '0'"
                @mouseenter="active = all.indexOf(item)"
                @click="choose(all.indexOf(item))"
              >
                <component :is="item.icon" :size="15" class="sp-icon" />
                <span>{{ item.label }}</span>
                <span v-if="item.hint" class="sp-hint">{{ item.hint }}</span>
                <CornerDownLeft v-if="all.indexOf(item) === active" :size="12" style="margin-left: 8px; opacity: 0.5" />
              </button>
            </template>
          </template>
          <div v-if="!all.length" class="spotlight-group">没有匹配结果</div>
        </div>

        <div class="spotlight-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
          <span><kbd>Enter</kbd> 打开</span>
          <span><kbd>Esc</kbd> 关闭</span>
        </div>
      </div>
    </div>
  </transition>
</template>

<style scoped>
.fade-enter-active, .fade-leave-active { transition: opacity 0.16s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
</style>
