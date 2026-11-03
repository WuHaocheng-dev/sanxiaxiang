/**
 * 需求发布全链路 —— 第一次真正跑通它
 *
 * 背景：线上 demands 表长期为 0 条。这条链路此前从未被端到端验证过，
 * 上一轮脚本卡在「省份 / 城市」选择就放弃了。本脚本要回答三个问题：
 *   1. 13 个必填项，一个真实发布方能不能填完并提交成功？
 *   2. 提交后列表页、详情页能不能看到？
 *   3. 中间任何一步失败时，用户看到的是人话还是死路？
 *
 * 用法：node scripts/audit-demand-flow.mjs [BASE]
 * 结束后自动删除本次测试账号与它发布的需求。
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const BASE = process.argv[2] || process.env.AUDIT_BASE || 'http://127.0.0.1:5188'
const EMAIL = `d${Date.now()}@sx-test.local`
const PASS = 'Test123456'
const TITLE = '暑期两周支教：需要 6 名能教语文数学的师范生'
mkdirSync('shots', { recursive: true })

const sql = (q) => {
  try {
    return execFileSync('node', ['../scripts/db-query.mjs', q], { encoding: 'utf8', cwd: process.cwd() })
  } catch (e) {
    return String(e.stdout || e.message)
  }
}

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 })
const page = await ctx.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(String(e).split('\n')[0].slice(0, 160)))
const log = (ok, msg) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
const note = (msg) => console.log(`      · ${msg}`)

async function solveCaptcha() {
  const src = await page.locator('.cap-img').getAttribute('src')
  const svg = decodeURIComponent(src)
  const m = svg.match(/(\d+)\s*([+\u00d7])\s*(\d+)/)
  if (!m) return null
  const a = +m[1], b = +m[3]
  return m[2] === '+' ? a + b : a * b
}

/* ---------------- 1. 注册并直接置为已认证 ---------------- */
console.log('\n【1】注册测试账号')
await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3600)
await page.locator('.seg-btn:has-text("注册")').click()
await page.waitForTimeout(600)
await page.locator('input[type="email"]').first().fill(EMAIL)
await page.locator('input[placeholder*="密码"]').first().fill(PASS)
const ans = await solveCaptcha()
await page.locator('.cap-input').fill(String(ans))
await page.locator('.auth-btn').filter({ hasText: /注册并进入/ }).click()
await page.waitForTimeout(4500)
log(!page.url().includes('/login'), `注册成功（落在 ${page.url().replace(BASE, '') || '/'}）`)

// 发布需求要求 verified，这里直接把测试账号置为已认证（等同邮箱验证通过）
sql(`update public.profiles set nickname='测试发布方', school='西北农林科技大学',
     verify_status='verified', verify_level='l2', verify_method='school_email', verified_at=now()
     where id = (select id from auth.users where email='${EMAIL}');`)

/* ---------------- 2. 打开发布页 ---------------- */
console.log('\n【2】打开需求发布页')
await page.goto(BASE + '/demands/new', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(2500)
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForSelector('[data-test="demand-title"]', { timeout: 20000 })
await page.waitForTimeout(1200)

const gate = await page.$('.gate-bar, .gate-card')
log(!gate, '已认证账号没有被拦截横幅挡住')

// 区划数据是否加载成下拉框（加载失败会退化成纯文本框，体验差一截）
const selCount = await page.locator('select').count()
note(`页面上的 <select> 数量：${selCount}（省份/城市/需求类型/组织类型）`)

/* ---------------- 3. 逐项填写 ---------------- */
console.log('\n【3】填写表单')
const filled = []
/** 每填一步就回读标题：不只是判空，还要它还是原来那句 */
async function checkTitle(stage) {
  const v = await page.inputValue('[data-test="demand-title"]').catch(() => '')
  if (String(v) !== TITLE) {
    console.log(`      ⚠ 标题在「${stage}」之后被改成了 ${JSON.stringify(String(v).slice(0, 20))}`)
    // 立刻还原，避免一个字段的误伤把整条链路判死
    await page.fill('[data-test="demand-title"]', TITLE)
    return false
  }
  return true
}

async function tryFill(sel, value, label) {
  const el = await page.$(sel)
  if (!el) { note(`跳过「${label}」：找不到 ${sel}`); return false }
  await el.fill(value)
  filled.push(label)
  await checkTitle(label)
  return true
}

await tryFill('[data-test="demand-title"]', TITLE, '标题')

// 需求类型：点第一个类型标签
const typeChip = await page.$('.type-chip, .chip, [class*="type"] button')
if (typeChip) { await typeChip.click(); filled.push('需求类型') } else note('跳过需求类型：找不到类型按钮')

// 省份 / 城市：按 option 文本精确定位，避免把「单位类型」下拉当成城市
const idx = await page.evaluate(() => {
  const sels = [...document.querySelectorAll('select')]
  return {
    province: sels.findIndex((s) => [...s.options].some((o) => o.text === '选择省份')),
    city: sels.findIndex((s) => [...s.options].some((o) => o.text === '选择城市'))
  }
})
note(` provinces 下拉 index=${idx.province}，城市下拉 index=${idx.city}`)

let pickedProvince = false
if (idx.province >= 0) {
  const s = page.locator('select').nth(idx.province)
  const want = await s.locator('option', { hasText: '陕西省' }).count()
  if (want) await s.selectOption({ label: '陕西省' })
  else await s.selectOption({ index: 1 })
  pickedProvince = true
  note(`省份选中：${await s.inputValue()}`)
  await checkTitle('选省份')
} else {
  const pIn = await page.$('input[placeholder*="省份"]')
  if (pIn) { await pIn.fill('陕西省'); note('省份用文本框填写') }
}
await page.waitForTimeout(600)

// 省份选完后城市下拉可能重建，重新探一次
const cityIdx = await page.evaluate(() => {
  const sels = [...document.querySelectorAll('select')]
  return sels.findIndex((s) => [...s.options].some((o) => o.text === '选择城市'))
})
let pickedCity = false
if (cityIdx >= 0) {
  const s = page.locator('select').nth(cityIdx)
  // 避开最后一项「其他（手动填写）」
  const opts = await s.locator('option').count()
  await s.selectOption({ index: 1 })
  const v = await s.inputValue()
  if (v === '__text') {
    note('城市下拉只有「其他」，切到手填')
  } else {
    pickedCity = true
    note(`城市选中：${v}（共 ${opts} 个选项）`)
  }
  await checkTitle('选城市')
}
if (!pickedCity) {
  const cIn = await page.$('input[placeholder*="城市，例"]')
  if (cIn) { await cIn.fill('陇南市'); note('城市用文本框填写：陇南市') }
  else note('⚠ 既没有城市下拉，也没找到城市文本框')
}
await page.waitForTimeout(400)

await tryFill('input[list="county-list"]', '礼县', '区县')
await tryFill('input[placeholder*="乡镇"]', '雷大镇', '乡镇')

// 起止日期：往后推 60 天
const d0 = new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10)
const d1 = new Date(Date.now() + 74 * 864e5).toISOString().slice(0, 10)
const dates = page.locator('input[type="date"]')
if (await dates.count()) {
  await dates.nth(0).fill(d0)
  await dates.nth(1).fill(d1)
  filled.push('起止日期')
} else note('跳过日期：找不到 date 输入框')

await tryFill('input[type="number"]', '6', '需要人数')
await tryFill('[data-test="demand-brief"]', '村小暑期只有 6 名老师，希望在七月中旬安排两周课程，涵盖语文、数学和阅读课。', '简述')
// 匹配专业：标题框的 placeholder 里也有「师范」二字，必须用更窄的选择器
await tryFill('input[placeholder*="护理"]', '师范', '匹配专业')
await tryFill('[data-test="demand-org"]', '礼县雷大镇人民政府', '发布方')
await tryFill('[data-test="demand-contact-name"]', '王建国', '联系人')
await tryFill('input[placeholder*="第一书记"]', '驻村第一书记', '职务')
await tryFill('input[placeholder*="手机号"], [data-test="demand-phone"]', '13800001234', '手机号')
await tryFill('[data-test="demand-proof"]', '91620000MB12345678', '单位佐证')

console.log(`      已填 ${filled.length} 项：${filled.join('、')}`)

/* ---------------- 4. 提交前先看校验有没有拦 ---------------- */
console.log('\n【4】提交')
const consent = await page.$('[data-test="demand-consent"]')
if (consent) { await consent.check().catch(() => consent.click()) }

const submitBtn = await page.$('[data-test="demand-submit"]')
if (!submitBtn) {
  log(false, '找不到发布按钮 data-test="demand-submit"')
} else {
  // 提交前把 DOM 值与组件内部状态都读出来：两者不一致就是 v-model 没同步
  const dump = await page.evaluate(() => {
    const el = document.querySelector('[data-test="demand-title"]')
    const st = el?.__vueParentComponent?.setupState
    let model = null
    try { model = JSON.parse(JSON.stringify(st?.form ?? null)) } catch { model = 'unserializable' }
    return {
      domValue: el?.value ?? null,
      modelTitle: model && model.title,
      modelProvince: model && model.province,
      modelCity: model && model.city,
      errors: st?.errors ? JSON.parse(JSON.stringify(st.errors)) : null,
      setupKeys: st ? Object.keys(st).slice(0, 24) : null
    }
  })
  note(`DOM 标题=${JSON.stringify(dump.domValue)} / 模型标题=${JSON.stringify(dump.modelTitle)}`)
  note(`模型地区=${JSON.stringify(dump.modelProvince)} / ${JSON.stringify(dump.modelCity)}`)
  note(`errors=${JSON.stringify(dump.errors)}`)
  if (dump.setupKeys) note(`setupState 可见键：${dump.setupKeys.join(',')}`)

  await submitBtn.click()
  await page.waitForTimeout(4500)

  const errEls = await page.$$eval('.has-err, .err, .field-err', (els) =>
    els.map((e) => e.textContent.trim()).filter(Boolean).slice(0, 6)
  ).catch(() => [])
  if (errEls.length) note(`页面上仍有校验错误：${errEls.join(' / ')}`)

  const successText = await page.textContent('.success').catch(() => '')
  const submitted = /已发布/.test(String(successText))
  log(submitted, submitted ? '页面显示「需求已发布」' : `未出现成功态（当前 URL ${page.url().replace(BASE, '')}）`)
  if (!submitted) {
    const err = await page.textContent('.submit-error, .form-error, [class*="error"]').catch(() => '')
    note(`错误提示：${String(err).trim().slice(0, 120) || '（无）'}`)
  }
  await page.screenshot({ path: 'shots/demand-after-submit.png', fullPage: true })
}

/* ---------------- 5. 数据库与列表页 ---------------- */
console.log('\n【5】落库与可见性')
const dbRow = sql(`select d.id, d.title, d.status, d.province, d.city, d.brief is not null as has_brief
                     from public.demands d order by d.created_at desc limit 3;`)
console.log(dbRow.trim().split('\n').slice(0, 6).map((l) => '      ' + l).join('\n'))

await page.goto(BASE + '/demands', { waitUntil: 'domcontentloaded' })
await page.waitForTimeout(3000)
const listText = await page.textContent('body').catch(() => '')
const inList = listText.includes('暑期两周支教')
log(inList, inList ? '列表页能看到刚发布的需求' : '列表页看不到刚发布的需求')
await page.screenshot({ path: 'shots/demands-list.png', fullPage: true })

/* ---------------- 6. 清理 ---------------- */
console.log('\n【6】清理')
const clean = sql(`delete from public.demands where publisher_id = (select id from auth.users where email='${EMAIL}');
                   delete from auth.users where email='${EMAIL}';
                   select 'cleaned' as r;`)
console.log('      ' + clean.trim().split('\n').slice(-2).join(' '))

console.log('\n页面异常：', errs.length ? errs.slice(0, 4).join(' | ') : '无')
await browser.close()
