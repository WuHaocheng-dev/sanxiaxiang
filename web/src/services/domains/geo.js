/**
 * 定位判定核心 —— 把「一个经纬度」变成「一个省 + 一个市」。
 *
 * 测评里那句「定位给我定位到上海了」，根因不在代码，在数据源：
 *   Cloudflare 的 IP 库对中国运营商的出口 IP 判定极不可靠——
 *   同一个省的用户，大量被标成上海/北京（运营商骨干出口集中在这儿）。
 *   而旧逻辑把 IP 判定当成「用户所在地」，直接拿来算推荐。
 *
 * 这个模块确立的规矩：
 *   1. **信号分级**，不同可信度的信号不能平权：
 *        manual  用户自己选的（省→市）      —— 最高，永远不被自动覆盖
 *        profile 平台已知信息（学校所在城市）—— 次高，来自用户注册资料
 *        gps     设备定位（真经纬度）        —— 真实但精度看硬件
 *        network IP 粗判（CF 边缘）         —— 最低，仅作兜底
 *      可信度低的结果**不能**静默覆盖可信度高���结果。
 *   2. **IP 判定永远带 confidence 标记**，UI 必须提示「网络定位可能不准」，
 *      并常驻「不是这里？改一下」。
 *   3. **经纬度不出设备**：换算全在本地完成，服务端只拿到省/市名。
 *
 * 投票纠偏（为什么最近邻还不够）：
 *   最近邻在省界会翻车——用户站在两省交界，最近的锚点可能属于邻省，
 *   于是「明明在河南，定位到河北」。这里改成取最近的 3 个地级市锚点，
 *   按距离衰减投票（1/d²），哪个省的总票高就是哪个省。
 *   3 个锚点里通常有 2 个在本省，跨界才判错——比单点最近邻稳得多。
 */

import { CITY_ANCHORS } from '../../data/cityAnchors.js'
import { cityInfo, citiesOfProvince, findProvinceCode } from '../../data/cities.js'

/* ---------------- 几何 ---------------- */

const R = 6371 // 地球半径 km
const rad = (d) => (d * Math.PI) / 180

/** Haversine 球面距离（km） */
export function distanceKm(lat1, lon1, lat2, lon2) {
  const dLat = rad(lat2 - lat1)
  const dLon = rad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)))
}

/* ---------------- 信号分级 ---------------- */

/**
 * 信号可信度。数字越大越可信，用于比较两个信号谁该生效。
 * manual   —— 用户亲手选的，任何自动逻辑都不得覆盖
 * profile —— 平台已有的用户资料（学校所在地），用户自己填的
 * gps     —— 设备定位，真经纬度，但硬件精度参差
 * network —— IP 粗判，中国运营商出口 IP 判定极不可靠，只做兜底
 */
export const SOURCE_TRUST = {
  manual: 100,
  profile: 80,
  gps: 60,
  network: 20
}

/** 省级码（6 位）→ 省级码前 2 位 */
const p2 = (code) => String(code || '').replace(/\D/g, '').slice(0, 2)

/* ---------------- 最近邻 + 投票 ---------------- */

/**
 * 找到最近的 3 个地级市锚点。
 * @returns {Array<{cityCode,cityName,provinceCode,lat,lon,d}>} 按距离升序
 */
export function nearestAnchors(lat, lon, k = 3) {
  const list = []
  for (const [cityCode, cityName, provinceCode, a, b] of CITY_ANCHORS) {
    const d = distanceKm(lat, lon, a, b)
    // 插入排序维护 k 个最小（k 很小，O(nk) 完全够用）
    list.push({ cityCode, cityName, provinceCode, lat: a, lon: b, d })
    list.sort((x, y) => x.d - y.d)
    if (list.length > k) list.pop()
  }
  return list
}

/**
 * 投票纠偏：取最近 k 个锚点，按 1/d² 加权投票选省。
 *
 * 为什么不直接用最近的那个：
 *   省界附近的最近锚点可能属于邻省。单点最近邻在承德（河北/内蒙古边界）、
 *   汉中（陕西/四川边界）、信阳（河南/湖北边界）这类地方必错。
 *   3 点加权投票后，只要 3 个里有 2 个在本省，结论就是稳的。
 *
 * 权重用 1/d² 而不是 1/d：距离近的锚点应该话语权更大，
 * 1/d² 让「就在脚下」的城市压过「隔了两百公里」的邻居。
 */
export function voteProvince(lat, lon, k = 3) {
  const anchors = nearestAnchors(lat, lon, k)
  if (!anchors.length) return null

  const score = new Map()
  for (const a of anchors) {
    // d 不会为 0（锚点是城市驻地，用户不会正好站在市政府门口），
    // 但仍兜一层下限，防止极端情况下除零。
    const w = 1 / Math.max(a.d, 1) ** 2
    score.set(a.provinceCode, (score.get(a.provinceCode) || 0) + w)
  }

  let bestProv = ''
  let bestW = -1
  for (const [prov, w] of score) {
    if (w > bestW) {
      bestW = w
      bestProv = prov
    }
  }

  // 置信度：最高省票重占总票重的比例。
  // 0.5 = 两省票重几乎一样（用户正好在边界上），此时结论不可靠，UI 应提示用户确认。
  const total = [...score.values()].reduce((a, b) => a + b, 0)
  const confidence = total > 0 ? bestW / total : 0

  // 城市取「最近的那个」：省是投票出来的，市是距离最近的——
  // 两者分开判定，因为投票解决边界、距离解决「你在这个市的哪一块」。
  const nearest = anchors[0]

  return {
    province: bestProv,
    provinceName: provinceNameOf(bestProv),
    cityCode: nearest.cityCode,
    cityName: nearest.cityName,
    confidence,
    distanceKm: Math.round(nearest.d),
    // 三个候选都列出来，便于 UI 解释「为什么判定为这个省」
    candidates: anchors.map((a) => ({
      cityName: a.cityName,
      province: a.provinceCode,
      distanceKm: Math.round(a.d)
    }))
  }
}

/* ---------------- 名称反查 ---------------- */

const PROVINCE_NAMES = {
  110000: '北京', 120000: '天津', 130000: '河北', 140000: '山西', 150000: '内蒙古',
  210000: '辽宁', 220000: '吉林', 230000: '黑龙江', 310000: '上海', 320000: '江苏',
  330000: '浙江', 340000: '安徽', 350000: '福建', 360000: '江西', 370000: '山东',
  410000: '河南', 420000: '湖北', 430000: '湖南', 440000: '广东', 450000: '广西',
  460000: '海南', 500000: '重庆', 510000: '四川', 520000: '贵州', 530000: '云南',
  540000: '西藏', 610000: '陕西', 620000: '甘肃', 630000: '青海', 640000: '宁夏',
  650000: '新疆', 710000: '中国台湾', 810000: '中国香港', 820000: '中国澳门'
}

/** 省级码 → 省名（短名） */
export function provinceNameOf(code) {
  return PROVINCE_NAMES[String(code || '')] || ''
}

/**
 * 省级码 → 省名（全称，如「内蒙古自治区」）。
 * 学校名里常写全称（「内蒙古农业大学」），短名匹配不上时用这个。
 */
const PROVINCE_FULL = {
  110000: '北京市', 120000: '天津市', 130000: '河北省', 140000: '山西省',
  150000: '内蒙古自治区', 210000: '辽宁省', 220000: '吉林省', 230000: '黑龙江省',
  310000: '上海市', 320000: '江苏省', 330000: '浙江省', 340000: '安徽省',
  350000: '福建省', 360000: '江西省', 370000: '山东省', 410000: '河南省',
  420000: '湖北省', 430000: '湖南省', 440000: '广东省', 450000: '广西壮族自治区',
  460000: '海南省', 500000: '重庆市', 510000: '四川省', 520000: '贵州省',
  530000: '云南省', 540000: '西藏自治区', 610000: '陕西省', 620000: '甘肃省',
  630000: '青海省', 640000: '宁夏回族自治区', 650000: '新疆维吾尔自治区',
  710000: '台湾省', 810000: '香港特别行政区', 820000: '澳门特别行政区'
}

/** 地级市码 → 省名（短名） */
export function provinceNameOfCity(cityCode) {
  const info = cityInfo(cityCode)
  if (!info) return ''
  return provinceNameOf(info.provinceCode)
}

/* ---------------- 学校 → 城市 ---------------- */

/**
 * 从学校名反查所在城市与省份。
 *
 * 为什么需要它：这是**用户自己填的**信息，比 IP 判定可靠一个量级。
 * 平台是三下乡交流平台，学生填了「内蒙古科技大学」，那他的实践地大概率在内蒙古。
 *
 * 两级匹配（长的先试，避免短名误伤）：
 *   ① 校名含**城市名** → 直接命中（北京大学→北京、郑州大学→郑州）
 *   ② 校名含**省名** → 命中省份（「四川大学」→「四川」，
 *      这类校名不含城市名，但省名在里面）
 * 两条都撞不上就返回 null——绝不瞎猜。
 */
export function schoolToRegion(school) {
  const name = String(school || '').trim()
  if (name.length < 2) return null

  // ① 城市名匹配：长名优先（「巴彦淖尔市」要在「巴彦淖尔」之前命中，
  //    否则短名可能先匹配上别的东西）
  const cityHits = []
  for (const [cityCode, cityName, provinceCode] of CITY_ANCHORS) {
    const short = cityName.replace(/(市|地区|盟|自治州|林区|特别行政区)$/, '')
    if (!short || short.length < 2) continue
    if (name.includes(cityName)) {
      cityHits.push({ cityCode, cityName, provinceCode, len: cityName.length, exact: true })
    } else if (name.includes(short)) {
      cityHits.push({ cityCode, cityName, provinceCode, len: short.length, exact: false })
    }
  }
  if (cityHits.length) {
    cityHits.sort((a, b) => (b.exact - a.exact) || (b.len - a.len))
    const hit = cityHits[0]
    return {
      province: hit.provinceCode,
      provinceName: provinceNameOf(hit.provinceCode),
      cityCode: hit.cityCode,
      cityName: hit.cityName
    }
  }

  // ② 省名匹配：「四川大学」「湖南师范大学」这类校名没有城市名，但有省名
  //    两种写法都要认：全称（内蒙古农业大学）与短名（四川大学）
  for (const [code, full] of Object.entries(PROVINCE_FULL)) {
    const short = PROVINCE_NAMES[code] || ''
    if (!short) continue
    const hitProvince = name.includes(full) || name.includes(short)
    if (!hitProvince) continue
    return {
      province: code,
      provinceName: short,
      cityCode: '',
      cityName: ''
    }
  }
  return null
}

/* ---------------- 信号仲裁 ---------------- */

/**
 * 在多个定位信号里选出应该生效的那个。
 *
 * 规则（按优先级）：
 *   1. manual 永远赢——用户自己选的，任何自动逻辑都不得覆盖
 *   2. 同级比较可信度：profile > gps > network
 *   3. 若两个信号指向**同一个省**，合并它们（取可信度更高的作来源，
 *      但保留城市信息），这样「学校在河北」和「IP 判河北」不会互相打架
 *
 * @param {Array<{source:string, province?:string, cityCode?:string, ...}>} signals
 */
export function resolveSignals(signals) {
  const valid = (signals || []).filter(
    (s) => s && s.source && s.province && PROVINCE_NAMES[s.province]
  )
  if (!valid.length) return null

  // ① manual 直接胜出
  const manual = valid.find((s) => s.source === 'manual')
  if (manual) return { ...manual, trust: SOURCE_TRUST.manual }

  // ② 剩余按可信度排序
  const sorted = [...valid].sort(
    (a, b) => (SOURCE_TRUST[b.source] ?? 0) - (SOURCE_TRUST[a.source] ?? 0)
  )
  const top = sorted[0]

  // ③ 同省合并：城市信息以可信度高的为准，低的补齐缺失字段
  const sameProv = sorted.filter((s) => s.province === top.province)
  if (sameProv.length > 1) {
    const merged = { ...top }
    for (const s of sameProv) {
      if (!merged.cityCode && s.cityCode) {
        merged.cityCode = s.cityCode
        merged.cityName = s.cityName
      }
    }
    merged.confirmedBy = sameProv.map((s) => s.source)
    return { ...merged, trust: SOURCE_TRUST[top.source] ?? 0 }
  }

  return { ...top, trust: SOURCE_TRUST[top.source] ?? 0 }
}

/**
 * 来源可信度是否「足够展示为用户所在地」。
 * network 来源（IP 粗判）不够——必须提示用户可能不准。
 */
export function isReliable(source) {
  return (SOURCE_TRUST[source] ?? 0) >= SOURCE_TRUST.gps
}

/**
 * 省份列表（用于手动选择），从锚点表派生，保证与定位表一致。
 */
export function provinceList() {
  const seen = new Map()
  for (const [, , provinceCode] of CITY_ANCHORS) {
    if (!seen.has(provinceCode)) seen.set(provinceCode, provinceNameOf(provinceCode))
  }
  return [...seen.entries()].map(([code, name]) => ({ code, name }))
}

/**
 * 某省下的地级市（用于手动选择），与 cities.js 同源。
 */
export function citiesInProvince(provinceCode) {
  return citiesOfProvince(provinceCode)
}

/** 兼容旧数据：文本省名 → 省级码 */
export { findProvinceCode }
