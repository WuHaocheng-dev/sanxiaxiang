<script setup>
/**
 * 品牌标识组件 · 萤火·乡土青行
 *
 * 设计语义（原创，非图库素材）：
 *   中国红方印  —— 政治属性与公益底色，也是 App 图标的高辨识主色
 *   层叠梯田    —— 乡土、田野、由低到高的三级台阶＝实践三阶段（筹备→在地→复盘）
 *   远山轮廓    —— 静宁/西部县域地貌
 *   萤火一点    —— 单个大学生的微光；暖金光晕＝微光汇聚成炬（产品 slogan）
 *
 * Props:
 *   size    徽标边长（px），字标随尺寸等比缩放
 *   variant 'mark' 只出徽标 | 'full' 徽标+中文字标
 *   glow    是否显示萤火光晕（深色底/小尺寸可关）
 *   animate 是否启用萤火呼吸动效（首屏/加载态用，常规出现厌恶 ffi 则不启用）
 */
import { computed, getCurrentInstance } from 'vue'

const props = defineProps({
  size: { type: [Number, String], default: 36 },
  variant: { type: String, default: 'mark' },
  glow: { type: Boolean, default: true },
  animate: { type: Boolean, default: false }
})

// 渐变 id 必须每个实例唯一。
//
// 坑：<script setup> 的顶层代码是 setup() 的函数体，每次实例化都会重跑，
//   所以 `let seq = 0; const uid = 'yx-' + ++seq` 在每个实例里都得到 yx-1 ——
//   页面上出现重复 id，浏览器把 url(#yx-1-bg) 解析到文档里第一个同 id 的元素，
//   而第一个往往在 display:none 的侧栏里，渐变随之失效，徽标退化成
//   「白底方块 + 几粒金点」（截图实测确认）。
// 用实例自身的 uid 拼 id：同一实例内稳定，跨实例必然不同（不用 Math.random，
// 避免热更新时整片闪色）。
const uid = `yx-${getCurrentInstance()?.uid ?? 0}`
const px = computed(() => `${parseInt(props.size, 10) || 36}px`)
</script>

<template>
  <span class="brandlogo" :class="[`is-${variant}`, { 'is-anim': animate }]" :style="{ '--logo-size': px }">
    <svg
      class="mark"
      viewBox="0 0 64 64"
      role="img"
      aria-label="萤火·乡土青行"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient :id="`${uid}-bg`" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#D4193A" />
          <stop offset="0.55" stop-color="#C8102E" />
          <stop offset="1" stop-color="#9E0B23" />
        </linearGradient>
        <linearGradient :id="`${uid}-land`" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stop-color="#FAF7F2" stop-opacity="0.55" />
          <stop offset="1" stop-color="#FAF7F2" />
        </linearGradient>
        <radialGradient :id="`${uid}-halo`" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stop-color="#E8A33D" stop-opacity="0.85" />
          <stop offset="1" stop-color="#E8A33D" stop-opacity="0" />
        </radialGradient>
      </defs>

      <!-- 方印底 -->
      <rect x="1.5" y="1.5" width="61" height="61" rx="17" :fill="`url(#${uid}-bg)`" />
      <!-- 印章内描边（细金线，提升徽标精致度） -->
      <rect x="4.5" y="4.5" width="55" height="55" rx="14.5" fill="none" stroke="#E8A33D" stroke-opacity="0.28" stroke-width="1" />

      <!-- 远山 -->
      <path d="M8 45 L20 31 L28 39 L36 30 L48 45 Z" fill="#FAF7F2" opacity="0.2" />

      <!-- 梯田三级：筹备 → 在地 → 复盘 -->
      <path d="M12 43 h40 v4.5 h-40 z" :fill="`url(#${uid}-land)`" opacity="0.92" />
      <path d="M16.5 36.5 h31 v4.5 h-31 z" :fill="`url(#${uid}-land)`" opacity="0.74" />
      <path d="M21 30 h22 v4.5 h-22 z" :fill="`url(#${uid}-land)`" opacity="0.56" />

      <!-- 田埂上的一株新芽（乡土生长） -->
      <path d="M32 29.5 v-5" stroke="#FAF7F2" stroke-width="1.6" stroke-linecap="round" opacity="0.9" />
      <path d="M32 24.5 c-3 0 -4.2 -1.8 -4.2 -3.6 2.9 0 4.2 1.6 4.2 3.6z" fill="#FAF7F2" opacity="0.9" />
      <path d="M32 26 c3 0 4.4 -2 4.4 -4 -3.1 0 -4.4 1.8 -4.4 4z" fill="#FAF7F2" opacity="0.7" />

      <!-- 萤火本体 + 光晕 -->
      <circle v-if="glow" cx="45" cy="18" r="11" :fill="`url(#${uid}-halo)`" class="halo" />
      <circle cx="45" cy="18" r="3.4" fill="#E8A33D" class="spark" />
      <circle cx="45" cy="18" r="1.5" fill="#FFF6E6" />
      <!-- 次级微光：汇聚感 -->
      <circle cx="19" cy="21" r="1.6" fill="#E8A33D" opacity="0.85" class="spark2" />
      <circle cx="25" cy="12" r="1.1" fill="#E8A33D" opacity="0.6" />
    </svg>

    <span v-if="variant === 'full'" class="wordmark">
      <b class="w-main">萤火</b>
      <i class="w-dot">·</i>
      <span class="w-sub">乡土青行</span>
    </span>
  </span>
</template>

<style scoped>
.brandlogo {
  display: inline-flex;
  align-items: center;
  gap: calc(var(--logo-size) * 0.22);
  line-height: 1;
}
.mark {
  width: var(--logo-size);
  height: var(--logo-size);
  flex: 0 0 auto;
  display: block;
  /* 徽标本身做极轻投影，浅色底上更有立体感 */
  filter: drop-shadow(0 2px 6px rgba(158, 11, 35, 0.18));
}

/* 字标：中文字阶跟随徽标尺寸等比缩放 */
.wordmark {
  display: inline-flex;
  align-items: baseline;
  gap: calc(var(--logo-size) * 0.06);
  color: var(--c-text);
  font-family: -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
}
.w-main {
  font-size: calc(var(--logo-size) * 0.56);
  font-weight: 800;
  letter-spacing: 0.06em;
  color: var(--c-red);
}
.w-dot {
  font-style: normal;
  font-weight: 800;
  color: var(--c-gold);
  font-size: calc(var(--logo-size) * 0.5);
}
.w-sub {
  font-size: calc(var(--logo-size) * 0.5);
  font-weight: 600;
  letter-spacing: 0.08em;
  color: var(--c-text);
}

/* 萤火呼吸：仅发生位移/透明度，不触发重排 */
.is-anim .halo { animation: yx-breathe 3.2s var(--ease-standard, ease) infinite; transform-origin: 45px 18px; }
.is-anim .spark { animation: yx-breathe 3.2s var(--ease-standard, ease) infinite; transform-origin: 45px 18px; }
.is-anim .spark2 { animation: yx-breathe 3.2s var(--ease-standard, ease) infinite 0.4s; transform-origin: 19px 21px; }

@keyframes yx-breathe {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.16); opacity: 0.72; }
}

@media (prefers-reduced-motion: reduce) {
  .is-anim .halo,
  .is-anim .spark,
  .is-anim .spark2 { animation: none; }
}
</style>
