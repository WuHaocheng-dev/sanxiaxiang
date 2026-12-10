/* 端到端发信测试：真实用户 token → 线上 /api/school-email → Brevo 发出验证码
 * 用法: node scripts/test-mail-send-e2e.mjs [收件邮箱]
 *
 * 登录方式：用 .env.cf 里的 SMOKE_EMAIL + 加密仓里的 SMOKE_PASSWORD 登录烟雾账号。
 * 不再自己注册临时用户 —— Supabase 关掉了自助注册（signups_disabled），
 * 那条路走不通，而且每次跑都往 auth 里塞垃圾用户。
 */
const SITE = 'https://sanxiaxiang-team.pages.dev'
// Supabase 直连时有抖动，站点本身有 /sb 同源代理，走它更稳
const BASE = 'https://sanxiaxiang-team.pages.dev/sb'

import fs from 'node:fs'
import net from 'node:net'
import { loadEnv } from './lib/secrets.mjs'

// pages.dev 有两个 A 记录，其中一个从国内连不通；默认只试第一个，必挂在超时上。
// 打开 Happy Eyeballs 让它并发试多个地址。
net.setDefaultAutoSelectFamily(true)
net.setDefaultAutoSelectFamilyAttemptTimeout(500)

loadEnv()

// 从 web/.env 里读 anon key
let ANON = process.env.VITE_SUPABASE_ANON_KEY
if (!ANON) {
  try {
    const envTxt = fs.readFileSync(new URL('../web/.env', import.meta.url), 'utf8')
    ANON = (envTxt.match(/VITE_SUPABASE_ANON_KEY\s*=\s*(.+)/) || [])[1]?.trim()
  } catch {}
}
if (!ANON) {
  console.error('拿不到 anon key')
  process.exit(1)
}

const TO = process.argv[2] || '2567130034@stu.imust.edu.cn'
const SMOKE_EMAIL = process.env.SMOKE_EMAIL
const SMOKE_PASSWORD = process.env.SMOKE_PASSWORD
// 接口要求真名 2-20 个汉字；这里只在烟雾账号上写一条记录，不代表任何真实用户
const REAL_NAME = process.env.MAIL_TEST_REAL_NAME || '测试同学'

let pass = 0, fail = 0
const ok = (msg, cond, extra = '') => {
  if (cond) { pass++; console.log(`PASS  ${msg}`) }
  else { fail++; console.log(`FAIL  ${msg}${extra ? '  → ' + extra : ''}`) }
}

async function fetchRetry(url, init = {}, tries = 3) {
  let lastErr
  for (let i = 1; i <= tries; i++) {
    try {
      return await fetch(url, init)
    } catch (e) {
      lastErr = e
      const code = e?.cause?.code || e?.name || 'error'
      console.log(`   连接失败(${i}/${tries}): ${code}`)
      if (i < tries) await new Promise(r => setTimeout(r, 1200 * i))
    }
  }
  throw lastErr
}

async function call(path, { method = 'GET', headers = {}, body } = {}) {
  const r = await fetchRetry(BASE + path, {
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

if (!SMOKE_EMAIL || !SMOKE_PASSWORD) {
  console.error('缺 SMOKE_EMAIL / SMOKE_PASSWORD：前者在 .env.cf，后者在加密仓（scripts/secure-env.mjs 写入）')
  process.exit(1)
}

console.log('1) 烟雾账号登录', SMOKE_EMAIL)
const login = await call('/auth/v1/token?grant_type=password', {
  method: 'POST',
  body: { email: SMOKE_EMAIL, password: SMOKE_PASSWORD }
})
const token = login.json?.access_token || ''
ok('拿到 access_token', Boolean(token), (login.json?.error_description || login.json?.msg || login.text).slice(0, 160))
if (!token) {
  console.log('提示：密码不对时，先在 Supabase 后台把该账号密码重置，再跑 scripts/secure-env.mjs 更新 SMOKE_PASSWORD')
  process.exit(1)
}

console.log('2) 调线上 /api/school-email 发验证码 →', TO)
const send = await fetchRetry(`${SITE}/api/school-email`, {
  method: 'POST',
  headers: {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    origin: SITE
  },
  body: JSON.stringify({ email: TO, realName: REAL_NAME }),
  signal: AbortSignal.timeout(45000)
})
const sendTxt = await send.text()
console.log('   响应', send.status, sendTxt)
let sendJson = null
try { sendJson = JSON.parse(sendTxt) } catch {}

// 同一账号 10 分钟限一次（同一邮箱 24h 限 5 次）。这不是故障：
// 说明请求确实打到了发信接口，只是被库里的限流挡在了发信之前。
if (sendJson?.reason === 'too-frequent') {
  console.log('SKIP  10 分钟内该账号已发过验证码（限流生效，本身正确）；本次没有真正发信')
  console.log('      要真正验证一次发信，等 10 分钟后再跑，或换个烟雾账号')
  console.log('\n结果 通过（被限流拦住，非故障）')
  process.exit(0)
}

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
if (sendJson?.reason === 'ip-limit') {
  console.log('⚠️ 同一出口 IP 每小时限 20 次，等一会再试')
  process.exit(1)
}
if (sendJson?.reason && /brevo|mail|send/i.test(sendJson.reason)) {
  console.log('⚠️ 发信通道有错:', sendJson.reason)
  process.exit(1)
}
process.exit(fail ? 1 : 0)