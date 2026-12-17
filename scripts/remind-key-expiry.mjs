#!/usr/bin/env node
/**
 * 密钥到期提醒：给站长邮箱发一封邮件，提醒 Brevo 的 API key 快到期了。
 *
 * 为什么要提前发：Brevo 那个 key 到期（2027-12-10）之后就发不了信了，
 * 而「用 Brevo 提醒你 Brevo 要过期」这种事只能提前做——所以定在到期前 30 天。
 *
 * 用法：
 *   node scripts/remind-key-expiry.mjs            正常发（计划任务调用）
 *   node scripts/remind-key-expiry.mjs --test     立刻发一封标着「测试」的
 *   node scripts/remind-key-expiry.mjs --dry      只打印算出来的天数，不发信
 *
 * 依赖：加密仓里的 FUNC_BREVO_API_KEY（scripts/lib/secrets.mjs 会替我们解密）
 */
import { loadEnv } from './lib/secrets.mjs'

const args = new Set(process.argv.slice(2))
const TEST = args.has('--test')
const DRY = args.has('--dry')

/** Brevo 后台建 key 时填的到期日 */
const EXPIRES_TEXT = '2027-12-10'
const EXPIRES_AT = new Date(`${EXPIRES_TEXT}T00:00:00+08:00`)

const env = loadEnv()
const apiKey = env.FUNC_BREVO_API_KEY || env.BREVO_API_KEY
const from = env.FUNC_MAIL_FROM || env.MAIL_FROM
const to = env.REMIND_TO || from

const days = Math.ceil((EXPIRES_AT - new Date()) / 86400000)

if (DRY) {
  console.log(`到期日 ${EXPIRES_TEXT}，还有 ${days} 天；收件人 ${to || '(未配置)'}`)
  process.exit(0)
}
if (!apiKey || !from || !to) {
  console.error('缺少 FUNC_BREVO_API_KEY / FUNC_MAIL_FROM，无法发信（先跑 node scripts/secure-env.mjs）')
  process.exit(1)
}

const subject = TEST
  ? '【测试】乡土青行 · Brevo 密钥到期提醒（计划任务自检）'
  : `【待办】Brevo 发信密钥还有 ${days} 天到期`

const text = [
  TEST ? '这是一封测试邮件：说明定时提醒的通道是通的，正式提醒会在到期前 30 天自动发出。' : '',
  `Brevo 的 API key（名称 sanxiaxiang-mail）将于 2027 年 12 月 10 日到期，距今 ${days} 天。`,
  '',
  '到期后 /api/school-email 会失效，学生收不到注册验证码。换 key 的步骤：',
  '  1) 登录 Brevo → Settings → SMTP & API → API keys → Generate API key',
  '     名字随意，Access 选 Restricted，权限只开 Transactional email = All，到期再选一年',
  '  2) 把新 key 写进 .env.cf：FUNC_BREVO_API_KEY=xkeysib-...',
  '  3) node scripts/secure-env.mjs',
  '  4) node scripts/deploy-cf.mjs --pages-only',
  '  5) node scripts/test-mail-send-e2e.mjs 验证（能收到信就说明通了）',
  '     —— 全部细节见 docs/SCHOOL_EMAIL_SETUP.md 第七节',
  '',
  '另外两个容易忘的点：',
  '  · Brevo 的 key 连续 90 天不用会自动失效，项目长期没人注册也会掉，到时候同样走上面 5 步',
  '  · 换完记得在后台把旧 key 停用，别让两份同时生效',
  '',
  '—— 这条提醒由本机计划任务自动发出（scripts/remind-key-expiry.mjs）',
].filter(Boolean).join('\n')

const res = await fetch('https://api.brevo.com/v3/smtp/email', {
  method: 'POST',
  headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
  body: JSON.stringify({
    sender: { name: '乡土青行 · 运维提醒', email: from },
    to: [{ email: to }],
    subject,
    textContent: text,
  }),
  signal: AbortSignal.timeout(30000),
})

if (!res.ok) {
  const t = await res.text().catch(() => '')
  console.error(`发信失败 HTTP ${res.status}：${t.slice(0, 200)}`)
  process.exit(1)
}
const json = await res.json().catch(() => ({}))
console.log(`✓ 提醒已发送 → ${to}（messageId ${json.messageId || '未知'}，距到期 ${days} 天）`)