#!/usr/bin/env node
/**
 * 发布前自检：确认「更新清单」和「磁盘上的包」真的对得上。
 *
 *   node scripts/verify-release.js
 *
 * 检查项：
 *   1. <channel>.yml / latest.yml 里写的文件名、大小、sha512 与磁盘文件一致
 *   2. latest.json 里 windows / android 的 size、sha256 与磁盘文件一致
 *   3. 文件名是纯 ASCII（含中文的地址在部分 CDN 上会 404，自动更新就静默失败）
 *   4. 版本号三处一致：package.json / build.gradle / 清单
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const DESKTOP = path.resolve(__dirname, '..')
const ROOT = path.resolve(DESKTOP, '..')
const pkg = JSON.parse(fs.readFileSync(path.join(DESKTOP, 'package.json'), 'utf8'))

const cfg = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(DESKTOP, 'update.config.json'), 'utf8')) } catch { return {} }
})()
const CHANNEL = process.env.SX_UPDATE_CHANNEL || cfg.channel || 'stable'
const DIR = path.join(ROOT, 'release-channel', CHANNEL)

const errors = []
const warns = []
const ok = (m) => console.log(`  ✓ ${m}`)
const bad = (m) => { errors.push(m); console.log(`  ✗ ${m}`) }
const warn = (m) => { warns.push(m); console.log(`  ! ${m}`) }

function sha512Base64(file) {
  return crypto.createHash('sha512').update(fs.readFileSync(file)).digest('base64')
}
function sha256Base64(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('base64')
}

console.log(`\n[verify] 通道 ${CHANNEL}  版本 v${pkg.version}`)
console.log(`[verify] 目录 ${DIR}`)

if (!fs.existsSync(DIR)) {
  console.error(`\n[verify] ❌ 目录不存在，先跑 npm run publish:channel`)
  process.exit(1)
}

/* ---------- 1. yml ---------- */

const ymlName = fs.readdirSync(DIR).find((f) => /^(latest|stable|beta|alpha)\.yml$/i.test(f))
if (!ymlName) {
  bad('缺少版本元数据 yml（electron-updater 无法检查更新）')
} else {
  const text = fs.readFileSync(path.join(DIR, ymlName), 'utf8')
  const version = (text.match(/^version:\s*(\S+)/m) || [])[1]
  const file = (text.match(/^\s*-\s*url:\s*(.+)$/m) || [])[1]?.trim()
  const size = Number((text.match(/^\s*size:\s*(\d+)/m) || [])[1])
  const sha512 = (text.match(/^sha512:\s*(\S+)/m) || [])[1]

  version === pkg.version ? ok(`${ymlName} 版本 ${version}`) : bad(`${ymlName} 版本 ${version} ≠ package.json ${pkg.version}`)

  if (!file) {
    bad(`${ymlName} 里没有文件条目`)
  } else {
    const target = path.join(DIR, file)
    if (!fs.existsSync(target)) {
      bad(`${ymlName} 指向的 ${file} 不存在`)
    } else {
      const realSize = fs.statSync(target).size
      realSize === size ? ok(`${file} 大小一致 ${(size / 1048576).toFixed(1)} MB`) : bad(`${file} 大小不一致：清单 ${size} / 实际 ${realSize}`)
      sha512 && sha512Base64(target) === sha512 ? ok(`${file} sha512 校验通过`) : bad(`${file} sha512 校验失败（清单与文件不匹配）`)
    }
    /[^\x20-\x7E]/.test(file) ? warn(`清单里的文件名含非 ASCII 字符：${file}`) : ok('下载文件名是 ASCII（跨 CDN 安全）')
  }
}

/* ---------- 2. latest.json ---------- */

const jsonPath = path.join(DIR, 'latest.json')
if (!fs.existsSync(jsonPath)) {
  bad('缺少 latest.json（安卓端与官网靠它判断版本）')
} else {
  const m = JSON.parse(fs.readFileSync(jsonPath, 'utf8'))
  m.version === pkg.version ? ok(`latest.json 版本 ${m.version}`) : bad(`latest.json 版本 ${m.version} ≠ ${pkg.version}`)
  if (!m.notes?.length) warn('latest.json 没有更新说明（更新提示会只显示版本号）')

  for (const key of ['windows', 'android']) {
    const a = m.platforms?.[key]
    if (!a) { warn(`latest.json 缺少 ${key} 平台产物`); continue }
    const f = path.join(DIR, a.file)
    if (!fs.existsSync(f)) { bad(`${key} 产物 ${a.file} 不存在`); continue }
    const real = fs.statSync(f).size
    real === a.size ? ok(`${key} 产物大小一致`) : bad(`${key} 产物大小不一致：${a.size} / ${real}`)
    sha256Base64(f) === a.sha256 ? ok(`${key} 产物 sha256 校验通过`) : bad(`${key} 产物 sha256 不一致`)
  }
}

/* ---------- 3. 版本号一致性 ---------- */

try {
  const gradle = fs.readFileSync(path.join(ROOT, 'web', 'android', 'app', 'build.gradle'), 'utf8')
  const name = (gradle.match(/versionName\s+"([^"]+)"/) || [])[1]
  name === pkg.version ? ok(`安卓 versionName ${name}`) : bad(`安卓 versionName ${name} ≠ ${pkg.version}（先跑 npm run bump）`)
} catch { warn('读不到 android/app/build.gradle') }

/* ---------- 4. 更新源是否配置 ---------- */

if (!cfg.baseUrl) {
  warn('update.config.json 的 baseUrl 还是空的：应用不会自动检查更新（本地可用 SX_UPDATE_URL 覆盖）')
} else {
  ok(`更新源 ${cfg.baseUrl}/${CHANNEL}/`)
}

/* ---------- 结论 ---------- */

if (errors.length === 0) {
  console.log(`\n[verify] ✅ 通过${warns.length ? `（${warns.length} 条提醒）` : ''}\n`)
  process.exit(0)
}
console.log(`\n[verify] ❌ ${errors.length} 项不通过——这样发出去，用户会收到"更新失败"\n`)
process.exit(1)
