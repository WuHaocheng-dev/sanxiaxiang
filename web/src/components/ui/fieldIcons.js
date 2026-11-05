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

/**
 * 乡约：村口木榜 + 一支来揭的队伍旗。
 *
 * 第一版画的是一块平板告示牌（矩形 + 两行字 + 一枚印），问题有三个：
 *   ① 平板太像办公室公告栏，不像村口；
 *   ② 「等队伍来揭」这层意思完全没有——它只是个发通知的地方；
 *   ③ 榜文和印挤在一起，缩到 20px 时糊成一团。
 *
 * 改法：左边一座木榜（立柱 + 榜面 + 两行榜文 + 一枚落印），
 * 右边一支小三角队伍旗正往这边挪——「村里发榜，队伍来揭」一眼就懂。
 * 两件东西分开放，各占一边，缩到 20px 也不打架。
 */
export const VillageBoard = makeIcon(
  'VillageBoard',
  `<path d="M4.4 8.6v11.8M12.4 8.6v11.8M2.8 20.4h11.4"/>
   <path d="M3.4 8.6h10v7h-10z"/>
   <path d="M5.4 10.7h5.4M5.4 13h3.4"/>
   <circle cx="11.5" cy="13.1" r="0.95" fill="currentColor" stroke="none"/>
   <path d="M18.4 20.4V6.8"/>
   <path d="M18.4 7l3.2 1.2-3.2 1.3"/>
   <path d="M15.8 20.4h5.2"/>`
)

/**
 * 师者同行：戴斗笠的老师，带着学生并肩走在田埂上。
 *
 * 用的是 lucide 的 GraduationCap（学士帽），问题更明显：
 *   ① 学士帽是「学历」的符号，跟「陪学生下乡」没关系；
 *   ② 它是 lucide 的城市通用语，混在这套乡土线稿里像贴错了纸；
 *   ③ 跟「乡约」并列时，一边是乡音一边是洋话，平台的脸面是散的。
 *
 * 改法：左边高个子戴一顶斗笠——乡野里「带路的人」最典型的样子，
 * 右边矮个子是学生，两人并肩走在一条田埂上。
 * 「同行」二字就是两个人在同一片地上，不是一个人的独角戏。
 */
export const MentorPath = makeIcon(
  'MentorPath',
  `<path d="M5.4 6.6c0-1.3 1.3-2.2 3-2.2s3 .9 3 2.2c0 .5-1.3 1-3 1s-3-.5-3-1Z"/>
   <path d="M8.4 4.4V3.6"/>
   <circle cx="8.4" cy="8.6" r="1.3"/>
   <path d="M8.4 9.9v5.6M8.4 11.8 5.8 13.6M8.4 11.8l2.4 1.5M8.4 15.5 6.8 20M8.4 15.5l2 4"/>
   <circle cx="15.2" cy="9.8" r="1.15"/>
   <path d="M15.2 10.9v4.6M15.2 12.7l-2 1.4M15.2 12.7l2 1.3M15.2 15.5l-1.4 3.5M15.2 15.5l1.6 3.5"/>
   <path d="M3.2 20.4h17.6"/>`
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
