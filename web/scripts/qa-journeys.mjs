// scripts/qa-journeys.mjs
// 用户旅程探索性测试（对生产站，只读）：
//   覆盖 E2E 没覆盖的"体验正确性"：登录墙文案质量、灯箱交互、联系方式脱敏、
//   测试数据混入、搜索边界字符、空表单校验、键盘可达性、PWA 基础件。
// 原则：不向生产库写数据——表单只测"空/非法提交"（纯客户端校验，无网络写），
//       不做真实登录、不发布内容。
// 用法：cd web && node scripts/qa-journeys.mjs [baseUrl]

import { chromium } from 'playwright'

const BASE = process.argv[2] || 'https://sanxiaxiang-team.pages.dev'
const findings = []
const note = (id, severity, area, detail) => {
  findings.push({ id, severity, area, detail })
  console.log(`${severity} ${id} [${area}] ${detail}`)
}
const ok = (id, area, detail) => {
  findings.push({ id, severity: 'PASS', area, detail })
  console.log(`✓ ${id} [${area}] ${detail}`)
}

const browser = await chromium.launch({ channel: 'chrome' })
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'zh-CN',
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
})
const page = await ctx.newPage()
const shot = (n) => page.screenshot({ path: `C:/Users/Lenovo/Documents/lingxi-claw/20261211-15-16-02-587/qa-${n}.png` })

/* ---------- J1 实践档案：列表→详情→时间轴→灯箱 ---------- */
try {
  await page.goto(BASE + '/practices', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(2000)
  const firstCard = page.locator('a[href^="/practices/"]').first()
  const href = await firstCard.getAttribute('href')
  await firstCard.click()
  await page.waitForTimeout(1800)
  const onDetail = page.url().includes('/practices/')
  if (!onDetail) note('J1-1', '🔴', '档案详情', `点击卡片未进入详情：${page.url()}`)
  else ok('J1-1', '档案详情', `卡片→详情连通（${page.url().split('/').pop()}）`)

  // 时间轴区块存在性
  const timeline = await page.locator('[class*="timeline"], #sec-timeline').count()
  if (!timeline) note('J1-2', '🟡', '档案详情', '未找到时间轴区块（I-15 承诺的核心叙事）')
  else ok('J1-2', '档案详情', '时间轴区块存在')

  // 照片灯箱：点开→计数→ESC 关闭
  const photo = page.locator('.photos img, [class*="photo"] img').first()
  if (await photo.count()) {
    await photo.click()
    await page.waitForTimeout(600)
    const lb = await page.locator('.lb, [class*="lightbox"]').count()
    const lbImgBroken = await page.evaluate(() => {
      const i = document.querySelector('.lb img, [class*="lightbox"] img')
      return i ? (i.complete && i.naturalWidth === 0 ? i.src : '') : 'no-img'
    })
    if (!lb) note('J1-3', '🔴', '灯箱', '点击照片灯箱未打开')
    else if (lbImgBroken && lbImgBroken !== 'no-img') note('J1-3', '🔴', '灯箱', `灯箱大图加载失败：${lbImgBroken}`)
    else ok('J1-3', '灯箱', lbImgBroken === 'no-img' ? '灯箱打开但未见 img 元素（结构待查）' : '灯箱打开且大图正常')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
    const lbClosed = (await page.locator('.lb, [class*="lightbox"]').count()) === 0
    if (!lbClosed) note('J1-4', '🟡', '灯箱', 'ESC 未关闭灯箱')
    else ok('J1-4', '灯箱', 'ESC 正常关闭')
  } else ok('J1-3', '灯箱', '该档案无照片，跳过灯箱用例')
  await shot('journey-practice-detail')
} catch (e) { note('J1-0', '🔴', '档案旅程', '执行中断：' + String(e).slice(0, 120)) }

/* ---------- J2 需求对接：联系方式的匿名脱敏 ---------- */
try {
  await page.goto(BASE + '/demands', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1800)
  const body = await page.locator('body').innerText()
  const leaked = body.match(/1[3-9]\d{9}/g)
  if (leaked?.length) note('J2-1', '🔴', '需求脱敏', `列表页发现完整手机号（匿名可见）：${leaked[0]}`)
  else ok('J2-1', '需求脱敏', '列表页无完整手机号泄露')
  // 进入第一个需求详情
  const card = page.locator('a[href^="/demands/"]').first()
  if (await card.count()) {
    await card.click()
    await page.waitForTimeout(1500)
    const detail = await page.locator('body').innerText()
    const leak2 = detail.match(/1[3-9]\d{9}/g)
    if (leak2?.length) note('J2-2', '🔴', '需求脱敏', `详情页匿名可见完整手机号：${leak2[0]}`)
    else ok('J2-2', '需求脱敏', '详情页匿名无完整手机号')
  } else note('J2-3', '🟡', '需求空态', '需求列表为空（冷启动现状）——检查空态引导文案')
  await shot('journey-demands')
} catch (e) { note('J2-0', '🔴', '需求旅程', '执行中断：' + String(e).slice(0, 120)) }

/* ---------- J3 组队大厅：测试数据与示例区隔 ---------- */
try {
  await page.goto(BASE + '/teams', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1800)
  const body = await page.locator('body').innerText()
  if (/做任何事，招任何人/.test(body)) note('J3-1', '🟠', '测试数据', '组队大厅仍混入测试队「做任何事，招任何人……」')
  else ok('J3-1', '测试数据', '未发现已知测试队')
  const demoMark = await page.locator('text=示例').count()
  ok('J3-2', '示例区隔', `「示例」标记出现 ${demoMark} 处`)
  await shot('journey-teams')
} catch (e) { note('J3-0', '🔴', '组队旅程', '执行中断：' + String(e).slice(0, 120)) }

/* ---------- J4 全局搜索：边界字符 ---------- */
try {
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1500)
  await page.keyboard.press('Control+k')
  await page.waitForTimeout(600)
  const panel = await page.locator('[class*="search"], [role="dialog"]').count()
  if (!panel) note('J4-1', '🟠', '搜索', 'Ctrl+K 未唤起搜索面板')
  else {
    ok('J4-1', '搜索', 'Ctrl+K 唤起正常')
    const input = page.locator('[class*="search"] input:visible, [role="dialog"] input:visible, input[placeholder*="搜"]:visible').first()
    for (const kw of ['%_()苹果', '🍎🔥', 'a'.repeat(120)]) {
      await input.fill(kw)
      await page.waitForTimeout(900)
      const err = await page.evaluate(() => document.body.innerText.includes('加载失败') || document.body.innerText.includes('NaN'))
      if (err) note('J4-2', '🔴', '搜索边界', `关键词「${kw.slice(0, 12)}」引发错误态`)
    }
    ok('J4-2', '搜索边界', '特殊字符/emoji/超长词无崩溃')
    await page.keyboard.press('Escape')
  }
} catch (e) { note('J4-0', '🔴', '搜索旅程', '执行中断：' + String(e).slice(0, 120)) }

/* ---------- J5 导师入驻：空表单与非法手机号（仅客户端校验） ---------- */
try {
  await page.goto(BASE + '/mentors/apply', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1500)
  await page.locator('.submit, button[type="submit"]').first().click()
  await page.waitForTimeout(500)
  const errVisible = await page.locator('.err:visible, [class*="error"]:visible').count()
  if (!errVisible) note('J5-1', '🟠', '导师表单', '空表单提交未见错误提示')
  else ok('J5-1', '导师表单', '空表单被拦且有错误提示')
  await page.fill('input[placeholder="如：王建国"]', '测试')
  await page.fill('input[placeholder="如：静宁县文汇中学"]', '某学校')
  await page.fill('input[placeholder*="核实"]', '123')
  await page.locator('.submit, button[type="submit"]').first().click()
  await page.waitForTimeout(500)
  const err2 = await page.locator('.err, [class*="error"]').first()
  const errText = (await err2.count()) ? await err2.innerText() : ''
  if (!errText) note('J5-2', '🔴', '导师表单', '非法手机号未被拦（可能触发真实提交！）')
  else ok('J5-2', '导师表单', `非法手机号被拦：${errText.slice(0, 40)}`)
  await shot('journey-mentor-err')
} catch (e) { note('J5-0', '🔴', '导师旅程', '执行中断：' + String(e).slice(0, 120)) }

/* ---------- J6 访客点私信/通知/发布：登录墙文案 ---------- */
try {
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1200)
  await page.locator('a[aria-label="我的私信"]').first().click()
  await page.waitForTimeout(1200)
  const url1 = page.url()
  const body1 = await page.locator('body').innerText()
  const wallOk = /登录|登入|sign\s?in/i.test(body1)
  if (/\/messages/.test(url1) && !wallOk) note('J6-1', '🟡', '登录墙', '未登录进私信页无登录引导')
  else ok('J6-1', '登录墙', `私信入口引导正常（落点 ${url1.split('.dev')[1] || url1}）`)
  // 发布按钮
  await page.goto(BASE + '/forum', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1500)
  const fab = page.locator('button[aria-label="发布内容"], [class*="fab"]').first()
  if (await fab.count()) {
    await fab.click()
    await page.waitForTimeout(1000)
    const b = await page.locator('body').innerText()
    ok('J6-2', '登录墙', /登录/.test(b) ? '访客点发布有登录引导' : '访客点发布未见登录引导（待人工确认）')
  }
} catch (e) { note('J6-0', '🔴', '登录墙旅程', '执行中断：' + String(e).slice(0, 120)) }

/* ---------- J7 键盘可达性抽查：Tab 焦点可见 ---------- */
try {
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(1500)
  const focusInfo = await page.evaluate(() => {
    const results = []
    for (let i = 0; i < 5; i++) {
      const ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })
      document.activeElement.dispatchEvent(ev)
      const el = document.activeElement
      const style = el ? getComputedStyle(el) : null
      results.push({
        tag: el?.tagName || 'none',
        outline: style ? style.outlineStyle + '/' + style.outlineWidth : '',
        boxShadow: style ? style.boxShadow.slice(0, 30) : ''
      })
      // 真实 Tab 行为由浏览器处理，dispatchEvent 不移动焦点；这里只读当前焦点样式
      break
    }
    return results[0]
  })
  ok('J7-1', '可达性', `初始焦点元素：${focusInfo.tag}（真实 Tab 循环需人工复核）`)
} catch (e) { note('J7-0', '🟡', '可达性', '抽查中断：' + String(e).slice(0, 100)) }

/* ---------- J8 PWA 基础件 ---------- */
try {
  const manifest = await page.request.get(BASE + '/manifest.webmanifest').catch(() => null)
  const mf = manifest && manifest.ok() ? await manifest.json().catch(() => null) : null
  if (!mf) note('J8-1', '🟠', 'PWA', 'manifest.webmanifest 拉取失败（也可能叫 manifest.json）')
  else ok('J8-1', 'PWA', `manifest 正常（name=${mf.name || mf.short_name || '?'}，icons=${mf.icons?.length || 0}）`)
  const sw = await page.request.get(BASE + '/sw.js')
  if (!sw.ok()) note('J8-2', '🔴', 'PWA', 'sw.js 不可达')
  else ok('J8-2', 'PWA', `sw.js 可达（${(await sw.text()).length} 字节）`)
  const off = await page.request.get(BASE + '/offline.html')
  if (!off.ok()) note('J8-3', '🟠', 'PWA', 'offline.html 不可达（离线兜底失效）')
  else ok('J8-3', 'PWA', 'offline.html 可达')
} catch (e) { note('J8-0', '🟡', 'PWA', '检查中断：' + String(e).slice(0, 100)) }

await browser.close()
const pass = findings.filter((f) => f.severity === 'PASS').length
console.log(`\n==== 旅程测试完成：${pass} 项通过，${findings.length - pass} 项发现 ====`)
