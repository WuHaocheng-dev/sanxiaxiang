#!/usr/bin/env node
/**
 * 把三端安装包发到 GitHub Releases，供站点 /dl 代理下载。
 *
 * 用法：
 *   node scripts/publish-release.mjs --dry-run     只打印将要执行的 gh 命令
 *   node scripts/publish-release.mjs               发版 + 上传 + 校验
 *   node scripts/publish-release.mjs --repo me/repo --tag v1.2.3
 *
 * 前提：
 *   - 装了 gh（GitHub CLI）并已 gh auth login；或用环境变量 GITHUB_TOKEN
 *   - 仓库必须是 **public**：私有仓库的 release 资产匿名下载会 403，
 *     访客点下载只会看到 404/登录页。代码可以私，但发布仓得公开。
 *
 * 资源命名与 deploy 脚本保持一致（scripts/deploy-cf.mjs 的 asciiInstallerName）：
 *   三下乡交流平台-Setup-1.2.3.exe  → Sanxiaxiang-Setup-1.2.3.exe
 *   三下乡交流平台-便携版-1.2.3.exe  → Sanxiaxiang-Portable-1.2.3.exe
 *   三下乡交流平台-v1.2.3.apk        → Sanxiaxiang-1.2.3.apk
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import fss from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FEED = path.join(ROOT, 'release-channel', 'stable')
const INSTALLERS = path.join(ROOT, 'deliverables')
const TMP = path.join(ROOT, '.release-assets')

const args = process.argv.slice(2)
const DRY = args.includes('--dry-run')
const argVal = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}

const log = (...a) => console.log(...a)
const ok = (m) => log(`  \x1b[32m✓\x1b[0m ${m}`)
const warn = (m) => log(`  \x1b[33m!\x1b[0m ${m}`)
const die = (m) => {
  console.error(`\n\x1b[31m✗ ${m}\x1b[0m\n`)
  process.exit(1)
}

function readVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(FEED, 'latest.json'), 'utf8'))
  } catch {
    die('读不到 release-channel/stable/latest.json，先跑 desktop 的 publish.js 生成清单')
  }
}

/** 与 deploy-cf.mjs 同名的映射，改一处要同时改 */
function asciiInstallerName(name, version) {
  const ext = path.extname(name).toLowerCase()
  if (ext === '.apk') return `Sanxiaxiang-${version}.apk`
  if (/便携|portable/i.test(name)) return `Sanxiaxiang-Portable-${version}.exe`
  if (/setup|安装/i.test(name)) return `Sanxiaxiang-Setup-${version}.exe`
  return `Sanxiaxiang-${version}${ext}`
}

function gh(argv, { capture = false, allowFail = false } = {}) {
  const res = spawnSync('gh', argv, {
    cwd: ROOT,
    stdio: capture ? 'pipe' : 'inherit',
    encoding: 'utf8',
    shell: process.platform === 'win32',
    env: { ...process.env }
  })
  if (capture) return { code: res.status, out: `${res.stdout || ''}${res.stderr || ''}`.trim() }
  if (res.status !== 0 && !allowFail) die(`gh ${argv.slice(0, 2).join(' ')} 失败（exit ${res.status}）`)
  return res
}

function detectRepo() {
  const explicit = argVal('--repo') || process.env.GH_REPO
  if (explicit) return explicit
  const r = gh(['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'], { capture: true })
  if (r.code === 0 && r.out) return r.out.split(/\s+/).pop()
  return 'WuHaocheng-dev/sanxiaxiang'
}

async function main() {
  const manifest = readVersion()
  const version = manifest.version
  const tag = argVal('--tag') || `v${version}`
  const repo = detectRepo()

  log(`\n发布目标：${repo} @ ${tag}（版本 ${version}）`)
  log(`模式：${DRY ? 'DRY-RUN' : '正式发布'}`)

  /* 1. 检查 gh 登录态与仓库可见性 */
  const auth = gh(['auth', 'status'], { capture: true })
  if (auth.code !== 0) {
    die(`gh 未登录：先执行 gh auth login（或设置 GITHUB_TOKEN）\n${auth.out.slice(0, 300)}`)
  }
  ok('gh 已登录')

  const vis = gh(['repo', 'view', repo, '--json', 'visibility,name', '-q', '.visibility'], { capture: true })
  const visibility = (vis.code === 0 ? vis.out : '').toUpperCase()
  if (visibility === 'PRIVATE') {
    warn('⚠️  仓库是 PRIVATE：release 资产匿名访问会 403，访客点下载只会看到登录页。')
    warn('    建议把安装包放到一个 public 的「发布专用」仓库，再用 GH_REPO=你/repo 重新跑。')
    if (!args.includes('--allow-private')) {
      die('已中止（确认要发就加 --allow-private）')
    }
  } else if (visibility) {
    ok(`仓库可见性：${visibility}`)
  }

  /* 2. 准备 ASCII 命名的资产副本 */
  await fss.rm(TMP, { recursive: true, force: true })
  await fss.mkdir(TMP, { recursive: true })
  const files = (await fss.readdir(INSTALLERS)).filter((n) => /\.(exe|apk)$/i.test(n))
  if (!files.length) die('deliverables/ 里没有 exe/apk，先打包：cd desktop && npm run dist')
  const assets = []
  for (const n of files) {
    const ascii = asciiInstallerName(n, version)
    const dst = path.join(TMP, ascii)
    await fss.copyFile(path.join(INSTALLERS, n), dst)
    const mb = (fs.statSync(dst).size / 1048576).toFixed(1)
    ok(`${n} → ${ascii}（${mb} MB）`)
    assets.push(dst)
  }
  for (const n of ['latest.json', 'latest.yml']) {
    const p = path.join(FEED, n)
    if (fs.existsSync(p)) {
      const dst = path.join(TMP, n)
      await fss.copyFile(p, dst)
      ok(`清单 ${n} 一并上传（便于排查/手工校验）`)
      assets.push(dst)
    }
  }

  /* 3. 发版 + 上传 */
  const notes = Array.isArray(manifest.notes) && manifest.notes.length
    ? manifest.notes.map((n) => `- ${n}`).join('\n')
    : `版本 ${version}`
  const notesFile = path.join(TMP, 'notes.md')
  await fss.writeFile(
    notesFile,
    `## 三下乡交流平台 ${version}\n\n${notes}\n\n### 安装包\n\n` +
      files.map((n) => `- ${asciiInstallerName(n, version)}`).join('\n') +
      `\n\n> Windows 首次运行如提示「未知发布者」，右键 → 属性 → 解除锁定，或在 SmartScreen 里选「仍要运行」。\n`,
    'utf8'
  )

  if (DRY) {
    log('\n  将执行：')
    log(`    gh release view ${tag} --repo ${repo}   # 存在则复用，否则创建`)
    log(`    gh release create ${tag} --repo ${repo} --title "v${version}" --notes-file ${path.relative(ROOT, notesFile)}`
      + ` ${assets.map((a) => path.relative(ROOT, a)).join(' ')}`)
    log(`    gh release upload ${tag} --repo ${repo} --clobber ${assets.map((a) => path.relative(ROOT, a)).join(' ')}`)
    log('\n  dry-run 结束，未上传任何内容。\n')
    return
  }

  const exists = gh(['release', 'view', tag, '--repo', repo], { capture: true, allowFail: true })
  if (exists.code === 0) {
    warn(`Release ${tag} 已存在，改为追加/覆盖资产`)
  } else {
    // 空仓库建不了 release（GitHub 要求先有提交），补一个 README 首提交
    const empty = gh(['api', `repos/${repo}/commits?per_page=1`], { capture: true, allowFail: true })
    if (empty.code === 0 && empty.out.trim() === '[]') {
      const readme = Buffer.from(
        `# ${repo.split('/')[1]}\n\n安装包发布仓（源代码在私有仓 sanxiaxiang）。\n下载入口：https://sanxiaxiang-team.pages.dev/download\n`,
        'utf8'
      ).toString('base64')
      const init = gh(['api', '-X', 'PUT', `repos/${repo}/contents/README.md`, '-f', 'message=init', '-f', `content=${readme}`], {
        capture: true,
        allowFail: true
      })
      if (init.code !== 0) warn(`初始化空仓库失败：${init.out.slice(0, 200)}`)
      else ok('空仓库已补 README 首提交')
    }
    const r = gh(['release', 'create', tag, '--repo', repo, '--title', `v${version}`, '--notes-file', notesFile], {
      capture: true,
      allowFail: true
    })
    if (r.code !== 0) die(`创建 Release 失败：${r.out.slice(0, 400)}`)
    ok(`Release ${tag} 已创建`)
  }

  const up = gh(['release', 'upload', tag, '--repo', repo, '--clobber', ...assets], { capture: true, allowFail: true })
  if (up.code !== 0) die(`上传资产失败：${up.out.slice(0, 400)}\n  常见原因：单个资产 > 2 GB、网络中断、token 无 repo 权限`)
  ok(`已上传 ${assets.length} 个资产`)

  /* 4. 校验：匿名 HEAD 每个资产，确认公众真能下载。
   *    本机访问 github.com 可能被 hosts 劫持/被墙 —— 直连失败时改用站点 /dl 代理复核，
   *    那条链路走的是 Cloudflare 边缘，正好也是访客真正的下载路径。 */
  const SITE = (process.env.SITE_URL || 'https://sanxiaxiang-team.pages.dev').replace(/\/+$/, '')
  log('\n校验匿名可下载性…')
  let bad = 0
  for (const a of assets) {
    const name = path.basename(a)
    const probe = async (url) => {
      const res = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(25000) }).catch((e) => ({ status: 0, err: e }))
      return res
    }
    let res = await probe(`https://github.com/${repo}/releases/download/${tag}/${name}`)
    let via = 'github 直连'
    if (res.status === 0) {
      res = await probe(`${SITE}/dl/${name}`)
      via = `${SITE}/dl 代理`
    }
    const status = res.status || 0
    if (status === 200 || status === 206) ok(`${name}  ${status} via ${via}  ${((Number(res.headers?.get('content-length')) || 0) / 1048576).toFixed(1)} MB`)
    else {
      bad++
      warn(`${name}  HTTP ${status} via ${via}${status === 404 ? '（资产没传上去，或 release 不是 public）' : ''}`)
    }
  }
  await fss.rm(TMP, { recursive: true, force: true }).catch(() => {})

  if (bad) {
    warn(`有 ${bad} 个资产校验未通过；站点 /dl 会返回 404，先解决再发网页`)
    process.exit(2)
  }
  log(`\n下一步：node scripts/deploy-cf.mjs --pages-only   # 让下载页指向 /dl 并发布`)
  log(`        桌面端更新源：https://<站点域名>/update\n`)
}

main().catch((e) => die(e?.stack || String(e)))
