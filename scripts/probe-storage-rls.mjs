/**
 * Storage 上传权限探针（真实用户 JWT 打线上接口，不经浏览器）
 *
 * 为什么不用 Playwright：本机浏览器访问 pages.dev 超时（网络问题），
 * 但 node 直连可以。上传失败的根因在服务端 RLS 策略，
 * 只要「以真实用户身份 POST 一个文件」就能验，不需要 UI。
 *
 * 两个用例：
 *   A 客户端真实路径 avatars/<uid>/x.jpg  ← 我们的代码用的就是这个
 *   B 对照组       <uid>/x.jpg           ← 旧策略认的路径
 * 修复前：A 应被拒（403）、B 通过；修复后：A、B 都通过。
 *
 * 用法：node scripts/probe-storage-rls.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
for (const line of fs.readFileSync(path.join(ROOT, 'web', '.env'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
  if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
}

// 直连 Supabase 比走 CF 反代快得多（本机到 supabase.co 1.3s，到 pages.dev 时好时坏），
// RLS 是 Supabase 侧的策略，两条路结果一致。可用 STORAGE_BASE 覆盖。
const BASE = (process.env.STORAGE_BASE || process.env.VITE_SUPABASE_URL || 'https://your-supabase-project-ref.supabase.co').replace(/\/+$/, '')
const ANON = process.env.VITE_SUPABASE_ANON_KEY
const EMAIL = `probe${Date.now().toString().slice(-9)}@sx-test.local`
const PASS = 'Probe2026pass'

// 最小 JPEG（1×1）
const JPG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwcJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPDIzNP/AABEIAAEAAQMBIgACEQEDEQH/xAAfAAABBQEBAQEBAQAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/aAAwDAQACEQMRAD8A9/ooooA//9k=',
  'base64'
)

let pass = 0
let fail = 0
const ok = (cond, msg, extra = '') => {
  if (cond) { pass++; console.log(`PASS  ${msg}`) }
  else { fail++; console.log(`FAIL  ${msg}${extra ? '  → ' + extra : ''}`) }
}

async function call(p, init) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), 45000)
  try {
    const r = await fetch(`${BASE}${p}`, { ...init, signal: ctrl.signal })
    const text = await r.text().catch(() => '')
    return { status: r.status, text }
  } finally {
    clearTimeout(t)
  }
}

/* ---------- 1. 注册测试用户 ---------- */
const signup = await call('/auth/v1/signup', {
  method: 'POST',
  headers: { apikey: ANON, 'content-type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASS })
})
let token = ''
let uid = ''
try {
  const j = JSON.parse(signup.text || '{}')
  token = j.access_token || ''
  uid = j.user?.id || j.id || ''
} catch {}
console.log(`注册：HTTP ${signup.status}，uid=${uid || '(无)'}`)
if (!token) {
  // 已存在或需要确认时，用密码登录再拿 token
  const login = await call('/auth/v1/token?grant_type=password', {
    method: 'POST',
    headers: { apikey: ANON, 'content-type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASS })
  })
  try {
    const j = JSON.parse(login.text || '{}')
    token = j.access_token || ''
    uid = j.user?.id || ''
  } catch {}
  console.log(`登录：HTTP ${login.status}`)
}
ok('拿到测试用户 access_token', Boolean(token), signup.text.slice(0, 160))
if (!token) {
  console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
  process.exit(1)
}

/* ---------- 2. 两个路径各传一次 ---------- */
async function upload(pathname, mime = 'image/jpeg', body = JPG) {
  return call(`/storage/v1/object/media/${pathname}`, {
    method: 'POST',
    headers: {
      apikey: ANON,
      authorization: `Bearer ${token}`,
      'content-type': mime,
      'cache-control': '31536000',
      'x-upsert': 'true'
    },
    body
  })
}

const a = await upload(`avatars/${uid}/${Date.now()}.jpg`)
console.log(`A 头像路径 avatars/<uid>/x.jpg → HTTP ${a.status} ${a.text.slice(0, 120)}`)
const b = await upload(`${uid}/${Date.now()}.jpg`)
console.log(`B 对照路径 <uid>/x.jpg         → HTTP ${b.status} ${b.text.slice(0, 120)}`)
// C：帖子配图与视频走同一条策略，类型白名单里没有视频时也会 403，一并验
const c = await upload(`posts/${uid}/${Date.now()}.mp4`, 'video/mp4')
console.log(`C 视频路径 posts/<uid>/x.mp4   → HTTP ${c.status} ${c.text.slice(0, 120)}`)

ok('A：头像路径上传成功（avatars/<uid>/…）', a.status === 200 || a.status === 201, `HTTP ${a.status}`)
ok('B：对照路径上传成功（<uid>/…）', b.status === 200 || b.status === 201, `HTTP ${b.status}`)
ok('C：视频/帖子配图路径上传成功（posts/<uid>/…, video/mp4）', c.status === 200 || c.status === 201, `HTTP ${c.status}`)

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail ? 1 : 0)
