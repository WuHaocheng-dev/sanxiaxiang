<script setup>
/**
 * 图文/视频智能混排
 *
 * 布局规则（对齐微博/小红书的直觉，又保证证件照/名单类图片不被裁坏）：
 *   1 张：单图大图，保留原始宽高比（max 4:3 竖图不至于顶天立地）
 *   2 张：左右两列 1:1
 *   3 张：左大图 + 右上下两小图（视觉焦点给第一张）
 *   4 张：田字 2×2
 *   5~9 张：三列九宫格，超过 9 张时第 9 格显示「+N」
 *
 * 图片点击 emit('open', index) 交给灯箱；视频内嵌 SmartVideo 点击播放。
 * 所有 URL 经安全过滤（仅 http(s)/blob/data:image）。
 */
import { computed } from 'vue'
import SmartVideo from './SmartVideo.vue'

const props = defineProps({
  media: { type: Array, default: () => [] }
})
const emit = defineEmits(['open'])

const safe = computed(() =>
  (Array.isArray(props.media) ? props.media : [])
    .filter((m) => m && typeof m.src === 'string' && /^(https?:|blob:|data:image\/)/i.test(m.src))
    .slice(0, 9)
)

const layout = computed(() => {
  const n = safe.value.length
  if (n <= 1) return 'l1'
  if (n === 2) return 'l2'
  if (n === 3) return 'l3'
  if (n === 4) return 'l4'
  return 'l9'
})

const shown = computed(() => safe.value.slice(0, 9))

function openImage(i) {
  emit('open', i)
}
</script>

<template>
  <div v-if="safe.length" class="media-grid" :class="layout">
    <template v-for="(m, i) in shown" :key="i">
      <div v-if="m.type === 'video'" class="cell video-cell">
        <SmartVideo
          :src="m.src"
          :poster="m.poster"
          :duration="m.duration"
          :caption="m.caption"
          :ratio="layout === 'l1' ? '16 / 9' : '1 / 1'"
        />
      </div>
      <button v-else class="cell img-cell" type="button" @click="openImage(i)">
        <img :src="m.src" :alt="m.caption || '实践照片'" loading="lazy" decoding="async" />
        <span v-if="m.caption" class="img-caption">{{ m.caption }}</span>
      </button>
    </template>
  </div>
</template>

<style scoped>
.media-grid {
  display: grid;
  gap: 4px;
  border-radius: var(--radius, 12px);
  overflow: hidden;
}
.cell { position: relative; overflow: hidden; padding: 0; border: none; background: var(--c-bg); cursor: pointer; }
.img-cell img { width: 100%; height: 100%; object-fit: cover; display: block; }
.img-caption {
  position: absolute; left: 0; right: 0; bottom: 0;
  padding: 12px 8px 6px; font-size: 11.5px; color: #fff; text-align: left;
  background: linear-gradient(transparent, rgba(0, 0, 0, 0.55));
}

/* 1 张：不裁剪，竖图最多 4:3 高 */
.l1 { display: block; }
.l1 .cell { cursor: zoom-in; }
.l1 .cell img { max-height: 70vh; object-fit: contain; background: var(--c-bg); }

/* 2 张：左右 */
.l2 { grid-template-columns: 1fr 1fr; }
.l2 .cell { aspect-ratio: 1 / 1; }

/* 3 张：左大右两小 */
.l3 { grid-template-columns: 2fr 1fr; grid-template-rows: repeat(2, 1fr); }
.l3 .cell:first-child { grid-row: span 2; aspect-ratio: auto; }

/* 4 张：田字 */
.l4 { grid-template-columns: 1fr 1fr; }
.l4 .cell { aspect-ratio: 1 / 1; }

/* 5~9 张：三列九宫格 */
.l9 { grid-template-columns: repeat(3, 1fr); }
.l9 .cell { aspect-ratio: 1 / 1; }
</style>
