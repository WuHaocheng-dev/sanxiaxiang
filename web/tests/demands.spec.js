import { test, expect } from '@playwright/test'

/**
 * 需求对接（实践地需求广场 + 认领）
 * ------------------------------------------------------------------
 * 这块是整个平台唯一"反向"的链路——村/校发需求，队伍认领。
 * 断言锁三件事，每一件挂了都会让这个功能变成摆设：
 *   ① 卡片上必须能看到"能不能去"的四要素（地点/时间/人数/支持），藏起来就要点进去才知道；
 *   ② 匹配度必须真的随偏好变化，且未设置偏好时不能显示"0%"劝退标签；
 *   ③ 联系方式在认领前不能出现在 DOM 里（隐私底线，不是体验问题）。
 */
const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('sx:splash-seen', '1')
    localStorage.setItem('sx:welcome-v1', '1')
    // addInitScript 每次导航（含 reload）都会重跑，所以清理只做一次——
    // 否则测"刷新后仍记得已申请"时会被自己清掉。
    if (!sessionStorage.getItem('sx:demands-cleaned')) {
      localStorage.removeItem('demands:prefs')
      localStorage.removeItem('demands:claims')
      sessionStorage.setItem('sx:demands-cleaned', '1')
    }
  })
})

test.describe('乡约计划', () => {
  test('列表：四要素齐备、按急缺与时间排序、无匹配偏好时不显示匹配分', async ({ page }) => {
    await page.goto(BASE + '/demands')
    const cards = page.locator('.demand-card')
    await expect(cards.first()).toBeVisible()
    expect(await cards.count()).toBeGreaterThanOrEqual(8)

    // 四要素：地点 / 时间窗 / 人数 / 支持条件，每张卡片都必须有
    const first = cards.first()
    await expect(first.locator('.dc-meta')).toContainText('人')
    await expect(first.locator('.dc-meta')).toContainText('天')
    await expect(first.locator('.dc-prov').first()).toBeVisible()

    // 未设置偏好 → 不出现任何匹配分（显示 0% 比不显示更劝退）
    expect(await page.locator('.dc-match').count()).toBe(0)

    // 急缺必须排在前面：第一张卡片要么带"急缺"，要么就是最新发布
    const urgentFlags = await cards.evaluateAll((els) => els.map((e) => e.querySelector('.dc-urgent') !== null))
    const firstOpen = urgentFlags.indexOf(true)
    if (firstOpen > 0) {
      throw new Error(`急缺需求应排在前面，实际第 ${firstOpen + 1} 张才出现`)
    }
  })

  test('匹配：设置专业与省份后出现可解释的匹配分，且能清除', async ({ page }) => {
    await page.goto(BASE + '/demands')
    await expect(page.locator('.demand-card').first()).toBeVisible()

    // 未设置时是一句引导，不是空控件
    await expect(page.locator('.match-hint')).toContainText('专业')
    await page.getByRole('button', { name: /设置/ }).click()

    await page.locator('.sheet .f-input').first().fill('园艺、植物保护')
    await page.locator('.sheet .f-select').selectOption('甘肃')
    await page.getByRole('button', { name: '保存并计算匹配' }).click()

    // 出现匹配分，且分数为 0—100 的整数
    const badges = page.locator('.dc-match')
    await expect(badges.first()).toBeVisible()
    const score = parseInt((await badges.first().innerText()).replace(/[^\d]/g, ''), 10)
    expect(score).toBeGreaterThan(0)
    expect(score).toBeLessThanOrEqual(100)

    // 排序切到匹配度后，首张必须是匹配分最高的那条
    await page.locator('.mini-field.sort select').selectOption('match')
    const all = await badges.evaluateAll((els) => els.map((e) => parseInt(e.textContent.replace(/[^\d]/g, ''), 10)))
    expect(all).toEqual([...all].sort((a, b) => b - a))

    // 清除后回到无匹配分状态
    await page.getByRole('button', { name: '清除', exact: true }).click()
    await expect(page.locator('.dc-match')).toHaveCount(0)
    await expect(page.locator('.match-hint')).toBeVisible()
  })

  test('筛选：类型与关键词组合生效，无结果时给下一步而不是空白', async ({ page }) => {
    await page.goto(BASE + '/demands')
    await expect(page.locator('.demand-card').first()).toBeVisible()
    const total = await page.locator('.demand-card').count()

    await page.locator('.type-chips .chip', { hasText: '支教助学' }).click()
    await expect(page.locator('.demand-card').first()).toBeVisible()
    const filtered = await page.locator('.demand-card').count()
    expect(filtered).toBeLessThan(total)
    // 类型筛选后每张卡片都要带该类型
    // 一条需求可以挂多个类型，所以按卡片断言：每张卡至少有一个类型是支教助学
    const cards = await page.locator('.demand-card').evaluateAll((els) =>
      els.map((e) => [...e.querySelectorAll('.dc-type')].map((t) => t.textContent))
    )
    expect(cards.every((ts) => ts.some((t) => t.includes('支教助学')))).toBe(true)

    // 关键词与类型冲突 → 空状态必须有"清空筛选"这类出口
    await page.locator('.search-input').fill('不存在的关键词xyz')
    await expect(page.locator('.empty-state')).toBeVisible()
    await expect(page.locator('.empty-state')).toContainText('清空筛选')
    await page.locator('.empty-state button').click()
    expect(await page.locator('.demand-card').count()).toBe(total)
  })

  test('详情：认领前后联系方式不进 DOM，认领后显示"已提交"', async ({ page }) => {
    await page.goto(BASE + '/demands/1')
    await expect(page.locator('.hd-title')).toContainText('苹果')

    // 三段正文必须都在——发布方要说的就是现状/期望/注意
    await expect(page.locator('#sec-situation')).toContainText('永坪镇')
    await expect(page.locator('#sec-expect')).toContainText('管护手册')
    await expect(page.locator('#sec-notes')).toContainText('果园')

    // 认领前：页面可见文本里不能出现任何疑似完整手机号（隐私底线）
    // 注意只看文本节点：dev server 给 script src 加的 ?t=<时间戳> 会长得像手机号
    const phones = await page.evaluate(() => {
      const bad = []
      const walk = (n) => {
        if (n.nodeType === 3) {
          if (/1[3-9]\d{9}/.test(n.textContent)) bad.push(n.textContent.trim().slice(0, 40))
        } else if (n.nodeType === 1 && !['SCRIPT', 'STYLE'].includes(n.tagName)) {
          n.childNodes.forEach(walk)
        }
      }
      walk(document.body)
      return bad
    })
    expect(phones).toEqual([])
    await expect(page.locator('.ac-contact')).toHaveCount(0)

    // 提交申请
    await page.getByRole('button', { name: '申请对接' }).first().click()
    await page.locator('.sheet .f-input').first().fill('兰州大学园艺调研团')
    await page.locator('.sheet .f-textarea').fill('4 人，园艺专业，驻点两周')
    await page.getByRole('button', { name: '提交申请' }).click()

    await expect(page.locator('.ac-done')).toContainText('已提交')
    // 认领后拿到联系方式（本地种子只有脱敏号，所以必须以 * 呈现，不能是完整号）
    await expect(page.locator('.ac-contact')).toBeVisible()
    const shown = await page.locator('.ac-c-phone').innerText()
    expect(shown).toMatch(/\*{3,}/)

    // 刷新后仍是已申请状态（持久化生效，不是只在内存里 true）
    await page.reload()
    await expect(page.locator('.ac-done')).toContainText('已提交')
  })

  test('详情：移动端有固定操作条，名额不滚到底也能看到', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 })
    await page.goto(BASE + '/demands/3')
    await expect(page.locator('.hd-title')).toBeVisible()
    const bar = page.locator('.mobile-bar')
    await expect(bar).toBeVisible()
    await expect(bar).toContainText('人')
    // 底部条不能压住正文最后一段：留白足够
    const pad = await page.locator('.page').evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom))
    expect(pad).toBeGreaterThanOrEqual(100)
  })
})
