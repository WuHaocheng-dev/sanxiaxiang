import { h } from 'vue'

/**
 * 乡土图标组 —— 平台自己的手绘线稿图标（SVG stroke 线稿，跟随 currentColor）。
 *
 * 为什么不用 lucide：lucide 是「城市通用语」，哪个产品都能用；
 * 底部导航和首页入口是平台的脸面，图标应该自己会讲乡土的故事——
 * 村舍的炊烟、线装的档案册、队里的三面旗、村口的告示榜、信笺上的火漆、一方印章。
 *
 * 视觉规范与 lucide 对齐，可无缝混排：
 *   viewBox 24、fill none、stroke currentColor、round cap/join、默认粗细 1.6。
 * 内部静态 innerHTML 均为本文件写死的路径，无用户输入，无 XSS 面积。
 */

function makeIcon(name, paths, { defW = 1.6 } = {}) {
  return {
    name,
    props: {
      size: { type: [Number, String], default: 20 },
      strokeWidth: { type: [Number, String], default: defW }
    },
    render() {
      return h('svg', {
        xmlns: 'http://www.w3.org/2000/svg',
        viewBox: '0 0 24 24',
        width: this.size,
        height: this.size,
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': this.strokeWidth,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true',
        innerHTML: paths
      })
    }
  }
}

/** 首页：村舍 + 一缕炊烟。「家」不只是房子，是有烟火的房子。 */
export const VillageHome = makeIcon(
  'VillageHome',
  `<path d="M3.5 11.2 12 4.6l8.5 6.6"/>
   <path d="M6 10.2V19h12v-8.8"/>
   <path d="M10.4 19v-4.6h3.2V19"/>
   <path d="M16.1 7.9c1.15-1.15-.75-2.05.5-3.3"/>`
)

/** 实践档案：线装册。左侧三个订线结 + 内页两行手记。 */
export const ArchiveBook = makeIcon(
  'ArchiveBook',
  `<path d="M17.5 3.5H7.2A2.7 2.7 0 0 0 4.5 6.2v11.6A2.7 2.7 0 0 0 7.2 20.5h10.3a1.7 1.7 0 0 0 1.7-1.7V5.2a1.7 1.7 0 0 0-1.7-1.7Z"/>
   <path d="M7.6 3.6v16.8"/>
   <path d="M4.6 8h3M4.6 12h3M4.6 16h3"/>
   <path d="M11.4 9h4.6M11.4 13h3.4"/>`
)

/** 组队大厅：三面小旗，一高一矮一偏——队伍不是整齐划一，是一起往前走。 */
export const TeamFlags = makeIcon(
  'TeamFlags',
  `<path d="M5 20.5V4.8"/>
   <path d="M5 5l4.6 1.7L5 8.5"/>
   <path d="M12 20.5V6.6"/>
   <path d="M12 6.8l4.8 1.7-4.8 1.8"/>
   <path d="M19 20.5V8.5"/>
   <path d="M19 8.7l3.1 1.1L19 11"/>
   <path d="M3.4 20.5h17.2"/>`
)

/** 乡约：村口告示榜。榜文两行 + 一枚落印（实心点），帖子「揭」走的意象。 */
export const VillageBoard = makeIcon(
  'VillageBoard',
  `<rect x="4.2" y="3.8" width="15.6" height="10.2" rx="1.6"/>
   <path d="M7.8 7.6h7.6M7.8 10.6h4.6"/>
   <circle cx="16.4" cy="10.9" r="1.15" fill="currentColor" stroke="none"/>
   <path d="M8 14v6.4M16 14v6.4"/>
   <path d="M5 20.4h14"/>`
)

/** 交流社区：信笺 + 火漆。信封口一枚小小的漆印——认真写下的东西值得封缄。 */
export const LetterPost = makeIcon(
  'LetterPost',
  `<rect x="3.4" y="5.8" width="17.2" height="12.6" rx="1.8"/>
   <path d="m4.6 7.4 7.4 5.6 7.4-5.6"/>
   <circle cx="12" cy="13.4" r="1.25" fill="currentColor" stroke="none"/>`
)

/** 我的：一方印。方章 + 内里「十」格 + 底下的印泥痕。人在平台留下的是印。 */
export const SealMe = makeIcon(
  'SealMe',
  `<rect x="6.2" y="4.6" width="11.6" height="11.6" rx="2.4"/>
   <path d="M12 7.8v5.2M9.4 10.4h5.2"/>
   <path d="M5 20.4h14"/>`
)

/** 立项指南：罗盘。针尖永远偏一点——方向要自己找，但工具给你。 */
export const FieldCompass = makeIcon(
  'FieldCompass',
  `<circle cx="12" cy="12" r="8.6"/>
   <path d="m15.2 8.8-1.8 4.6-4.6 1.8 1.8-4.6z"/>
   <circle cx="12" cy="12" r="0.9" fill="currentColor" stroke="none"/>`
)
