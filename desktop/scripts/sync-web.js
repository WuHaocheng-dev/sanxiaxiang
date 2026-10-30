#!/usr/bin/env node
/**
 * sync-web.js —— 把 web/dist 的**最新**构建产物同步进 desktop/dist
 *
 * 为什么需要它：desktop/dist 是 Electron 打包时嵌入的网页副本（main.js 里
 * loadFile(dist/index.html)）。以前这一步靠手工复制，一旦漏做，electron-builder
 * 打出来的就是上一次的旧界面 —— 这是"怎么打包都是旧版"的头号原因。
 *
 * 流程：build web → 清空 desktop/dist → 复制 → 写入 build-info.json（供主进程显示版本）
 * 任何一步失败都直接退出非 0，绝不留下半旧半新的 dist。
 */
const { execSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const DESKTOP = path.resolve(__dirname, '..')
const WEB = path.resolve(DESKTOP, '..', 'web')
const WEB_DIST = path.join(WEB, 'dist')
const DESKTOP_DIST = path.join(DESKTOP, 'dist')

function log(msg) {
  console.log(`[sync-web] ${msg}`)
}

// ---------- 1. 构建 web ----------
log('构建 web（vite build）…')
execSync('npm run build', { cwd: WEB, stdio: 'inherit' })

if (!fs.existsSync(path.join(WEB_DIST, 'index.html'))) {
  console.error('[sync-web] 构建后仍找不到 web/dist/index.html，中止')
  process.exit(1)
}

// ---------- 2. 取构建产物的信息指纹 ----------
const assetsDir = path.join(WEB_DIST, 'assets')
const entryJs = fs.existsSync(assetsDir)
  ? fs.readdirSync(assetsDir).filter((f) => /^index-.*\.js$/.test(f))
  : []
if (entryJs.length === 0) {
  console.error('[sync-web] web/dist/assets 下没有入口 index-*.js，构建可能异常，中止')
  process.exit(1)
}

// ---------- 3. 清空并复制 ----------
/**
 * Windows 上 desktop/dist 里的 .asar 或 index.html 常被 Defender / 资源管理器预览
 * 抓着，rmSync 会 EBUSY；直接抛错会让整个打包停在这一步（"又打不出新包"的老毛病）。
 * 删不掉就改名挪开：改名只需要目录句柄，不需要删除权限，之后照样复制新内容进去。
 */
function clearDist() {
  try {
    fs.rmSync(DESKTOP_DIST, { recursive: true, force: true })
    log(`清空 ${DESKTOP_DIST}`)
    return true
  } catch (err) {
    const tag = `dist-stale-${Date.now()}`
    try {
      fs.renameSync(DESKTOP_DIST, path.join(DESKTOP, tag))
      log(`无法删除 desktop/dist（${err.code || '被占用'}），已改名为 ${tag} 继续`)
      return true
    } catch (err2) {
      // 连改名都失败：仍然继续往下走，用覆盖复制的方式更新，
      // 旧文件残留最多让包大一点，总比打不出包强；但要在日志里说清楚。
      log(`无法删除也无法改名 desktop/dist（${err2.code || '占用'}），改为覆盖复制，旧文件可能残留`)
      return false
    }
  }
}
const cleared = clearDist()
if (cleared && !fs.existsSync(DESKTOP_DIST)) fs.mkdirSync(DESKTOP_DIST, { recursive: true })

log('复制 web/dist → desktop/dist')
// 不用 fs.cpSync：Windows + Node 22 复制大量小文件时会让进程直接退出（exit 127），
// 连 try/catch 都接不住，结果 dist 静默为空、打出来的包没有前端资源。
// robocopy 是 Windows 原生工具，百万级文件都稳；退出码 0~7 均视为成功。
if (process.platform === 'win32') {
  const r = require('node:child_process').spawnSync(
    'robocopy',
    [WEB_DIST, DESKTOP_DIST, '/E', '/NFL', '/NDL', '/NJH', '/NJS', '/NC', '/NS', '/R:1', '/W:1'],
    { encoding: 'utf8' }
  )
  if (r.error || (typeof r.status === 'number' && r.status >= 8)) {
    console.error(`[sync-web] robocopy 失败（status=${r.status}）：${r.error?.message || r.stderr || ''}`)
    process.exit(1)
  }
} else {
  execSync(`cp -R "${WEB_DIST}/." "${DESKTOP_DIST}/"`, { stdio: 'inherit' })
}

// 复制结果自检：宁可停在这里，也不要打出没有前端资源的空壳包
const copied = fs.readdirSync(DESKTOP_DIST)
if (!copied.includes('index.html')) {
  console.error('[sync-web] 复制后 desktop/dist 里没有 index.html，中止')
  process.exit(1)
}

// ---------- 4. 写入版本指纹 ----------
const now = new Date()
const pad = (n) => String(n).padStart(2, '0')
const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`

const pkg = JSON.parse(fs.readFileSync(path.join(DESKTOP, 'package.json'), 'utf8'))
const info = {
  version: pkg.version,
  builtAt: stamp,
  builtAtISO: now.toISOString(),
  entry: entryJs[0],
  assetCount: fs.readdirSync(assetsDir).length
}
fs.writeFileSync(path.join(DESKTOP_DIST, 'build-info.json'), JSON.stringify(info, null, 2))

log(`完成：入口 ${info.entry}，${info.assetCount} 个资源，构建时间 ${stamp}`)

// ---------- 5. 预检 release 目录（防止重演 app.asar 被占用导致打包半途失败） ----------
// 历史故障：上一次打包的 exe 还在运行 → win-unpacked\resources\app.asar 被锁 →
// electron-builder 删不掉目录、中途退出，而旧 exe 仍留在 release 里，用户以为「打的还是旧版」。
const RELEASE = path.join(DESKTOP, 'dist-win')
if (fs.existsSync(RELEASE)) {
  try {
    fs.rmSync(RELEASE, { recursive: true, force: true })
    log('已清空旧的 release 目录')
  } catch (err) {
    // 不在这里退出：dist.js 会检测到占用并自动改用带时间戳的输出目录继续打包。
    console.warn('\n[sync-web] ⚠ dist-win 被占用（应用可能仍在运行，或杀软正在扫描），跳过清理。')
    console.warn('           npm run dist 会自动换一个干净目录输出，产物仍会分发到 deliverables。')
    console.warn(`           原始错误：${err.message}\n`)
  }
}
