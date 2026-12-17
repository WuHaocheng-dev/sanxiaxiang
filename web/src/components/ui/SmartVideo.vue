<script setup>
/**
 * 视频卡片：封面懒加载 + 点击播放 + 时长角标
 *
 * 性能与安全：
 *   - 默认只渲染封面图，<video> 元素在用户点击前不存在（preload 零开销）
 *   - 只渲染 http(s) / blob: 源，过滤 javascript:/data:（防注入）
 *   - playsInline + controls：iOS Safari 不自动全屏，退出全屏有系统手势
 *   - 播放时长角标 mm:ss，用户不点开就知道成本
 */
import { ref, computed } from 'vue'
import { Play } from 'lucide-vue-next'

const props = defineProps({
  src: { type: String, required: true },
  poster: { type: String, default: '' },
  duration: { type: Number, default: 0 },
  caption: { type: String, default: '' },
  ratio: { type: String, default: '16 / 9' }
})

const playing = ref(false)
const failed = ref(false)

const safeSrc = computed(() =>
  /^(https?:|blob:)/i.test(props.src) ? props.src : ''
)

const durationText = computed(() => {
  const s = Math.round(props.duration || 0)
  if (!s) return ''
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
})

function play() {
  if (!safeSrc.value) return
  playing.value = true
}
</script>

<template>
  <div class="svideo" :style="{ aspectRatio: ratio }">
    <video
      v-if="playing"
      class="v-el"
      :src="safeSrc"
      controls
      autoplay
      playsinline
      preload="metadata"
    ></video>

    <button
      v-else
      class="v-cover"
      type="button"
      :aria-label="`播放视频${durationText ? `，时长 ${durationText}` : ''}`"
      @click="play"
    >
      <img v-if="poster && !failed" class="v-poster" :src="poster" alt="" @error="failed = true" />
      <span v-else class="v-poster-empty"></span>
      <span class="v-play"><Play :size="22" fill="currentColor" /></span>
      <span v-if="durationText" class="v-duration">{{ durationText }}</span>
    </button>

    <p v-if="caption" class="v-caption">{{ caption }}</p>
  </div>
</template>

<style scoped>
.svideo {
  position: relative;
  width: 100%;
  border-radius: var(--radius, 12px);
  overflow: hidden;
  background: #1c1917;
}
.v-el { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.v-cover {
  position: absolute; inset: 0;
  width: 100%; height: 100%;
  border: none; padding: 0; cursor: pointer;
  background: #1c1917;
  display: block;
}
.v-poster { width: 100%; height: 100%; object-fit: cover; display: block; }
.v-poster-empty {
  position: absolute; inset: 0;
  background: linear-gradient(135deg, #2b2b2b, #1c1917);
}
.v-play {
  position: absolute; top: 50%; left: 50%;
  transform: translate(-50%, -50%);
  width: 52px; height: 52px; border-radius: 50%;
  background: rgba(200, 16, 46, 0.92); color: #fff;
  display: flex; align-items: center; justify-content: center;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.3);
  transition: transform var(--dur-1) var(--ease-spring);
}
.v-cover:hover .v-play { transform: translate(-50%, -50%) scale(1.08); }
.v-duration {
  position: absolute; right: 8px; bottom: 8px;
  background: rgba(0, 0, 0, 0.62); color: #fff;
  font-size: 11.5px; padding: 1px 6px; border-radius: 4px;
  font-variant-numeric: tabular-nums;
}
.v-caption {
  position: absolute; left: 0; right: 0; bottom: 0;
  margin: 0; padding: 14px 10px 8px;
  font-size: 12px; color: #fff;
  background: linear-gradient(transparent, rgba(0, 0, 0, 0.55));
}
@media (prefers-reduced-motion: reduce) {
  .v-play { transition: none; }
}
</style>
