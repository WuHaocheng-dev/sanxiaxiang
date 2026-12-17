#!/usr/bin/env node
/**
 * dist.js —— 一条命令完成 Windows 桌面端打包（npm run dist）
 *
 * 依次执行：
 *   1. scripts/sync-web.js  构建 web → 同步到 desktop/dist → 写构建指纹 → 清空旧输出
 *   2. electron-builder     生成 Setup 安装包 + 便携版
 *   3. 把产物覆盖到 deliverables/（这一步以前靠手拷，漏了就永远拿旧包）
 *
 * 关键：自动注入国内镜像 ELECTRON_BUILDER_BINARIES_MIRROR。
 * 不设的话 electron-builder 会去 release-assets.githubusercontent.com 拉
 * winCodeSign / nsis 工具包，国内网络经常 502 Bad Gateway，表现为
 * 「win-unpacked 生成了但 exe 没有」—— 也就是看起来"打的还是旧版"。
 */
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const DESKTOP = path.resolve(__dirname, '..')
const DELIVERABLES = path.resolve(DESKTOP, '..', 'deliverables')
const MIRROR = 'https://registry.npmmirror.com/-/binary/electron-builder-binaries/'
// Electron 本体（electron-vXX-win32-x64.zip）走的是另一套变量：ELECTRON_MIRROR。
// 少了它，electron-builder 会去 release-assets.githubusercontent.com 拉包，国内必 502。
const ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/'

const env = {
  ...process.env,
  ELECTRON_BUILDER_BINARIES_MIRROR: process.env.ELECTRON_BUILDER_BINARIES_MIRROR || MIRROR,
  ELECTRON_MIRROR: process.env.ELECTRON_MIRROR || ELECTRON_MIRROR
}

/**
 * 选定输出目录。
 * 上一次的产物常被系统句柄锁住（explorer 预览、Defender 扫描、delete-pending 状态），
 * 此时 electron-builder 清目录会 EBUSY 失败。与其让用户去"重启一下再试"，不如
 * 自动换一个干净目录继续打包，产物照样分发到 deliverables。
 */
function pickOutDir() {
  const base = path.join(DESKTOP, 'dist-win')
  try {
    if (fs.existsSync(base)) fs.rmSync(base, { recursive: true, force: true })
    return { dir: base, fallback: false }
  } catch {
    const now = new Date()
    const pad = (n) => String(n).padStart(2, '0')
    const tag = `${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
    const alt = path.join(DESKTOP, `dist-win-${tag}`)
    console.log(`\n[dist] ⚠ dist-win 被占用（可能有残留句柄或杀软正在扫描），本次改输出到 ${path.basename(alt)}`)
    console.log('       产物仍会正常分发到 deliverables；旧目录重启后可手动清理。')
    return { dir: alt, fallback: true }
  }
}

/**
 * 清理历史打包输出。
 * pickOutDir 在 dist-win 被句柄占用时会退到 dist-win-{MMDD-HHMM}，每次 450MB 以上；
 * 以前没人清，实测堆了 4 份共 1.8GB。策略：同一类目录只留最新一份，其余删掉；
 * 删不掉的跳过并提示。
 */
function pruneOldBuilds() {
  let entries
  try {
    entries = fs
      .readdirSync(DESKTOP, { withFileTypes: true })
      .filter((e) => e.isDirectory() && (e.name.startsWith('dist-win-') || e.name.startsWith('dist-stale-')))
      .map((e) => {
        const full = path.join(DESKTOP, e.name)
        return { full, name: e.name, at: fs.statSync(full).mtimeMs }
      })
      .sort((a, b) => b.at - a.at)
  } catch {
    return
  }
  if (entries.length <= 1) return
  for (const old of entries.slice(1)) {
    try {
      fs.rmSync(old.full, { recursive: true, force: true })
      console.log(`[dist] 清理历史产物：${old.name}`)
    } catch {
      console.log(`[dist] ⚠ 历史产物被占用，本次跳过：${old.name}（关闭资源管理器预览后重试）`)
    }
  }
}

pruneOldBuilds()
const OUT = pickOutDir().dir

function run(label, cmd, args) {
  console.log(`\n=== ${label} ===`)
  // 只有 npx 需要经由 cmd.exe 解析（npx 是 .cmd 包装脚本）；
  // node 自身的可执行路径可能带空格（例如用户名目录是 “Doubao User Data”），
  // 一旦走 shell 就会被按空格拆成两段，报 “'C:\Users\Lenovo\AppData' 不是命令”。
  const useShell = process.platform === 'win32' && cmd === 'npx'
  const r = spawnSync(cmd, args, { cwd: DESKTOP, stdio: 'inherit', env, shell: useShell })
  if (r.error || r.status !== 0) {
    console.error(`\n[dist] ❌ ${label} 失败（status=${r.status}）`)
    if (r.error) console.error(r.error.message)
    process.exit(r.status || 1)
  }
}

function sizeOf(file) {
  return `${(fs.statSync(file).size / 1024 / 1024).toFixed(1)} MB`
}

/**
 * 把打包产物分发给 deliverables/。
 * 除了保留产物原名，便携版再写一份去掉版本号的别名，覆盖掉历史遗留的旧文件，
 * 避免"目录里同时躺着新旧两个 exe、用户双击了旧的那个"。
 */
function deliver() {
  if (!fs.existsSync(OUT)) {
    console.error('[dist] ❌ 找不到 dist-win，打包可能没有产出')
    process.exit(1)
  }
  const exes = fs.readdirSync(OUT).filter((f) => f.toLowerCase().endsWith('.exe'))
  if (exes.length === 0) {
    console.error('[dist] ❌ dist-win 下没有任何 .exe，打包未真正完成')
    process.exit(1)
  }

  fs.mkdirSync(DELIVERABLES, { recursive: true })
  console.log(`\n=== ③ 分发到 ${path.relative(DESKTOP, DELIVERABLES)} ===`)

  for (const name of exes) {
    const src = path.join(OUT, name)
    const dst = path.join(DELIVERABLES, name)
    fs.copyFileSync(src, dst)
    console.log(`  → ${name}  (${sizeOf(dst)})`)

    // 便携版额外写一份不带版本号的别名，覆盖历史文件
    const aliasMatch = name.match(/^(.*)-(\d+\.\d+\.\d+)(\.exe)$/i)
    if (aliasMatch && /便携/.test(name)) {
      const alias = `${aliasMatch[1]}${aliasMatch[3]}`
      const aliasPath = path.join(DELIVERABLES, alias)
      fs.copyFileSync(src, aliasPath)
      console.log(`  → ${alias}  (别名，${sizeOf(aliasPath)})`)
    }
  }

  // 清掉可能残留的旧 exe：只保留本次分发过的，防止用户点到僵尸文件
  const keep = new Set(exes)
  for (const name of exes) {
    const m = name.match(/^(.*)-(\d+\.\d+\.\d+)(\.exe)$/i)
    if (m && /便携/.test(name)) keep.add(`${m[1]}${m[3]}`)
  }
  for (const f of fs.readdirSync(DELIVERABLES)) {
    if (f.toLowerCase().endsWith('.exe') && !keep.has(f)) {
      const p = path.join(DELIVERABLES, f)
      const stamp = fs.statSync(p).mtime.toISOString().slice(0, 16).replace('T', ' ')
      console.log(`  ⚠ 发现未在本次产物中的 exe，已跳过（可能是历史版本）：${f}  修改时间 ${stamp}`)
    }
  }
}

run('① 构建并同步前端资源', process.execPath, ['scripts/sync-web.js'])
run('② 打包 Windows 安装包', 'npx', ['electron-builder', `--config.directories.output=${OUT}`])
deliver()

console.log('\n[dist] ✅ 完成')
console.log(`        安装包目录：${OUT}`)
console.log(`        交付目录：  ${DELIVERABLES}`)
