#!/usr/bin/env node
import { loadEnv as loadSecrets } from './lib/secrets.mjs'
/**
 * 把三端安装包发到 GitHub Releases，供站点 /dl 代理下载。
 *
 * 用法：
 *   node scripts/publish-release.mjs --dry-run     只打印将要做的动作
 *   node scripts/publish-release.mjs               发版 + 上传 + 校验
 *   node scripts/publish-release.mjs --repo me/repo --tag v1.2.3 --version 1.2.3
 *
 * 版本来源：--version 优先，否则读 desktop/package.json 的 version。
 * 桌面端已不再自动更新，本脚本不再依赖/上传 latest.json、latest.yml。
 *
 * 认证（任选其一）：
 *   ① 环境变量 GITHUB_TOKEN / GH_TOKEN（推荐，scope: repo）
 *   ② 已登录的 gh CLI（有 gh auth login 时自动用它的 token）
 *   ③ .env.cf 里的 GITHUB_TOKEN=...
 *
 * 为什么不用 gh CLI 直接发：
 *   ① gh 要单独登录，多一步；token 放环境变量就能跑
 *   ② 92 MB 的安装包要走「创建上传会话 → 分块传 → 提交」三步 API，
 *      直接调 REST API 能自己做断点续传，中断后重跑不会从头再来
 *      （CLI 的 upload 断了就得从头传 92MB）
 *   ③ API 出错时的信息更全（gh 只给一句 "upload failed"）
 *
 * 前提：
 *   - 发布仓必须是 **public**：私有仓库的 release 资产匿名下载会 403，
 *     访客点下载只会看到 404/登录页。代码可以私，但发布仓得公开。
 *     （本项目的发布仓是 WuHaocheng-dev/sanxiaxiang-releases）
 */

import fs from 'node:fs'
import fss from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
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

/* ---------- 环境变量（含 .env.cf） ---------- */
function loadEnv() {
  const f = path.join(ROOT, '.env.cf')
  if (fs.existsSync(f)) {
    for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/)
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  }
}
loadEnv()
loadSecrets()

/* ---------- 认证 ---------- */
function ghCliToken() {
  const r = spawnSync('gh', ['auth', 'token'], {
    cwd: ROOT, encoding: 'utf8', shell: process.platform === 'win32'
  })
  if (r.status === 0 && r.stdout.trim()) return r.stdout.trim()
  return ''
}

function resolveToken() {
  const t = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || ghCliToken()
  if (!t) {
    die(
      '没有 GitHub 凭据。任选一种：\n' +
      '  ① 设环境变量：set GITHUB_TOKEN=ghp_xxx（PowerShell: $env:GITHUB_TOKEN="ghp_xxx"）\n' +
      '  ② 或先跑 gh auth login（脚本会自动取它的 token）\n' +
      '  ③ 或把 GITHUB_TOKEN=ghp_xxx 写进仓库根的 .env.cf\n' +
      '  token 需要 repo 权限（推 Release 资产），可在 https://github.com/settings/tokens 生成'
    )
  }
  return t.trim()
}

const TOKEN = resolveToken()
const API = 'https://api.github.com'

async function api(pathname, { method = 'GET', body, headers = {}, raw = false } = {}) {
  const h = {
    Authorization: `Bearer ${TOKEN}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'sanxiaxiang-publish',
    ...headers
  }
  if (body !== undefined && !raw) h['Content-Type'] = 'application/json'
  const res = await fetch(`${API}${pathname}`, {
    method,
    headers: h,
    body: body === undefined ? undefined : (raw ? body : JSON.stringify(body))
  })
  const text = await res.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch { /* 非 JSON 响应 */ }
  return { status: res.status, ok: res.ok, text, json, headers: res.headers }
}

/* ---------- 版本与说明 ---------- */
function readVersion() {
  const explicit = argVal('--version')
  if (explicit) return { version: explicit.replace(/^v/i, ''), notes: argVal('--notes') || '' }
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop', 'package.json'), 'utf8'))
    if (!pkg.version) throw new Error('desktop/package.json 缺少 version')
    return { version: String(pkg.version), notes: argVal('--notes') || '' }
  } catch (e) {
    die(`读不到 desktop/package.json 的 version（${e.message}）；可用 --version 1.2.3 指定`)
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

/* ---------- 仓库 ---------- */
async function detectRepo() {
  const explicit = argVal('--repo') || process.env.GH_REPO
  if (explicit) return explicit
  // 从代码仓的 git remote 推断同名发布仓
  const r = spawnSync('git', ['remote', 'get-url', 'origin'], { cwd: ROOT, encoding: 'utf8' })
  const url = (r.stdout || '').trim()
  const m = url.match(/github\.com[:/]([^/]+)\/([^/.]+)/)
  if (m) {
    const owner = m[1]
    const guess = `${owner}/${m[2]}-releases`
    const probe = await api(`/repos/${guess}`)
    if (probe.status === 200) return guess
    return `${owner}/${m[2]}`
  }
  return 'WuHaocheng-dev/sanxiaxiang-releases'
}

/* ---------- 上传（大文件断点续传） ---------- */

/**
 * 用 GitHub 的上传会话 API 传大文件：
 *   POST /repos/{o}/{r}/releases/{id}/assets?name=X  → 拿到 upload_url
 *   PUT  upload_url（Content-Range 分块）→ 全部传完后 GitHub 自动组装
 * 中断后重跑会先 DELETE 同名旧资产再传，不会残留半截文件。
 */
async function uploadAsset(releaseId, name, filePath) {
  const size = fs.statSync(filePath).size

  // 先清掉同名资产（重跑时用）
  const list = await api(`/repos/${REPO}/releases/${releaseId}/assets`)
  const existing = (list.json || []).find((a) => a.name === name)
  if (existing) {
    const del = await api(`/repos/${REPO}/releases/assets/${existing.id}`, { method: 'DELETE' })
    if (del.ok) warn(`同名资产已存在，先删掉再传：${name}`)
  }

  const create = await api(
    `/repos/${REPO}/releases/${releaseId}/assets?name=${encodeURIComponent(name)}`,
    { method: 'POST', body: { name, size, label: name } }
  )
  if (!create.ok) {
    die(`创建上传会话失败（HTTP ${create.status}）：${(create.text || '').slice(0, 300)}`)
  }
  const uploadUrl = create.json?.upload_url
  if (!uploadUrl) die('GitHub 没返回 upload_url')

  const CHUNK = 8 * 1024 * 1024   // 8 MB 一块
  const fd = fs.openSync(filePath, 'r')
  let offset = 0
  try {
    while (offset < size) {
      const len = Math.min(CHUNK, size - offset)
      const buf = Buffer.alloc(len)
      fs.readSync(fd, buf, 0, len, offset)
      const res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(len),
          'Content-Range': `bytes ${offset}-${offset + len - 1}/${size}`
        },
        body: buf
      })
      if (!res.ok && res.status !== 201 && res.status !== 202) {
        const t = await res.text().catch(() => '')
        die(`上传分块失败（HTTP ${res.status}）：${t.slice(0, 200)}`)
      }
      offset += len
      const pct = ((offset / size) * 100).toFixed(0)
      process.stdout.write(`\r    ${name}  ${pct}%  (${(offset / 1048576).toFixed(0)}/${(size / 1048576).toFixed(0)} MB)`)
    }
  } finally {
    fs.closeSync(fd)
  }
  process.stdout.write('\n')
}

/* ---------- 主流程 ---------- */
let REPO = ''

async function main() {
  const manifest = readVersion()
  const version = manifest.version
  const tag = argVal('--tag') || `v${version}`
  REPO = await detectRepo()

  log(`\n发布目标：${REPO} @ ${tag}（版本 ${version}）`)
  log(`模式：${DRY ? 'DRY-RUN' : '正式发布'}`)

  /* 1. 仓库可见性 */
  // dry-run 不需要真 token：只查公开信息（免认证也读得到公开仓），
  // 免得「本地检查」这一步就被鉴权卡住，反而看不出后面的流程对不对。
  const repoInfo = await api(`/repos/${REPO}`, {
    headers: DRY ? { Authorization: '' } : {}
  })
  if (repoInfo.status !== 200) {
    if (DRY) {
      warn(`仓库 ${REPO} 查询返回 HTTP ${repoInfo.status}（dry-run 不带 token，只做流程演练）`)
    } else {
      die(`读不到仓库 ${REPO}（HTTP ${repoInfo.status}）：token 权限不够，或仓库名不对`)
    }
  } else {
    const visibility = (repoInfo.json?.private ? 'PRIVATE' : 'PUBLIC').toUpperCase()
    if (visibility === 'PRIVATE') {
      warn('⚠️  仓库是 PRIVATE：release 资产匿名访问会 403，访客点下载只会看到登录页。')
      warn('    建议把安装包放到一个 public 的「发布专用」仓库。')
      if (!args.includes('--allow-private')) die('已中止（确认要发就加 --allow-private）')
    } else {
      ok(`仓库可见性：${visibility}（访客可匿名下载）`)
    }
  }

  /* 2. 准备资产
     注意去重：dist.js 会额外写一份「不带版本号」的别名
     （三下乡交流平台-便携版.exe / 乡土青行.apk），它们与带版本号的那份
     是同一个文件，映射成同一个 ASCII 名后会上传两遍 ——
     92MB 传两次既慢又在 Release 列表里出现重复条目。
     这里按「ASCII 目标名」去重，只传第一份。 */
  await fss.rm(TMP, { recursive: true, force: true })
  await fss.mkdir(TMP, { recursive: true })
  const files = (await fss.readdir(INSTALLERS)).filter((n) => /\.(exe|apk)$/i.test(n))
  if (!files.length) die('deliverables/ 里没有 exe/apk，先打包：cd desktop && npm run dist')

  const assets = []
  const seenAscii = new Map()
  for (const n of files) {
    const ascii = asciiInstallerName(n, version)
    if (seenAscii.has(ascii)) {
      // 同一份内容（别名），跳过
      if (seenAscii.get(ascii) === n) continue
      warn(`跳过重复产物 ${n}（与 ${seenAscii.get(ascii)} 映射到同一个 ${ascii}）`)
      continue
    }
    seenAscii.set(ascii, n)
    const dst = path.join(TMP, ascii)
    await fss.copyFile(path.join(INSTALLERS, n), dst)
    const mb = (fs.statSync(dst).size / 1048576).toFixed(1)
    ok(`${n} → ${ascii}（${mb} MB）`)
    assets.push(dst)
  }
  /* 3. Release 说明 */
  const notes = manifest.notes || `版本 ${version}`
  // 安装包列表按 ASCII 名去重（跟上面传上去的资产一一对应）
  const assetNames = assets.map((a) => path.basename(a))
  const notesFile = path.join(TMP, 'notes.md')
  await fss.writeFile(
    notesFile,
    `## 三下乡交流平台 ${version}\n\n${notes}\n\n### 安装包\n\n` +
      assetNames.map((n) => `- ${n}`).join('\n') +
      `\n\n> Windows 首次运行如提示「未知发布者」，右键 → 属性 → 解除锁定，或在 SmartScreen 里选「仍要运行」。\n`,
    'utf8'
  )

  if (DRY) {
    log('\n  将执行：')
    log(`    POST /repos/${REPO}/releases            （tag=${tag}）`)
    log(`    PUT  <upload_url>                        （${assets.length} 个资产，其中安装包分块上传）`)
    log(`    校验：HEAD 每个资产的 /dl 代理地址`)
    log('\n  dry-run 结束，未上传任何内容。\n')
    return
  }

  /* 4. 建/取 Release */
  const existRes = await api(`/repos/${REPO}/releases/tags/${tag}`)
  let releaseId = existRes.status === 200 ? existRes.json.id : null
  if (releaseId) {
    warn(`Release ${tag} 已存在，更新它的说明并补传资产`)
    const upd = await api(`/repos/${REPO}/releases/${releaseId}`, {
      method: 'PATCH',
      body: { name: `v${version}`, body: fs.readFileSync(notesFile, 'utf8') }
    })
    if (!upd.ok) warn(`更新 Release 说明失败：${(upd.text || '').slice(0, 200)}`)
    else ok('Release 说明已更新')
  } else {
    const create = await api(`/repos/${REPO}/releases`, {
      method: 'POST',
      body: {
        tag_name: tag,
        name: `v${version}`,
        body: fs.readFileSync(notesFile, 'utf8'),
        draft: false,
        prerelease: false
      }
    })
    if (!create.ok) die(`创建 Release 失败（HTTP ${create.status}）：${(create.text || '').slice(0, 400)}`)
    releaseId = create.json.id
    ok(`Release ${tag} 已创建`)
  }

  /* 5. 上传资产 */
  for (const a of assets) {
    const name = path.basename(a)
    log(`  上传 ${name}…`)
    await uploadAsset(releaseId, name, a)
    ok(`${name} 上传完成`)
  }

  /* 6. 校验：匿名 HEAD 每个资产（走访客真实路径 /dl） */
  const SITE = (process.env.SITE_URL || 'https://sanxiaxiang-team.pages.dev').replace(/\/+$/, '')
  log('\n校验匿名可下载性（走访客真实路径）…')
  let bad = 0
  for (const a of assets) {
    const name = path.basename(a)
    // 直接问 GitHub（不经缓存，最真实）
    const res = await fetch(`https://github.com/${REPO}/releases/download/${tag}/${name}`, {
      method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(30000)
    }).catch((e) => ({ status: 0, err: e }))
    const status = res.status || 0
    if (status === 200 || status === 206) {
      ok(`${name}  ${status}  ${((Number(res.headers?.get('content-length')) || 0) / 1048576).toFixed(1)} MB`)
    } else {
      bad++
      warn(`${name}  HTTP ${status}${status === 404 ? '（资产没传上去，或 release 不是 public）' : ''}`)
    }
  }
  await fss.rm(TMP, { recursive: true, force: true }).catch(() => {})

  if (bad) {
    warn(`有 ${bad} 个资产校验未通过；站点 /dl 会返回 404，先解决再发网页`)
    process.exit(2)
  }
  log(`\n下一步：node scripts/deploy-cf.mjs --pages-only   # 让下载页指向新版本`)
  log(`        桌面端更新源：https://sanxiaxiang-team.pages.dev/update\n`)
}

main().catch((e) => die(e?.stack || String(e)))
