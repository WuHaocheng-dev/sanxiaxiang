<script setup>
import { computed } from 'vue'
import { MapPin, Clock3, Users, FileText, TriangleAlert } from 'lucide-vue-next'
import { themeMeta } from '../meta.js'
import { resolveRegion } from '../regions.js'
import DomainIcon from '../../../components/icons/DomainIcon.vue'
import { midSrc, thumbSrcset } from '../../../utils/image-variants.js'

const props = defineProps({
  p: { type: Object, required: true },
  nameMap: { type: Map, default: () => new Map() }
})

const meta = computed(() => themeMeta(props.p.theme))
const place = computed(() =>
  [resolveRegion(props.p.province, props.nameMap), resolveRegion(props.p.city, props.nameMap)]
    .filter(Boolean).join(' · ') || '地点待补充'
)
</script>

<template>
  <router-link class="card practice-card" :to="`/practices/${p.id}`">
    <!-- 封面：有 cover 用图；没有就用"主题渐变 + 细斜纹 + 大图标水印"。
         纯渐变配 emoji 是廉价的来源之一——彩色位图在深色渐变上永远像贴纸。 -->
    <div class="cover" :style="p.cover ? {} : { background: meta.gradient }">
      <template v-if="p.cover">
        <!-- 卡片封面用 800w 档 + srcset：展示清晰度够用，不必把 1600w 原图拽下来 -->
        <img :src="midSrc(p.cover)" :srcset="thumbSrcset(p.cover)" sizes="(max-width: 720px) 92vw, 350px" :alt="p.title" loading="lazy" decoding="async" />
      </template>
      <template v-else>
        <span class="cover-weave" aria-hidden="true" />
        <DomainIcon :name="meta.icon" :size="64" :stroke="1.05" class="cover-mark" />
        <span class="cover-glow" aria-hidden="true" />
      </template>
      <span class="theme-badge" :style="{ '--tone': meta.tone }">{{ meta.label }}</span>
      <!-- 示例数据的标记放在封面右上角，而不是塞进标题里。
           "【示例数据】黔东南……" 这种标题会让人第一眼觉得整站都是假的。 -->
      <span v-if="p.sample" class="sample-badge">示例</span>
    </div>

    <div class="body">
      <h3 class="title">{{ p.title }}</h3>
      <p class="org">{{ p.school || '学校待补充' }}<template v-if="p.teamName"> · {{ p.teamName }}</template></p>

      <div class="meta-row">
        <span class="meta-item"><MapPin :size="13" />{{ place }}</span>
        <span v-if="p.durationHours" class="meta-item"><Clock3 :size="13" />{{ p.durationHours }}h</span>
        <span v-if="p.memberCount" class="meta-item"><Users :size="13" />{{ p.memberCount }}人</span>
      </div>

      <div class="body-chips">
        <span v-if="Array.isArray(p.outputs) && p.outputs.length" class="chip">
          <FileText :size="12" />{{ p.outputs.length }} 份产出
        </span>
        <span v-if="Array.isArray(p.pitfalls) && p.pitfalls.length" class="chip chip-warn">
          <TriangleAlert :size="12" />{{ p.pitfalls.length }} 条经验
        </span>
      </div>
    </div>
  </router-link>
</template>

<style scoped>
.practice-card {
  display: block;
  padding: 0;
  overflow: hidden;
  color: var(--c-text);
  border-color: var(--c-line);
  transition: border-color 0.22s ease, transform 0.22s ease, box-shadow 0.22s ease;
}
.practice-card:hover {
  text-decoration: none;
  border-color: color-mix(in srgb, var(--c-green) 32%, var(--c-line));
  transform: translateY(-3px);
  box-shadow: var(--shadow-md);
}
.practice-card:hover .title { color: var(--c-green); }

.cover {
  position: relative;
  height: 144px;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  isolation: isolate;
}
.cover img {
  width: 100%; height: 100%; object-fit: cover;
  transition: transform 0.5s cubic-bezier(0.22, 1, 0.36, 1);
}
.practice-card:hover .cover img { transform: scale(1.04); }

/* 细斜纹：45° 单向 1px 线，间距 9px，透明度压到 5%。
   作用是让纯渐变有"织物"的密度，而不是一块塑料。 */
.cover-weave {
  position: absolute; inset: 0;
  background-image: repeating-linear-gradient(
    45deg,
    rgba(255, 255, 255, 0.055) 0 1px,
    transparent 1px 9px
  );
  mix-blend-mode: overlay;
}
/* 左上角的光源 */
.cover-glow {
  position: absolute; inset: 0;
  background: radial-gradient(120% 90% at 22% 0%, rgba(255, 255, 255, 0.16), transparent 58%);
}
.cover-mark {
  color: #fff;
  opacity: 0.26;
  position: relative;
  z-index: 1;
  transform: translateY(2px);
  transition: opacity 0.25s ease, transform 0.35s ease;
}
.practice-card:hover .cover-mark { opacity: 0.34; transform: translateY(0) scale(1.04); }

.theme-badge {
  position: absolute;
  top: 9px;
  left: 9px;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  background: rgba(255, 255, 255, 0.94);
  color: color-mix(in srgb, var(--tone, var(--c-green)) 85%, #000);
  font-size: 11.5px;
  border-radius: 6px;
  padding: 2px 9px;
  font-weight: 600;
  letter-spacing: 0.01em;
  box-shadow: 0 1px 3px rgba(20, 18, 15, 0.14);
  backdrop-filter: blur(6px);
}

.sample-badge {
  position: absolute;
  top: 9px;
  right: 9px;
  z-index: 2;
  font-size: 10.5px;
  letter-spacing: 0.02em;
  color: rgba(255, 255, 255, 0.92);
  background: rgba(20, 18, 15, 0.42);
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 5px;
  padding: 1px 6px;
  backdrop-filter: blur(4px);
}

.body { padding: 14px 16px 16px; }
.title {
  font-size: 15.5px; margin: 0 0 6px; line-height: 1.5; font-weight: 600;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  transition: color 0.18s ease;
}
.org {
  font-size: 12.5px; color: var(--c-text-soft); margin: 0 0 10px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}

.meta-row { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 10px; }
.meta-item {
  display: inline-flex; align-items: center; gap: 4px;
  font-size: 12px; color: var(--c-text-soft);
  min-width: 0;
}
.meta-item svg { flex: none; color: var(--ink-4); }
.meta-item:first-child { max-width: 100%; }
.meta-item:first-child > svg + * { min-width: 0; }

.body-chips { display: flex; gap: 6px; flex-wrap: wrap; }
.chip {
  display: inline-flex; align-items: center; gap: 3px;
  font-size: 11.5px;
  color: var(--c-green);
  background: rgba(46, 90, 67, 0.07);
  border-radius: 5px;
  padding: 2px 7px;
}
.chip svg { opacity: 0.8; }
.chip-warn { color: #8A5F1B; background: rgba(200, 135, 58, 0.13); }
</style>
