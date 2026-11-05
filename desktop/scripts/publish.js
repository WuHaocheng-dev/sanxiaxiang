#!/usr/bin/env node
/**
 * 发布更新清单
 * ---------------------------------------------------------------
 * 把一次打包的产物整理成一个「静态托管即可用」的目录：
 *
 *   release-channel/<channel>/
 *     latest.yml                        electron-updater 认的清单
 *     三下乡交流平台-Setup-<v>.exe       桌面安装包
 *     三下乡交流平台-<v>.apk             安卓安装包（若存在）
 *     latest.json                       跨端统一清单（安卓 / 官网用）
 *
 * latest.yml 由 electron-builder 生成，这里只做搬运 + 补 latest.json，
 * 避免手工维护两份版本信息导致对不上。
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const DESKTOP = path.resolve(__dirname, '..')
const ROOT = path.resolve(DESKTOP, '..')
const pkg = JSON.parse(fs.readFileSync(path.join(DESKTOP, 'package.json'), 'utf8'))
const VERSION = pkg.version

const cfg = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(DESKTOP, 'update.config.json'), 'utf8'))
  } catch {
    return {}
  }
})()
const CHANNEL = process.env.SX_UPDATE_CHANNEL || cfg.channel || 'stable'
const OUT = path.join(ROOT, 'release-channel', CHANNEL)

const log = (...a) => console.log(...a)

/* ---------- 版本说明 ---------- */

function readNotes() {
  // 支持 docs/CHANGELOG.md 里以「## v1.0.1」开头的段落
  const candidates = [
    path.join(ROOT, 'docs', 'CHANGELOG.md'),
    path.join(DESKTOP, 'CHANGELOG.md')
  ]
  for (const f of candidates) {
    if (!fs.existsSync(f)) continue
    const text = fs.readFileSync(f, 'utf8')
    const re = new RegExp(`##\\s*v?${VERSION.replace(/\./g, '\\.')}[^\\n]*\\n([\\s\\S]*?)(?=\\n##\\s|$)`)
    const m = text.match(re)
    if (m) {
      const notes = parseNotes(m[1])
      if (notes.length) return notes
    }
  }
  return [`版本 ${VERSION} 更新`]
}

/**
 * 把 CHANGELOG 段落变成「一句一条」的更新说明。
 *
 * 为什么不能直接照搬（踩过）：CHANGELOG 里写的是给人看的 Markdown，
 *   - `**定位终于定准了**` 这种加粗小标题，照搬进更新弹窗会显示成 `**…**` 乱码
 *   - 小标题行（`**…**` 独占一行）不是一条说明，混在列表里会让弹窗看起来很乱
 *   - 说明里带 `——`、`:` 都没问题，但带换行的段落要压成一行
 *
 * 规则：
 *   ① 只取列表项（`-` / `*` 开头）—— 那才是真正的「改了什么」；
 *      小标题是分组标签，不是一条说明，让它们只留在 CHANGELOG 里
 *   ② 去掉 Markdown 标记：加粗、行内代码、链接都只留文字（弹窗是纯文本）
 *   ③ 压成一行，去掉多余空白
 *
 * 若一段里一条列表项都没有（写法和预期不符），退而取全部非空行，
 * 保证更新说明永不为空。
 */
function parseNotes(section) {
  const stripMd = (s) =>
    s
      .replace(/\*\*(.+?)\*\*/g, '$1')     // 加粗 → 纯文字
      .replace(/`(.+?)`/g, '$1')            // 行内代码 → 纯文字
      .replace(/\[(.+?)\]\((.+?)\)/g, '$1') // 链接 → 只留文字
      .replace(/\s+/g, ' ')
      .trim()

  const items = []
  const others = []
  for (const raw of section.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const li = line.match(/^[-*]\s+(.*)$/)
    if (li) {
      const text = stripMd(li[1])
      if (text) items.push(text)
    } else if (!/^(?:#{1,6}\s+|\*\*.+\*\*)$/.test(line)) {
      const text = stripMd(line)
      if (text) others.push(text)
    }
  }
  return items.length ? items : others
}

/* ---------- 定位产物 ---------- */

function newestDir(prefix, need) {
  const dirs = fs.readdirSync(DESKTOP)
    .filter((d) => d.startsWith(prefix) && fs.statSync(path.join(DESKTOP, d)).isDirectory())
    .map((d) => ({ d, t: fs.statSync(path.join(DESKTOP, d)).mtimeMs }))
    .sort((a, b) => b.t - a.t)
  for (const { d } of dirs) {
    if (need.every((n) => fs.existsSync(path.join(DESKTOP, d, n)))) return path.join(DESKTOP, d)
  }
  return null
}

function sha256(file) {
  const h = crypto.createHash('sha256')
  h.update(fs.readFileSync(file))
  return h.digest('base64')
}

/* ---------- 主流程 ---------- */

const outDir = fs.existsSync(OUT) ? OUT : (fs.mkdirSync(OUT, { recursive: true }), OUT)
log(`\n[publish] 版本 v${VERSION} → 通道 ${CHANNEL}`)
log(`[publish] 输出目录 ${OUT}`)

// 1. 桌面安装包 + 版本元数据
// electron-builder 生成的清单文件名取决于 publish.channel：
//   通道 = latest  → latest.yml
//   通道 = stable  → stable.yml
// 两种都要认，否则换个通道名就静默跳过桌面端。
const setupName = `三下乡交流平台-Setup-${VERSION}.exe`
const srcDir = newestDir('dist-win', [setupName])
let desktop = null

if (srcDir) {
  const metaName = fs.readdirSync(srcDir).find((f) => /^(latest|stable|beta|alpha)\.yml$/i.test(f))
  // 更新包的下载地址一律用 ASCII 文件名：
  // 中文名在部分 CDN / 对象存储上会被转义成 %E4%B8%89…，个别服务直接 404，
  // 而自动更新一旦 404，用户只会看到"更新失败"。所以复制一份 ASCII 副本，
  // 并把清单里的 path / url 指向它——磁盘上仍然保留中文名给人工下载用。
  const asciiName = `Sanxiaxiang-Setup-${VERSION}.exe`
  fs.copyFileSync(path.join(srcDir, setupName), path.join(outDir, setupName))
  fs.copyFileSync(path.join(srcDir, setupName), path.join(outDir, asciiName))

  if (metaName) {
    let yml = fs.readFileSync(path.join(srcDir, metaName), 'utf8')
    yml = yml.split(setupName).join(asciiName)
    fs.writeFileSync(path.join(outDir, metaName), yml)
    if (metaName.toLowerCase() !== 'latest.yml') {
      fs.writeFileSync(path.join(outDir, 'latest.yml'), yml)
    }
  }

  const size = fs.statSync(path.join(outDir, asciiName)).size
  desktop = { file: asciiName, size, sha256: sha256(path.join(outDir, asciiName)) }
  log(`  ✓ 桌面安装包  ${(size / 1048576).toFixed(1)} MB`)
  log(`  ✓ 下载用 ASCII 副本 ${asciiName}`)
  log(metaName ? `  ✓ ${metaName}（已改写为 ASCII 路径）` : '  ! 缺版本元数据 yml，自动更新无法工作')
} else {
  log(`  ! 没找到 ${setupName}，跳过桌面端（先跑 npm run dist）`)
}

// 2. 安卓安装包
//
// 只认「文件名里带本版版本号」的那一个。
// 曾经踩过：这里回退到不带版本号的 三下乡交流平台.apk，于是桌面升到 1.2.0、
// 安卓包还是 1.1.2 的老文件，清单却写着 1.2.0 —— 安卓用户点更新，装完仍是旧版，
// 而我们自己完全看不出来。宁可这次不发安卓包，也不能发一个挂错版本号的包。
//
// 品牌改名后文件名有两种（"三下乡交流平台" 是旧名，"乡土青行" 是现名）：
// 两个都认，谁带本版版本号就用谁。
const apkCandidates = [
  path.join(ROOT, 'deliverables', `乡土青行-v${VERSION}.apk`),
  path.join(ROOT, 'deliverables', `三下乡交流平台-v${VERSION}.apk`)
]
const apkPaired = path.join(ROOT, 'deliverables', '乡土青行.apk')
let android = null
const apkSrc = apkCandidates.find((p) => fs.existsSync(p))
if (apkSrc) {
  const apkName = `Sanxiaxiang-${VERSION}.apk`
  // 同样使用 ASCII 文件名：安卓端由原生 HttpURLConnection 直接请求该地址
  fs.copyFileSync(apkSrc, path.join(outDir, apkName))
  fs.copyFileSync(apkSrc, path.join(outDir, `三下乡交流平台-${VERSION}.apk`))
  const size = fs.statSync(path.join(outDir, apkName)).size
  android = { file: apkName, size, sha256: sha256(path.join(outDir, apkName)), versionCode: readVersionCode() }
  log(`  ✓ 安卓安装包  ${(size / 1048576).toFixed(1)} MB  (versionCode ${android.versionCode})`)
} else {
  const why = fs.existsSync(apkPaired)
    ? `deliverables 里只有不带版本号的旧 APK（可能是别的版本），跳过以免挂错版本`
    : '没找到 APK'
  log(`  ! ${why}，本次不发布安卓端（需要时先跑 npm run build:apk）`)
}

/* ---------- 统一清单 ---------- */

const manifest = {
  version: VERSION,
  versionCode: readVersionCode(),
  channel: CHANNEL,
  releasedAt: new Date().toISOString(),
  notes: readNotes(),
  platforms: {
    ...(desktop ? { windows: desktop } : {}),
    ...(android ? { android } : {})
  }
}
fs.writeFileSync(path.join(outDir, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n')
log('  ✓ latest.json')

/* ---------- 清掉通道里其他版本的产物 ---------- */
// 每发一版都会往同一个目录里复制 90MB 的安装包，不清就无限膨胀；
// 更糟的是旧包和旧清单混在一起，人工下载时很容易点错。
// 只删「带版本号且不是本版」的文件，latest.* / yml 清单不动。
const pruneDirs = [outDir, path.join(ROOT, 'deliverables')]
let pruned = 0
for (const dir of pruneDirs) {
  if (!fs.existsSync(dir)) continue
  for (const f of fs.readdirSync(dir)) {
    if (!/\.(exe|apk|zip)$/i.test(f)) continue
    const m = f.match(/-v?(\d+\.\d+\.\d+)(\.(?:exe|apk|zip))$/i)
    if (!m || m[1] === VERSION) continue
    try {
      fs.rmSync(path.join(dir, f))
      pruned++
    } catch {
      log(`  ! 删不掉旧产物 ${f}（可能被占用），不影响本次发布`)
    }
  }
}
if (pruned) log(`  ✓ 清理旧版本产物 ${pruned} 个`)

/* ---------- 收尾提示 ---------- */

log('\n[publish] 下一步：把整个目录上传到静态托管，然后按需配置地址')
log(`          本地验证：npm run update:serve    （另开终端）`)
log(`          正式环境：把 update.config.json 的 baseUrl 改成你的域名根，注意末尾带 /${CHANNEL} 的上一级`)
log('')

function readVersionCode() {
  try {
    const g = fs.readFileSync(path.join(ROOT, 'web', 'android', 'app', 'build.gradle'), 'utf8')
    return Number((g.match(/versionCode\s+(\d+)/) || [])[1] || 1)
  } catch {
    return 1
  }
}
