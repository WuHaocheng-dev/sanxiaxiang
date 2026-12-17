#!/usr/bin/env node
/**
 * 统一版本号
 * ---------------------------------------------------------------
 * 一次改动同时写三处，避免「桌面 1.0.0 / 安卓 1.1.1」这种对不上的情况：
 *   desktop/package.json          version
 *   web/package.json              version
 *   web/android/app/build.gradle  versionName + versionCode（自增 1）
 *
 * 用法：
 *   npm run bump            # 补丁号 +1   1.1.2 → 1.1.3
 *   npm run bump minor      # 次版本号 +1 1.1.2 → 1.2.0
 *   npm run bump 2.0.0      # 指定版本
 */
const fs = require('fs')
const path = require('path')

const DESKTOP = path.resolve(__dirname, '..')
const ROOT = path.resolve(DESKTOP, '..')
const DESKTOP_PKG = path.join(DESKTOP, 'package.json')
const WEB_PKG = path.join(ROOT, 'web', 'package.json')
const GRADLE = path.join(ROOT, 'web', 'android', 'app', 'build.gradle')

const current = JSON.parse(fs.readFileSync(DESKTOP_PKG, 'utf8')).version
const arg = (process.argv[2] || 'patch').trim()

function nextVersion(cur, mode) {
  const m = cur.match(/^(\d+)\.(\d+)\.(\d+)/)
  if (!m) return '1.0.1'
  let [major, minor, patch] = m.slice(1).map(Number)
  if (mode === 'major') return `${major + 1}.0.0`
  if (mode === 'minor') return `${major}.${minor + 1}.0`
  if (mode === 'patch') return `${major}.${minor}.${patch + 1}`
  return mode.replace(/^v/, '')
}

const version = nextVersion(current, arg)
if (version === current) {
  console.error(`[bump] 版本号没有变化（${current}）`)
  process.exit(1)
}

// 1. desktop/package.json
const dPkg = JSON.parse(fs.readFileSync(DESKTOP_PKG, 'utf8'))
dPkg.version = version
fs.writeFileSync(DESKTOP_PKG, JSON.stringify(dPkg, null, 2) + '\n')

// 2. web/package.json
if (fs.existsSync(WEB_PKG)) {
  const wPkg = JSON.parse(fs.readFileSync(WEB_PKG, 'utf8'))
  wPkg.version = version
  fs.writeFileSync(WEB_PKG, JSON.stringify(wPkg, null, 2) + '\n')
}

// 3. Android
let code = null
if (fs.existsSync(GRADLE)) {
  let g = fs.readFileSync(GRADLE, 'utf8')
  const oldCode = Number((g.match(/versionCode\s+(\d+)/) || [])[1] || 0)
  code = oldCode + 1
  g = g.replace(/versionCode\s+\d+/, `versionCode ${code}`)
  g = g.replace(/versionName\s+"[^"]*"/, `versionName "${version}"`)
  fs.writeFileSync(GRADLE, g)
}

// 4. CHANGELOG 起一个空段落，发布时 publish.js 会读它作为更新说明
const CHANGELOG = path.join(ROOT, 'docs', 'CHANGELOG.md')
if (!fs.existsSync(CHANGELOG)) {
  fs.mkdirSync(path.dirname(CHANGELOG), { recursive: true })
  fs.writeFileSync(CHANGELOG, '# 更新日志\n\n> 每次发版在顶部加一段，`npm run publish` 会把它写进更新提示。\n')
}
const today = new Date().toISOString().slice(0, 10)
const log = fs.readFileSync(CHANGELOG, 'utf8')
if (!log.includes(`## v${version}`)) {
  const blank = `## v${version} · ${today}\n\n- 请在此填写本次更新内容\n\n`
  const idx = log.indexOf('\n## ')
  fs.writeFileSync(CHANGELOG, idx === -1 ? log + '\n' + blank : log.slice(0, idx + 1) + blank + log.slice(idx + 1))
}

console.log(`\n[bump] ${current} → ${version}`)
console.log(`       desktop/package.json`)
console.log(`       web/package.json`)
console.log(`       android versionName ${version}${code ? ` / versionCode ${code}` : ''}`)
console.log(`       docs/CHANGELOG.md（记得填更新说明）\n`)
