<script setup>
/**
 * 空状态插画
 * ------------------------------------------------------------------
 * 为什么不用 lucide 图标凑数：图标是「符号」，表达的是"这里没有数据"；
 * 插画是「场景」，表达的是"这里将会发生什么"。冷启动阶段后者重要得多——
 * 用户此刻看到的不是"空"，而是"我要不要在这里留下第一笔"。
 *
 * 画风与全站一致：铅笔线（currentColor，1.6px 圆头）+ 一处朱红点缀。
 * 不用扁平彩色插画那种大色块，因为那和「田野笔记」的纸本底子打架。
 *
 * 用法：<EmptyArt name="team" :size="112" />
 */
const props = defineProps({
  /** team 缺人 | demand 村里的事 | archive 档案 | talk 讨论 | search 没搜到 | seed 从零开始 */
  name: { type: String, default: 'seed' },
  size: { type: [Number, String], default: 108 }
})
</script>

<template>
  <svg
    class="empty-art"
    :width="size"
    :height="size"
    viewBox="0 0 120 120"
    fill="none"
    aria-hidden="true"
    xmlns="http://www.w3.org/2000/svg"
  >
    <!-- 缺人的队伍：三个人并排，中间那个是虚线（还空着） -->
    <g v-if="name === 'team'" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
      <path d="M26 74a9 9 0 1 1 18 0" />
      <path d="M18 98c0-11 6.5-18 17-18s17 7 17 18" />
      <path d="M76 74a9 9 0 1 1 18 0" />
      <path d="M68 98c0-11 6.5-18 17-18s17 7 17 18" />
      <g stroke-dasharray="3.5 4" opacity="0.75">
        <circle cx="60" cy="70" r="8" />
        <path d="M49 98c0-8 4.8-13 11-13s11 5 11 13" />
      </g>
      <path d="M20 106h80" stroke-dasharray="2 5" opacity="0.5" />
      <circle cx="60" cy="40" r="2.6" fill="var(--c-red)" stroke="none" />
      <path d="M60 44v10" opacity="0.45" />
    </g>

    <!-- 村里的事：一间屋 + 一面旗 + 田垄 -->
    <g v-else-if="name === 'demand'" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <path d="M28 60 60 36l32 24" />
      <path d="M36 60v40h48V60" />
      <path d="M53 100V78h14v22" />
      <path d="M60 36V20" />
      <path d="M60 20l16 4-16 4z" fill="var(--c-red)" stroke="var(--c-red)" stroke-width="1.2" />
      <g opacity="0.45">
        <path d="M14 108h92" stroke-dasharray="2 5" />
        <path d="M22 114h76" stroke-dasharray="2 5" />
      </g>
    </g>

    <!-- 档案：摊开的笔记 + 一支铅笔 -->
    <g v-else-if="name === 'archive'" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <path d="M22 34h34v64H22a4 4 0 0 1-4-4V38a4 4 0 0 1 4-4z" />
      <path d="M98 34H64v64h34a4 4 0 0 0 4-4V38a4 4 0 0 0-4-4z" />
      <path d="M60 34v64" opacity="0.5" />
      <g opacity="0.55">
        <path d="M28 50h26M28 62h26M28 74h18" />
        <path d="M68 50h24M68 62h24M68 74h16" />
      </g>
      <path d="M64 84l30-30 8 8-30 30-9 1z" fill="var(--c-card)" />
      <path d="M92 56l8 8" opacity="0.6" />
    </g>

    <!-- 讨论：两个气泡，一个还没说完 -->
    <g v-else-if="name === 'talk'" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <path d="M20 34h56a6 6 0 0 1 6 6v26a6 6 0 0 1-6 6H40l-14 12V72h-6a6 6 0 0 1-6-6V40a6 6 0 0 1 6-6z" />
      <g opacity="0.6">
        <path d="M32 50h32M32 60h20" />
      </g>
      <path d="M74 62h24a6 6 0 0 1 6 6v18a6 6 0 0 1-6 6h-2v8l-9-8H74a6 6 0 0 1-6-6V68a6 6 0 0 1 6-6z" stroke-dasharray="3.5 4" />
      <circle cx="86" cy="77" r="2.4" fill="var(--c-red)" stroke="none" />
    </g>

    <!-- 没搜到：放大镜里是一颗种子 -->
    <g v-else-if="name === 'search'" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="54" cy="54" r="28" />
      <path d="M74 74l18 18" stroke-width="2.2" />
      <path d="M54 68V44" opacity="0.8" />
      <path d="M54 52c-7 0-10-4.5-10-9 7 0 10 4 10 9z" fill="currentColor" fill-opacity="0.12" />
      <path d="M54 58c7 0 10-4.5 10-9-7 0-10 4-10 9z" fill="currentColor" fill-opacity="0.12" />
      <circle cx="54" cy="70" r="2.4" fill="var(--c-red)" stroke="none" />
    </g>

    <!-- 从零开始：一株刚破土的芽 + 一圈未闭合的圆 -->
    <g v-else stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="60" cy="60" r="40" stroke-dasharray="4 7" opacity="0.4" />
      <path d="M60 88V56" />
      <path d="M60 66c-12 0-17-7-17-15 11 0 17 6 17 15z" fill="currentColor" fill-opacity="0.1" />
      <path d="M60 74c12 0 17-7 17-15-11 0-17 6-17 15z" fill="currentColor" fill-opacity="0.07" />
      <path d="M42 92h36" stroke-dasharray="2 5" opacity="0.6" />
      <circle cx="60" cy="50" r="2.4" fill="var(--c-red)" stroke="none" />
    </g>
  </svg>
</template>

<style scoped>
.empty-art {
  display: block;
  color: var(--ink-4);
  opacity: 0.9;
}
</style>
