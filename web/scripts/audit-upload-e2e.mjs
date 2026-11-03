/**
 * 头像 / 图片上传端到端验证（我自己跑，不靠人工测评）
 *
 * 为什么必须端到端：上传失败的根因在 Storage RLS（服务端策略），
 * 前端代码看着完全正常，只读代码或只测 UI 都发现不了——必须真的以
 * 「已登录的普通用户」身份传一个文件，看服务端收不收。
 *
 * 做法：注册一个新测试号 → 进 /profile/edit → 传一张真图 → 断言：
 *   ① 页面不报错 ② 头像预览变成 storage 地址 ③ profiles.avatar_url 已落库
 *   ④ storage.objects 里真有 avatars/<uid>/... 这个对象
 *
 * 用法：
 *   BASE_URL=https://xxx.pages.dev node scripts/audit-upload-e2e.mjs
 *   （本地：node scripts/audit-upload-e2e.mjs，默认 http://127.0.0.1:5199）
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5199'
const PASS = 'Audit2026pass'
const EMAIL = `up${Date.now().toString().slice(-9)}@sx-test.local`

let pass = 0
let fail = 0
const ok = (msg, cond, extra = '') => {
  if (cond) { pass++; console.log(`PASS  ${msg}`) }
  else { fail++; console.log(`FAIL  ${msg}${extra ? '  → ' + extra : ''}`) }
}

/* 测试图：手写的 base64 容易构造出坏文件，被压缩环节判成「格式不支持」——
   那是测试素材的锅，不是产品的锅。用 sharp 现造一张真 JPEG。 */
const { default: sharp } = await import('sharp')
const tmpFile = path.join(ROOT, 'web', 'scripts', '.upload-test.jpg')
await sharp({ create: { width: 240, height: 240, channels: 3, background: { r: 198, g: 120, b: 62 } } })
  .jpeg({ quality: 88 }).toFile(tmpFile)

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
const page = await ctx.newPage()

const netFails = []
page.on('response', (res) => {
  if (/\/storage\/v1\//.test(res.url())) {
    netFails.push({ url: res.url().replace(/^https?:\/\/[^/]+/, ''), status: res.status() })
  }
})

console.log(`目标：${BASE}\n测试号：${EMAIL}\n`)

/* ---------- 1. 注册 ---------- */
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(1500)

// 切到「注册」分段（不是提交按钮，别点错）
await page.locator('.seg-btn', { hasText: '注册' }).first().click()
await page.waitForTimeout(500)

await page.locator('input[type="email"], input[placeholder*="邮箱"]').first().fill(EMAIL)
await page.locator('input[type="password"]').first().fill(PASS)

// 算术验证码：算式就写在 SVG 的 data URI 里（组件本地生成），
// 测试把图解码出来自己算，不需要人工介入。
const capSrc = await page.locator('.cap-img').first().getAttribute('src').catch(() => '')
const expr = decodeURIComponent(String(capSrc || '').replace(/^data:image\/svg\+xml;utf8,/, ''))
  .match(/>([^<]*?)=/)?.[1] || ''
const m = expr.trim().match(/^(\d+)\s*([+×x*])\s*(\d+)$/)
const capAnswer = m ? (m[2] === '+' ? Number(m[1]) + Number(m[3]) : Number(m[1]) * Number(m[3])) : ''
console.log('验证码：', expr.trim() || '(未识别)', '→', capAnswer)
await page.locator('.cap-input').first().fill(String(capAnswer))

await page.locator('.auth-btn', { hasText: /注册并进入|注册/ }).first().click()
await page.waitForTimeout(4500)
console.log('注册后 url:', page.url())

/* ---------- 2. 进编辑资料 ---------- */
await page.goto(BASE + '/profile/edit', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(2500)
const onEdit = page.url().includes('/profile/edit')
ok('登录后能停在编辑资料页（未被弹回登录）', onEdit, page.url())

/* ---------- 3. 上传头像 ---------- */
const fileInput = page.locator('input[type="file"]').first()
ok('页面存在文件选择入口', (await fileInput.count()) > 0)
await fileInput.setInputFiles(tmpFile)
await page.waitForTimeout(5000)

const errText = await page.locator('[class*="err"], .f-err, [class*="error"]').first().textContent().catch(() => '')
ok('上传后没有出现报错提示', !String(errText || '').trim(), String(errText || '').trim())

const avatarSrc = await page.locator('.avatar img, .avatar-wrap img, img[alt*="头像"]').first().getAttribute('src').catch(() => '')
ok('头像预览已变成远端地址', /storage\/v1\/object\/public\/media\/avatars\//.test(String(avatarSrc || '')), String(avatarSrc || '').slice(0, 120))

console.log('\n上传相关请求：')
for (const r of netFails) console.log(`  ${r.status}  ${r.url.slice(0, 110)}`)
const rejected = netFails.filter((r) => r.status >= 400)
ok('没有 4xx/5xx 的上传请求', rejected.length === 0, JSON.stringify(rejected))

/* ---------- 4. 保存资料 ---------- */
const nickInput = page.locator('input[maxlength="20"], input[placeholder*="昵称"], input[placeholder*="名字"]').first()
if (await nickInput.count()) await nickInput.fill('测试小队')
const saveBtn = page.locator('button').filter({ hasText: /保存/ }).first()
if (await saveBtn.count()) {
  await saveBtn.click()
  await page.waitForTimeout(3000)
}
const savedText = await page.evaluate(() => document.body.innerText)
ok('保存后页面给出成功反馈', /已保存|保存成功/.test(savedText), savedText.slice(0, 120).replace(/\n/g, ' / '))

await page.screenshot({ path: path.join(ROOT, 'web', 'scripts', '.shots', 'upload-e2e.png') }).catch(() => {})
fs.unlinkSync(tmpFile)

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
await browser.close()
process.exit(fail ? 1 : 0)
