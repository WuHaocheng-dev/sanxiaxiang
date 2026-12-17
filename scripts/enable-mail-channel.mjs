#!/usr/bin/env node
/* 一键点亮学生邮箱认证通道
 *
 * 用法：
 *   node scripts/enable-mail-channel.mjs xkeysib-你的密钥 你的发件邮箱@qq.com
 *   node scripts/enable-mail-channel.mjs --test    # 只校验 .env.cf 里已填的配置，不部署
 *
 * 做三件事：校验密钥有效 → 写入 .env.cf → 部署到 Cloudflare Pages
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ENV_PATH = path.join(ROOT, '.env.cf')

function readEnv() {
  return fs.readFileSync(ENV_PATH, 'utf8')
}

function upsertEnv(content, key, value) {
  const line = `${key}=${value}`
  // 已存在（含被 # 注释的占位行）→ 原地替换；否则追加
  const commented = new RegExp(`^\\s*#\\s*${key}=.*$`, 'm')
  const live = new RegExp(`^\\s*${key}=.*$`, 'm')
  if (live.test(content)) return content.replace(live, line)
  if (commented.test(content)) return content.replace(commented, line)
  return content.trimEnd() + '\n' + line + '\n'
}

async function verifyBrevo(apiKey) {
  const r = await fetch('https://api.brevo.com/v3/account', {
    headers: { 'api-key': apiKey }
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) return { ok: false, detail: j.message || `HTTP ${r.status}` }

  const s = await fetch('https://api.brevo.com/v3/senders', {
    headers: { 'api-key': apiKey }
  })
  const sj = await s.json().catch(() => ({}))
  const senders = (sj.senders || []).map(x => x.email)
  return { ok: true, email: j.email, plan: j.plan?.[0]?.type, senders }
}

// ── 主流程 ──────────────────────────────────────────────────────────────
const args = process.argv.slice(2)
const testOnly = args.includes('--test')

if (testOnly) {
  const env = readEnv()
  const key = (env.match(/^FUNC_BREVO_API_KEY=(.+)$/m) || [])[1]
  const from = (env.match(/^FUNC_MAIL_FROM=(.+)$/m) || [])[1]
  if (!key || key.startsWith('xkeysib-xxx')) {
    console.log('❌ .env.cf 里还没有真实的 FUNC_BREVO_API_KEY')
    console.log('   用法: node scripts/enable-mail-channel.mjs xkeysib-你的密钥 发件邮箱')
    process.exit(1)
  }
  console.log('校验已配置的密钥…')
  const res = await verifyBrevo(key.trim())
  if (!res.ok) { console.log('❌ 密钥无效:', res.detail); process.exit(1) }
  console.log('✅ 密钥有效 | 账号:', res.email, '| 发件人列表:', res.senders?.join(', ') || '(空，去后台添加并确认)')
  if (from && res.senders?.length && !res.senders.includes(from.trim())) {
    console.log(`⚠️  MAIL_FROM=${from} 不在已验证发件人列表里，发信会被 Brevo 拒绝`)
  }
  console.log('✅ 配置就绪，跑 node scripts/deploy-cf.mjs --pages-only 即生效')
  process.exit(0)
}

const [apiKey, mailFrom] = args.filter(a => !a.startsWith('--'))
if (!apiKey || !mailFrom) {
  console.log('用法: node scripts/enable-mail-channel.mjs <BREVO_API_KEY> <MAIL_FROM>')
  console.log('  例: node scripts/enable-mail-channel.mjs xkeysib-abc123 you@qq.com')
  console.log('  测试: node scripts/enable-mail-channel.mjs --test')
  process.exit(1)
}

console.log('1/3 校验 Brevo 密钥…')
const res = await verifyBrevo(apiKey)
if (!res.ok) {
  console.log('   ❌ 密钥无效或已失效:', res.detail)
  process.exit(1)
}
console.log('   ✅ 有效 | 账号:', res.email)
if (res.senders?.length && !res.senders.includes(mailFrom)) {
  console.log(`   ⚠️  ${mailFrom} 不在已验证发件人里（${res.senders.join(', ') || '列表为空'}）`)
  console.log('   → 去 Brevo 后台 Senders 添加并到邮箱点确认信，否则发信会被拒')
}

console.log('2/3 写入 .env.cf…')
let env = readEnv()
env = upsertEnv(env, 'FUNC_BREVO_API_KEY', apiKey)
env = upsertEnv(env, 'FUNC_MAIL_FROM', mailFrom)
fs.writeFileSync(ENV_PATH, env)
console.log('   ✅ FUNC_BREVO_API_KEY / FUNC_MAIL_FROM 已写入')

console.log('3/3 部署到 Cloudflare Pages…')
try {
  execSync('node scripts/deploy-cf.mjs --pages-only', { cwd: ROOT, stdio: 'inherit' })
  console.log('\n🎉 完成。去个人中心试一下「学校邮箱认证」，30 秒能收到码就是通了。')
} catch (e) {
  console.log('   ⚠️ 部署脚本报错（密钥已写好，重跑 node scripts/deploy-cf.mjs 即可）')
  process.exit(1)
}
