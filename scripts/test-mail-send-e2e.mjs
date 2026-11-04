/* 端到端发信测试：真实用户 token → 线上 /api/school-email → Brevo 发出验证码
 * 用法: node scripts/test-mail-send-e2e.mjs [收件邮箱]
 */
const SITE = 'https://sanxiaxiang-team.pages.dev'
// Supabase 直连时有抖动，站点本身有 /sb 同源代理，走它更稳
const BASE = 'https://sanxiaxiang-team.pages.dev/sb'

// 从 web/.env 里读 anon key
import fs from 'node:fs'
let ANON = process.env.VITE_SUPABASE_ANON_KEY
if (!ANON) {
  try {
    const envTxt = fs.readFileSync(new URL('../web/.env', import.meta.url), 'utf8')
    ANON = (envTxt.match(/VITE_SUPABASE_ANON_KEY\s*=\s*(.+)/) || [])[1]?.trim()
  } catch {}
}
if (!ANON) {
  // 兜底：从 dist 或 services 源码里抠
  try {
    const s = fs.readFileSync(new URL('../web/src/services/internal.js', import.meta.url), 'utf8')
    ANON = (s.match(/ANON_KEY\s*=\s*['"]([^'"]+)['"]/) || s.match(/['"]eyJ[A-Za-z0-9_-]+['"]/) || [])[1] || (s.match(/['"](eyJ[A-Za-z0-9_-]+)['"]/) || [])[1]
  } catch {}
}
if (!ANON) { console.error('拿不到 anon key'); process.exit(1) }

const TO = process.argv[2] || '2567130034@stu.imust.edu.cn'
const EMAIL = `mailtest${Date.now().toString().slice(-8)}@sx-test.local`
const PASS = 'Mailtest2026pass'

let pass = 0, fail = 0
const ok = (msg, cond, extra = '') => {
  if (cond) { pass++; console.log(`PASS  ${msg}`) }
  else { fail++; console.log(`FAIL  ${msg}${extra ? '  → ' + extra : ''}`) }
}

async function call(path, { method = 'GET', headers = {}, body } = {}) {
  const r = await fetch(BASE + path, {
    method,
    headers: { apikey: ANON, 'content-type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30000)
  })
  const t = await r.text()
  let j = null
  try { j = JSON.parse(t) } catch {}
  return { status: r.status, text: t, json: j }
}

console.log('1) 注册测试用户', EMAIL)
const signup = await call('/auth/v1/signup', {
  method: 'POST',
  body: { email: EMAIL, password: PASS }
})
let token = signup.json?.access_token || ''

if (!token) {
  const login = await call('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: { email: EMAIL, password: PASS }
  })
  token = login.json?.access_token || ''
}
ok('拿到 access_token', Boolean(token), signup.text.slice(0, 140))
if (!token) process.exit(1)

console.log('2) 调线上 /api/school-email 发验证码 →', TO)
const send = await fetch(`${SITE}/api/school-email`, {
  method: 'POST',
  headers: {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    origin: SITE
  },
  body: JSON.stringify({ email: TO }),
  signal: AbortSignal.timeout(45000)
})
const sendTxt = await send.text()
console.log('   响应', send.status, sendTxt)
let sendJson = null
try { sendJson = JSON.parse(sendTxt) } catch {}

ok('接口返回 200', send.status === 200, sendTxt.slice(0, 160))
ok('ok:true（Brevo 已受理）', sendJson?.ok === true, sendTxt.slice(0, 160))
ok('返回脱敏邮箱', Boolean(sendJson?.masked), JSON.stringify(sendJson))
ok('返回域名与有效期', Boolean(sendJson?.domain) && sendJson?.ttl > 0, JSON.stringify(sendJson))
console.log('   脱敏邮箱:', sendJson?.masked, '| 域名:', sendJson?.domain, '| 有效期(分):', sendJson?.ttl)
console.log(`\n结果 ${pass}/${pass + fail} 通过`)

if (sendJson?.reason === 'mail-not-configured') {
  console.log('⚠️ 线上仍未配置发信通道 —— 需要重部署')
  process.exit(1)
}
if (sendJson?.reason && /brevo|mail|send/i.test(sendJson.reason)) {
  console.log('⚠️ 发信通道有错:', sendJson.reason)
  process.exit(1)
}
process.exit(fail ? 1 : 0)
