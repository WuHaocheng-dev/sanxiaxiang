#!/usr/bin/env node
/**
 * 把安装包发布到「安装包发布仓」的 packages 分支（无需 GitHub token）。
 *
 * 为什么需要这条路（2026-11-05）：
 *   Release 资产只能用 REST API 创建，而 API 需要 personal access token。
 *   但**推代码的 SSH 密钥是现成的** —— git push 不需要 token。
 *   所以走 git：把安装包推到发布仓的 packages 分支，
 *   /dl 代理在 Release 资产取不到时自动回退到 raw.githubusercontent.com 取。
 *
 *   这条路和 Release 资产互为备份：
 *     · 有 token  → publish-release.mjs 传 Release 资产（游客从 release 路径下载）
 *     · 无 token  → 本脚本推 packages 分支（游客从 raw 路径下载）
 *   两条路都通，代理会依次尝试。
 *
 * 用法：
 *   node scripts/publish-packages-branch.mjs            # 发布
 *   node scripts/publish-packages-branch.mjs --dry-run  # 只看要做什么
 *
 * 前提：SSH 能访问发布仓（git@github.com:<owner>/<repo>-releases.git）
 */

import fs from 'node:fs'
import fss from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const FEED = path.join(ROOT, 'release-channel', 'stable')
const TMP = path.join(os.tmpdir(), 'sx-publish-' + Date.now())
const BRANCH = process.env.SX_PACKAGES_BRANCH || 'packages'

const args = process.argv.slice(2)
const DRY = args.includes('--dry-run')

const log = (...a) => console.log(...a)
const ok = (m) => log(`  \x1b[32m✓\x1b[0m ${m}`)
const warn = (m) => log(`  \x1b[33m!\x1b[0m ${m}`)
const die = (m) => {
  console.error(`\n\x1b[31m✗ ${m}\x1b[0m\n`)
  process.exit(1)
}

function git(args, cwd, opts = {}) {
  const r = spawnSync('git', args, {
    cwd, encoding: 'utf8', shell: process.platform === 'win32', ...opts
  })
  return { code: r.status, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() }
}

/** 从 .env.cf 读 DL_REPO（发布仓），没有就从 git remote 推断 */
function resolveRepo() {
  try {
    const env = fs.readFileSync(path.join(ROOT, '.env.cf'), 'utf8')
    const m = env.match(/FUNC_DL_REPO\s*=\s*(\S+)/)
    if (m) return m[1].trim()
  } catch { /* .env.cf 不存在 */ }
  const r = git(['remote', 'get-url', 'origin'], ROOT)
  const m = (r.out || '').match(/github\.com[:/]([^/]+)\/([^/.]+)/)
  if (m) return `${m[1]}/${m[2]}-releases`
  return 'WuHaocheng-dev/sanxiaxiang-releases'
}

async function main() {
  const repo = resolveRepo()
  const manifestPath = path.join(FEED, 'latest.json')
  if (!fs.existsSync(manifestPath)) {
    die('读不到 release-channel/stable/latest.json，先跑 desktop 的 npm run dist')
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))

  // 要发布的文件：清单里引用的安装包 + 清单本身
  const wanted = []
  for (const p of Object.values(manifest.platforms || {})) wanted.push(p.file)
  wanted.push('latest.json', 'latest.yml')

  log(`\n发布仓：${repo}（分支 ${BRANCH}）`)
  log(`版本：${manifest.version}`)
  log(`模式：${DRY ? 'DRY-RUN' : '正式发布'}`)

  const missing = wanted.filter((f) => !fs.existsSync(path.join(FEED, f)))
  if (missing.length) die(`release-channel/stable 里缺：${missing.join(', ')}`)

  // 便携版不在 latest.json 里（清单只列了主安装包），但游客也要能下
  const portable = 'Sanxiaxiang-Portable-' + manifest.version + '.exe'
  const portableLocal = path.join(ROOT, 'deliverables', `三下乡交流平台-便携版-${manifest.version}.exe`)
  if (!wanted.includes(portable) && fs.existsSync(portableLocal)) {
    wanted.push({ name: portable, from: portableLocal })
    log(`  （附带便携版 ${portable}）`)
  }

  if (DRY) {
    log('\n  将执行：')
    log(`    git clone git@github.com:${repo}.git  → 切到 ${BRANCH} 分支`)
    for (const item of wanted) {
      const name = typeof item === 'string' ? item : item.name
      const src = typeof item === 'string' ? path.join(FEED, item) : item.from
      const size = fs.existsSync(src) ? fs.statSync(src).size : 0
      log(`    推送 ${name}  (${(size / 1048576).toFixed(1)} MB)`)
    }
    log('\n  dry-run 结束，未推送任何内容。\n')
    return
  }

  /* 1. 克隆 */
  fs.mkdirSync(TMP, { recursive: true })
  const clone = git(['clone', '--depth', '1', '--branch', BRANCH, `git@github.com:${repo}.git`, TMP])
  if (clone.code !== 0) {
    // 分支还不存在（第一次发布）：克隆 main 再建分支
    const c2 = git(['clone', '--depth', '1', `git@github.com:${repo}.git`, TMP])
    if (c2.code !== 0) die(`克隆失败：${c2.err || clone.err}`)
    const b = git(['checkout', '-B', BRANCH], TMP)
    if (b.code !== 0) die(`建分支失败：${b.err}`)
  }

  /* 2. 复制文件 */
  for (const item of wanted) {
    const name = typeof item === 'string' ? item : item.name
    let src = typeof item === 'string' ? path.join(FEED, item) : item.from
    if (!fs.existsSync(src)) src = path.join(ROOT, 'deliverables', name)
    if (!fs.existsSync(src)) die(`找不到文件：${name}`)
    const dst = path.join(TMP, name)
    await fss.copyFile(src, dst)
    ok(`${name}  ${(fs.statSync(dst).size / 1048576).toFixed(1)} MB`)
  }

  /* 3. 提交 + 推送 */
  git(['add', '-A'], TMP)
  const hasChange = git(['status', '--porcelain'], TMP).out.length > 0
  if (!hasChange) {
    warn('远程分支已是最新，无需推送')
  } else {
    git(['-c', 'user.name=sanxiaxiang-publish', '-c', 'user.email=publish@local',
      'commit', '-q', '-m', `packages: v${manifest.version} 安装包`], TMP)
    const push = git(['push', 'origin', BRANCH], TMP)
    if (push.code !== 0) die(`推送失败：${push.err}`)
    ok(`已推送到 ${repo} 的 ${BRANCH} 分支`)
  }

  /* 4. 清理 */
  await fss.rm(TMP, { recursive: true, force: true }).catch(() => {})

  log('\n下一步：')
  log('  1) node scripts/deploy-cf.mjs --pages-only   # 让线上代理用上新的兜底源')
  log('  2) node scripts/verify-package-integrity.mjs  # 校验线上下载的包没坏')
  log('')
}

main().catch((e) => die(e?.stack || String(e)))
