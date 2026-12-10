// 本地密钥加载器：仓库里只放非敏感配置，真正的 token/口令放用户目录的 DPAPI 加密仓。
// 读取顺序：进程环境变量 > 仓库 .env.cf > %USERPROFILE%\.sx-secrets\env.dpapi
// 不覆盖已有环境变量；DPAPI 绑定当前 Windows 用户，文件被拷走也无法在别的账户解密。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const VAULT_DIR = path.join(os.homedir(), '.sx-secrets')
export const VAULT_FILE = path.join(VAULT_DIR, 'env.dpapi')
export const REPO_ENV = path.join(ROOT, '.env.cf')

function parseEnv(text) {
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/)
    if (!m) continue
    const [, k, v0] = m
    const v = v0.replace(/^["']|["']$/g, '')
    if (!process.env[k]) process.env[k] = v
  }
}

function readVault() {
  if (!fs.existsSync(VAULT_FILE)) return ''
  const blob = fs.readFileSync(VAULT_FILE, 'utf8').trim()
  if (!blob) return ''
  if (process.platform !== 'win32') {
    throw new Error('DPAPI 密钥仓只能在 Windows 当前用户下解密')
  }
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
  return out.replace(/^\uFEFF/, '')
}

export function readVaultObject() {
  const text = readVault()
  if (!text) return {}
  try {
    const raw = text.trim()
    return JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'))
  } catch {
    return {}
  }
}

export function loadEnv(extraFiles = []) {
  for (const f of [REPO_ENV, ...extraFiles]) {
    if (!fs.existsSync(f)) continue
    parseEnv(fs.readFileSync(f, 'utf8'))
  }
  const obj = readVaultObject()
  for (const [k, v] of Object.entries(obj)) {
    if (!process.env[k]) process.env[k] = String(v)
  }
  return process.env
}
