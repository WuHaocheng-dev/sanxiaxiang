/**
 * 个性化推荐引擎（纯本地 · 隐私优先）
 *
 * 设计原则（与「世界一流安全体系」一致）：
 *   1. **位置永不出设备**。`navigator.geolocation` 只在浏览器内换算成省级代码，
 *      县市级与经纬度既不落 localStorage、也不发往服务端。服务端只看到「省份代码」这一个粗粒度标签。
 *   2. **画像本地可导出、可清空**。所有行为权重存在 localStorage 单键内，用户一键清除即遗忘。
 *   3. **不做黑箱信息流**。推荐只在明确的「为你推荐 / 你附近」区块出现，
 *      主列表一律按时间倒序——用户永远知道什么是编辑排序、什么是算法排序。
 *   4. **可解释**。每条推荐都带 reason 文案，用户看得到「为什么推给我」。
 *
 * 打分模型（满分 100）：
 *   地区 40（同省 40 / 邻省 18 / 其他 0，用户未授权定位时该项按主题权重回填）
 *   主题 30（命中兴趣标签数 / 总标签数）
 *   时效 20（指数衰减，30 天半衰）
 *   热度 10（热度分对数归一）
 *   多样性 -0~15（同一作者/同一学校连续出现时递减，避免刷屏）
 */

const LS_PROFILE = 'rec:profile' // { interests:[], province, school, role }
const LS_EVENTS = 'rec:events' // [{ t, kind, theme, province, school, authorId }]
const LS_GEO = 'rec:geo' // { province, provinceName, source, ts }
const LS_HOME_CITY = 'rec:home-city' // { code, name, provinceCode, ts } 手动选的城市，非 GPS
const MAX_EVENTS = 200
const HALF_LIFE_DAYS = 30

/* ---------------- 经纬度→省份：地级市锚点最近邻 ----------------
   2026-11-03 从 31 个省质心升级为 ~340 个地级市锚点（src/data/geoAnchors.js）：
   质心最近邻在省界城市必然算错（承德→内蒙古、汉中→四川、信阳→湖北），
   地级市锚点的城市间距 ~100km，边界判定几乎不再出错。
   仍只是「你附近」区块的粗粒度判定，不做精确地理围栏；
   行政区划真值仍以 src/data/regions.json 为准。 */
import { PROVINCE_ANCHORS as PROVINCE_CENTROIDS } from '../../data/geoAnchors.js'
import { cityInfo, findCityByName, findProvinceCode, provinceCodeOf } from '../../data/cities.js'

/* 邻省表：用于「邻省 +18」的次优匹配（手工维护，覆盖主要相邻关系） */
const NEIGHBORS = {
  11: [13, 12], 12: [11, 13], 13: [11, 12, 14, 15, 21, 37, 41],
  14: [13, 15, 41, 61, 51], 15: [13, 14, 21, 22, 23, 62, 64],
  21: [13, 15, 22], 22: [15, 21, 23], 23: [15, 22],
  31: [32, 33], 32: [31, 33, 34, 37, 41], 33: [31, 32, 34, 35, 36],
  34: [32, 33, 36, 41, 42, 43], 35: [33, 34, 36, 44], 36: [33, 34, 35, 42, 43, 44],
  37: [13, 32, 34, 41], 41: [13, 14, 32, 34, 37, 42, 61], 42: [34, 36, 41, 43, 50, 51],
  43: [34, 36, 42, 44, 45, 50], 44: [35, 36, 43, 45, 46], 45: [43, 44, 46, 51, 52, 53],
  46: [44, 45], 50: [42, 43, 51, 52, 53], 51: [14, 42, 43, 45, 50, 52, 53, 54, 62, 63],
  52: [45, 50, 51, 53, 54], 53: [45, 50, 51, 52, 54],
  54: [51, 52, 53, 62, 63, 65], 61: [14, 41, 51, 62, 63, 64],
  62: [15, 51, 54, 61, 63, 64, 65], 63: [51, 54, 61, 62, 65],
  64: [15, 61, 62], 65: [54, 62, 63]
}

const norm2 = (v) => String(v ?? '').replace(/\D/g, '').slice(0, 2)
const readJSON = (k, fallback) => {
  try {
    const v = JSON.parse(localStorage.getItem(k) || 'null')
    return v ?? fallback
  } catch {
    return fallback
  }
}
const writeJSON = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch { /* 隐私模式 / 配额满：静默降级，推荐退化为时间序 */ }
}

/* ---------------- 画像 ---------------- */

export function getProfile() {
  const p = readJSON(LS_PROFILE, {})
  return {
    interests: Array.isArray(p.interests) ? p.interests : [],
    province: norm2(p.province),
    provinceName: p.provinceName || '',
    school: p.school || '',
    role: p.role || ''
  }
}

/** 资料补全 / 个人中心更新画像时调用（只存粗粒度） */
export function setProfile(patch = {}) {
  const next = { ...getProfile(), ...patch }
  if (patch.province) next.province = norm2(patch.province)
  writeJSON(LS_PROFILE, next)
  return next
}

/* ---------------- 行为学习 ---------------- */

/**
 * 记录一次行为。权重：浏览 1 / 点赞 3 / 收藏 4 / 评论 4 / 发帖 6 / 跳过 -2
 * 只保留最近 MAX_EVENTS 条，超出即淘汰最旧的——天然实现「兴趣随时间漂移」。
 */
export function learn(kind, meta = {}) {
  const W = { view: 1, like: 3, collect: 4, reply: 4, post: 6, skip: -2, hide: -3 }
  const w = W[kind]
  if (!w) return
  const events = readJSON(LS_EVENTS, [])
  events.push({
    t: Date.now(),
    w,
    theme: meta.theme || '',
    province: norm2(meta.province || meta.province_code),
    school: meta.school || '',
    authorId: meta.authorId || meta.author_id || '',
    category: meta.category || ''
  })
  writeJSON(LS_EVENTS, events.slice(-MAX_EVENTS))
}

/** 由行为事件反推兴趣权重（含时间衰减），返回 { themeWeights, provinceWeights, schoolWeights } */
function behaviorWeights() {
  const now = Date.now()
  const theme = {}
  const province = {}
  const school = {}
  const author = {}
  for (const e of readJSON(LS_EVENTS, [])) {
    const age = (now - (e.t || now)) / 86400000
    const decay = Math.pow(0.5, age / HALF_LIFE_DAYS)
    const w = (e.w || 0) * decay
    if (w === 0) continue
    if (e.theme) theme[e.theme] = (theme[e.theme] || 0) + w
    if (e.province) province[e.province] = (province[e.province] || 0) + w
    if (e.school) school[e.school] = (school[e.school] || 0) + w * 0.4
    if (e.authorId) author[e.authorId] = (author[e.authorId] || 0) + w * 0.3
  }
  return { theme, province, school, author }
}

/* ---------------- 定位 ---------------- */

/**
 * 请求定位 → 换算省级代码。
 *
 * 三级降级，任何一步失败都不报错、只往下走：
 *   ① GPS / 系统定位（navigator.geolocation）—— 最准，但国内桌面浏览器依赖 Google 服务，经常直接超时
 *   ② 边缘粗定位（/api/geo，Cloudflare 按请求来源换算到省）—— 覆盖 ① 失败的全部场景
 *   ③ 返回 null，由调用方引导「手动选省」
 * 无论哪一级，最终只保留省份，不存经纬度。
 *
 * 手动优先：用户自己选过的省一律不再被自动定位覆盖（测评反馈「给我定位到上海了」——
 * 运营商出口 IP 常落在上海/北京，网络判定天生会漂，用户的选择比它可信）。
 * 只有显式 force:true（用户点了「重新定位」）才重新问一次。
 */
export async function requestGeo(timeoutMs = 6000, opt = {}) {
  const force = opt?.force === true
  const cur = getGeo()
  if (!force && cur?.source === 'manual') return cur
  const gps = await gpsOnce(timeoutMs)
  if (gps) return gps
  const net = await networkGeo(force)
  if (net) return net
  return null
}

/** ① 系统定位：成功则写缓存，失败/超时/拒绝一律返回 null */
function gpsOnce(timeoutMs = 6000) {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(null)
  return new Promise((resolve) => {
    let settled = false
    const done = (v) => {
      if (settled) return
      settled = true
      resolve(v)
    }
    // 浏览器自己也有 timeout，但部分 WebView 不遵守，这里再加一道保险
    setTimeout(() => done(null), timeoutMs + 500)
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const { latitude, longitude } = pos.coords || {}
          if (typeof latitude !== 'number' || typeof longitude !== 'number') return done(null)
          let best = null
          let bestD = Infinity
          for (const [code, name, la, lo] of PROVINCE_CENTROIDS) {
            // 平面近似：纬度差按 111km/度，经度差按 111km×cos(纬度)
            const dx = (longitude - lo) * 111 * Math.cos((latitude * Math.PI) / 180)
            const dy = (latitude - la) * 111
            const d = dx * dx + dy * dy
            if (d < bestD) {
              bestD = d
              best = { code, name }
            }
          }
          if (!best) return done(null)
          const geo = { province: norm2(best.code), provinceName: best.name, source: 'gps', ts: Date.now() }
          writeJSON(LS_GEO, geo)
          done(geo)
        },
        () => done(null),
        { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 600000 }
      )
    } catch {
      done(null)
    }
  })
}

/**
 * ② 边缘粗定位：只问「我这个省」，请求体不带任何参数，服务端不落 IP。
 * 失败（离线 / 本地 dev / 境外）静默返回 null。
 */
async function networkGeo(force = false) {
  // 用户手动选过就不再用网络判定覆盖（见 requestGeo 的说明）
  if (!force && getGeo()?.source === 'manual') return null
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 4000)
    const res = await fetch('/api/geo', { signal: ctrl.signal, headers: { accept: 'application/json' } })
    clearTimeout(timer)
    if (!res.ok) return null
    const data = await res.json()
    if (!data?.ok || !data.provinceName) return null
    const geo = {
      province: norm2(data.province || ''),
      provinceName: data.provinceName,
      source: 'network',
      ts: Date.now()
    }
    writeJSON(LS_GEO, geo)
    return geo
  } catch {
    return null
  }
}

export function getGeo() {
  const g = readJSON(LS_GEO, null)
  // 7 天过期：用户可能已经离开实践地
  if (g && Date.now() - (g.ts || 0) > 7 * 86400000) return null
  return g
}

export function setManualProvince(code, name) {
  const geo = { province: norm2(code), provinceName: name || '', source: 'manual', ts: Date.now() }
  writeJSON(LS_GEO, geo)
  return geo
}

export function clearGeo() {
  try {
    localStorage.removeItem(LS_GEO)
  } catch { /* ignore */ }
}

/* ---------------- 我所在的城市（组队阶段） ----------------
   组队不需要精确坐标：用户手动选一个城市，存在本地，用于「同城队伍优先」。
   和 GPS 省份分开存，避免「定位到省」把用户明确选的城市覆盖掉。 */
export function getHomeCity() {
  const c = readJSON(LS_HOME_CITY, null)
  if (!c?.code) return null
  const info = cityInfo(c.code)
  if (!info) return null
  return {
    code: info.code,
    name: info.name,
    short: info.short,
    provinceCode: info.provinceCode,
    provinceName: c.provinceName || '',
    ts: c.ts || 0
  }
}

export function setHomeCity(code) {
  const info = cityInfo(code)
  if (!info) return null
  const city = {
    code: info.code,
    name: info.name,
    provinceCode: info.provinceCode,
    provinceName: '',
    ts: Date.now()
  }
  writeJSON(LS_HOME_CITY, city)
  return { ...city, short: info.short }
}

export function clearHomeCity() {
  try {
    localStorage.removeItem(LS_HOME_CITY)
  } catch { /* ignore */ }
}

/* ---------------- 打分 ---------------- */

function freshnessScore(ts) {
  if (!ts) return 0
  const days = (Date.now() - new Date(ts).getTime()) / 86400000
  if (!isFinite(days) || days < 0) return 20
  return 20 * Math.pow(0.5, days / HALF_LIFE_DAYS)
}

function heatScore(heat, maxHeat) {
  if (!heat || !maxHeat) return 0
  return 10 * Math.min(1, Math.log1p(heat) / Math.log1p(maxHeat))
}

/**
 * 为一批内容打分并排序。
 * @param {Array} items 已归一化的内容（posts / practices 均可，字段缺失自动降级）
 * @param {{ limit?:number, geoFirst?:boolean }} opt
 * @returns {Array} 每项附加 _score 与 _reason
 */
export function rank(items, opt = {}) {
  const list = Array.isArray(items) ? items.filter(Boolean) : []
  if (!list.length) return []
  const profile = getProfile()
  const bw = behaviorWeights()
  const geo = getGeo()
  const userProvince = profile.province || geo?.province || ''
  const interests = new Set([...profile.interests, ...Object.keys(bw.theme)])

  const maxHeat = Math.max(...list.map((i) => Number(i.heat || i.views || 0) || 0), 1)

  const scored = list.map((item) => {
    const itemProvince = norm2(item.province || item.province_code || item.region_code)
    const theme = item.theme || item.category || ''
    const school = item.school || item.teamName || ''

    // ① 地区 40
    let geoScore = 0
    let geoReason = ''
    if (userProvince && itemProvince) {
      if (itemProvince === userProvince) {
        geoScore = 40
        geoReason = `与你所在的${geo?.provinceName || profile.provinceName || '地区'}相同`
      } else if ((NEIGHBORS[Number(userProvince)] || []).includes(Number(itemProvince))) {
        geoScore = 18
        geoReason = '在邻近省份'
      }
    } else if (itemProvince && bw.province[itemProvince]) {
      geoScore = Math.min(30, 10 + bw.province[itemProvince] * 2)
      geoReason = '你常看这个地区'
    }

    // ② 主题 30
    let themeScore = 0
    if (theme) {
      if (interests.has(theme)) themeScore += 20
      themeScore += Math.min(10, Math.abs(bw.theme[theme] || 0) * 1.2)
    }
    // 负权重（skip/hide）直接压制
    if ((bw.theme[theme] || 0) < 0) themeScore = Math.min(themeScore, -10)
    if ((bw.school[school] || 0) < 0) themeScore -= 5

    // ③ 时效 20
    const fresh = freshnessScore(item.date || item.created_at || item.createdAt)

    // ④ 热度 10
    const hot = heatScore(Number(item.heat || item.views || 0), maxHeat)

    // ⑤ 多样性抑制：同作者/同学校重复出现时递减
    const seen = Math.abs(bw.author[item.author_id || item.authorId || ''] || 0)
    const diversity = seen > 6 ? -15 : seen > 3 ? -7 : 0

    const score = geoScore + themeScore + fresh + hot + diversity
    const reasons = []
    if (geoReason) reasons.push(geoReason)
    if (themeScore >= 20) reasons.push(`匹配你关注的「${theme}」`)
    if (fresh >= 12) reasons.push('近期发布')
    if (hot >= 7) reasons.push('热度较高')
    if (!reasons.length) reasons.push('来自全国实践动态')

    return { ...item, _score: Math.round(score * 10) / 10, _reason: reasons.join(' · ') }
  })

  scored.sort((a, b) => b._score - a._score)
  return typeof opt.limit === 'number' ? scored.slice(0, opt.limit) : scored
}

/**
 * 「你附近正在发生」——只保留与定位省份相关（同省优先、邻省次之）的内容。
 * 未授权定位时返回 null，由调用方展示「开启定位 / 手动选省」引导，绝不编造地区。
 */
export function nearby(items, opt = {}) {
  const geo = getGeo()
  const profile = getProfile()
  const province = geo?.province || profile.province
  if (!province) return null
  const near = new Set([Number(province), ...(NEIGHBORS[Number(province)] || [])])
  const list = (Array.isArray(items) ? items : []).filter((i) =>
    near.has(Number(norm2(i.province || i.province_code || i.region_code)))
  )
  return {
    province,
    provinceName: geo?.provinceName || profile.provinceName || '',
    source: geo?.source || 'profile',
    items: rank(list, { limit: opt.limit || 6 })
  }
}

/**
 * 「同城 / 就近队伍」——组队阶段用城市码排序，不依赖用户经纬度。
 *
 * 排序权重：
 *   同实践城市 100 > 队伍常驻你的城市 92 > 同省 45 > 邻省 12 > 其他 0
 * 用户没选城市时退回 GPS/画像的省份；两者都没有就返回 null，让调用方引导选择。
 * 旧队伍没有城市码时，用 province/city 文本反推一次，保证存量数据也能参与排序。
 */
function teamCityCodes(t) {
  const practiceCode =
    String(t.practiceCityCode || '') ||
    (findCityByName(t.city || '', t.provinceCode || '')?.code || '')
  const homeCode = String(t.homeCityCode || '')
  return { practiceCode, homeCode }
}

export function nearbyTeams(teams, opt = {}) {
  const manual = getHomeCity()
  const geo = getGeo()
  const profile = getProfile()
  const cityCode = String(opt.cityCode || manual?.code || '')
  const city = cityInfo(cityCode)
  const provinceCode =
    String(opt.provinceCode || '') ||
    city?.provinceCode ||
    (geo?.province ? `${geo.province}0000` : '') ||
    (profile.province ? `${profile.province}0000` : '')
  if (!cityCode && !provinceCode) return null

  const p2 = provinceCode.slice(0, 2)
  const nearProvinces = new Set([
    p2,
    ...(NEIGHBORS[Number(p2)] || []).map((n) => String(n).padStart(2, '0'))
  ])

  const scored = (Array.isArray(teams) ? teams : []).filter(Boolean).map((t) => {
    const cities = teamCityCodes(t)
    const teamProvince =
      String(t.provinceCode || '') ||
      provinceCodeOf(cities.practiceCode) ||
      provinceCodeOf(cities.homeCode) ||
      findProvinceCode(t.province || '')
    let score = 0
    let reason = ''
    if (cityCode && cities.practiceCode === cityCode) {
      score = 100
      reason = '与你同城实践'
    } else if (cityCode && cities.homeCode === cityCode) {
      score = 92
      reason = '队伍就在你的城市'
    } else if (provinceCode && teamProvince === provinceCode) {
      score = 45
      reason = '同省队伍'
    } else if (provinceCode && nearProvinces.has(teamProvince.slice(0, 2))) {
      score = 12
      reason = '邻近省份'
    }
    return { ...t, _distanceScore: score, _reason: reason || '来自全国组队大厅' }
  })

  scored.sort(
    (a, b) =>
      b._distanceScore - a._distanceScore ||
      (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) ||
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  )

  return {
    cityCode: cityCode || '',
    cityName: city?.short || '',
    provinceCode,
    provinceName: geo?.provinceName || profile.provinceName || '',
    source: cityCode ? 'manual' : (geo?.source || 'profile'),
    items: typeof opt.limit === 'number' ? scored.slice(0, opt.limit) : scored
  }
}

/** 热门（兜底推荐位）：无画像、无定位时也能给出有说服力的排序 */
export function trending(items, opt = {}) {
  const list = Array.isArray(items) ? items.filter(Boolean) : []
  const maxHeat = Math.max(...list.map((i) => Number(i.heat || i.views || 0) || 0), 1)
  return list
    .map((i) => ({
      ...i,
      _score: Math.round((heatScore(Number(i.heat || i.views || 0), maxHeat) + freshnessScore(i.date || i.created_at)) * 10) / 10
    }))
    .sort((a, b) => b._score - a._score)
    .slice(0, opt.limit || 6)
}

/** 用户数据主权：一键清空画像与行为（设置页「清除个性化推荐」调用） */
export function forgetMe() {
  try {
    localStorage.removeItem(LS_PROFILE)
    localStorage.removeItem(LS_EVENTS)
    localStorage.removeItem(LS_GEO)
    localStorage.removeItem(LS_HOME_CITY)
  } catch { /* ignore */ }
}

/** 导出我的数据（合规：用户可带走自己的画像与行为） */
export function exportMyData() {
  return {
    profile: getProfile(),
    geo: getGeo(),
    homeCity: getHomeCity(),
    events: readJSON(LS_EVENTS, []),
    exportedAt: new Date().toISOString()
  }
}

/** 领域聚合器（services/api.js 的 import.meta.glob）要求的默认导出 */
export default {
  getRecommendProfile: getProfile,
  setRecommendProfile: setProfile,
  learnPreference: learn,
  requestGeoLocation: requestGeo,
  getGeoLocation: getGeo,
  setManualProvince,
  clearGeoLocation: clearGeo,
  rankForYou: rank,
  recommendNearby: nearby,
  recommendNearbyTeams: nearbyTeams,
  getMyCity: getHomeCity,
  setMyCity: setHomeCity,
  clearMyCity: clearHomeCity,
  recommendTrending: trending,
  forgetRecommendation: forgetMe,
  exportRecommendationData: exportMyData
}
