/**
 * 定位自救验证（我自己跑，模拟测评遇到的「给我定位到上海了」）
 *
 * 场景：网络定位把用户判成上海（运营商出口 IP 常见），用户必须能改。
 * 断言：
 *   ① 定位成功后仍能看到「不是这里？改一下」
 *   ② IP 判定必须显式提示「可能不准」（用户得知道这个省是猜的）
 *   ③ 点开是省级列表，选省后**还能再选市**（两级，选到市才叫定准）
 *   ④ 选完市写进 localStorage，刷新后不会被网络定位覆盖回去
 *   ⑤ 手动选择后，来源标记为「手动选择」
 *
 * 用法：BASE_URL=http://127.0.0.1:5199 node scripts/audit-geo-fix.mjs
 */
import { chromium } from 'playwright'

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5199'
let pass = 0
let fail = 0
const ok = (msg, cond, extra = '') => {
  if (cond) { pass++; console.log(`PASS  ${msg}`) }
  else { fail++; console.log(`FAIL  ${msg}${extra ? '  → ' + extra : ''}`) }
}

const browser = await chromium.launch()
const page = await (await browser.newContext({ viewport: { width: 420, height: 900 } })).newPage()

// 先访问一次拿到域，再注入「被判成上海」的定位缓存
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(2500)
await page.evaluate(() => {
  localStorage.setItem('rec:geo', JSON.stringify({
    province: '310000', provinceName: '上海', source: 'network', ts: Date.now()
  }))
})
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3000)

const txt1 = await page.evaluate(() => document.body.innerText)
ok('页面显示当前定位为上海（模拟网络判错）', txt1.includes('上海'), txt1.slice(0, 200).replace(/\n/g, ' / '))
ok('定位成功后仍能看到「不是这里？改一下」', txt1.includes('不是这里'), txt1.slice(0, 200).replace(/\n/g, ' / '))
ok('IP 判定显式提示「可能不准」', /可能不准|网络判定/.test(txt1), txt1.slice(0, 260).replace(/\n/g, ' / '))

// 点开改省份
const fixBtn = page.locator('button', { hasText: '不是这里' }).first()
await fixBtn.click()
await page.waitForTimeout(600)
const chips = await page.locator('.province-chip').count()
ok(`点开后列出省份可选（${chips} 个）`, chips >= 30, String(chips))

// 选甘肃 → 应展开该省的城市列表
await page.locator('.province-chip', { hasText: '甘肃' }).first().click()
await page.waitForTimeout(1200)
const cityCount = await page.locator('.city-list .province-chip').count()
ok(`选省后展开该省的城市列表（${cityCount} 个）`, cityCount >= 8, String(cityCount))
ok('提示先选省再选市', /选一个城市|再选城市/.test(await page.evaluate(() => document.body.innerText)))

// 选到「兰州」——选到市才叫定准
await page.locator('.city-list .province-chip', { hasText: '兰州' }).first().click()
await page.waitForTimeout(1500)
const txt2 = await page.evaluate(() => document.body.innerText)
ok('选完城市后显示变为兰州', txt2.includes('兰州'), txt2.slice(0, 240).replace(/\n/g, ' / '))
ok('来源标记为「手动选择」', txt2.includes('手动选择'), txt2.slice(0, 240).replace(/\n/g, ' / '))

const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('rec:geo') || '{}'))
ok('localStorage 记为 manual', stored?.source === 'manual' && stored?.provinceName === '甘肃', JSON.stringify(stored))
ok('localStorage 记下了城市码', stored?.cityCode === '620100', JSON.stringify(stored))

// 刷新：不能被网络定位覆盖回去
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3000)
const txt3 = await page.evaluate(() => document.body.innerText)
ok('刷新后仍是兰州（未被网络定位覆盖）', txt3.includes('兰州') && !txt3.includes('上海'), txt3.slice(0, 240).replace(/\n/g, ' / '))

await page.screenshot({ path: 'scripts/.shots/geo-fix.png' }).catch(() => {})
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
process.exit(fail ? 1 : 0)
