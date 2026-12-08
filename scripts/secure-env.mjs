// 把仓库根 .env.cf 里的敏感项迁到 %USERPROFILE%\.sx-secrets\env.dpapi（Windows DPAPI 加密）。
// 仓库里只留非敏感配置，部署/备份/冒烟脚本通过 scripts/lib/secrets.mjs 统一读取。
// 用法：node scripts/secure-env.mjs [--dry-run]
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { REPO_ENV, VAULT_DIR, VAULT_FILE } from './lib/secrets.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DRY = process.argv.includes('--dry-run')
const SECRET_RE = /(?:TOKEN|KEY|SECRET|PASSWORD|PASS)$/i

function parseEnv(text) {
  const out = {}
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return out
}

function decryptVault() {
  if (!fs.existsSync(VAULT_FILE)) return {}
  const blob = fs.readFileSync(VAULT_FILE, 'utf8').trim()
  if (!blob) return {}
  const ps = [
    'Add-Type -AssemblyName System.Security',
    '$b=[Convert]::FromBase64String($env:SX_BLOB_B64)',
    "$s=[Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($b,$null,'CurrentUser'))",
    '[Console]::Out.Write($s)',
  ].join('; ')
  const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
    encoding: 'utf8',
    env: { ...process.env, SX_BLOB_B64: blob },
    maxBuffer: 1024 * 1024,
  })
  const raw = out.replace(/^\uFEFF/, '').trim()
  // 兼容早期把 base64(JSON) 再加密的写法：解出来不是 JSON 就先按 base64 解一层。
  const text = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8')
  return JSON.parse(text)
}

function encryptVault(obj) {
  const ps = [
    'Add-Type -AssemblyName System.Security',
    '$b=[Convert]::FromBase64String($env:SX_PLAIN_B64)',
    '[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($b,$null,"CurrentUser"))',
  ].join('; ')
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
    encoding: 'utf8',
    env: { ...process.env, SX_PLAIN_B64: Buffer.from(JSON.stringify(obj), 'utf8').toString('base64') },
    maxBuffer: 1024 * 1024,
  }).trim()
}

function restrictAcl(dir) {
  const user = os.userInfo().username
  const r = spawnSync('icacls', [dir, '/inheritance:r', '/grant:r', `${user}:(OI)(CI)F`, 'SYSTEM:(OI)(CI)F'], { encoding: 'utf8' })
  if (r.status !== 0) console.warn('⚠ ACL 收紧失败（不影响加密）：' + (r.stderr || r.stdout || '').trim())
}

const repoText = fs.existsSync(REPO_ENV) ? fs.readFileSync(REPO_ENV, 'utf8') : ''
const repo = parseEnv(repoText)
const vault = decryptVault()
const merged = { ...vault, ...repo }
const secretKeys = Object.keys(merged).filter((k) => SECRET_RE.test(k))
const publicKeys = Object.keys(merged).filter((k) => !SECRET_RE.test(k))

if (!secretKeys.length) {
  console.log('没有发现需要加密的敏感项。')
  process.exit(0)
}

console.log(`敏感项 ${secretKeys.length} 个 → ${VAULT_FILE}`)
console.log('  ' + secretKeys.join(', '))
console.log(`仓库 .env.cf 保留非敏感项 ${publicKeys.length} 个`)
if (DRY) process.exit(0)

const blob = encryptVault(merged)
fs.mkdirSync(VAULT_DIR, { recursive: true })
fs.writeFileSync(VAULT_FILE, blob + '\n', { encoding: 'utf8', mode: 0o600 })
restrictAcl(VAULT_DIR)

const header = [
  '# 非敏感配置。敏感 token/口令在 %USERPROFILE%\\.sx-secrets\\env.dpapi（DPAPI 加密）。',
  '# 统一由 scripts/lib/secrets.mjs 读取；不要把密钥写回本文件。',
  '',
].join('\n')
fs.writeFileSync(REPO_ENV, header + publicKeys.map((k) => `${k}=${merged[k]}`).join('\n') + '\n', 'utf8')

// 自检：能解密、能读回关键项
const check = decryptVault()
if (!secretKeys.every((k) => check[k] === merged[k])) {
  console.error('✗ 加密仓回读校验失败')
  process.exit(1)
}
console.log('✓ 加密仓回读校验通过；.env.cf 已移除敏感项')
