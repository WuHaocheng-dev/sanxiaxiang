<script setup>
/**
 * 时间轴上的一个过程节点
 * ------------------------------------------------------------------
 * 单独成组件是因为详情页要渲染「首段」和「尾段」两处（中间可折叠），
 * 两处写同一套标机会立刻跑偏——改一处忘一处，缩略图或产出链接就会在尾段消失。
 */
import { Flag, Footprints, FileText, Lightbulb, Paperclip } from 'lucide-vue-next'
import { thumbSrc, thumbSrcset } from '../../../utils/image-variants.js'

const props = defineProps({
  node: { type: Object, required: true },
  /** 该节点关联的产出（由父级把 outputId 兑成条目），可为空 */
  output: { type: Object, default: null }
})
const emit = defineEmits(['open'])

const META = {
  launch: { label: '立项对接', icon: Flag, color: '#8B6B3E' },
  day: { label: '实践进行', icon: Footprints, color: '#2E5A43' },
  output: { label: '产出交付', icon: FileText, color: '#1F5FA0' },
  review: { label: '复盘归档', icon: Lightbulb, color: '#9A5B1F' }
}
const meta = META[props.node.kind] || META.day
const shortDate = (d) => (d ? String(d).slice(5) : '')
const yearOf = (d) => (d ? String(d).slice(0, 4) : '')
</script>

<template>
  <li class="tl-node" :class="`k-${node.kind}`">
    <div class="tl-rail">
      <span class="tl-dot" :style="{ color: meta.color, borderColor: meta.color + '33' }">
        <component :is="meta.icon" :size="14" />
      </span>
    </div>
    <div class="tl-body">
      <div class="tl-meta">
        <span class="tl-kind" :style="{ color: meta.color, background: meta.color + '12' }">{{ meta.label }}</span>
        <time class="tl-date" :datetime="node.date">
          <span v-if="node.showYear" class="tl-year">{{ yearOf(node.date) }}</span>{{ shortDate(node.date) }}
        </time>
      </div>
      <h3 class="tl-title">{{ node.title }}</h3>
      <p v-if="node.desc" class="tl-desc">{{ node.desc }}</p>

      <div v-if="(node.media || []).length" class="tl-media">
        <button
          v-for="m in node.media"
          :key="m"
          class="tl-thumb"
          :aria-label="`查看图片：${node.title}`"
          @click="emit('open', m)"
        >
          <img :src="thumbSrc(m)" :srcset="thumbSrcset(m)" sizes="80px" :alt="node.title" loading="lazy" decoding="async" />
        </button>
      </div>

      <!-- 过程与产出打通：报告在过程里提过，这里就该能直接下 -->
      <a v-if="output" class="tl-output" :href="output.file" download><Paperclip :size="13" />{{ output.title }}</a>
    </div>
  </li>
</template>

<style scoped>
.tl-node { display: grid; grid-template-columns: 28px 1fr; gap: 12px; }
.tl-rail { position: relative; display: flex; justify-content: center; }
/* 竖线：1px 的 --c-line 在这个位置几乎看不见，时间轴会变成一串孤立的点，
   所以单独给一条更实的颜色，宽度也升到 2px */
.tl-node:not(:last-child) .tl-rail::after {
  content: '';
  position: absolute;
  top: 28px;
  bottom: -6px;
  width: 2px;
  border-radius: 1px;
  background: rgba(120, 110, 92, 0.22);
}
.tl-dot {
  position: relative;
  z-index: 1;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--c-card);
  border: 1px solid var(--c-line);
  display: flex;
  align-items: center;
  justify-content: center;
}
.tl-body { padding: 0 0 20px; min-width: 0; }
.tl-meta { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
.tl-kind { font-size: 11.5px; border-radius: 4px; padding: 2px 7px; letter-spacing: 0.02em; }
.tl-date { font-size: 12px; color: var(--c-text-soft); font-variant-numeric: tabular-nums; }
.tl-year { margin-right: 4px; opacity: 0.75; }
.tl-year::after { content: '-'; }
.tl-title { font-size: 15.5px; margin: 0 0 4px; line-height: 1.5; }
.tl-desc { margin: 0; font-size: 14px; line-height: 1.75; opacity: 0.86; }
.tl-media { display: flex; gap: 8px; margin-top: 10px; }
.tl-thumb {
  width: 76px;
  height: 76px;
  padding: 0;
  border: 1px solid var(--c-line);
  border-radius: 8px;
  overflow: hidden;
  background: var(--c-bg);
  cursor: zoom-in;
}
.tl-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; transition: transform 0.3s; }
.tl-thumb:hover img { transform: scale(1.06); }
.tl-output {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-top: 10px;
  font-size: 13px;
  color: var(--c-green);
  line-height: 1.6;
  padding: 3px 10px 3px 8px;
  border-radius: 999px;
  background: rgba(46, 90, 67, 0.07);
  transition: background 0.16s ease;
  /* 长标题在窄屏上要能折行，否则会把卡片撑破 */
  max-width: 100%;
  word-break: break-word;
}
.tl-output:hover { background: rgba(46, 90, 67, 0.13); text-decoration: none; }
.tl-output svg { flex: none; opacity: 0.75; }
@media (max-width: 520px) {
  .tl-node { grid-template-columns: 24px 1fr; gap: 10px; }
  .tl-dot { width: 24px; height: 24px; }
  .tl-node:not(:last-child) .tl-rail::after { top: 24px; }
  .tl-thumb { width: 64px; height: 64px; }
}
</style>
