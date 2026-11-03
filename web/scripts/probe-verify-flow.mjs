/**
 * 人工认证提交能不能落库。
 * verification_requests 表 authenticated 没有 INSERT 权限，但提交走的是
 * verify_submit()（security definer，以 owner 身份写），所以理论上没问题。
 * 0 行到底是「没人交」还是「交了进不去」，这里实测。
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
const EMAIL = `v${Date.now()}@sx-test.local`
const PASS = 'Test123456'

const sql = (q) => {
  try { return execFileSync('node', ['../scripts/db-query.mjs', q], { encoding: 'utf8', cwd: process.cwd() }).trim() }
  catch (e) { return String(e.stdout || e.message).trim() }
}
const log = (ok, msg) => console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
const H = { apikey: KEY, 'content-type': 'application/json' }

console.log('\n【1】注册临时账号')
const su = await fetch(`${URL_BASE}/auth/v1/signup`, {
  method: 'POST', headers: H, body: JSON.stringify({ email: EMAIL, password: PASS })
})
const sj = await su.json()
let token = sj.access_token || sj?.session?.access_token || ''
if (!token) {
  const r = await fetch(`${URL_BASE}/auth/v1/token?grant_type=password`, {
    method: 'POST', headers: H, body: JSON.stringify({ email: EMAIL, password: PASS })
  })
  token = (await r.json()).access_token || ''
}
log(Boolean(token), token ? '已拿到登录态' : `注册/登录失败：${JSON.stringify(sj).slice(0, 120)}`)

if (token) {
  console.log('\n【2】提交人工认证（学生证信息）')
  const r = await fetch(`${URL_BASE}/rest/v1/rpc/verify_submit`, {
    method: 'POST',
    headers: { ...H, authorization: `Bearer ${token}` },
    body: JSON.stringify({
      p_real_name: '李四',
      p_school: '西北农林科技大学',
      p_college: '信息工程学院',
      p_major: '计算机科学与技术',
      p_grade: '2024 级',
      p_enroll_year: 2024,
      p_student_no: '2024010101',
      p_school_email: null,
      p_doc_path: null,
      p_contact: '13800000003'
    })
  })
  const body = await r.json()
  console.log('      返回：', JSON.stringify(body).slice(0, 200))
  log(r.ok && body?.ok !== false, `RPC 状态 ${r.status}`)

  console.log('\n【3】库里有没有')
  const out = sql(`select v.id, v.real_name, v.school, v.status from public.verification_requests v
                   where v.user_id = (select id from auth.users where email='${EMAIL}')`)
  console.log('      ' + out.split('\n').slice(0, 4).join('\n      '))
  log(/李四/.test(out), '认证申请真的写进 verification_requests')

  console.log('\n【4】状态查询')
  const st = await fetch(`${URL_BASE}/rest/v1/rpc/verify_my_status`, {
    method: 'POST', headers: { ...H, authorization: `Bearer ${token}` }, body: '{}'
  })
  const stj = await st.json()
  console.log('      ', JSON.stringify(stj).slice(0, 160))
  log(stj?.status === 'pending', `我的认证状态：${stj?.status || '未知'}`)
}

console.log('\n【5】清理')
sql(`delete from public.verification_requests where user_id = (select id from auth.users where email='${EMAIL}');
     delete from public.notifications where user_id = (select id from auth.users where email='${EMAIL}');
     delete from public.profiles where id = (select id from auth.users where email='${EMAIL}');
     delete from auth.users where email='${EMAIL}';`)
console.log('清理完成')
