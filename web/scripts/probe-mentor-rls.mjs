/**
 * 验证「审核员能不能读/改导师入驻申请」——后台面板的数据层前提。
 * 直接走 REST，不经过页面口令门：
 *   ① 注册一个临时账号
 *   ② SQL 把它设成 admin
 *   ③ 用它读 mentor_applications（RLS 放行才算通）
 *   ④ 用它把一条 pending 改成 approved
 *   ⑤ 再用普通账号试一次，必须读不到（确认没把表开放给所有人）
 */
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const env = Object.fromEntries(
  readFileSync('.env', 'utf8').split(/\r?\n/)
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()] })
)
const URL_BASE = env.VITE_SUPABASE_URL.replace(/\/+$/, '')
const KEY = env.VITE_SUPABASE_ANON_KEY
const EMAIL = `rv${Date.now()}@sx-test.local`
const PASS = 'Test123456'

const sql = (q) => {
  try { return execFileSync('node', ['../scripts/db-query.mjs', q], { encoding: 'utf8', cwd: process.cwd() }).trim() }
  catch (e) { return String(e.stdout || e.message).trim() }
}
const log = (ok, msg) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)

const H = { apikey: KEY, 'content-type': 'application/json' }

async function signUp(email) {
  const r = await fetch(`${URL_BASE}/auth/v1/signup`, {
    method: 'POST', headers: H, body: JSON.stringify({ email, password: PASS })
  })
  const j = await r.json()
  return j.access_token || j?.session?.access_token || ''
}

console.log('\n【0】先插一条待审申请')
sql(`insert into public.mentor_applications (name, school, role, phone, status)
     values ('核实测试','测试大学','advisor','13800000002','pending')`)

console.log('\n【1】普通账号：应该读不到')
const normalToken = await signUp(EMAIL)
log(Boolean(normalToken), normalToken ? '临时账号已注册' : '注册失败（后面都测不了）')
if (normalToken) {
  const r = await fetch(`${URL_BASE}/rest/v1/mentor_applications?select=id&limit=1`, {
    headers: { ...H, authorization: `Bearer ${normalToken}` }
  })
  const rows = await r.json()
  log(!Array.isArray(rows) || rows.length === 0, `普通账号读到 ${Array.isArray(rows) ? rows.length : 0} 行（应为 0）`)
}

console.log('\n【2】升级成 admin')
sql(`update public.profiles set role='admin' where id=(select id from auth.users where email='${EMAIL}')`)

console.log('\n【3】admin 再读（走 refresh 后的新 token，避免旧 JWT 里的 role 已过期）')
const r2 = await fetch(`${URL_BASE}/auth/v1/token?grant_type=password`, {
  method: 'POST', headers: H, body: JSON.stringify({ email: EMAIL, password: PASS })
})
const adminToken = (await r2.json()).access_token
const read = await fetch(`${URL_BASE}/rest/v1/mentor_applications?select=id,name,status&limit=10`, {
  headers: { ...H, authorization: `Bearer ${adminToken}` }
})
const rows2 = await read.json()
const target = Array.isArray(rows2) ? rows2.find((x) => x.name === '核实测试') : null
log(Boolean(target), `admin 读到 ${Array.isArray(rows2) ? rows2.length : 0} 行，找到测试行：${target?.id || '没有'}`)

console.log('\n【4】admin 改状态')
if (target) {
  const up = await fetch(`${URL_BASE}/rest/v1/mentor_applications?id=eq.${target.id}`, {
    method: 'PATCH',
    headers: { ...H, authorization: `Bearer ${adminToken}`, prefer: 'return=minimal' },
    body: JSON.stringify({ status: 'approved' })
  })
  log(up.status === 204 || up.ok, `PATCH 返回 ${up.status}`)
  const check = sql(`select status from public.mentor_applications where id='${target.id}'`)
  log(check.includes('approved'), `库里状态：${check.split('\n').slice(2, 3).join('').trim() || check}`)
}

console.log('\n【5】清理')
sql(`delete from public.mentor_applications where name='核实测试';
     delete from public.profiles where id=(select id from auth.users where email='${EMAIL}');
     delete from public.notifications where user_id=(select id from auth.users where email='${EMAIL}');
     delete from auth.users where email='${EMAIL}';`)
console.log('清理完成')
