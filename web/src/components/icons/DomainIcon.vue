<script setup>
/**
 * 领域图标集（自绘，非 emoji、非第三方库）。
 *
 * 为什么不用 emoji 当图标：
 *   1. emoji 是彩色位图，在不同系统上字形完全不同（Windows 的 📚 和 iOS 的 📚 是两个东西），
 *      一套界面里混进几个彩色方块，视觉重量立刻失衡，这是"廉价感"最主要的来源；
 *   2. emoji 不能继承 currentColor，做不了 hover 变色、做不了深色底白字；
 *   3. emoji 的行高、基线由字体决定，和文字并排时上下永远差一两像素。
 *
 * 造型约定：24 网格、1.6 描边、圆头圆角接点。所有图标共用同一光学重量，
 * 这样七个类型标签并排时不会有的粗有的细。
 */
const props = defineProps({
  name: { type: String, default: 'other' },
  size: { type: [Number, String], default: 18 },
  // 1.8 是"小尺寸可辨"的下限：12–16px 的图标若用 1.4–1.5，
  // 中文笔画在抗锯齿后会被吃掉，看起来像脏点而不是形状。
  stroke: { type: [Number, String], default: 1.8 }
})

/* 每个图标是一组 path/circle 的描述，渲染时统一套 stroke 属性。
   造型约束：单个图标不超过 5 条路径。超过就会在小尺寸下糊成一团，
   这是"看起来精致"和"看起来像色块"的分界线。 */
const SHAPES = {
  /* 支教助学：摊开的书，中缝是脊 */
  teach: [
    ['path', 'M12 6.5C10.4 5.2 8.4 4.7 6.5 4.7H4.3v12.5h2.2c1.9 0 3.9.5 5.5 1.8 1.6-1.3 3.6-1.8 5.5-1.8h2.2V4.7h-2.2c-1.9 0-3.9.5-5.5 1.8z'],
    ['path', 'M12 6.5v12.5']
  ],
  /* 产业调研：放大镜 + 内圈（取样聚焦）。
     原来是"放大镜里三根柱"，15px 时三根柱退化成噪点，删掉。 */
  research: [
    ['circle', { cx: 10.6, cy: 10.6, r: 6.3 }],
    ['circle', { cx: 10.6, cy: 10.6, r: 1.9 }],
    ['path', 'M15.2 15.2 20.6 20.6']
  ],
  /* 农技指导：地里长出来的苗（幼苗 + 地面线）。
     原本画麦穗，但 6 片穗叶在 13px 下退化成一根竖线加噪点——
     图标造型要让位于可辨识度，宁可少一笔含义，也不能读不出来。 */
  agri: [
    ['path', 'M4.6 19.8c2.4 1.1 4.9 1.6 7.4 1.6s5-.5 7.4-1.6'],
    ['path', 'M12 21v-6.4'],
    ['path', 'M12 14.6C12 11.2 9.6 8.8 6.2 8.8c0 3.4 2.4 5.8 5.8 5.8z'],
    ['path', 'M12 14.6c0-3.4 2.4-5.8 5.8-5.8 0 3.4-2.4 5.8-5.8 5.8z']
  ],
  /* 医疗健康：心电监护 */
  health: [
    ['rect', { x: 3.2, y: 5.2, width: 17.6, height: 13.6, rx: 3 }],
    ['path', 'M5.6 12h2.4l1.7-3.6 2.5 7.2 1.9-5.4 1.4 1.8h2.9']
  ],
  /* 文化记录：影像画幅，山与日 */
  culture: [
    ['rect', { x: 3.2, y: 5, width: 17.6, height: 14, rx: 2.8 }],
    ['circle', { cx: 8.9, cy: 9.6, r: 1.5 }],
    ['path', 'M3.8 16.8 9 12.3l3.4 2.9 2.8-2.3 5 4.4']
  ],
  /* 电商助农：包裹，立体 */
  commerce: [
    ['path', 'M12 3.4 20.2 7.5v9L12 20.6 3.8 16.5v-9z'],
    ['path', 'M3.8 7.5 12 11.6l8.2-4.1'],
    ['path', 'M12 11.6v9'],
    ['path', 'M8 5.4l8.2 4.1']
  ],
  /* 环境治理：水滴 */
  env: [
    ['path', 'M12 3.3c3.1 3.7 5.5 6.5 5.5 9.3a5.5 5.5 0 0 1-11 0c0-2.8 2.4-5.6 5.5-9.3z'],
    ['path', 'M9.5 12.9c0 1.5 1.1 2.7 2.5 2.7']
  ],
  /* 红色寻访：飘扬的旗 */
  flag: [
    ['path', 'M6.2 21V3.8'],
    ['path', 'M6.2 4.7c2.2-1.2 4.1 1 6.6.2 1.2-.4 1.9-.8 2.5-1.4v7c-.6.6-1.3 1-2.5 1.4-2.5.8-4.4-1.4-6.6-.2z']
  ],
  /* 其他：分类格（四格）。其他本身没有形象，就不要硬编一个形象 */
  other: [
    ['rect', { x: 4, y: 4, width: 6.4, height: 6.4, rx: 1.6 }],
    ['rect', { x: 13.6, y: 4, width: 6.4, height: 6.4, rx: 1.6 }],
    ['rect', { x: 4, y: 13.6, width: 6.4, height: 6.4, rx: 1.6 }],
    ['rect', { x: 13.6, y: 13.6, width: 6.4, height: 6.4, rx: 1.6 }]
  ]
}

const shapes = () => SHAPES[props.name] || SHAPES.other
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    :stroke-width="stroke"
    stroke="currentColor"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <template v-for="(s, i) in shapes()" :key="i">
      <component :is="s[0]" v-bind="typeof s[1] === 'object' ? s[1] : {}" :d="typeof s[1] === 'string' ? s[1] : undefined" />
    </template>
  </svg>
</template>
