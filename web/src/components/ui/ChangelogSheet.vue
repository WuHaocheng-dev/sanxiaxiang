<script setup>
/**
 * 更新日志抽屉
 * ------------------------------------------------------------------
 * 更新公告（ReleaseNotesDialog）只在「检测到新版本」时出现一次；
 * 但用户经常想回看「上次更新了什么」「这平台一直在长进吗」。
 * 这个抽屉从 /content/updates.json 读全量历史，挂到个人中心入口。
 * 拉取失败就明说拉取失败，不假装没内容。
 */
import { ref, onMounted } from 'vue'
import { X, Sparkles } from 'lucide-vue-next'

const open = ref(false)
const notes = ref([])
const failed = ref(false)

async function show() {
  open.value = true
  failed.value = false
  try {
    const res = await fetch('/content/updates.json', { cache: 'no-store' })
    if (!res.ok) throw new Error(res.status)
    const data = await res.json()
    notes.value = Array.isArray(data?.notes) ? data.notes : []
  } catch {
    failed.value = true
  }
}

defineExpose({ show })
</script>

<template>
  <Transition name="cl">
    <div v-if="open" class="cl-mask" @click.self="open = false">
      <section class="cl" role="dialog" aria-modal="true" aria-label="更新日志">
        <header class="cl-head">
          <span class="cl-badge"><Sparkles :size="16" /></span>
          <b>更新日志</b>
          <button class="cl-x" aria-label="关闭" @click="open = false"><X :size="16" /></button>
        </header>

        <div class="cl-body">
          <p v-if="failed" class="cl-fail">日志加载失败，请稍后再试。</p>
          <p v-else-if="!notes.length" class="cl-fail">还没有发布记录。</p>

          <article v-for="n in notes" :key="n.version" class="cl-item">
            <header class="cl-item-head">
              <b class="cl-v">v{{ n.version }}</b>
              <span class="cl-date">{{ n.date }}</span>
              <span v-if="n.title" class="cl-title">{{ n.title }}</span>
            </header>
            <ul v-if="n.highlights?.length">
              <li v-for="(h, i) in n.highlights" :key="i">{{ h }}</li>
            </ul>
          </article>
        </div>
      </section>
    </div>
  </Transition>
</template>

<style scoped>
.cl-mask {
  position: fixed; inset: 0; z-index: 940;
  display: flex; align-items: flex-end; justify-content: center;
  background: rgba(24, 20, 16, 0.42);
  backdrop-filter: blur(3px);
}
.cl {
  width: 460px; max-width: 100%;
  max-height: 78vh;
  display: flex; flex-direction: column;
  background: #FFFEFB;
  border-radius: 18px 18px 0 0;
  padding: 16px 18px calc(14px + env(safe-area-inset-bottom));
}
@media (min-width: 640px) {
  .cl-mask { align-items: center; padding-bottom: 0; }
  .cl { border-radius: 18px; max-height: 72vh; }
}
.cl-head { display: flex; align-items: center; gap: 9px; padding-bottom: 10px; border-bottom: 1px solid rgba(28,25,20,.08); }
.cl-badge {
  width: 30px; height: 30px; display: grid; place-items: center;
  border-radius: 9px; background: rgba(200, 16, 46, .08); color: var(--c-red, #C8102E);
}
.cl-head b { flex: 1; font-size: 15px; }
.cl-x {
  width: 28px; height: 28px; display: grid; place-items: center;
  border-radius: 8px; color: #9A948B; background: transparent;
}
.cl-x:hover { background: rgba(28, 25, 20, .05); }
.cl-body { overflow-y: auto; padding-top: 6px; }
.cl-fail { padding: 20px 0; text-align: center; color: #8A857D; font-size: 13px; }
.cl-item { padding: 12px 0; border-bottom: 1px dashed rgba(28,25,20,.08); }
.cl-item:last-child { border-bottom: none; }
.cl-item-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.cl-v { font-size: 13.5px; color: var(--c-red, #C8102E); font-variant-numeric: tabular-nums; }
.cl-date { font-size: 11.5px; color: #8A857D; font-variant-numeric: tabular-nums; }
.cl-title { font-size: 13px; font-weight: 600; color: #43413C; }
.cl-item ul { margin: 6px 0 0; padding: 0; list-style: none; display: grid; gap: 4px; }
.cl-item li { position: relative; padding-left: 12px; font-size: 12.8px; line-height: 1.6; color: #57524B; }
.cl-item li::before {
  content: ''; position: absolute; left: 0; top: 8px;
  width: 3.5px; height: 3.5px; border-radius: 50%; background: #CFC8BC;
}

.cl-enter-active, .cl-leave-active { transition: opacity 200ms ease; }
.cl-enter-active .cl, .cl-leave-active .cl { transition: transform 260ms cubic-bezier(.22, 1, .36, 1); }
.cl-enter-from, .cl-leave-to { opacity: 0; }
.cl-enter-from .cl { transform: translateY(24px); }
@media (prefers-reduced-motion: reduce) {
  .cl-enter-active, .cl-leave-active, .cl-enter-active .cl { transition: none; }
}
</style>
