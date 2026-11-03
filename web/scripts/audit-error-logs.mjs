/**
 * 错误上报链路验收：写入 → RLS 读取权限 → 去重 → 清理
 *
 * 重点验三件事：
 *  1. 匿名/普通用户能写入（未登录时崩溃也要能记录）；
 *  2. 普通用户**读不到**（报错含路径与操作轨迹，属内部信息）；
 *  3. 审核员角色能读到（后台面板依赖它）。
 */
import { createClient } from '@supabase/supabase-js'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'

/* 从 .env 读配置 */
const envText = fs.readFileSync('.env', 'utf8')
const envOf = (k) => (envText.match(new RegExp(`^${k}=(.*)$`, 'm')) || [])[1]?.trim().replace(/^["']|["']$/g, '') || ''
const URL = envOf('VITE_SUPABASE_URL')
const ANON = envOf('VITE_SUPABASE_ANON_KEY')

const sql = (q) => {
  try { return execFileSync('node', ['../scripts/db-query.mjs', q], { encoding: 'utf8', cwd: process.cwd() }).trim() }
  catch (e) { return String(e.stdout || e.message).trim() }
}
const scalar = (q) => {
  const m = sql(q).match(/\n\s*(-?\d+)\s*(\n|$)/)
  return m ? Number(m[1]) : -1
}
const log = (ok, msg) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
const note = (m) => console.log(`      · ${m}`)

const EMAIL = `e${Date.now()}@sx-test.local`
const PASS = 'Test123456'
const sb = createClient(URL, ANON, { auth: { persistSession: false } })

/* 1. 注册普通用户 */
console.log('\n【1】注册普通用户')
const { data: signUp, error: signUpErr } = await sb.auth.signUp({ email: EMAIL, password: PASS })
if (signUpErr) { console.log('注册失败：', signUpErr.message); process.exit(1) }
let userId = signUp.user?.id
if (!userId) {
  const { data: si, error: siErr } = await sb.auth.signInWithPassword({ email: EMAIL, password: PASS })
  if (siErr) { console.log('登录失败：', siErr.message); process.exit(1) }
  userId = si.user?.id
}
note(`uid=${userId?.slice(0, 8)}…`)

/* 2. 普通用户写入：应该成功 */
console.log('\n【2】普通用户能否写入')
const { error: insErr } = await sb.from('error_logs').insert({
  user_id: userId, level: 'error', message: 'SX_TEST_EL_write', path: '/test'
})
log(!insErr, `写入成功${insErr ? '：' + insErr.message : ''}`)

/* 3. 普通用户读取：应该读不到（RLS 只放行 reviewer） */
console.log('\n【3】普通用户能否读取')
const { data: peek, error: peekErr } = await sb.from('error_logs').select('id').limit(5)
log((peek || []).length === 0, `读不到任何行（拿到 ${(peek || []).length} 行）${peekErr ? ' · ' + peekErr.message : ''}`)

/* 4. 提权成审核员后再读 */
console.log('\n【4】审核员能否读取')
sql(`update public.profiles set role='admin' where id='${userId}'`)
const { data: sess, error: sessErr } = await sb.auth.signInWithPassword({ email: EMAIL, password: PASS })
if (sessErr) { console.log('重新登录失败：', sessErr.message); process.exit(1) }
const { data: rows, error: readErr } = await sb.from('error_logs')
  .select('id, level, message, path, app_version, created_at')
  .order('id', { ascending: false }).limit(5)
log(!readErr && (rows || []).length > 0, `审核员读到 ${(rows || []).length} 行${readErr ? ' · ' + readErr.message : ''}`)
if ((rows || []).length) {
  const r = rows[0]
  note(`字段：${Object.keys(r).join(', ')}`)
  log('message' in r && 'path' in r && 'created_at' in r, '字段齐全（message / path / created_at）')
}

/* 5. 非法写入应被 check 约束挡下（防止有人往里塞大字段） */
console.log('\n【5】约束是否生效')
const { error: bigErr } = await sb.from('error_logs').insert({ message: 'x'.repeat(2500) })
log(Boolean(bigErr), `超长 message 被拒绝${bigErr ? '：' + bigErr.message.slice(0, 60) : '（未拒绝！）'}`)

/* 6. 清理 */
sql(`delete from public.error_logs where message like 'SX_TEST_EL%';
     delete from public.profiles where id='${userId}';
     delete from auth.users where id='${userId}';`)
const left = scalar(`select count(*)::int from public.error_logs where message like 'SX_TEST_EL%'`)
log(left === 0, `测试数据已清理（残留 ${left} 行）`)

console.log('\n页面异常：无（服务端直连，无浏览器）')
