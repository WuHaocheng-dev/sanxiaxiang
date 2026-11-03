/**
 * 私信端到端：A 发给 B，B 能不能真的收到
 *
 * 背景：dm_threads / dm_messages 启用了 RLS 但零策略（读写全拒），
 * 服务层也一直是 localStorage 实现。表长期 0 行。
 * 本脚本用两个真实登录态验证：发得出去、对方收得到、未读数对、能回复。
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const BASE = process.argv[2] || 'http://127.0.0.1:5188'
const PASS = 'Test123456'
const TA = `ma${Date.now()}@sx-test.local`
const TB = `mb${Date.now()}@sx-test.local`
const TEAM = `测试私信队${Date.now().toString().slice(-5)}`
mkdirSync('shots', { recursive: true })

const sql = (q) => {
  try { return execFileSync('node', ['../scripts/db-query.mjs', q], { encoding: 'utf8', cwd: process.cwd() }).trim() }
  catch (e) { return String(e.stdout || e.message).trim() }
}
const log = (ok, msg) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
const note = (m) => console.log(`      · ${m}`)

const browser = await chromium.launch()

async function makeUser(email, nick) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => note('PAGEERR ' + String(e).split('\n')[0].slice(0, 120)))

  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(3600)
  await page.locator('.seg-btn:has-text("注册")').click()
  await page.waitForTimeout(600)
  await page.locator('input[type="email"]').first().fill(email)
  await page.locator('input[placeholder*="密码"]').first().fill(PASS)
  const src = await page.locator('.cap-img').getAttribute('src')
  const m = decodeURIComponent(src).match(/(\d+)\s*([+\u00d7])\s*(\d+)/)
  await page.locator('.cap-input').fill(String(m[2] === '+' ? +m[1] + +m[3] : +m[1] * +m[3]))
  await page.locator('.auth-btn').filter({ hasText: /注册并进入/ }).click()
  await page.waitForTimeout(4500)
  sql(`update public.profiles set nickname='${nick}', school='西北农林科技大学',
       verify_status='verified', verify_level='l2', verified_at=now()
       where id=(select id from auth.users where email='${email}');`)
  return { ctx, page }
}

console.log('\n【1】准备两个账号')
const A = await makeUser(TA, '发信方小张')
const B = await makeUser(TB, '收信方队长')
A.page.on('console', (m) => { if (/\[dm\]/.test(m.text())) note('A控制台 ' + m.text().slice(0, 160)) })
log(true, '两个账号注册完成并置为已认证')

// B 建一支队伍（直接入库，建队表单另有用例覆盖）
// 只认严格 uuid：宽泛的 [0-9a-f-]{36} 会匹配到 psql 表格的 ---------- 分隔线
const bUid = (sql(`select id::text as uid from auth.users where email='${TB}'`)
  .match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/) || [])[0]
if (!bUid) { console.log('FAIL  取不到 B 的 uid，终止'); await browser.close(); process.exit(1) }
sql(`insert into public.teams (name, description, theme, region, school, province, city, creator_id, status, season)
     values ('${TEAM}', '用于验证私信链路的测试队伍', '教育关爱', '陕西省陇南市', '西北农林科技大学',
             '陕西省', '陇南市', '${bUid}', 'active', '2026 暑期');`)
note(`队伍「${TEAM}」的创建人 uid=${String(bUid).slice(0, 8)}…`)
// 确认队伍真的写进去了：insert 失败时 db-query 只打印错误、不抛异常
const teamRow = sql(`select name || ' / ' || coalesce(creator_id::text,'(null)') as t from public.teams where name='${TEAM}'`)
note(`库里查回：${(teamRow.split('\n').filter(l => l.includes(TEAM))[0] || '（没查到）').trim()}`)

console.log('\n【2】A 从队伍入口发起私信')
await A.page.goto(`${BASE}/messages?team=${encodeURIComponent(TEAM)}`, { waitUntil: 'domcontentloaded' })
await A.page.waitForTimeout(16000)
let aBody = await A.page.textContent('body')
note(`URL：${A.page.url().replace(BASE, '')}`)
note(`页面文字：${String(aBody).replace(/\s+/g, ' ').slice(0, 160)}`)
const bodyCount = await A.page.locator('.chat-body').count()
const inputCount = await A.page.locator('.chat-input').count()
note(`chat-body=${bodyCount}  chat-input=${inputCount}`)
const opened = inputCount > 0
log(opened, '会话页已打开（有输入框）')
if (!opened) {
  const dump = await A.page.evaluate(() => {
    const el = document.querySelector('.msg-page')
    const st = el?.__vueParentComponent?.setupState
    const arr = st?.threads
    const list = Array.isArray(arr) ? arr : (arr?.value || [])
    return {
      loading: st?.loading,
      activeId: st?.activeId,
      threadCount: list.length,
      threadIds: list.map((t) => t?.id),
      firstPeer: list[0]?.peerName
    }
  })
  note(`组件状态：${JSON.stringify(dump)}`)
  await A.page.screenshot({ path: 'shots/dm-a-empty.png', fullPage: true })
}

// 找到输入框并发一条
const input = await A.page.$('.chat-input')
if (!input) {
  log(false, '找不到消息输入框')
} else {
  await input.fill('您好，看到你们队伍在招师范生，我们这边有 4 个人，想问问还缺不缺人？')
  await A.page.waitForTimeout(300)
  await A.page.locator('.send').click()
  await A.page.waitForTimeout(2500)
  const after = await A.page.textContent('.chat-body').catch(() => '')
  log(/还缺不缺人/.test(String(after)), 'A 的会话里出现了自己发的消息')
  await A.page.screenshot({ path: 'shots/dm-a-sent.png', fullPage: true })
}

const dbThreads = sql(`select count(*)::int as n from public.dm_threads`)
note(`库里 dm_threads 行数：${(dbThreads.match(/\n\s*(\d+)/) || [])[1]}`)
const dbMsgs = sql(`select count(*)::int as n from public.dm_messages`)
note(`库里 dm_messages 行数：${(dbMsgs.match(/\n\s*(\d+)/) || [])[1]}`)
log(Number((dbMsgs.match(/\n\s*(\d+)/) || [])[1]) >= 1, '消息真的落库了（不是只写浏览器）')

console.log('\n【3】B 登录后应该收到')
await B.page.goto(BASE + '/messages', { waitUntil: 'domcontentloaded' })
await B.page.reload({ waitUntil: 'domcontentloaded' })
await B.page.waitForTimeout(4000)
const bBody = await B.page.textContent('body')
log(/还缺不缺人/.test(String(bBody)) || /发信方小张/.test(String(bBody)), 'B 的会话列表里出现了这条会话')
const unreadShown = /1 条未读|条未读/.test(String(bBody))
note(`未读提示：${unreadShown ? '有' : '无'}`)

// B 点进会话并回复
// 必须点 button.thread：宽泛的 [class*="thread"] 会先命中 .threads 容器
const threadBtn = B.page.locator('button.thread').first()
if (await threadBtn.count()) {
  await threadBtn.click().catch(() => {})
  await B.page.waitForTimeout(12000)
} else {
  note('B 页面上没有 button.thread')
}
const bInput = await B.page.$('.chat-input')
if (bInput) {
  await bInput.fill('还缺 2 个，你们会做手工课吗？')
  await B.page.waitForTimeout(200)
  await B.page.locator('.send').click()
  await B.page.waitForTimeout(20000)
  const bChat = await B.page.textContent('.chat-body').catch(() => '')
  log(/还缺 2 个/.test(String(bChat)), 'B 回复成功')
  await B.page.screenshot({ path: 'shots/dm-b-replied.png', fullPage: true })
} else {
  log(false, 'B 进不去会话，找不到输入框')
}

console.log('\n【4】A 刷新后应看到回复')
await A.page.goto(BASE + '/messages', { waitUntil: 'domcontentloaded' })
await A.page.waitForTimeout(20000)
const aChat = await A.page.textContent('body').catch(() => '')
log(/还缺 2 个/.test(String(aChat)), 'A 看得到 B 的回复（双向通了）')

console.log('\n【5】诊断')
const pairRow = sql(`select pair_key, subject from public.dm_threads order by created_at desc limit 1`)
console.log('      pair_key: ' + (pairRow.split('\n').filter(l=>l.includes('|'))[0]||'?').trim())
const aUid = (sql(`select id::text as uid from auth.users where email='${TA}'`).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/)||[])[0]
console.log('      A uid: ' + aUid)
console.log('      B uid: ' + bUid)

console.log('\n【6】清理')
sql(`delete from public.dm_messages where thread_id in (select id from public.dm_threads where pair_key like '%${bUid}%');
     delete from public.dm_threads where pair_key like '%${bUid}%';
     delete from public.teams where name='${TEAM}';
     delete from public.profiles where id in (select id from auth.users where email in ('${TA}','${TB}'));
     delete from auth.users where email in ('${TA}','${TB}');`)
console.log('清理完成')
await browser.close()
