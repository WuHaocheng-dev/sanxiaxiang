#!/usr/bin/env node
/**
 * 冒烟：验证「点头像/昵称弹出用户卡片（含所属小队）」
 *  1) 论坛列表卡片署名 → 卡片
 *  2) 帖子详情作者署名 → 卡片
 *  3) 注册 → 认证 → 建队 → 队伍成员头像 → 卡片（成员名单仅队内可见，必须登录验证）
 * 结束后清理本次注册的用户与队伍，不污染数据。
 */
import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'

const BASE = process.env.AUDIT_BASE || 'http://127.0.0.1:5188'
const EMAIL = `uc${Date.now()}@sx-test.local`
const PASS = 'Test123456'
const STAMP = Date.now().toString().slice(-5)
const TEAM = `冒烟测试队${STAMP}`

const sql = (q) => {
  try { return execFileSync('node', ['../scripts/db-query.mjs', q], { encoding: 'utf8', cwd: process.cwd() }).trim() }
  catch (e) { return String(e.stdout || e.message).trim() }
}

const results = []
const ok = (name, pass, note = '') => {
  results.push({ name, pass })
  console.log(`${pass ? '✓' : '✗'} ${name}${note ? ' — ' + note : ''}`)
}

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
page.setDefaultTimeout(20000)
const pageErrors = []
page.on('pageerror', (e) => pageErrors.push(String(e).split('\n')[0].slice(0, 120)))

/** 打开用户卡片并断言出现「所属小队」 */
async function assertCardOpens(trigger, name) {
  await trigger.click()
  const modal = page.locator('.mask .modal')
  const visible = await modal.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false)
  const hasTeam = visible ? await modal.getByText('所属小队').count() : 0
  ok(name, visible && hasTeam > 0, visible ? `所属小队出现 ${hasTeam} 次` : '卡片未弹出')
  if (visible) await page.locator('.mask .modal .x').click().catch(() => {})
}

try {
  /* 1) 论坛列表 */
  await page.goto(`${BASE}/forum`, { waitUntil: 'domcontentloaded' })
  const firstCard = page.locator('a.post-card').first()
  await firstCard.waitFor({ state: 'visible', timeout: 20000 }).catch(() => {})
  const byline = page.locator('.byline.clickable').first()
  if (await byline.count()) {
    await assertCardOpens(byline, '论坛列表点头像弹卡片')
  } else {
    ok('论坛列表点头像弹卡片', false, '无帖子或署名未渲染')
  }

  /* 2) 帖子详情 */
  await page.goto(`${BASE}/forum`, { waitUntil: 'domcontentloaded' })
  const card = page.locator('a.post-card').first()
  if (await card.waitFor({ state: 'visible', timeout: 20000 }).then(() => true).catch(() => false)) {
    await card.click()
    const by = page.locator('button.byline').first()
    if (await by.waitFor({ state: 'visible', timeout: 20000 }).then(() => true).catch(() => false)) {
      await assertCardOpens(by, '帖子详情点作者弹卡片')
    } else {
      ok('帖子详情点作者弹卡片', false, '署名按钮未渲染')
    }
  } else {
    ok('帖子详情点作者弹卡片', false, '无帖子可进详情')
  }

  /* 3) 注册 → 认证 → 建队 → 成员头像卡片 */
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(3600)
  await page.locator('.seg-btn:has-text("注册")').click()
  await page.waitForTimeout(600)
  await page.locator('input[type="email"]').first().fill(EMAIL)
  await page.locator('input[placeholder*="密码"]').first().fill(PASS)
  const capSrc = await page.locator('.cap-img').getAttribute('src')
  const cm = decodeURIComponent(capSrc).match(/(\d+)\s*([+\u00d7])\s*(\d+)/)
  await page.locator('.cap-input').fill(String(cm[2] === '+' ? +cm[1] + +cm[3] : +cm[1] * +cm[3]))
  await page.locator('.auth-btn').filter({ hasText: /注册并进入/ }).click()
  await page.waitForTimeout(4500)
  sql(`update public.profiles set nickname='冒烟队长', school='冒烟大学',
       verify_status='verified', verify_level='l2', verified_at=now()
       where id=(select id from auth.users where email='${EMAIL}');`)
  ok('注册并认证成功', !page.url().includes('/login'), page.url().replace(BASE, ''))

  await page.goto(`${BASE}/teams/new`, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.btn-submit', { timeout: 20000 })
  // 全量 reload：让 auth store 重新拉取刚被 SQL 置为 verified 的资料，否则闸门仍按旧状态拦
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.btn-submit', { timeout: 20000 })
  await page.waitForTimeout(1800)

  await page.locator('input[placeholder*="静宁苹果产业调研团"]').fill(TEAM)
  await page.locator('input[placeholder*="内蒙古科技大学"]').fill('冒烟大学')
  await page.locator('input[placeholder*="平凉"]').fill('冒泉市')
  // 省份下拉（有就选，没有就跳过）
  const provIdx = await page.evaluate(() =>
    [...document.querySelectorAll('select')].findIndex((s) => [...s.options].some((o) => o.text === '陕西省'))
  )
  if (provIdx >= 0) await page.locator('select').nth(provIdx).selectOption({ label: '陕西省' })
  const intro = await page.$('textarea')
  if (intro) await intro.fill('冒烟测试队伍简介，验证成员头像卡片。')
  const submitBtn = page.locator('.btn-submit').first()
  await submitBtn.click()
  await page.waitForTimeout(9000)
  const teamUrl = page.url()
  ok('建队成功跳详情', /\/teams\/\d+/.test(teamUrl), teamUrl.replace(BASE, ''))

  const avBtn = page.locator('.avatar.as-btn').first()
  if (await avBtn.waitFor({ state: 'visible', timeout: 15000 }).then(() => true).catch(() => false)) {
    await assertCardOpens(avBtn, '队伍成员头像弹卡片')
  } else {
    ok('队伍成员头像弹卡片', false, '成员头像按钮未渲染')
  }
} catch (e) {
  ok('冒烟执行', false, e?.message || String(e))
} finally {
  // 清理：删队伍、成员与用户，不污染库
  try {
    sql(`delete from public.team_members where user_id=(select id from auth.users where email='${EMAIL}');`)
    sql(`delete from public.teams where name='${TEAM}';`)
    sql(`delete from public.profiles where id=(select id from auth.users where email='${EMAIL}');`)
    sql(`delete from auth.users where email='${EMAIL}';`)
    console.log('· 已清理测试数据')
  } catch { /* 清理失败不影响判定 */ }
  await browser.close()
}

const failed = results.filter((r) => !r.pass)
if (pageErrors.length) console.log('· 页面错误：', pageErrors.slice(0, 3).join(' | '))
console.log(`\n==== 冒烟汇总：${results.length - failed.length}/${results.length} 通过 ====`)
process.exit(failed.length ? 1 : 0)
