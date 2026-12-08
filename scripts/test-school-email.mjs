import { loadEnv as loadSecrets } from './lib/secrets.mjs'
/**
 * 学校邮箱验证链路回归测试（直接打线上库，用模拟 JWT 跑 RPC）
 *
 * 为什么要这么测：
 *   邮箱验证的证明力全在后端（码只存 hash、确认时验 uid），前端无法覆盖。
 *   而本地没有 Pages Functions、也没有真实邮箱，所以用 Management API
 *   把 create → confirm 两步按真实调用顺序跑一遍，断言 profiles 被置为 verified。
 *
 * 会临时改动一个测试账号的认证状态，结束时（含出错）一律恢复。
 *
 *   node scripts/test-school-email.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function loadEnv() {
  const f = path.join(ROOT, '.env.cf')
  if (!fs.existsSync(f)) return
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
loadEnv()
loadSecrets()

const PAT = process.env.SUPABASE_ACCESS_TOKEN
const REF = process.env.SUPABASE_PROJECT_REF
if (!PAT || !REF) {
  console.error('✗ 缺少 SUPABASE_ACCESS_TOKEN / SUPABASE_PROJECT_REF（写在 .env.cf）')
  process.exit(1)
}

const TEST_UID = process.argv[2] || 'f97ed124-cc2f-4c7b-bc81-87faf344d0ab'
const TEST_EMAIL = 'zhangsan@nwafu.edu.cn'

async function sql(query) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${PAT}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query })
  })
  const text = await r.text()
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${text.slice(0, 400)}`)
  try { return JSON.parse(text) } catch { return text }
}

let pass = 0
let fail = 0
const ok = (cond, msg, extra = '') => {
  if (cond) { pass++; console.log(`PASS  ${msg}`) }
  else { fail++; console.log(`FAIL  ${msg}${extra ? '  → ' + extra : ''}`) }
}

/* ---------------- 0. 清理与快照 ---------------- */
const before = await sql(`select verify_status, verify_level from public.profiles where id = '${TEST_UID}'`)
if (!before?.length) {
  console.error(`✗ 找不到测试账号 ${TEST_UID}`)
  process.exit(1)
}
const original = before[0]

async function cleanup() {
  await sql(`
    delete from public.user_school_emails where user_id = '${TEST_UID}';
    delete from public.school_email_codes where user_id = '${TEST_UID}';
    select set_config('app.verify_write', 'on', false);
    update public.profiles
       set verify_status = '${original.verify_status}',
           verify_level  = '${original.verify_level}',
           verify_method = null,
           verified_at   = null
     where id = '${TEST_UID}';
    select set_config('app.verify_write', 'off', false);
  `)
}

await cleanup()

try {
  /* ---------------- 1. 域名闸门 ---------------- */
  // 未认证时的写权限：建队/发需求必须挡住，发帖必须照常（分级的关键）
  const unverified = await sql(`
    select set_config('request.jwt.claims', '{"sub":"${TEST_UID}","role":"authenticated"}', false);
    select public.can_write('team') as team, public.can_write('demand') as demand, public.can_write('content') as content,
           public.is_verified() as verified;
  `)
  const uvRow = Array.isArray(unverified) ? unverified[unverified.length - 1] : unverified
  const uv = (Array.isArray(uvRow) ? uvRow[0] : uvRow) || {}
  ok(uv.verified === false, '前置：测试账号当前未认证')
  ok(uv.team === false, '未认证：can_write(team) = false（建队被挡）')
  ok(uv.demand === false, '未认证：can_write(demand) = false（发需求被挡）')
  ok(uv.content === true, '未认证：can_write(content) = true（发帖不受影响，这是分级的重点）')

  const domain = await sql(`
    select public.is_school_email('a@qq.com')  as qq,
           public.is_school_email('a@foo.com.cn') as fake,
           public.is_school_email('${TEST_EMAIL}') as edu
  `)
  ok(domain[0].qq === false, 'QQ 邮箱被拒（不是 .edu.cn）')
  ok(domain[0].fake === false, 'foo.com.cn 被拒')
  ok(domain[0].edu === true, 'nwafu.edu.cn 通过格式筛')

  const badCall = await sql(`select public.create_school_email_code('${TEST_UID}', 'someone@qq.com') as r`)
  ok(badCall[0].r.ok === false && badCall[0].r.reason === 'bad-domain',
    '生成码时非学校邮箱被服务端拒掉', JSON.stringify(badCall[0].r))

  /* ---------------- 2. 生成码 ---------------- */
  const created = await sql(`select public.create_school_email_code('${TEST_UID}', '${TEST_EMAIL}') as r`)
  const r1 = created[0].r
  ok(r1.ok === true && /^\d{6}$/.test(r1.code || ''), '服务端生成 6 位码', JSON.stringify(r1))

  // 库里不能有明文
  const leak = await sql(`
    select count(*)::int as n from public.school_email_codes
     where user_id = '${TEST_UID}' and code_hash like '%${r1.code}%'
  `)
  ok(leak[0].n === 0, '库里不存明文码（只存 hash）')

  /* ---------------- 3. 10 分钟内重复发送被限流 ---------------- */
  const again = await sql(`select public.create_school_email_code('${TEST_UID}', '${TEST_EMAIL}') as r`)
  ok(again[0].r.ok === false && again[0].r.reason === 'too-frequent',
    '10 分钟内重复发送被限流', JSON.stringify(again[0].r))

  /* ---------------- 4. 错码 ---------------- */
  const wrong = await sql(`
    select set_config('request.jwt.claims', '{"sub":"${TEST_UID}","role":"authenticated"}', false);
    select public.confirm_school_email_code('${TEST_EMAIL}', '000000') as r;
  `)
  const wrongRow = Array.isArray(wrong) ? wrong[wrong.length - 1] : wrong
  const wrongRes = (Array.isArray(wrongRow) ? wrongRow[0]?.r : wrongRow?.r) || {}
  ok(wrongRes.ok === false && wrongRes.reason === 'wrong-code',
    '错码被拒并返回剩余次数', JSON.stringify(wrongRes))

  /* ---------------- 5. 正确码 → 自动认证 ---------------- */
  const confirmed = await sql(`
    select set_config('request.jwt.claims', '{"sub":"${TEST_UID}","role":"authenticated"}', false);
    select public.confirm_school_email_code('${TEST_EMAIL}', '${r1.code}') as r;
  `)
  const cRow = Array.isArray(confirmed) ? confirmed[confirmed.length - 1] : confirmed
  const cRes = (Array.isArray(cRow) ? cRow[0]?.r : cRow?.r) || {}
  ok(cRes.ok === true && cRes.status === 'verified', '正确码通过并返回 verified', JSON.stringify(cRes))

  const after = await sql(`select verify_status, verify_level, verify_method from public.profiles where id = '${TEST_UID}'`)
  ok(after[0].verify_status === 'verified', 'profiles.verify_status 已置为 verified', JSON.stringify(after[0]))
  ok(after[0].verify_method === 'school_email', 'verify_method 记录为 school_email', JSON.stringify(after[0]))

  const bound = await sql(`select email, domain from public.user_school_emails where user_id = '${TEST_UID}'`)
  ok(bound[0]?.email === TEST_EMAIL, '学校邮箱已绑定到账号', JSON.stringify(bound[0]))

  /* ---------------- 6. 码只能用一次 ---------------- */
  const replay = await sql(`
    select set_config('request.jwt.claims', '{"sub":"${TEST_UID}","role":"authenticated"}', false);
    select public.confirm_school_email_code('${TEST_EMAIL}', '${r1.code}') as r;
  `)
  const rRow = Array.isArray(replay) ? replay[replay.length - 1] : replay
  const rRes = (Array.isArray(rRow) ? rRow[0]?.r : rRow?.r) || {}
  ok(rRes.ok === false, '同一个码不能重复使用', JSON.stringify(rRes))

  /* ---------------- 7. 写权限随之生效 ---------------- */
  const canTeam = await sql(`
    select set_config('request.jwt.claims', '{"sub":"${TEST_UID}","role":"authenticated"}', false);
    select public.can_write('team') as team, public.can_write('demand') as demand, public.can_write('content') as content;
  `)
  const cwRow = Array.isArray(canTeam) ? canTeam[canTeam.length - 1] : canTeam
  const cw = (Array.isArray(cwRow) ? cwRow[0] : cwRow) || {}
  ok(cw.team === true, '认证后 can_write(team) = true')
  ok(cw.demand === true, '认证后 can_write(demand) = true')
} finally {
  await cleanup()
  const restored = await sql(`select verify_status, verify_level from public.profiles where id = '${TEST_UID}'`)
  console.log(`\n已恢复测试账号：${JSON.stringify(restored[0])}`)
  console.log(`结果：${pass} 通过 / ${fail} 失败`)
  process.exit(fail ? 1 : 0)
}
