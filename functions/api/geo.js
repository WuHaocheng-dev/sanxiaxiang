/**
 * GET /api/geo —— 边缘粗定位（只在 GPS 不可用时兜底）
 *
 * 为什么需要它：
 *   浏览器的 navigator.geolocation 在国内非常不可靠 —— Chrome 桌面版依赖 Google 的
 *   定位服务（被墙，必定超时），部分安卓 WebView 没给定位权限，直接返回错误。
 *   于是同一份代码「我这儿能用、别人那儿不能用」。
 *
 * 为什么不用第三方 IP 定位（高德/腾讯/ipapi）：
 *   那等于把每个访客的 IP 送给第三方广告商。这里直接用 Cloudflare 边缘自带的
 *   request.cf.latitude / longitude（请求已经过 CF，不额外泄露），在边缘换算成省级，
 *   返回给前端的只有一个省份名。IP 不落库、不写日志。
 *
 * 隐私边界：只到省级；不返回经纬度，不返回城市名以外的任何信息。
 */

/** 省质心（与前端 recommend.js 同一张表，用于「最近质心 = 所在省」） */
const CENTROIDS = [
  ['110000', '北京', 39.9, 116.4], ['120000', '天津', 39.1, 117.2],
  ['130000', '河北', 38.9, 115.5], ['140000', '山西', 37.6, 112.3],
  ['150000', '内蒙古', 42.0, 111.7], ['210000', '辽宁', 41.5, 122.6],
  ['220000', '吉林', 43.7, 126.2], ['230000', '黑龙江', 45.8, 126.6],
  ['310000', '上海', 31.2, 121.5], ['320000', '江苏', 32.6, 119.5],
  ['330000', '浙江', 29.2, 120.2], ['340000', '安徽', 31.8, 117.3],
  ['350000', '福建', 26.1, 118.3], ['360000', '江西', 27.6, 115.9],
  ['370000', '山东', 36.4, 118.0], ['410000', '河南', 34.0, 113.6],
  ['420000', '湖北', 30.9, 112.3], ['430000', '湖南', 27.9, 112.0],
  ['440000', '广东', 23.4, 113.4], ['450000', '广西', 22.8, 108.6],
  ['460000', '海南', 19.5, 109.7], ['500000', '重庆', 29.6, 106.6],
  ['510000', '四川', 30.6, 102.9], ['520000', '贵州', 26.8, 106.6],
  ['530000', '云南', 24.9, 101.5], ['540000', '西藏', 30.3, 91.1],
  ['610000', '陕西', 34.3, 108.9], ['620000', '甘肃', 38.4, 101.0],
  ['630000', '青海', 35.7, 96.0], ['640000', '宁夏', 37.3, 106.2],
  ['650000', '新疆', 41.5, 85.3]
]

/** cf.region 的英文名兜底（CF 有时不给经纬度，只给行政区名） */
const REGION_ALIAS = {
  beijing: '北京', tianjin: '天津', hebei: '河北', shanxi: '山西', 'nei mongol': '内蒙古',
  'inner mongolia': '内蒙古', liaoning: '辽宁', jilin: '吉林', heilongjiang: '黑龙江',
  shanghai: '上海', jiangsu: '江苏', zhejiang: '浙江', anhui: '安徽', fujian: '福建',
  jiangxi: '江西', shandong: '山东', henan: '河南', hubei: '湖北', hunan: '湖南',
  guangdong: '广东', guangxi: '广西', hainan: '海南', chongqing: '重庆', sichuan: '四川',
  guizhou: '贵州', yunnan: '云南', tibet: '西藏', xizang: '西藏', shaanxi: '陕西',
  gansu: '甘肃', qinghai: '青海', ningxia: '宁夏', xinjiang: '新疆'
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,OPTIONS'
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      // 粗定位一天内不会变，允许浏览器缓存 1 小时，减少边缘调用
      'cache-control': 'public, max-age=3600',
      ...CORS
    }
  })
}

function nearestProvince(lat, lng) {
  let best = null
  let bestD = Infinity
  for (const [code, name, la, lo] of CENTROIDS) {
    const dx = (lng - lo) * 111 * Math.cos((lat * Math.PI) / 180)
    const dy = (lat - la) * 111
    const d = dx * dx + dy * dy
    if (d < bestD) {
      bestD = d
      best = { code, name }
    }
  }
  return best
}

export async function onRequestGet(context) {
  const cf = context.request.cf || {}
  const lat = Number(cf.latitude)
  const lng = Number(cf.longitude)

  if (Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0) {
    // 只服务境内：境外的经纬度按最近质心会算到边境省，反而是错的
    if (cf.country && cf.country !== 'CN') {
      return json({ ok: false, reason: 'outside_cn' })
    }
    const p = nearestProvince(lat, lng)
    if (p) {
      return json({ ok: true, province: p.code, provinceName: p.name, source: 'network', precision: 'province' })
    }
  }

  const region = String(cf.region || '').toLowerCase().trim()
  const name = REGION_ALIAS[region]
  if (name) {
    const hit = CENTROIDS.find((c) => c[1] === name)
    return json({ ok: true, province: hit?.[0] || '', provinceName: name, source: 'network', precision: 'province' })
  }

  return json({ ok: false, reason: 'unknown' })
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS })
}
