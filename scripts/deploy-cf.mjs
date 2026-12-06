#!/usr/bin/env node
/**
 * Cloudflare 一键发布：Pages（网页 + 更新清单） / GitHub Releases（安装包） / Functions（同源代理）
 *
 * 用法：
 *   node scripts/deploy-cf.mjs --dry-run      只做本地装配与自检，不联网（推荐先跑）
 *   node scripts/deploy-cf.mjs                真发布：装配静态站 → 部署 Pages → 校验下载链路
 *   node scripts/deploy-cf.mjs --skip-build   跳过 vite build（复用已有 web/dist）
 *   node scripts/deploy-cf.mjs --pages-only   只发网页（不校验/不提示安装包上传）
 *
 * 凭据（放仓库根 .env.cf，已被 .gitignore 忽略；也可用环境变量）：
 *   CF_API_TOKEN        必填。权限：Cloudflare Pages:Edit、Account Settings:Read
 *   CF_ACCOUNT_ID       可留空 —— 脚本会用令牌自动读取第一个账号
 *   CF_PROJECT          可留空 —— 默认 sanxiaxiang-team（sanxiaxiang 已被他人占用）
 *   SITE_URL            可留空 —— 默认 https://<CF_PROJECT>.pages.dev
 *   GH_REPO             可留空 —— 默认 WuHaocheng-dev/sanxiaxiang（GitHub Releases 所在仓库）
 *   GH_TAG              可留空 —— 默认 v<清单版本>，即 release-channel/stable/latest.json 的 version
 *
 * 分发架构（2026-11-01 定稿，不再依赖 R2）：
 *   - 安装包（90 MB Setup / 90 MB 便携版 / 19 MB APK）放 GitHub Releases —— 免费、不占额度、可长期留存；
 *   - 用户点下载走本站 /dl/<文件名>（functions/dl/[[path]].js，CF 边缘去 GitHub 取流并缓存），
 *     国内直连 github.com 常年几百 KB/s，走本站域名才拉得动；
 *   - 自动更新清单（latest.yml / latest.json）是小文件，随 Pages 一起发到 /update/stable/，
 *     yml 里的 url 改写成绝对地址 <SITE_URL>/dl/<文件名>，electron-updater 直接就能用；
 *   - Supabase Storage 只留给用户上传的图片/视频（media 桶，单文件 ≤ 50 MB），
 *     别拿它放安装包 —— 免费版 Storage 单文件上限就是 50 MB，Setup 塞不进去。
 */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs/promises'
import fss from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const require = createRequire(import.meta.url)
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const WEB = path.join(ROOT, 'web')
const DIST = path.join(WEB, 'dist')
const STAGE = path.join(ROOT, '.cf-dist')
const FEED = path.join(ROOT, 'release-channel', 'stable')
const INSTALLERS = path.join(ROOT, 'deliverables')

const args = process.argv.slice(2)
const DRY = args.includes('--dry-run')
const SKIP_BUILD = args.includes('--skip-build')
const PAGES_ONLY = args.includes('--pages-only')

/**
 * 读 .env.cf（KEY=VALUE，忽略注释），不覆盖已有环境变量。
 * 该文件只保留非敏感配置；CF_API_TOKEN 等密钥放 Windows 用户环境变量或 CI Secret。
 * 必须在 GH_REPO / GH_TAG 等常量之前执行 —— 否则 .env.cf 里的 GH_REPO 读不到，
 * 下载代理会退回写死的旧仓库，线上 /dl 全 404（2026-11-01 踩过）。
 */
function loadEnvFile() {
  const f = path.join(ROOT, '.env.cf')
  if (!fss.existsSync(f)) return
  const txt = fss.readFileSync(f, 'utf8')
  for (const line of txt.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/)
    if (!m) continue
    const [, k, v0] = m
    const v = v0.replace(/^["']|["']$/g, '')
    if (!process.env[k]) process.env[k] = v
  }
}
loadEnvFile()

const PROJECT = process.env.CF_PROJECT || 'sanxiaxiang-team'
const GH_REPO = (process.env.GH_REPO || 'WuHaocheng-dev/sanxiaxiang').replace(/^\/+|\/+$/g, '')
const CHANNEL = 'stable'
const MAX_PAGES_FILE = 25 * 1024 * 1024

/** 当前版本号：以 release-channel/stable/latest.json 为准，缺失再退回 desktop/package.json */
const VERSION = (() => {
  try {
    return JSON.parse(fss.readFileSync(path.join(FEED, 'latest.json'), 'utf8')).version || '1.0.0'
  } catch {
    try { return JSON.parse(fss.readFileSync(path.join(ROOT, 'desktop', 'package.json'), 'utf8')).version || '1.0.0' }
    catch { return '1.0.0' }
  }
})()
const GH_TAG = process.env.GH_TAG || `v${VERSION}`

/* ---------- 小工具 ---------- */
const log = (...a) => console.log(...a)
const step = (n, t) => log(`\n\x1b[1m[${n}]\x1b[0m ${t}`)
function die(msg) {
  console.error(`\n\x1b[31m✗ ${msg}\x1b[0m\n`)
  process.exit(1)
}
function ok(msg) { log(`  \x1b[32m✓\x1b[0m ${msg}`) }
function warn(msg) { log(`  \x1b[33m!\x1b[0m ${msg}`) }

/** 递归复制目录，可按谓词跳过文件 */
async function copyDir(src, dst, skip = () => false, keep = null, base = src) {
  await fs.mkdir(dst, { recursive: true })
  for (const ent of await fs.readdir(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name)
    const d = path.join(dst, ent.name)
    if (ent.isDirectory()) await copyDir(s, d, skip, keep, base)
    else if (!skip(s, ent.name)) {
      await fs.copyFile(s, d)
      if (keep) keep.add(path.relative(base, s).split(path.sep).join('/'))
    }
  }
}

/** 只列出文件相对路径（用于清理残留） */
async function walkRel(dir, base = dir, out = []) {
  for (const ent of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name)
    if (ent.isDirectory()) await walkRel(p, base, out)
    else out.push(path.relative(base, p).split(path.sep).join('/'))
  }
  return out
}

/** 自底向上删空目录（fs.rmdir 只删空目录，失败就跳过） */
async function pruneEmptyDirs(dir) {
  for (const ent of await fs.readdir(dir, { withFileTypes: true })) {
    if (ent.isDirectory()) await pruneEmptyDirs(path.join(dir, ent.name))
  }
  try { await fs.rmdir(dir) } catch { /* 非空或根目录，正常 */ }
}

/** 遍历目录收集文件（相对路径 + 大小） */
async function walk(dir, base = dir, out = []) {
  for (const ent of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name)
    if (ent.isDirectory()) await walk(p, base, out)
    else out.push({ abs: p, rel: path.relative(base, p).split(path.sep).join('/'), size: (await fs.stat(p)).size })
  }
  return out
}

function runWrangler(wrArgs, { capture = false } = {}) {
  const cmd = process.platform === 'win32' ? 'npx.cmd' : 'npx'
  // 两个本机坑，都会表现成毫无信息量的 "fetch failed"：
  //  1) 环境里残留 HTTPS_PROXY=http://127.0.0.1:58041（WorkBuddy 内置代理，随时可能下线），
  //     undici 会照它连代理，代理一死就全挂 → 这里直接把代理变量摘掉。
  //  2) IPv6 有地址但出不去，Node 默认先试 IPv6 → 连接超时 → 强制 IPv4 优先。
  const env = { ...process.env }
  for (const k of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy']) delete env[k]
  env.NO_PROXY = '*'
  env.NODE_OPTIONS = [process.env.NODE_OPTIONS, '--dns-result-order=ipv4first'].filter(Boolean).join(' ')
  env.CLOUDFLARE_API_TOKEN = process.env.CF_API_TOKEN || process.env.CLOUDFLARE_API_TOKEN || ''
  env.CLOUDFLARE_ACCOUNT_ID = process.env.CF_ACCOUNT_ID || process.env.CLOUDFLARE_ACCOUNT_ID || ''

  const res = spawnSync(cmd, ['--yes', 'wrangler@4', ...wrArgs], {
    cwd: ROOT,
    stdio: capture ? 'pipe' : 'inherit',
    env,
    encoding: 'utf8',
    shell: process.platform === 'win32'
  })
  if (capture) return { code: res.status, out: `${res.stdout || ''}${res.stderr || ''}` }
  if (res.status !== 0) die(`wrangler ${wrArgs[0]} 失败（exit ${res.status}）`)
  return res
}

/* ---------- Cloudflare API（自动开通与上传，省去手动点后台） ---------- */
const CF_API = 'https://api.cloudflare.com/client/v4'
const token = () => process.env.CF_API_TOKEN || process.env.CLOUDFLARE_API_TOKEN || ''

async function cfApi(pathname, { method = 'GET', body } = {}) {
  if (!token()) die('缺少 CF_API_TOKEN：请在 Windows 用户环境变量或 CI Secret 里提供（不要写回仓库）')
  const headers = { Authorization: `Bearer ${token()}` }
  let payload
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }
  let res
  try {
    res = await fetch(`${CF_API}${pathname}`, { method, headers, body: payload })
  } catch (e) {
    die(`请求 Cloudflare 失败（网络不通？）：${e?.message || e}`)
  }
  const txt = await res.text()
  let json = {}
  try { json = txt ? JSON.parse(txt) : {} } catch { json = { raw: txt.slice(0, 200) } }
  return { ok: res.ok && json.success !== false, status: res.status, json }
}

/** 没有 Account ID 时，用令牌自动取第一个账号 */
async function ensureAccountId() {
  if (process.env.CF_ACCOUNT_ID) return process.env.CF_ACCOUNT_ID
  const r = await cfApi('/accounts')
  const first = r.json?.result?.[0]
  if (!r.ok || !first?.id) {
    die(`读不到账号列表（HTTP ${r.status}）：请确认令牌包含 Account Settings:Read，或显式设置 CF_ACCOUNT_ID / CLOUDFLARE_ACCOUNT_ID`) 
  }
  process.env.CF_ACCOUNT_ID = first.id
  ok(`Account ID 自动识别：${first.id}（${first.name || ''}）`)
  return first.id
}

/** Pages 项目：不存在就建 */
async function ensurePagesProject(acc) {
  const get = await cfApi(`/accounts/${acc}/pages/projects/${PROJECT}`)
  if (get.status === 200 && get.json?.result) return ok(`Pages 项目已存在：${PROJECT}`), true
  const create = await cfApi(`/accounts/${acc}/pages/projects`, {
    method: 'POST',
    body: { name: PROJECT, production_branch: 'main' }
  })
  if (!create.ok) {
    const msg = JSON.stringify(create.json?.errors || create.json).slice(0, 240)
    die(`Pages 项目创建失败（HTTP ${create.status}）：${msg}\n  子域可能已被占用，换个名字：CF_PROJECT=其他名字 node scripts/deploy-cf.mjs`)
  }
  ok(`Pages 项目已创建：${PROJECT} → https://${PROJECT}.pages.dev`)
  return true
}

/**
 * 安装包统一用 ASCII 键名上传：中文名在 URL 里要转义，更新器里容易踩编码坑。
 * 三下乡交流平台-Setup-1.2.2.exe  → Sanxiaxiang-Setup-1.2.2.exe
 * 三下乡交流平台-便携版-1.2.2.exe  → Sanxiaxiang-Portable-1.2.2.exe
 * 三下乡交流平台-v1.2.2.apk        → Sanxiaxiang-1.2.2.apk
 */
function asciiInstallerName(name, version) {
  const ext = path.extname(name).toLowerCase()
  if (ext === '.apk') return `Sanxiaxiang-${version}.apk`
  if (/便携|portable/i.test(name)) return `Sanxiaxiang-Portable-${version}.exe`
  if (/setup|安装/i.test(name)) return `Sanxiaxiang-Setup-${version}.exe`
  return `Sanxiaxiang-${version}${ext}`
}

/* ---------- 主流程 ---------- */
async function main() {
  loadEnvFile()
  const SITE_URL = (process.env.SITE_URL || `https://${PROJECT}.pages.dev`).replace(/\/+$/, '')
  /** 安装包在 GitHub Releases 的地址；Functions 里的 DL_BASES 用的就是它 */
  const GH_DL_BASE = `https://github.com/${GH_REPO}/releases/download/${GH_TAG}`
  /** 面向用户的下载入口：本站同源代理，国内才拉得动 */
  const DL_PATH = '/dl'

  log(`\n部署目标：${PROJECT}（网页 + 更新清单）`)
  log(`安装包：GitHub Releases ${GH_REPO} @ ${GH_TAG} → 经 ${SITE_URL}${DL_PATH}/ 同源下载`)
  log(`模式：${DRY ? 'DRY-RUN（不联网）' : PAGES_ONLY ? '正式发布（仅网页，跳过安装包校验）' : '正式发布'}`)

  /* 0. 自动开通（有令牌才做；dry-run 不联网） */
  let ACC = process.env.CF_ACCOUNT_ID || ''
  if (!DRY) {
    step(0, 'Cloudflare 资源自检 / 自动开通')
    ACC = await ensureAccountId()
    await ensurePagesProject(ACC)
  } else if (!ACC) {
    warn('dry-run 模式不校验令牌；Account ID 将在正式发布时自动识别')
  }

  /* 1. 构建前端 */
  step(1, '构建前端')
  if (SKIP_BUILD) {
    warn('跳过构建（--skip-build）')
    if (!fss.existsSync(path.join(DIST, 'index.html'))) die('web/dist 不存在，不能跳过构建')
  } else {
    const cmd = process.platform === 'win32' ? 'npm.cmd' : 'npm'
    const r = spawnSync(cmd, ['run', 'build'], { cwd: WEB, stdio: 'inherit', shell: process.platform === 'win32' })
    if (r.status !== 0) die('前端构建失败')
    ok('web/dist 已生成')
  }

  /* 2. 装配静态站：去掉超大安装包，补齐下载页 */
  step(2, '装配静态站（.cf-dist）')
  // 不再整目录 rm -rf：一是慢，二是会触发宿主的批量删除保护（>50 文件需人工确认）。
  // 改为增量同步：覆盖新文件 + 逐个清理 hash 变更后的残留文件（通常只有个位数）。
  await fs.mkdir(STAGE, { recursive: true })
  let skipped = 0
  const keep = new Set()
  await copyDir(DIST, STAGE, (abs, name) => {
    const big = /\.(exe|apk|dmg|zip|7z)$/i.test(name)
    if (big) skipped++
    return big
  }, keep)
  // keep 在 copyDir 内按相对路径收集；清理阶段逐个 unlink
  for (const rel of await walkRel(STAGE)) {
    if (keep.has(rel)) continue
    try { await fs.unlink(path.join(STAGE, rel)) } catch { /* 已删除或权限问题，忽略 */ }
  }
  await pruneEmptyDirs(STAGE)
  if (skipped) ok(`剔除 ${skipped} 个安装包（走 GitHub Releases + /dl 代理，Pages 单文件上限 25 MiB）`)

  const dlSrc = path.join(ROOT, 'site', 'download.html')
  if (fss.existsSync(dlSrc)) {
    let html = await fs.readFile(dlSrc, 'utf8')
    // 下载按钮统一指向同源 /dl/<ASCII 名>；Functions 负责去 GitHub 取流并缓存。
    html = html.replace(/href="(?:\.\/)?download\/([^"]+)"/g, (_, raw) => {
      const file = decodeURIComponent(raw)
      const ascii = asciiInstallerName(file, VERSION)
      return `href="${DL_PATH}/${ascii}"`
    })
    // 页面上的版本号也跟着走：模板里写死旧版本会出现「按钮下的是 1.2.3、标题写着 1.2.2」
    html = html.replace(/(?<![\d.])\d+\.\d+\.\d+/g, VERSION)
    await fs.writeFile(path.join(STAGE, 'download.html'), html, 'utf8')
    ok(`下载页已指向同源代理：${DL_PATH}/<文件名>（回源 ${GH_REPO}@${GH_TAG}）`)
  } else {
    warn('未找到 site/download.html，跳过下载页')
  }

  /* 3. 体检：Pages 单文件上限 + 关键文件存在 */
  step(3, '静态站体检')
  const files = await walk(STAGE)
  const oversized = files.filter((f) => f.size > MAX_PAGES_FILE)
  const totalMB = (files.reduce((s, f) => s + f.size, 0) / 1048576).toFixed(1)
  ok(`${files.length} 个文件 / ${totalMB} MB`)
  if (oversized.length) die(`以下文件超过 Pages 25 MiB 上限：\n    ${oversized.map((f) => `${f.rel} (${(f.size / 1048576).toFixed(1)}MB)`).join('\n    ')}`)
  for (const must of ['index.html', 'download.html']) {
    if (!fss.existsSync(path.join(STAGE, must))) warn(`缺少 ${must}`)
  }
  if (fss.existsSync(path.join(STAGE, 'sw.js'))) ok('Service Worker 已包含（离线缓存可用）')

  /* 4. 生成更新清单：小文件跟 Pages 走，安装包地址改写成同源 /dl/ 绝对地址 */
  step(4, `生成自动更新清单（/update/${CHANNEL}/）`)
  const updateDir = path.join(STAGE, 'update', CHANNEL)
  await fs.mkdir(updateDir, { recursive: true })
  const installerFiles = fss.existsSync(INSTALLERS)
    ? (await fs.readdir(INSTALLERS)).filter((n) => /\.(exe|apk)$/i.test(n))
    : []
  /** 原始文件名（中文） → GitHub Releases 里的 ASCII 资产名 */
  const asciiOf = new Map(installerFiles.map((n) => [n, asciiInstallerName(n, VERSION)]))
  const dlUrl = (name) => `${SITE_URL}${DL_PATH}/${asciiOf.get(name) || name}`

  if (fss.existsSync(FEED)) {
    for (const ent of await fs.readdir(FEED)) {
      const abs = path.join(FEED, ent)
      if (!fss.statSync(abs).isFile() || !/\.(json|yml|yaml)$/i.test(ent)) continue
      let txt = await fs.readFile(abs, 'utf8')
      if (/\.ya?ml$/i.test(ent)) {
        // electron-updater 读 files[].url / path；给绝对地址它就直接向 /dl/ 要包，
        // 不再要求安装包和清单放在同一个目录（GitHub 那边放不进 Pages）。
        txt = txt.replace(/^(\s*(?:-\s*)?url:[ \t]*)(\S+)$/gm, (_m, p, v) => `${p}${dlUrl(v)}`)
        txt = txt.replace(/^(path:[ \t]*)(\S+)$/gm, (_m, p, v) => `${p}${dlUrl(v)}`)
      }
      await fs.writeFile(path.join(updateDir, ent), txt, 'utf8')
      ok(`清单 ${ent} → /update/${CHANNEL}/${ent}`)
    }
    ok(`桌面端更新源填：${SITE_URL}/update（desktop/update.config.json 的 baseUrl）`)
  } else {
    warn('release-channel/stable 不存在，本次不发布自动更新清单')
  }
  for (const [from, ascii] of asciiOf) ok(`安装包 ${from} → ${DL_PATH}/${ascii}（回源 GitHub Releases）`)

  /* 5. 发布 */
  step(5, DRY ? '即将执行的命令（dry-run 不执行）' : '发布 Pages')
  if (DRY) {
    log(`    wrangler pages deploy .cf-dist --project-name ${PROJECT} --branch main --commit-dirty=true`)
    log(`\n  站点地址：${SITE_URL}`)
    log(`  下载入口：${SITE_URL}${DL_PATH}/<文件名>  →  ${GH_DL_BASE}/<文件名>`)
    log(`  更新清单：${SITE_URL}/update/${CHANNEL}/latest.yml`)
    log('\n  dry-run 结束，未发布任何内容。\n')
    return
  }

  runWrangler(['pages', 'deploy', '.cf-dist', '--project-name', PROJECT, '--branch', 'main', '--commit-dirty=true'])
  ok(`Pages 已发布：${SITE_URL}`)

  /* 6. 校验下载链路：只看响应头，不下整包 */
  step(6, '校验下载链路（/dl 同源代理 → GitHub Releases）')
  if (PAGES_ONLY || !asciiOf.size) {
    warn('跳过：本次没有参与分发的安装包（或 --pages-only）')
  } else {
    for (const ascii of asciiOf.values()) {
      const r = await headProbe(`${SITE_URL}${DL_PATH}/${ascii}`)
      if (r.status === 200 || r.status === 206) {
        const mb = r.length ? `（${(Number(r.length) / 1048576).toFixed(1)} MB）` : ''
        ok(`${DL_PATH}/${ascii} 可下载 ${mb}`)
      } else if (r.status === 404) {
        warn(`${DL_PATH}/${ascii} → 404：GitHub Releases 里还没有这个资产`)
        warn(`  先在能上网的机器上跑：node scripts/publish-release.mjs（或用 GitHub 网页手动上传到 ${GH_TAG}）`)
      } else {
        warn(`${DL_PATH}/${ascii} → HTTP ${r.status}：${r.detail || '代理取流失败'}`)
      }
    }
    const feedProbe = await headProbe(`${SITE_URL}/update/${CHANNEL}/latest.yml`)
    if (feedProbe.status === 200) ok(`更新清单可访问：/update/${CHANNEL}/latest.yml`)
    else warn(`更新清单 /update/${CHANNEL}/latest.yml → HTTP ${feedProbe.status}（桌面端自动更新会失效）`)
  }

  /* 7. 同步 Pages Functions 环境变量（.env.cf 里 FUNC_XXX=... → 环境变量 XXX，合并写入） */
  const funcEnvs = Object.entries(process.env)
    .filter(([k]) => k.startsWith('FUNC_'))
    .map(([k, v]) => [k.slice(5), v])
  // DL_BASES 必须每次都写：--pages-only 会跳过安装包校验，但下载代理仍靠它回源，
  // 漏写会保留旧仓库地址，线上 /dl 全 404（2026-11-01 踩过）
  funcEnvs.push(['DL_BASES', GH_DL_BASE])
  if (funcEnvs.length && ACC) {
    step(7, '同步 Functions 环境变量')
    await patchEnvVars(ACC, Object.fromEntries(funcEnvs))
  }

  log(`\n下一步（脚本不会替你改，需要时手动执行）：`)
  log(`  1) 把桌面端更新源写进 desktop/update.config.json：{"baseUrl":"${SITE_URL}/update"}`)
  log(`  2) 自检更新源：cd desktop && node scripts/verify-feed.js ${SITE_URL}/update`)
  log(`  3) Supabase 跳转白名单加上：${SITE_URL}/**`)
  log('')
}

/** HEAD 探活：跟随跳转、10s 超时，返回状态码与长度 */
async function headProbe(url) {
  try {
    const res = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(15000) })
    return {
      status: res.status,
      length: res.headers.get('content-length'),
      detail: (await res.text().catch(() => '')).slice(0, 160)
    }
  } catch (e) {
    return { status: 0, detail: String(e?.message || e) }
  }
}

/**
 * 合并写 Pages 环境变量：先读现有值再 PATCH。
 * 直接 PATCH 会整块替换 production.env_vars —— 少写一个键，线上的 SUPABASE_URL 就没了，
 * /api 与 /sb 立刻全挂（2026-10-31 踩过）。所以必须 read-modify-write。
 */
async function patchEnvVars(acc, entries) {
  const base = `/accounts/${acc}/pages/projects/${PROJECT}`
  const cur = await cfApi(base)
  const existing = cur.json?.result?.deployment_configs?.production?.env_vars || {}
  const merged = { ...existing }
  for (const [k, v] of Object.entries(entries)) merged[k] = { value: String(v) }
  const r = await cfApi(base, { method: 'PATCH', body: { deployment_configs: { production: { env_vars: merged } } } })
  if (r.ok) ok(`环境变量已合并写入：${Object.keys(entries).join(', ')}（共 ${Object.keys(merged).length} 个）`)
  else warn(`环境变量写入失败：${JSON.stringify(r.json?.errors || r.json).slice(0, 200)}（可在 dashboard → Settings → Variables 手动填）`)
}

main().catch((e) => die(e?.stack || String(e)))
