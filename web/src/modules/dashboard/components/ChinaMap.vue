<script setup>
/**
 * 全国实践地图热力图：纯 SVG 简化中国轮廓 + 省级数据点（大小=志愿者规模，颜色深浅=强度）。
 * 无第三方瓦片；移动端外层容器 overflow-x 可横滑。
 * props: provinces [{ name, teams, volunteers, hours }]
 */
import { computed } from 'vue'

const props = defineProps({
  provinces: { type: Array, default: () => [] }
})

// 省会中心经纬度（简化定位用）
const CENTERS = {
  '新疆': [85, 42], '西藏': [88.5, 31.5], '内蒙古': [111, 44], '黑龙江': [127, 47.3],
  '吉林': [126, 43.5], '辽宁': [123, 41], '北京': [116.4, 39.9], '天津': [117.2, 39.1],
  '河北': [115, 38.2], '山西': [112.3, 37.6], '山东': [118, 36.2], '河南': [113.7, 33.9],
  '陕西': [108.9, 34.9], '宁夏': [106.3, 37.3], '甘肃': [103.8, 36.1], '青海': [96, 35.6],
  '四川': [102.8, 30.6], '重庆': [107.9, 30], '湖北': [112.3, 30.6], '湖南': [111.7, 27.6],
  '贵州': [106.7, 26.6], '云南': [101.5, 25], '广西': [108.3, 23.7], '广东': [113.3, 23.4],
  '海南': [110.3, 19.3], '福建': [118.1, 26.1], '江西': [115.9, 27.6], '浙江': [120.2, 29.1],
  '安徽': [117, 31.8], '江苏': [119.4, 32.9], '上海': [121.5, 31.2], '台湾': [121, 23.7]
}

// 简化投影：经纬度 → SVG 坐标
const px = ([lon, lat]) => ({ x: (lon - 73) * 13.2, y: (54 - lat) * 15.2 })

// 简化中国轮廓折线（关键点）
const OUTLINE = [
  [73.5, 39.5], [75, 44], [78, 48.5], [83, 47], [90, 46], [96, 42.8], [104, 42],
  [110, 42.5], [112, 45.5], [117, 46.5], [121, 49.5], [127, 52.5], [131, 48], [128, 42.5],
  [124, 40], [121.5, 38], [122.5, 37], [119, 35], [120, 32], [122, 31], [120, 28],
  [118, 25.5], [115, 22.5], [111, 21.5], [108, 21.5], [105, 23], [102, 22], [99, 24],
  [97.5, 28], [92, 27.5], [88, 28], [85, 28.5], [80, 31], [78, 35], [74, 38.5]
]
const outlinePath = OUTLINE.map((p, i) => {
  const { x, y } = px(p)
  return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
}).join(' ') + ' Z'

const dots = computed(() => {
  const maxVol = Math.max(1, ...props.provinces.map((p) => p.volunteers || 0))
  const list = []
  for (const p of props.provinces) {
    const c = CENTERS[p.name]
    if (!c) continue
    const { x, y } = px(c)
    const v = p.volunteers || 0
    const t = v / maxVol
    list.push({
      name: p.name,
      x, y,
      r: 5 + 9 * Math.sqrt(t),
      opacity: 0.35 + 0.65 * t,
      label: `${p.name}：${p.teams} 支团队 / ${v} 名志愿者 / ${p.hours} 小时`
    })
  }
  return list
})
</script>

<template>
  <div class="map-scroll">
    <svg class="map" viewBox="0 0 780 560" role="img" aria-label="全国实践地图热力图">
      <path :d="outlinePath" fill="rgba(200,16,46,0.06)" stroke="var(--c-green)" stroke-width="2" stroke-linejoin="round" />
      <!-- 海南、台湾示意 -->
      <ellipse cx="488" cy="529" rx="10" ry="7" fill="rgba(200,16,46,0.06)" stroke="var(--c-green)" stroke-width="1.5" />
      <ellipse cx="627" cy="458" rx="6" ry="11" fill="rgba(200,16,46,0.06)" stroke="var(--c-green)" stroke-width="1.5" />

      <g v-if="dots.length">
        <circle
          v-for="d in dots"
          :key="d.name"
          :cx="d.x"
          :cy="d.y"
          :r="d.r"
          :opacity="d.opacity"
          class="dot"
          fill="var(--c-red)"
          :data-name="d.name"
        >
          <title>{{ d.label }}</title>
        </circle>
      </g>
      <text v-else x="390" y="280" text-anchor="middle" class="map-empty">暂无省级数据点</text>
    </svg>
  </div>
</template>

<style scoped>
.map-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; }
.map { min-width: 560px; width: 100%; height: auto; display: block; }
.dot { cursor: pointer; }
.map-empty { fill: var(--c-text-soft); font-size: 15px; }
</style>
