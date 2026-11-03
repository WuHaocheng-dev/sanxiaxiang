/**
 * 注销账号是否真的删干净（合规验收）
 *
 * 背景：隐私政策写「注销后删除账号与全部个人数据」，但功能一直没做。
 * 本脚本验证：注册 → 产生关联数据（点赞/关注/资料）→ 走界面注销 →
 * 账号与关联行是否全部消失。
 *
 * 关键点：注销不是「标记删除」，是物理删除。auth.users 里也必须没这行。
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const BASE = process.argv[2] || 'http://127.0.0.1:5188'
const EMAIL = `d${Date.now()}@sx-test.local`
const PASS = 'Test123456'
mkdirSync('shots', { recursive: true })

const sql = (q) => {
  try { return execFileSync('node', ['../scripts/db-query.mjs', q], { encoding: 'utf8', cwd: process.cwd() }).trim() }
  catch (e) { return String(e.stdout || e.message).trim() }
}
/** 从 psql 风格表格里取第一个数字 */
const scalar = (q) => {
  const out = sql(q)
  const m = out.match(/\n\s*(-?\d+)\s*(\n|$)/)
  return m ? Number(m[1]) : -1
}
const rowsOf = (table, col, val) => scalar(
  `select count(*)::int from public.${table} where ${col} = ${val}`
)

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e).split('\n')[0].slice(0, 140)))
const log = (ok, msg) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
const note = (m) => console.log(`      · ${m}`)

async function solveCaptcha() {
  const src = await page.locator('.cap-img').getAttribute('src')
  const m = decodeURIComponent(src).match(/(\d+)\s*([+\u00d7])\s*(\d+)/)
  if (!m) return null
  return m[2] === '+' ? +m[1] + +m[3] : +m[1] * +m[3]
}

/* ---------- 1. 注册并发起一点互动，制造关联数据 ---------- */
console.log('\n【1】注册测试账号')
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' })
await page.waitForSelector('.seg-btn', { timeout: 20000 })
await page.waitForTimeout(2000)
await page.locator('.seg-btn:has-text("注册")').click()
// 验证码只在这个 tab 下渲染，等它出现再取值，别用固定 sleep 赌
await page.waitForSelector('.cap-img', { timeout: 15000 })
await page.waitForTimeout(500)
await page.locator('input[type="email"]').first().fill(EMAIL)
await page.locator('input[placeholder*="密码"]').first().fill(PASS)
await page.locator('.cap-input').fill(String(await solveCaptcha()))
const btnState = await page.locator('.auth-btn').evaluate((el) => ({
  text: el.textContent.trim(),
  disabled: el.disabled
}))
note(`提交按钮：${btnState.text} / disabled=${btnState.disabled}`)
await page.locator('.auth-btn').filter({ hasText: /注册并进入/ }).click()
await page.waitForTimeout(6000)
if (page.url().includes('/login')) {
  const tip = await page.locator('.auth-err, .err-bar, .form-err').first().innerText().catch(() => '')
  note(`页面提示：${tip || '（无）'}`)
  await page.screenshot({ path: 'shots/dbg-register.png' })
}

const uid = (() => {
  // 用严格 uuid 正则提取，避免命中 psql 的 ---- 分隔线
  const m = sql(`select id::text from auth.users where email='${EMAIL}'`)
    .match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)
  return m ? m[0] : ''
})()
// 以「库里有没有这行」为准，不看 url：注册成功后页面可能停在原路由重渲染
log(Boolean(uid), `注册成功（uid=${uid.slice(0, 8)}…）`)
if (!uid) { console.log('拿不到 uid，后续无法断言，退出'); await browser.close(); process.exit(1) }

console.log('\n【2】制造关联数据')
sql(`update public.profiles set nickname='注销测试', school='测试大学' where id='${uid}'`)
await page.goto(`${BASE}/forum/1`, { waitUntil: 'domcontentloaded' })
await page.waitForSelector('.act', { timeout: 20000 })
await page.waitForTimeout(2500)
await page.locator('.act').nth(0).click()       // 点赞
await page.waitForTimeout(2000)
await page.locator('.act').nth(2).click()       // 关注作者
await page.waitForTimeout(2000)
const before = {
  profiles: rowsOf('profiles', 'id', `'${uid}'`),
  likes: rowsOf('likes', 'user_id', `'${uid}'`),
  follows: scalar(`select count(*)::int from public.follows where follower_id='${uid}'`),
  users: scalar(`select count(*)::int from auth.users where id='${uid}'`)
}
note(`删除前：profiles=${before.profiles} likes=${before.likes} follows=${before.follows} users=${before.users}`)
log(before.profiles === 1 && before.users === 1, '账号与资料已存在')

/* ---------- 3. 走界面注销 ---------- */
console.log('\n【3】界面注销')
await page.goto(BASE + '/profile', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3000)
await page.locator('.more-row').scrollIntoViewIfNeeded()
await page.locator('.more-row').click()
await page.waitForTimeout(700)
const hasEntry = await page.locator('.danger-row').count()
log(hasEntry === 1, `折叠区里有「注销账号」入口（${hasEntry} 个）`)
await page.locator('.danger-row').click()
await page.waitForTimeout(800)
await page.screenshot({ path: 'shots/delete-sheet.png' })

const tipText = await page.locator('.del-body').innerText().catch(() => '')
log(/无法恢复/.test(tipText), '确认面板写明了「无法恢复」')

// 先输错一次，验证不会误删
await page.locator('.del-field input').fill('取消')
await page.locator('.del-btn').click()
await page.waitForTimeout(1200)
const stillThere = scalar(`select count(*)::int from auth.users where id='${uid}'`)
log(stillThere === 1, '输错文字时拒绝执行（账号仍在）')

// 再正确输入
await page.locator('.del-field input').fill('注销')
await page.waitForTimeout(300)
const typed = await page.locator('.del-field input').inputValue()
note(`输入框实际内容：「${typed}」`)
await page.locator('.del-btn').click()
await page.waitForTimeout(6000)
const delErr = await page.locator('.del-err').innerText().catch(() => '')
if (delErr) note(`注销报错：${delErr}`)
await page.screenshot({ path: 'shots/after-delete.png' })
note(`注销后所在页面：${page.url().replace(BASE, '') || '/'}`)

/* ---------- 4. 断言：账号与数据全部消失 ---------- */
console.log('\n【4】数据是否真的删干净')
await new Promise((r) => setTimeout(r, 1500))
const after = {
  profiles: rowsOf('profiles', 'id', `'${uid}'`),
  likes: rowsOf('likes', 'user_id', `'${uid}'`),
  follows: scalar(`select count(*)::int from public.follows where follower_id='${uid}'`),
  users: scalar(`select count(*)::int from auth.users where id='${uid}'`),
  dm: scalar(`select count(*)::int from public.dm_threads where position('${uid}' in pair_key) > 0`)
}
note(`删除后：profiles=${after.profiles} likes=${after.likes} follows=${after.follows} users=${after.users} dm=${after.dm}`)
log(after.users === 0, '登录账号已从 auth.users 删除')
log(after.profiles === 0, '个人资料已删除')
log(after.likes === 0, '点赞记录已删除')
log(after.follows === 0, '关注记录已删除')
log(after.dm === 0, '私信会话已删除')

const auditKept = scalar(`select count(*)::int from public.audit_logs where action='account_delete' and target_id='${uid}'`)
log(auditKept >= 1, `保留了 1 条不含身份信息的注销记录（${auditKept} 条）`)

/* ---------- 5. 兜底清理（正常流程下已无需清理） ---------- */
// 审计表只追加，删它必须显式开维护开关，否则整条语句会被 raise
sql(`begin;
     set local sx.audit_maintenance = 'on';
     delete from public.audit_logs where action='account_delete' and target_id='${uid}';
     commit;`)
sql(`delete from public.likes where user_id='${uid}';
     delete from public.follows where follower_id='${uid}';
     delete from public.profiles where id='${uid}';
     delete from auth.users where id='${uid}';`)

console.log('\n页面异常：', errs.length ? errs.slice(0, 4).join(' | ') : '无')
await browser.close()
