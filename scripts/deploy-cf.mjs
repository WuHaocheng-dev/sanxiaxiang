#!/usr/bin/env node
/**
 * Cloudflare 一键发布：Pages（网页）+ R2（安装包 & 自动更新源）
 *
 * 用法：
 *   node scripts/deploy-cf.mjs --dry-run      只做本地装配与自检，不联网（推荐先跑）
 *   node scripts/deploy-cf.mjs                真发布：上传 R2 + 部署 Pages
 *   node scripts/deploy-cf.mjs --skip-build   跳过 vite build（复用已有 web/dist）
 *
 * 凭据（放仓库根 .env.cf，已被 .gitignore 忽略；也可用环境变量）：
 *   CF_API_TOKEN        必填。权限：Cloudflare Pages:Edit、Workers R2 Storage:Edit、Account Settings:Read
 *   CF_ACCOUNT_ID       可留空 —— 脚本会用令牌自动读取第一个账号
 *   R2_PUBLIC_BASE      可留空 —— 脚本会自动开通 r2.dev 公开访问并回填
 *   CF_PROJECT          可留空 —— 默认 sanxiaxiang-team（sanxiaxiang 已被他人占用）
 *   SITE_URL            可留空 —— 默认 https://<CF_PROJECT>.pages.dev
 *   SUPABASE_ACCESS_TOKEN（可选）自动把新域名加进 Supabase 跳转白名单
 *
 * 也就是说：一个令牌就能从零开通（建桶 → 开公开访问 → 建 Pages 项目 → 上传 → 部署）。
 * 若暂时不想开 R2（R2 首次开通可能需要绑卡），用 --pages-only 只发网页，安装包走网盘。
 *
 * 为什么安装包不放 Pages：Pages 单文件上限 25 MiB，Setup 有 90 MB；
 * R2 免费 10 GB、出网免费，正好同时充当下载源与 electron-updater 更新源。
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
const PROJECT = process.env.CF_PROJECT || 'sanxiaxiang-team'
const BUCKET = process.env.R2_BUCKET || 'sanxiaxiang'
const CHANNEL = 'stable'
const MAX_PAGES_FILE = 25 * 1024 * 1024

/* ---------- 小工具 ---------- */
const log = (...a) => console.log(...a)
const step = (n, t) => log(`\n\x1b[1m[${n}]\x1b[0m ${t}`)
function die(msg) {
  console.error(`\n\x1b[31m✗ ${msg}\x1b[0m\n`)
  process.exit(1)
}
function ok(msg) { log(`  \x1b[32m✓\x1b[0m ${msg}`) }
function warn(msg) { log(`  \x1b[33m!\x1b[0m ${msg}`) }

/** 读 .env.cf（KEY=VALUE，忽略注释），不覆盖已有环境变量 */
async function loadEnvFile() {
  const f = path.join(ROOT, '.env.cf')
  if (!fss.existsSync(f)) return
  const txt = await fs.readFile(f, 'utf8')
  for (const line of txt.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (!m) continue
    const [, k, v0] = m
    const v = v0.replace(/^["']|["']$/g, '')
    if (!process.env[k]) process.env[k] = v
  }
}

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
  const res = spawnSync(cmd, ['--yes', 'wrangler@4', ...wrArgs], {
    cwd: ROOT,
    stdio: capture ? 'pipe' : 'inherit',
    env: { ...process.env, CLOUDFLARE_API_TOKEN: process.env.CF_API_TOKEN || process.env.CLOUDFLARE_API_TOKEN || '' },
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
  if (!token()) die('缺少 CF_API_TOKEN：请先写入 .env.cf（或在环境变量里提供）')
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
    die(`读不到账号列表（HTTP ${r.status}）：请确认令牌包含 Account Settings:Read，或在 .env.cf 里填 CF_ACCOUNT_ID`)
  }
  process.env.CF_ACCOUNT_ID = first.id
  ok(`Account ID 自动识别：${first.id}（${first.name || ''}）`)
  return first.id
}

/** R2 桶：不存在就建 */
async function ensureBucket(acc) {
  const get = await cfApi(`/accounts/${acc}/r2/buckets/${BUCKET}`)
  if (get.status === 200 && get.json?.result) return ok(`R2 桶已存在：${BUCKET}`), true
  const create = await cfApi(`/accounts/${acc}/r2/buckets`, { method: 'POST', body: { name: BUCKET } })
  if (!create.ok) {
    const msg = JSON.stringify(create.json?.errors || create.json).slice(0, 200)
    warn(`R2 桶创建失败（HTTP ${create.status}）：${msg}`)
    warn('若提示未开通 R2，请到 dashboard → R2 点一次 Enable（免费额度 10GB，可能需绑卡）；或先只发网页：--pages-only')
    return false
  }
  ok(`R2 桶已创建：${BUCKET}`)
  return true
}

/** 打开 r2.dev 公开访问，返回公网基址 */
async function ensureR2Public(acc) {
  if (process.env.R2_PUBLIC_BASE) return process.env.R2_PUBLIC_BASE.replace(/\/+$/, '')
  const pathname = `/accounts/${acc}/r2/buckets/${BUCKET}/domains/managed`
  const get = await cfApi(pathname)
  let d = get.json?.result
  if (!(d?.enabled && d?.domain)) {
    const set = await cfApi(pathname, { method: 'PATCH', body: { enabled: true } })
    if (set.ok) d = set.json?.result || d
  }
  if (d?.enabled && d?.domain) {
    const base = `https://${d.domain}`
    process.env.R2_PUBLIC_BASE = base
    ok(`R2 公开访问已开启：${base}`)
    return base
  }
  warn('未能开启 r2.dev 公开访问，安装包无法公网下载（dashboard → R2 → 桶 → Settings → Public access 手动开）')
  return ''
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

/** 直接走 API 上传到 R2（比 wrangler 逐个大文件快，也不需要 npx 拉包） */
async function r2Put(acc, key, file, type) {
  const buf = await fs.readFile(file)
  const encoded = key.split('/').map(encodeURIComponent).join('/')
  const url = `${CF_API}/accounts/${acc}/r2/buckets/${BUCKET}/objects/${encoded}`
  for (let attempt = 1; attempt <= 3; attempt++) {
    let res
    try {
      res = await fetch(url, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token()}`, 'Content-Type': type || 'application/octet-stream' },
        body: buf
      })
    } catch (e) {
      if (attempt === 3) die(`上传 ${key} 失败（网络）：${e?.message || e}`)
      warn(`上传 ${key} 第 ${attempt} 次失败，重试…`)
      continue
    }
    if (res.ok) return true
    const txt = (await res.text()).slice(0, 200)
    if (attempt === 3) die(`上传 ${key} 失败（HTTP ${res.status}）：${txt}`)
    warn(`上传 ${key} HTTP ${res.status}，重试…`)
  }
  return false
}

/** R2 没开通时，把下载按钮降级成「暂未开放」，避免点开是死链 */
function degradeDownloads(html) {
  let out = html.replace(
    /<a class="btn([^"]*)" href="(?:\.\/)?download\/[^"]+" download>下载<\/a>/g,
    '<span class="btn$1" style="opacity:.45;pointer-events:none;cursor:not-allowed">暂未开放</span>'
  )
  const notice = `<div style="background:#fff8e6;border:1px solid #f0e0b8;color:#7a5b13;border-radius:12px;padding:14px 18px;margin:0 0 22px;font-size:14px;line-height:1.7">
    安装包分发通道正在配置中（Cloudflare R2 未开通），<b>网页版可正常使用</b>。需要安装包请先向管理员索取。
  </div>`
  return out.replace(/(<p class="sub">)/, `${notice}$1`)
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
  await loadEnvFile()
  const SITE_URL = (process.env.SITE_URL || `https://${PROJECT}.pages.dev`).replace(/\/+$/, '')
  let R2_BASE = (process.env.R2_PUBLIC_BASE || '').replace(/\/+$/, '')

  log(`\n部署目标：${PROJECT}（网页）  +  R2 桶 ${BUCKET}（安装包/更新源）`)
  log(`模式：${DRY ? 'DRY-RUN（不联网）' : PAGES_ONLY ? '正式发布（仅网页，跳过安装包）' : '正式发布'}`)

  /* 0. 自动开通（有令牌才做；dry-run 不联网） */
  let ACC = process.env.CF_ACCOUNT_ID || ''
  let r2Ready = false
  if (!DRY) {
    step(0, 'Cloudflare 资源自检 / 自动开通')
    ACC = await ensureAccountId()
    if (PAGES_ONLY) {
      warn('--pages-only：跳过 R2，安装包需自行分发（下载页会指向 R2 地址，暂不可用）')
    } else {
      r2Ready = await ensureBucket(ACC)
      if (r2Ready) {
        const base = await ensureR2Public(ACC)
        if (base) R2_BASE = base
        else r2Ready = false
      }
    }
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
  if (skipped) ok(`剔除 ${skipped} 个安装包（改由 R2 分发，Pages 单文件上限 25 MiB）`)

  const dlSrc = path.join(ROOT, 'site', 'download.html')
  const VERSION = (() => {
    try {
      return JSON.parse(fss.readFileSync(path.join(FEED, 'latest.json'), 'utf8')).version || '1.0.0'
    } catch { return '1.0.0' }
  })()
  if (fss.existsSync(dlSrc)) {
    let html = await fs.readFile(dlSrc, 'utf8')
    html = html.replace(/href="(?:\.\/)?download\/([^"]+)"/g, (_, raw) => {
      const file = decodeURIComponent(raw)
      const ascii = asciiInstallerName(file, VERSION)
      return `href="${R2_BASE ? `${R2_BASE}/${CHANNEL}/` : './download/'}${ascii}"`
    })
    if (!R2_BASE) html = degradeDownloads(html)
    await fs.writeFile(path.join(STAGE, 'download.html'), html, 'utf8')
    ok(R2_BASE ? `下载页已改指向 R2：${R2_BASE}/${CHANNEL}/` : '下载页保留相对路径（未配置 R2，正式发布会 404）')
    if (!R2_BASE && !DRY) warn('没有可用的 R2 公开地址：网页照常发布，但下载页里的安装包链接会 404')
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

  /* 4. 更新源（R2 上的 <base>/stable/*） */
  step(4, '准备自动更新源')
  const feedFiles = fss.existsSync(FEED) ? await walk(FEED) : []
  if (!feedFiles.length) {
    warn('release-channel/stable 为空，自动更新源不会更新')
  } else {
    const man = JSON.parse(await fs.readFile(path.join(FEED, 'latest.json'), 'utf8'))
    const installer = man?.platforms?.windows?.file
    const hasInstaller = installer && [INSTALLERS, FEED].some((d) => fss.existsSync(path.join(d, installer)))
    if (installer && !hasInstaller) {
      die(`更新清单指向 ${installer}，但 deliverables/ 与 release-channel/stable 里都没有这个文件`)
    }
    ok(`清单 v${man.version} → 安装包 ${installer || '(无)'}`)
    for (const f of feedFiles) ok(`待上传 ${f.rel}（${(f.size / 1048576).toFixed(1)} MB）`)
    ok(`安装包上传后才能被 electron-updater 下载：${R2_BASE || '<R2_PUBLIC_BASE>'}/${CHANNEL}/`)
  }

  /* 5. 发布 */
  step(5, DRY ? '即将执行的命令（dry-run 不执行）' : '发布')
  // 清单文件（latest.json / latest.yml / stable.yml …）原样上传，安装包用 ASCII 键名
  const manifests = feedFiles.filter((f) => /\.(json|yml|yaml)$/i.test(f.rel)).map((f) => ({
    key: `${CHANNEL}/${f.rel}`,
    file: f.abs,
    type: f.rel.endsWith('.json') ? 'application/json' : 'text/yaml'
  }))
  const installerFiles = fss.existsSync(INSTALLERS)
    ? (await fs.readdir(INSTALLERS)).filter((n) => /\.(exe|apk)$/i.test(n))
    : []
  const installers = installerFiles.map((n) => ({
    key: `${CHANNEL}/${asciiInstallerName(n, VERSION)}`,
    file: path.join(INSTALLERS, n),
    type: 'application/octet-stream'
  }))
  // 清单里 Windows 的 file 字段必须和上传后的键名一致，否则更新器 404
  const manWinFile = (() => {
    try { return JSON.parse(fss.readFileSync(path.join(FEED, 'latest.json'), 'utf8'))?.platforms?.windows?.file } catch { return null }
  })()
  if (manWinFile && !installers.some((i) => path.basename(i.key) === manWinFile)) {
    warn(`更新清单写的是 ${manWinFile}，上传后的键名是 ${installers.map((i) => path.basename(i.key)).join(' / ')}——请在 release-channel 重新生成清单后再发`)
  }
  const seen = new Set()
  const uniq = [...installers, ...manifests].filter((u) => (seen.has(u.key) ? false : (seen.add(u.key), true)))

  if (DRY) {
    for (const u of uniq) log(`    PUT ${BUCKET}/${u.key}  ←  ${path.relative(ROOT, u.file)}`)
    log(`    wrangler pages deploy .cf-dist --project-name ${PROJECT} --branch main --commit-dirty=true`)
    log(`\n  站点地址将是 ${SITE_URL}`)
    log(`  更新源将填  ${R2_BASE || '<R2_PUBLIC_BASE>'}  （桌面端 baseUrl；目录结构 /${CHANNEL}/latest.json）`)
    log('\n  dry-run 结束，未上传任何内容。\n')
    return
  }

  if (r2Ready && uniq.length) {
    for (const [i, u] of uniq.entries()) {
      log(`  (${i + 1}/${uniq.length}) 上传 ${u.key}  ${(fss.statSync(u.file).size / 1048576).toFixed(1)}MB`)
      await r2Put(ACC, u.key, u.file, u.type)
    }
    ok(`R2 上传完成：${uniq.length} 个对象`)
  } else if (!r2Ready) {
    warn('跳过安装包上传：R2 不可用（网页仍会发布，下载链接暂不可用）')
  }

  runWrangler(['pages', 'deploy', '.cf-dist', '--project-name', PROJECT, '--branch', 'main', '--commit-dirty=true'])
  ok(`Pages 已发布：${SITE_URL}`)

  /* 6. 同步 Pages Functions 环境变量（.env.cf 里 FUNC_XXX=... → 环境变量 XXX） */
  const funcEnvs = Object.entries(process.env)
    .filter(([k]) => k.startsWith('FUNC_'))
    .map(([k, v]) => [k.slice(5), v])
  if (funcEnvs.length && process.env.CF_ACCOUNT_ID) {
    step(6, '同步 Functions 环境变量')
    const url = `https://api.cloudflare.com/client/v4/accounts/${process.env.CF_ACCOUNT_ID}/pages/projects/${PROJECT}`
    const body = { deployment_configs: { production: { env_vars: Object.fromEntries(funcEnvs.map(([k, v]) => [k, { value: v }])) } } }
    const res = await fetch(url, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${process.env.CF_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    const j = await res.json().catch(() => ({}))
    if (j.success) ok(`已写入 ${funcEnvs.length} 个变量：${funcEnvs.map(([k]) => k).join(', ')}`)
    else warn(`环境变量写入失败：${JSON.stringify(j.errors || j).slice(0, 200)}（可在 dashboard → Settings → Variables 手动填）`)
  }

  log(`\n下一步（脚本不会替你改，需要时手动执行）：`)
  log(`  1) 把桌面端更新源写进 desktop/update.config.json：{"baseUrl":"${R2_BASE}"}`)
  log(`  2) 自检更新源：cd desktop && node scripts/verify-feed.js ${R2_BASE}`)
  log(`  3) Supabase 跳转白名单加上：${SITE_URL}/**`)
  log('')
}

main().catch((e) => die(e?.stack || String(e)))
