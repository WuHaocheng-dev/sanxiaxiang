/**
 * 定位自救验证（我自己跑，模拟测评遇到的「给我定位到上海了」）
 *
 * 场景：网络定位把用户判成上海（运营商出口 IP 常见），用户必须能改。
 * 断言：
 *   ① 定位成功后仍能看到「不是这里？改一下」
 *   ② 点开是 31 个省份，选一个即生效并显示「手动选择」
 *   ③ 手动选择写进 localStorage，刷新后不会被网络定位覆盖回去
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

// 点开改省份
const fixBtn = page.locator('button', { hasText: '不是这里' }).first()
await fixBtn.click()
await page.waitForTimeout(600)
const chips = await page.locator('.province-chip').count()
ok(`点开后列出省份可选（${chips} 个）`, chips >= 30, String(chips))

// 选甘肃
await page.locator('.province-chip', { hasText: '甘肃' }).first().click()
await page.waitForTimeout(1500)
const txt2 = await page.evaluate(() => document.body.innerText)
ok('选完省份后显示变为甘肃', txt2.includes('甘肃'), txt2.slice(0, 240).replace(/\n/g, ' / '))
ok('来源标记为「手动选择」', txt2.includes('手动选择'), txt2.slice(0, 240).replace(/\n/g, ' / '))

const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('rec:geo') || '{}'))
ok('localStorage 记为 manual', stored?.source === 'manual' && stored?.provinceName === '甘肃', JSON.stringify(stored))

// 刷新：不能被网络定位覆盖回去
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3000)
const txt3 = await page.evaluate(() => document.body.innerText)
ok('刷新后仍是甘肃（未被网络定位覆盖）', txt3.includes('甘肃') && !txt3.includes('上海'), txt3.slice(0, 240).replace(/\n/g, ' / '))

await page.screenshot({ path: 'scripts/.shots/geo-fix.png' }).catch(() => {})
console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
process.exit(fail ? 1 : 0)
