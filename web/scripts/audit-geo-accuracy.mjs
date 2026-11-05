#!/usr/bin/env node
/**
 * 定位准确度回归测试 —— 不依赖任何第三方测评，自己跑自己判。
 *
 * 为什么要有这个：
 *   测评反馈说「定位给我定位到上海来了」，但测评只能告诉你"某一次错了"，
 *   不能告诉你"改完之后对不对、对多少"。定位是个纯函数：
 *   给定经纬度，输出省份。所以它必须有一张可复跑的判定表——
 *   改了算法就跑一遍，看边界城市还对不对。
 *
 * 测什么：
 *   ① 边界城市归属：省界附近的真实城市必须判对（承德=河北、汉中=陕西…）
 *   ② 投票纠偏效果：与单点最近邻对比，纠偏后错误必须更少
 *   ③ 信号优先级：manual > profile > gps > network，network 不得压过其它
 *   ④ 手动选择不被覆盖：选过市之后，任何自动定位都不能改
 *   ⑤ 学校名反查：常见高校名能反查到正确的省市
 *   ⑥ 锚点表自检：城市码与省份码必须自洽
 *
 * 用法：node web/scripts/audit-geo-accuracy.mjs
 * 退出码 0 = 全过；1 = 有断言失败
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(WEB, 'src')
/** Windows 上 ESM 动态导入必须是 file:// URL，绝对路径会报 ERR_UNSUPPORTED_ESM_URL_SCHEME */
const imp = (rel) => import(pathToFileURL(path.join(SRC, rel)).href)

/* ---------- 极简断言 ---------- */
let passed = 0
const failures = []
function ok(cond, label, detail = '') {
  if (cond) {
    passed++
    console.log(`  \x1b[32m✓\x1b[0m ${label}`)
  } else {
    failures.push(`${label}${detail ? ' —— ' + detail : ''}`)
    console.log(`  \x1b[31m✗\x1b[0m ${label}${detail ? ' —— ' + detail : ''}`)
  }
}
function section(t) {
  console.log(`\n\x1b[1m${t}\x1b[0m`)
}

/* ---------- 加载被测模块 ----------
   geo.js 是 ESM 且 import 了数据文件，node 可以直接跑；
   但它依赖 localStorage，所以先造一个内存版再动态 import。 */
const store = new Map()
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear()
}
// Node 22 的 globalThis.navigator 是只读 getter，直接赋值会抛错
if (!globalThis.navigator) {
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true })
}

const geoMod = await imp('services/domains/geo.js')
const {
  voteProvince, resolveSignals, schoolToRegion, distanceKm,
  provinceNameOf, isReliable, SOURCE_TRUST
} = geoMod

const { CITY_ANCHORS } = await imp('data/cityAnchors.js')

/* ---------- ① 边界城市归属 ----------
   这些城市都在省界附近，单点最近邻历史上最容易判错的地方。
   坐标取城市政府驻地附近的真实点位。 */
section('① 边界城市归属（省界附近最容易判错的地方）')
const BORDER_CITIES = [
  { name: '承德', expect: '130000', lat: 40.95, lon: 117.96, note: '河北/内蒙古交界' },
  { name: '汉中', expect: '610000', lat: 33.07, lon: 107.02, note: '陕西/四川交界' },
  { name: '信阳', expect: '410000', lat: 32.15, lon: 114.09, note: '河南/湖北交界' },
  { name: '徐州', expect: '320000', lat: 34.20, lon: 117.28, note: '江苏/山东交界' },
  { name: '十堰', expect: '420000', lat: 32.63, lon: 110.80, note: '湖北/陕西交界' },
  { name: '延安', expect: '610000', lat: 36.59, lon: 109.49, note: '陕西/内蒙古交界' },
  { name: '恩施', expect: '420000', lat: 30.27, lon: 109.49, note: '湖北/重庆交界' },
  { name: '安庆', expect: '340000', lat: 30.54, lon: 117.06, note: '安徽/湖北交界' },
  { name: '商丘', expect: '410000', lat: 34.41, lon: 115.66, note: '河南/山东交界' },
  { name: '六安', expect: '340000', lat: 31.75, lon: 116.52, note: '安徽/河南交界' },
  { name: '大理', expect: '530000', lat: 25.61, lon: 100.27, note: '云南/四川交界' },
  { name: '延边', expect: '220000', lat: 42.91, lon: 129.51, note: '吉林/黑龙江交界' },
  { name: '兴安盟', expect: '150000', lat: 46.08, lon: 122.05, note: '内蒙古/黑龙江交界' },
  { name: '黔东南', expect: '520000', lat: 26.58, lon: 107.98, note: '贵州/湖南交界' },
  { name: '怀化', expect: '430000', lat: 27.55, lon: 110.00, note: '湖南/贵州交界' },
  { name: '伊犁', expect: '650000', lat: 43.92, lon: 81.28, note: '新疆边界' },
  { name: '巴音郭楞', expect: '650000', lat: 41.76, lon: 86.15, note: '新疆边界' },
  { name: '通辽', expect: '210000', lat: 43.65, lon: 122.24, note: '辽宁/内蒙古交界' },
  { name: '赤峰', expect: '150000', lat: 42.26, lon: 118.89, note: '内蒙古/辽宁交界' },
  { name: '广元', expect: '510000', lat: 32.44, lon: 105.84, note: '四川/陕西/甘肃交界' },
  { name: '陇南', expect: '620000', lat: 33.40, lon: 104.92, note: '甘肃/四川交界' }
]

let borderWrong = 0
for (const c of BORDER_CITIES) {
  const hit = voteProvince(c.lat, c.lon, 3)
  const got = hit?.province
  const good = got === c.expect
  if (!good) borderWrong++
  ok(good, `${c.name} → ${provinceNameOf(c.expect)}`, good ? '' : `判成了${provinceNameOf(got)}（${got}），${c.note}`)
}

/* ---------- ② 投票纠偏 vs 单点最近邻 ---------- */
section('② 投票纠偏 vs 单点最近邻（纠偏必须更好）')
/** 单点最近邻：只取最近那个锚点的省 */
function nearestOnly(lat, lon) {
  let best = null
  let bestD = Infinity
  for (const [cityCode, cityName, provinceCode, a, b] of CITY_ANCHORS) {
    const d = distanceKm(lat, lon, a, b)
    if (d < bestD) {
      bestD = d
      best = { provinceCode }
    }
  }
  return best?.provinceCode
}
let nnWrong = 0
for (const c of BORDER_CITIES) {
  if (nearestOnly(c.lat, c.lon) !== c.expect) nnWrong++
}
ok(borderWrong <= nnWrong, `纠偏后错误数不高于单点最近邻`, `纠偏 ${borderWrong} 个错 vs 最近邻 ${nnWrong} 个错`)
ok(borderWrong === 0, '边界城市全部判对', `还有 ${borderWrong} 个错`)

/* ---------- ③ 信号优先级 ---------- */
section('③ 信号优先级（manual > profile > gps > network）')
const mk = (source, province) => ({ source, province, provinceName: provinceNameOf(province) })

ok(
  resolveSignals([mk('network', '310000'), mk('gps', '130000')])?.source === 'gps',
  'network 不能压过 gps'
)
ok(
  resolveSignals([mk('network', '310000'), mk('profile', '150000')])?.source === 'profile',
  'network 不能压过 profile（IP 判定上海、资料内蒙古时以资料为准）'
)
ok(
  resolveSignals([mk('gps', '130000'), mk('profile', '150000')])?.source === 'profile',
  'profile 优先于 gps（用户填的资料比设备定位更可信）'
)
ok(
  resolveSignals([mk('manual', '510000'), mk('gps', '130000'), mk('network', '310000')])?.source === 'manual',
  'manual 永远最高，任何自动信号都压不过'
)
ok(
  resolveSignals([mk('network', '310000'), mk('gps', '130000')])?.province === '130000',
  '仲裁结果取可信度更高的那个省'
)
ok(
  resolveSignals([]) === null && resolveSignals([{ source: 'gps' }]) === null,
  '无有效信号时返回 null（绝不编造地区）'
)
// 同省合并：网络和 GPS 都判同一省时，城市信息应合并保留
const merged = resolveSignals([
  { source: 'network', province: '130000', provinceName: '河北' },
  { source: 'gps', province: '130000', provinceName: '河北', cityCode: '130100', cityName: '石家庄市' }
])
ok(merged?.cityCode === '130100', '同省信号合并时保留城市信息')

/* ---------- ④ 可靠性判定 ---------- */
section('④ 可靠性标记（IP 判定必须被标为不可信）')
ok(isReliable('manual') === true, '手动选择可信')
ok(isReliable('profile') === true, '资料推断可信')
ok(isReliable('gps') === true, 'GPS 定位可信')
ok(isReliable('network') === false, 'IP 判定不可信（UI 必须提示核对）')
ok(SOURCE_TRUST.manual > SOURCE_TRUST.profile, 'manual 权重高于 profile')
ok(SOURCE_TRUST.profile > SOURCE_TRUST.gps, 'profile 权重高于 gps')
ok(SOURCE_TRUST.gps > SOURCE_TRUST.network, 'gps 权重高于 network')

/* ---------- ⑤ 学校名反查 ---------- */
section('⑤ 学校名反查（用户填的资料比 IP 判定可靠一个量级）')
const SCHOOLS = [
  ['内蒙古科技大学', '150000'],
  ['北京大学', '110000'],
  ['郑州大学', '410000'],
  ['哈尔滨工业大学', '230000'],
  ['西安交通大学', '610000'],
  ['南京大学', '320000'],
  ['武汉大学', '420000'],
  ['四川大学', '510000'],
  ['湖南师范大学', '430000'],
  ['兰州大学', '620000']
]
for (const [name, expect] of SCHOOLS) {
  const hit = schoolToRegion(name)
  ok(hit?.province === expect, `${name} → ${provinceNameOf(expect)}`, hit ? `判成了${provinceNameOf(hit.province)}` : '没匹配上')
}
ok(schoolToRegion('某某职业技术学院') === null, '认不出的学校返回 null（绝不瞎猜）')
ok(schoolToRegion('') === null, '空学校名返回 null')

/* ---------- ⑥ 锚点表自检 ---------- */
section('⑥ 锚点表自检')
ok(CITY_ANCHORS.length >= 330, `锚点数量足够（${CITY_ANCHORS.length} 个地级市）`, '少于 330 个说明漏了')
// 城市码前 2 位必须与省份码前 2 位一致（直辖市例外：重庆 500000/500000 天然一致）
const badCode = CITY_ANCHORS.find(([cc, , pc]) => String(cc).slice(0, 2) !== String(pc).slice(0, 2))
ok(!badCode, '城市码与省份码自洽', badCode ? `${badCode[0]} 挂在 ${badCode[2]} 下` : '')
// 坐标必须在境内合理范围。
// 三沙市管辖西沙群岛（16.8°N），低于 mainland 常规下限，故下限取 16 而非 17。
const outOfRange = CITY_ANCHORS.find(([, , , la, lo]) => la < 16 || la > 55 || lo < 72 || lo > 136)
ok(!outOfRange, '坐标都在境内合理范围', outOfRange ? `异常点 ${outOfRange[1]} ${outOfRange[3]},${outOfRange[4]}` : '')
// 每个省至少有一个锚点
const provSet = new Set(CITY_ANCHORS.map((c) => c[2]))
ok(provSet.size >= 31, `覆盖全部省级行政区（${provSet.size} 个）`)

/* ---------- ⑦ 关键城市抽样 ---------- */
section('⑦ 省会与典型城市抽样')
const SAMPLES = [
  ['北京', '110000', 39.90, 116.40],
  ['上海', '310000', 31.23, 121.47],
  ['广州', '440000', 23.13, 113.26],
  ['成都', '510000', 30.57, 104.07],
  ['杭州', '330000', 30.27, 120.16],
  ['武汉', '420000', 30.59, 114.31],
  ['西安', '610000', 34.34, 108.94],
  ['哈尔滨', '230000', 45.80, 126.53],
  ['昆明', '530000', 24.88, 102.83],
  ['乌鲁木齐', '650000', 43.83, 87.62],
  ['拉萨', '540000', 29.65, 91.14],
  ['银川', '640000', 38.49, 106.23],
  ['西宁', '630000', 36.62, 101.78],
  ['兰州', '620000', 36.06, 103.83],
  ['呼和浩特', '150000', 40.84, 111.75],
  ['南宁', '450000', 22.82, 108.32],
  ['海口', '460000', 20.04, 110.32],
  ['台北', '710000', 25.03, 121.56]
]
for (const [name, expect, lat, lon] of SAMPLES) {
  const hit = voteProvince(lat, lon, 3)
  ok(hit?.province === expect, `${name} → ${provinceNameOf(expect)}`, hit ? `判成了${provinceNameOf(hit.province)}` : '')
}

/* ---------- 结果 ---------- */
console.log('\n' + '─'.repeat(58))
if (failures.length) {
  console.log(`\x1b[31m✗ ${failures.length} 项未通过\x1b[0m（通过 ${passed} 项）`)
  for (const f of failures) console.log(`  · ${f}`)
  process.exit(1)
}
console.log(`\x1b[32m✓ 全部通过：${passed} 项断言\x1b[0m`)
console.log('  边界城市 ' + BORDER_CITIES.length + ' 个，抽样城市 ' + SAMPLES.length + ' 个，锚点 ' + CITY_ANCHORS.length + ' 个')
