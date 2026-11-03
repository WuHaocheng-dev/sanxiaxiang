/**
 * 聚焦体检：/profile/edit 的保存按钮是否可见可点、是否被悬浮按钮遮挡；
 * 以及保存后是否真的落库。
 */
import { chromium } from 'playwright'

const BASE = process.env.AUDIT_BASE || 'http://127.0.0.1:5199'
const browser = await chromium.launch()
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()

const calls = []
page.on('response', async (res) => {
  const u = res.url()
  if (/\/rest\/v1\/profiles/.test(u)) {
    let body = ''
    try { body = (await res.text()).slice(0, 300) } catch {}
    calls.push({ m: res.request().method(), s: res.status(), u: u.replace(/^https?:\/\/[^/]+/, ''), body })
  }
})

// 用已注册的测试账号登录
const EMAIL = process.argv[2]
const PASS = process.argv[3] || 'Audit2026pass'
await page.goto(BASE + '/login', { waitUntil: 'networkidle' })
await page.locator('input[type="email"]').first().fill(EMAIL)
await page.locator('input[placeholder*="密码"]').first().fill(PASS)
await page.locator('.auth-btn').filter({ hasText: /^登录$/ }).click()
await page.waitForTimeout(3500)
console.log('登录后 url:', page.url())

await page.goto(BASE + '/profile/edit', { waitUntil: 'networkidle' })
await page.waitForTimeout(1500)

// 保存按钮诊断
const diag = await page.evaluate(() => {
  const btns = [...document.querySelectorAll('button')]
  const info = btns.map((b) => {
    const r = b.getBoundingClientRect()
    const cx = r.left + r.width / 2
    const cy = r.top + r.height / 2
    const top = document.elementFromPoint(cx, cy)
    return {
      text: (b.innerText || '').trim().slice(0, 12),
      rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      inViewport: r.top >= 0 && r.bottom <= window.innerHeight,
      coveredBy: top && top !== b && !b.contains(top) ? (top.className || top.tagName).toString().slice(0, 60) : ''
    }
  })
  const fab = document.querySelector('.fab, .publish-fab, [class*="fab"]')
  const fabRect = fab ? fab.getBoundingClientRect() : null
  return {
    scrollH: document.documentElement.scrollHeight,
    innerH: window.innerHeight,
    buttons: info,
    fab: fabRect ? { x: Math.round(fabRect.x), y: Math.round(fabRect.y), w: Math.round(fabRect.width), h: Math.round(fabRect.height), cls: fab.className } : null
  }
})
console.log(JSON.stringify(diag, null, 2))

// 尝试改昵称并保存
const newNick = '改名' + String(Date.now()).slice(-4)
await page.locator('input[maxlength="20"]').first().fill(newNick)
const save = page.locator('button').filter({ hasText: /^保存/ }).first()
console.log('保存按钮 count:', await save.count())
if (await save.count()) {
  await save.scrollIntoViewIfNeeded()
  await save.click({ timeout: 8000 }).catch((e) => console.log('点击失败:', String(e).slice(0, 200)))
  await page.waitForTimeout(3000)
}
const txt = await page.locator('body').innerText()
console.log('页面提示已保存?', txt.includes('已保存'), '| 错误?', (txt.match(/[^\n]{0,30}(失败|错误|不能)[^\n]{0,30}/) || [])[0] || '无')

console.log('\n===== profiles 请求 =====')
calls.forEach((c) => console.log(`[${c.m} ${c.s}] ${c.u}\n    ${c.body}`))

await page.goto(BASE + '/profile', { waitUntil: 'networkidle' })
await page.waitForTimeout(2000)
const pt = await page.locator('body').innerText()
console.log('\n个人页显示新昵称?', pt.includes(newNick), '| 期望:', newNick)
await page.screenshot({ path: 'screenshots/b1-profile.png', fullPage: true })
await page.goto(BASE + '/profile/edit', { waitUntil: 'networkidle' })
await page.waitForTimeout(1200)
await page.screenshot({ path: 'screenshots/b2-edit.png', fullPage: true })

await browser.close()
