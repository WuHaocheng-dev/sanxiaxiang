/**
 * 导师入驻申请是否真的落库。
 *
 * 背景：mentor_applications 长期 0 行。查明原因是前端把
 * { id:'ma-xxx', teamsText, createdAt } 原样插入，而表结构是
 * { id uuid, teams_text, created_at }，insert 必然 42703/22P02，
 * 再被 catch{} 吞掉退回 localStorage —— 页面显示「提交成功」，
 * 运营端一条也收不到。
 */
import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'

const BASE = process.argv[2] || 'http://127.0.0.1:5188'
const PHONE = '139' + String(Date.now()).slice(-8)

const sql = (q) => {
  try { return execFileSync('node', ['../scripts/db-query.mjs', q], { encoding: 'utf8', cwd: process.cwd() }).trim() }
  catch (e) { return String(e.stdout || e.message).trim() }
}
const log = (ok, msg) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
const note = (m) => console.log(`      · ${m}`)

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e).split('\n')[0].slice(0, 140)))

console.log('\n【1】打开入驻申请页')
await page.goto(BASE + '/mentors/apply', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(2500)
const hasForm = await page.locator('.mentor-apply input').count()
log(hasForm >= 3, `页面有 ${hasForm} 个输入框`)

console.log('\n【2】填写并提交')
await page.locator('.mentor-apply input').nth(0).fill('王建国')
await page.locator('.mentor-apply input').nth(1).fill('西北农林科技大学')
// 手机号/邮箱用的是 inputmode，不是 type —— 按 inputmode 找
await page.locator('.mentor-apply input[inputmode="tel"]').first().fill(PHONE)
const emailInput = page.locator('.mentor-apply input[inputmode="email"]').first()
if (await emailInput.count()) await emailInput.fill('wjg@test.edu.cn')

// 勾选承诺
const cb = page.locator('.mentor-apply input[type="checkbox"]').first()
if (await cb.count()) await cb.check()
else {
  const fake = page.locator('.agree, .consent, .promise').first()
  if (await fake.count()) await fake.click()
}

const submitBtn = page.locator('button').filter({ hasText: /提交|申请/ }).first()
await submitBtn.click()
await page.waitForTimeout(12000)

const pageText = await page.locator('body').innerText()
const okShown = /提交成功|已收到|等待核实|申请已提交/.test(pageText)
const errShown = page.locator('[class*="error"], .err-tip').first()
const errText = (await errShown.count()) ? (await errShown.innerText()).trim().slice(0, 80) : ''
log(okShown, `页面提示：${okShown ? '已提交' : errText || pageText.slice(0, 80).replace(/\n/g, ' ')}`)

console.log('\n【3】数据库里有没有')
const out = sql(`select id, name, school, role, phone, teams_text, status from public.mentor_applications where phone='${PHONE}'`)
note(out.split('\n').slice(0, 3).join('\n      '))
log(out.includes(PHONE), '这一行真的写进 mentor_applications 了')

console.log('\n【4】清理')
sql(`delete from public.mentor_applications where phone='${PHONE}'`)
console.log('清理完成')
console.log('页面异常：', errs.length ? errs.slice(0, 3).join(' | ') : '无')
await browser.close()
