/**
 * GPS 定位链路端到端验证（浏览器内真实执行）
 *
 * 上一支脚本验证的是「IP 判成上海后用户能不能改」。
 * 这支验证的是另一头：**设备定位拿到真实经纬度后，判出来的省/市对不对**。
 *
 * 做法：注入一个假的 navigator.geolocation（Playwright 的 context 权限 + 坐标覆盖），
 * 让页面走真实的 requestGeo → gpsOnce → voteProvince 链路，
 * 然后读页面显示的定位名，和期望值比对。
 *
 * 用法：BASE_URL=http://127.0.0.1:5199 node scripts/audit-geo-gps.mjs
 */
import { chromium } from 'playwright'

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5199'
let pass = 0
let fail = 0
const ok = (msg, cond, extra = '') => {
  if (cond) { pass++; console.log(`PASS  ${msg}`) }
  else { fail++; console.log(`FAIL  ${msg}${extra ? '  → ' + extra : ''}`) }
}

/* 真实城市坐标 → 期望省/市。挑的是省界附近的难例 + 几个普通城市。 */
const CASES = [
  { name: '承德', lat: 40.95, lon: 117.96, prov: '河北', city: '承德市' },
  { name: '汉中', lat: 33.07, lon: 107.02, prov: '陕西', city: '汉中市' },
  { name: '信阳', lat: 32.15, lon: 114.09, prov: '河南', city: '信阳市' },
  { name: '徐州', lat: 34.20, lon: 117.28, prov: '江苏', city: '徐州市' },
  { name: '赤峰', lat: 42.26, lon: 118.89, prov: '内蒙古', city: '赤峰市' },
  { name: '广州', lat: 23.13, lon: 113.26, prov: '广东', city: '广州市' },
  { name: '成都', lat: 30.57, lon: 104.07, prov: '四川', city: '成都市' },
  { name: '兰州', lat: 36.06, lon: 103.83, prov: '甘肃', city: '兰州市' }
]

const browser = await chromium.launch()

for (const c of CASES) {
  // 每个用例独立 context：geolocation 覆盖 + 权限授予
  const context = await browser.newContext({
    viewport: { width: 420, height: 900 },
    geolocation: { latitude: c.lat, longitude: c.lon, accuracy: 50 },
    permissions: ['geolocation'],
    locale: 'zh-CN'
  })
  const page = await context.newPage()
  await page.addInitScript(() => {
    // 清掉旧定位缓存，保证每次都走新的 GPS 路径
    try { localStorage.removeItem('rec:geo') } catch {}
  })
  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(2000)

  // 触发定位：点「开启定位」
  const btn = page.locator('button', { hasText: '开启定位' }).first()
  if (await btn.count()) {
    await btn.click()
    await page.waitForTimeout(2500)
  }

  const geo = await page.evaluate(() => {
    try { return JSON.parse(localStorage.getItem('rec:geo') || 'null') } catch { return null }
  })
  const okProv = geo?.provinceName === c.prov
  ok(`${c.name} 判省 ${c.prov}`, okProv, geo ? `实际 ${geo.provinceName}（${geo.source}）` : '没拿到定位结果')
  // 城市码对不对（直辖市/特殊编码可能有偏差，只看名字）
  const cityOk = geo?.cityName ? geo.cityName.includes(c.city.replace('市', '')) : false
  ok(`${c.name} 判市 ${c.city}`, cityOk, geo?.cityName ? `实际 ${geo.cityName}` : '没判出城市')
  ok(`${c.name} 来源为 gps`, geo?.source === 'gps', geo?.source)

  await context.close()
}

await browser.close()
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail ? 1 : 0)
