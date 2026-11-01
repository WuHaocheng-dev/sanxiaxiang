#!/usr/bin/env node
/**
 * 录入页视觉自检：拿一支队的真实令牌，用真浏览器打开 /intake/<token>，
 * 截图 + 检查关键元素是否渲染（队伍名、必填星标、照片按钮、提交按钮）。
 *
 * 为什么需要它：/intake 是免注册的外部页面，出问题时「别的队填不了」我们这边毫无感知，
 * 而且这页没法靠登录态掩盖问题 —— 它天生就是匿名视角。
 *
 * 用法：node scripts/check-intake-page.mjs [--team 1]
 */
import { resolve, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SITE = (process.env.SITE_URL || 'https://sanxiaxiang-team.pages.dev').replace(/\/+$/, '')
const argv = process.argv.slice(2)
const TEAM = Number(argv.includes('--team') ? argv[argv.indexOf('--team') + 1] : 1)

async function loadPlaywright() {
  try { return await import('playwright') } catch {
    const p = resolve(ROOT, 'web/node_modules/playwright/index.mjs')
    if (!existsSync(p)) { console.error('没装 playwright：cd web && npm i -D playwright'); process.exit(2) }
    return import(pathToFileURL(p).href)
  }
}

const sql = (q) =>
  JSON.parse(
    execFileSync(process.execPath, [resolve(ROOT, 'scripts/db-query.mjs'), '--json', q], {
      encoding: 'utf8',
      env: { ...process.env, HTTP_PROXY: '', HTTPS_PROXY: '', http_proxy: '', https_proxy: '' }
    })
  )

const rows = sql(`select token from public.team_intake_tokens where team_id = ${TEAM}`)
const token = rows?.[0]?.token
if (!token) { console.error(`队伍 ${TEAM} 没有令牌`); process.exit(1) }

const { chromium } = await loadPlaywright()
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 430, height: 900 }, deviceScaleFactor: 2 })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })

const url = `${SITE}/intake/${token}`
await page.goto(url, { waitUntil: 'networkidle' })
await page.waitForTimeout(800)

const teamName = await page.locator('h1').first().textContent().catch(() => '')
const hasSubmit = await page.getByRole('button', { name: /提交/ }).count()
const hasPhoto = await page.getByRole('button', { name: /照片/ }).count()
const body = await page.locator('body').innerText()

const checks = [
  ['队伍名渲染', Boolean(teamName && teamName.trim()), teamName?.trim()],
  ['有提交按钮', hasSubmit > 0, `${hasSubmit} 个`],
  ['有照片入口', hasPhoto > 0, `${hasPhoto} 个`],
  ['提示必填项', /必填|标 \*/.test(body), ''],
  ['无 JS 报错', errors.length === 0, errors.slice(0, 2).join(' | ')]
]

console.log(`\n${url}\n`)
for (const [name, ok, extra] of checks) console.log(`  ${ok ? '✓' : '✗'} ${name}${extra ? ` (${extra})` : ''}`)

const shot = resolve(ROOT, `.tmp-intake-${TEAM}.png`)
await page.screenshot({ path: shot, fullPage: true })
console.log(`\n截图：${shot}`)
await browser.close()
if (checks.some((c) => !c[1])) process.exitCode = 1
