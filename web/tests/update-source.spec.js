/**
 * 更新源解析与版本比对（在真实浏览器里直接加载 Vite 模块，不依赖后端）
 *
 * 锁住三条容易退化的约定：
 *  1. 候选源去重、可用源会被记住（下次启动少一次探活）
 *  2. 清单取不到时必须返回 ok:false —— 绝不能把「检查失败」显示成「已是最新」
 *  3. 版本比对按 versionCode / 语义版本两个口径都成立
 */
import { test, expect } from '@playwright/test'

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:5173'

test.describe('更新源解析', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(BASE + '/')
  })

  test('候选源去重、记住可用源、清单地址拼接正确', async ({ page }) => {
    const r = await page.evaluate(async () => {
      localStorage.setItem('sx:update-base', 'https://a.example.com/')
      const m = await import('/src/services/update.js')
      const before = m.candidateBases()
      m.rememberBase('https://b.example.com//')
      return {
        before,
        after: m.candidateBases(),
        manifest: m.manifestUrl('https://c.example.com/'),
        apk: m.androidApkUrl('x y.apk', 'https://c.example.com')
      }
    })
    // 结尾斜杠被规范掉，且不会出现空串/重复
    expect(r.before).toEqual(['https://a.example.com'])
    expect(r.after).toEqual(['https://b.example.com'])
    expect(r.manifest).toBe('https://c.example.com/stable/latest.json')
    // 文件名要编码，中文/空格文件名在部分 CDN 上会 404
    expect(r.apk).toBe('https://c.example.com/stable/x%20y.apk')
  })

  test('清单拿不到时报失败，而不是谎报已是最新', async ({ page }) => {
    const r = await page.evaluate(async () => {
      localStorage.setItem('sx:update-base', 'https://offline.example.com')
      window.fetch = async () => new Response('', { status: 503 })
      const m = await import('/src/services/update.js')
      return m.checkForUpdate()
    })
    expect(r.ok).toBe(false)
    expect(r.reason).toBe('network')
  })

  test('清单可读时按版本号判断是否可更新', async ({ page }) => {
    const r = await page.evaluate(async () => {
      localStorage.setItem('sx:update-base', 'https://feed.example.com')
      const make = (version) => async () => new Response(JSON.stringify({
        version,
        channel: 'stable',
        notes: ['测试'],
        platforms: { windows: { file: 'a.exe', size: 1 } }
      }), { status: 200, headers: { 'content-type': 'application/json' } })

      const m = await import('/src/services/update.js')
      window.fetch = make('999.0.0')
      const newer = await m.checkForUpdate()
      window.fetch = make('0.0.1')
      const older = await m.checkForUpdate()
      return { newer: { ok: newer.ok, available: newer.available, version: newer.manifest?.version }, older: { available: older.available } }
    })
    expect(r.newer.ok).toBe(true)
    expect(r.newer.available).toBe(true)
    expect(r.newer.version).toBe('999.0.0')
    expect(r.older.available).toBe(false)
  })
})
