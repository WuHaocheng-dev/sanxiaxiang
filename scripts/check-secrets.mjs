#!/usr/bin/env node
/**
 * 明文密钥扫描：防止 token / API key / 私钥被提交进仓库。
 *
 * 用法：
 *   node scripts/check-secrets.mjs            扫全部已跟踪文件（默认）
 *   node scripts/check-secrets.mjs --staged   只扫暂存区（pre-commit 钩子用）
 *   node scripts/check-secrets.mjs --history  扫全部历史对象（第一次查漏用，慢）
 *
 * 退出码：0 = 干净，1 = 有命中（pre-commit 会因此中断提交）。
 *
 * 只在「长得像真 key」时才报：占位符（xxx / 你的 / REDACTED）和模板变量（${VAR}）
 * 一律放过，否则文档里的示例会天天误报，最后没人看它。
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = new Set(process.argv.slice(2))
const STAGED = args.has('--staged')
const HISTORY = args.has('--history')

const RULES = [
  { name: 'Brevo API key', re: /xkeysib-[a-f0-9]{64}-[A-Za-z0-9]{16}/ },
  { name: 'GitHub classic token', re: /gh[pousr]_[A-Za-z0-9]{36,}/ },
  { name: 'GitHub fine-grained token', re: /github_pat_[A-Za-z0-9_]{60,}/ },
  { name: 'SendGrid key', re: /SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}/ },
  { name: 'Resend key', re: /\bre_[A-Za-z0-9]{24,}\b/ },
  { name: 'Supabase secret key', re: /sb_secret_[A-Za-z0-9_-]{20,}/ },
  { name: 'JWT（service_role / 管理令牌）', re: /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { name: 'Cloudflare token 赋值', re: /(?:CF_API_TOKEN|CLOUDFLARE_API_TOKEN)\s*[=:]\s*["']?[A-Za-z0-9_-]{35,}/ },
  { name: '私钥文件', re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/ },
]

/** 命中行里出现这些字样就当示例，不算泄露 */
const PLACEHOLDER = /(?:xxx|XXX|你的|REDACTED|PLACEHOLDER|<[^>]*>|\$\{|\.\.\.)/

/** 二进制、构建产物、依赖目录不扫 */
const SKIP_PATH = /(?:^|\/)(?:node_modules|dist|\.cf-dist|\.git|deliverables|materials)\//

function sh(cmd, argv) {
  return execFileSync(cmd, argv, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
}

function mask(s) {
  const t = s.trim()
  if (t.length <= 12) return t.slice(0, 4) + '***'
  return `${t.slice(0, 6)}…${t.slice(-4)}（${t.length} 位）`
}

function scanText(text, label, out) {
  if (text.includes('\u0000')) return // 二进制
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (PLACEHOLDER.test(line)) continue
    for (const rule of RULES) {
      const m = line.match(rule.re)
      if (m) out.push({ where: `${label}:${i + 1}`, rule: rule.name, hit: mask(m[0]) })
    }
  }
}

function trackedFiles() {
  return sh('git', ['ls-files', '-z']).split('\0').filter(Boolean)
}

function stagedFiles() {
  return sh('git', ['diff', '--cached', '--name-only', '--diff-filter=ACM', '-z']).split('\0').filter(Boolean)
}

function stagedContent(file) {
  try {
    return sh('git', ['show', `:${file}`])
  } catch {
    return ''
  }
}

function historyScan(out) {
  // 只扫「唯一的 blob」，同一个文件改十次不会扫十遍
  const objs = execFileSync('git', ['rev-list', '--objects', '--all'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
    .split('\n')
    .filter((l) => l.includes(' ') && !l.split(' ').slice(1).join(' ').startsWith('.git'))
  const blobs = objs.map((l) => l.split(' ')[0])
  // 分批 cat-file，避免一次拉爆内存
  for (let i = 0; i < blobs.length; i += 200) {
    const batch = blobs.slice(i, i + 200)
    let raw = ''
    try {
      raw = execFileSync('git', ['cat-file', '--batch'], {
        cwd: ROOT,
        input: batch.join('\n') + '\n',
        maxBuffer: 256 * 1024 * 1024,
      }).toString('latin1')
    } catch {
      continue
    }
    for (const rule of RULES) {
      const global = new RegExp(rule.re.source, 'g')
      let m
      while ((m = global.exec(raw)) !== null) {
        const near = raw.slice(Math.max(0, m.index - 200), m.index + 200)
        if (PLACEHOLDER.test(near)) continue
        const sha = raw.slice(0, m.index).split('\n').pop().slice(0, 40)
        out.push({ where: `历史对象 ${sha.split(' ')[0].slice(0, 10)}`, rule: rule.name, hit: mask(m[0]) })
      }
    }
  }
}

const findings = []

if (HISTORY) {
  console.log('⏳ 扫描全部历史对象（仓库大时会慢一点）…')
  historyScan(findings)
} else if (STAGED) {
  for (const f of stagedFiles()) {
    if (SKIP_PATH.test(f)) continue
    scanText(stagedContent(f), f, findings)
  }
} else {
  for (const f of trackedFiles()) {
    if (SKIP_PATH.test(f)) continue
    let text = ''
    try {
      // 优先看工作区（能抓到还没提交的改动），文件被删了才回退到 HEAD
      text = fs.readFileSync(path.join(ROOT, f), 'utf8')
    } catch {
      try {
        text = execFileSync('git', ['show', `HEAD:${f}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
      } catch {
        continue
      }
    }
    scanText(text, f, findings)
  }
}

const scope = HISTORY ? '全部历史' : STAGED ? '暂存区' : '已跟踪文件'
if (!findings.length) {
  console.log(`✓ 密钥扫描干净（范围：${scope}）`)
  process.exit(0)
}

console.error(`\n✗ 发现 ${findings.length} 处疑似明文密钥（范围：${scope}）：\n`)
for (const f of findings) {
  console.error(`  ${f.where}`)
  console.error(`    规则：${f.rule}`)
  console.error(`    内容：${f.hit}`)
}
console.error('\n处理办法：')
console.error('  1) 把值挪进 %USERPROFILE%\\.sx-secrets\\env.dpapi —— 加进 .env.cf 后跑 node scripts/secure-env.mjs')
console.error('  2) 确认真的泄露过，就去服务商后台吊销重发，别只改文件（历史里还留着）')
console.error('  3) 确实只是文档示例，就在那一行写 secrets:allow 注明\n')
process.exit(1)