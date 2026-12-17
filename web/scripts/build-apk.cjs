#!/usr/bin/env node
/**
 * build-apk.js —— 一条命令产出安卓安装包（npm run build:apk）
 *
 * 依次执行：
 *   1. vite build（web/dist）
 *   2. cap copy android（把 dist 复制进 android/app/src/main/assets/public）
 *   3. gradlew assembleDebug
 *   4. 复制 apk 到 deliverables/，并校验包内入口 js 与 web 构建一致
 *
 * 为什么要校验：Capacitor 的 assets 是"复制过去"的快照，一旦漏了 cap copy，
 * Gradle 会因为「资源没变化」直接 UP-TO-DATE，打出来的还是上一版 APK —— 和
 * 桌面端「dist 忘了同步」是同一类坑。
 */
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const WEB = path.resolve(__dirname, '..')
const ANDROID = path.join(WEB, 'android')
const APK = path.join(ANDROID, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk')
const DELIVERABLES = path.resolve(WEB, '..', 'deliverables')

const isWin = process.platform === 'win32'

function run(label, cmd, args, cwd = WEB) {
  console.log(`\n=== ${label} ===`)
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: isWin })
  if (r.error || r.status !== 0) {
    console.error(`\n[apk] ❌ ${label} 失败（status=${r.status}）`)
    if (r.error) console.error(r.error.message)
    process.exit(r.status || 1)
  }
}

/** 从 index.html 里取入口 hash，用于确认包内是这一版 */
function entryOf(htmlPath) {
  const html = fs.readFileSync(htmlPath, 'utf8')
  const m = html.match(/assets\/index-[A-Za-z0-9_-]+\.js/)
  return m ? m[0] : null
}

run('① 构建 web', isWin ? 'npm.cmd' : 'npm', ['run', 'build'])
run('② 同步到安卓工程', isWin ? 'npx.cmd' : 'npx', ['cap', 'copy', 'android'])
run('③ 打包 APK', isWin ? 'gradlew.bat' : './gradlew', ['assembleDebug', '--console=plain'], ANDROID)

if (!fs.existsSync(APK)) {
  console.error('[apk] ❌ 没找到 app-debug.apk，构建可能未真正产出')
  process.exit(1)
}

// 校验：web 构建入口 == 安卓工程内嵌入口
const webEntry = entryOf(path.join(WEB, 'dist', 'index.html'))
const androidEntry = entryOf(path.join(ANDROID, 'app', 'src', 'main', 'assets', 'public', 'index.html'))
if (webEntry !== androidEntry) {
  console.error(`[apk] ❌ 版本不一致：web=${webEntry} android=${androidEntry}`)
  process.exit(1)
}
console.log(`\n[apk] 资源校验通过，入口 ${webEntry}`)

// 分发（build.gradle 是 Groovy，直接从文本里取 versionName）
const gradle = fs.readFileSync(path.join(ANDROID, 'app', 'build.gradle'), 'utf8')
const versionName = (gradle.match(/versionName\s+"([^"]+)"/) || [])[1] || 'x'
fs.mkdirSync(DELIVERABLES, { recursive: true })

const targets = ['乡土青行.apk', `乡土青行-v${versionName}.apk`]
for (const name of targets) {
  const dst = path.join(DELIVERABLES, name)
  fs.copyFileSync(APK, dst)
  console.log(`  → ${name}  (${(fs.statSync(dst).size / 1024 / 1024).toFixed(1)} MB)`)
}

console.log('\n[apk] ✅ 完成')
console.log(`       产物：${APK}`)
console.log(`       交付：${DELIVERABLES}`)
