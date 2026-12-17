// 通用环境变量加载器：从仓库根目录的 .env.cf（以及调用方传入的额外 .env 文件）读取键值。
// 已存在的 process.env 不会被覆盖。
//
// 真实密钥（CF_API_TOKEN、SUPABASE_SERVICE_ROLE_KEY、邮件密钥等）请通过以下方式提供，
// 切勿提交到仓库：
//   1. 本地：写入已被 .gitignore 忽略的 .env.cf / .env；
//   2. CI：配置到 GitHub Actions Secrets；
//   3. 线上：配置到 Cloudflare Pages 环境变量。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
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

export function loadEnv(extraFiles = []) {
  for (const f of [REPO_ENV, ...extraFiles]) {
    if (!fs.existsSync(f)) continue
    parseEnv(fs.readFileSync(f, 'utf8'))
  }
  return process.env
}
