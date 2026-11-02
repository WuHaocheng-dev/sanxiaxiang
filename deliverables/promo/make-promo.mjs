#!/usr/bin/env node
/**
 * 宣传物料生成：二维码（矢量 + 位图）+ A5 宣传卡（PNG 用于微信转发 / PDF 用于打印）。
 *
 * 为什么要有这个脚本：宣传物料是「改一次链接就要全部重做」的东西，
 * 手搓 PNG 三个月后就没人知道当初怎么拼的了。这里把二维码和卡片一起
 * 从同一个 SITE 常量生成，将来换域名只改一行再跑一遍。
 *
 * 用法：node deliverables/promo/make-promo.mjs [--site https://xxx]
 */
import { resolve, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import QRCode from 'qrcode'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')

const argv = process.argv.slice(2)
const SITE = (argv.includes('--site') ? argv[argv.indexOf('--site') + 1] : 'https://sanxiaxiang-team.pages.dev').replace(/\/+$/, '')
const VERSION = 'v1.2.3'

const ASSETS = resolve(HERE, 'assets')
const OUT_QR = resolve(HERE, '三下乡交流平台-二维码.png')

async function loadPlaywright() {
  try { return await import('playwright') } catch {
    const p = resolve(ROOT, 'web/node_modules/playwright/index.mjs')
    if (!existsSync(p)) { console.error('没装 playwright：cd web && npm i -D playwright'); process.exit(2) }
    return import(pathToFileURL(p).href)
  }
}

const QR_OPTS = {
  errorCorrectionLevel: 'H',      // 高纠错：海报印刷磨损、反光、手机拍歪都能扫
  margin: 2,
  color: { dark: '#16241b', light: '#ffffff' },
}

async function makeQr(url, base) {
  await QRCode.toFile(resolve(ASSETS, `${base}.png`), url, { ...QR_OPTS, type: 'png', width: 1200 })
  const svg = await QRCode.toString(url, { ...QR_OPTS, type: 'svg', width: 1200 })
  await fs.writeFile(resolve(ASSETS, `${base}.svg`), svg, 'utf8')
  console.log(`  ✓ ${base}.png / ${base}.svg  ← ${url}`)
}

async function main() {
  await fs.mkdir(ASSETS, { recursive: true })

  console.log('生成二维码：')
  await makeQr(SITE, 'qr-main')
  await makeQr(`${SITE}/download`, 'qr-download')
  await fs.copyFile(resolve(ASSETS, 'qr-main.png'), OUT_QR)

  // 模板与产物分离：每次从 .template.html 生成，模板里的占位符才不会被覆盖丢失
  const tplPath = resolve(HERE, 'promo-card-A5.template.html')
  const htmlPath = resolve(HERE, 'promo-card-A5.html')
  const tpl = await fs.readFile(tplPath, 'utf8')
  const html = tpl
    .replaceAll('{{SITE}}', SITE)
    .replaceAll('{{SITE_HOST}}', SITE.replace(/^https?:\/\//, ''))
    .replaceAll('{{VERSION}}', VERSION)
  await fs.writeFile(htmlPath, html, 'utf8')

  const { chromium } = await loadPlaywright()
  const browser = await chromium.launch()
  // A5 = 148×210mm = 559.37×793.7 CSS px；×3.125 ≈ 300dpi，印刷与转发都够
  const page = await browser.newPage({ viewport: { width: 560, height: 794 }, deviceScaleFactor: 3.125 })
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(300)

  const card = await page.$('#card')
  await card.screenshot({ path: resolve(HERE, '三下乡交流平台-宣传卡-A5.png') })
  console.log('  ✓ 三下乡交流平台-宣传卡-A5.png')

  // PDF 走页面自带的 @page A5，矢量文字，打印店直接印不会糊
  const pdfPage = await browser.newPage()
  await pdfPage.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' })
  await pdfPage.evaluate(() => document.fonts.ready)
  await pdfPage.pdf({ path: resolve(HERE, '三下乡交流平台-宣传卡-A5-打印版.pdf'), format: 'A5', printBackground: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } })
  console.log('  ✓ 三下乡交流平台-宣传卡-A5-打印版.pdf')

  await browser.close()
  console.log(`\n完成：SITE=${SITE}  VERSION=${VERSION}`)
}

main().catch((e) => { console.error(e); process.exit(1) })
