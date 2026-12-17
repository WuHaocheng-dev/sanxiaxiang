#!/usr/bin/env node
/**
 * 隐私越权审计：以「未登录访客」的身份（也就是前端公开的 anon key）
 * 逐表尝试读取，看能拿到什么。
 *
 *   node scripts/privacy-audit.mjs
 *
 * 设计原则：
 *   1. 只读，不写不删。
 *   2. 只输出「能不能读、读到几行、暴露了哪些列名」，绝不打印字段值——
 *      审计脚本本身不能变成第二个泄露点，输出会被贴到聊天/日志里。
 *   3. 判定标准：0 行 = 被 RLS 正常拦截；>0 行 = 该表对匿名可读，需人工确认是否应该。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SITE = process.env.SITE_URL || 'https://sanxiaxiang-team.pages.dev'

function readEnv(file) {
  const p = path.join(ROOT, file)
  if (!fs.existsSync(p)) return {}
  const out = {}
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return out
}

const anon = readEnv('web/.env').VITE_SUPABASE_ANON_KEY
if (!anon) {
  console.error('✗ 没拿到 anon key（web/.env 里的 VITE_SUPABASE_ANON_KEY）')
  process.exit(1)
}

const REST = `${SITE}/sb/rest/v1`

/** 用 curl 发请求（Node 22 的 fetch 不认 HTTP(S)_PROXY，直连 pages.dev 会超时）。
 *  只用 -w 末尾追加状态码，不用 -i：Windows 上 curl -i 的响应头分隔符不一定是 \r\n\r\n，
 *  解析容易把 body 切坏（会把有数据的表误判成 0 行）。 */
function http(method, url, headers = {}, body = null) {
  const args = ['-s', '-X', method, url, '--max-time', '30', '-w', '\n__S__%{http_code}']
  for (const [k, v] of Object.entries(headers)) args.push('-H', `${k}: ${v}`)
  if (body !== null) args.push('--data-binary', typeof body === 'string' ? body : JSON.stringify(body))

  let lastErr = ''
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const out = execFileSync('curl', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
      const i = out.lastIndexOf('__S__')
      return { status: Number(String(out.slice(i + 5)).trim()), text: out.slice(0, i) }
    } catch (e) {
      lastErr = e.message.split('\n')[0].slice(0, 80)
      const t = Date.now()
      while (Date.now() - t < 1000) { /* busy wait */ }
    }
  }
  return { status: 0, text: '', err: lastErr }
}

/** 敏感表：这些表只要匿名能读到 1 行就算问题 */
const SENSITIVE = [
  ['verification_requests', '学籍申请：真名/学号/证件路径/联系方式'],
  ['user_real_names', '真实姓名'],
  ['user_school_emails', '学校邮箱'],
  ['school_email_codes', '邮箱验证码'],
  ['mentor_applications', '导师申请：手机/邮箱'],
  ['demand_contacts', '需求联系方式：手机/微信'],
  ['wx_login_tickets', '微信登录票据'],
  ['dm_messages', '私信正文'],
  ['dm_threads', '私信会话'],
  ['reports', '举报记录（举报人身份）'],
  ['error_logs', '错误日志（可能含 UA/IP/路径）'],
  ['audit_logs', '操作审计'],
  ['team_intake_tokens', '入队令牌'],
  ['bad_words', '违禁词库'],
  ['posts_rejected_archive', '被驳回的帖子存档']
]

/** 公开内容表：匿名可读是设计预期，只用来对照确认没多读。
 *  注意不能写 select=*：posts/practices/profiles 都有「不可读列」（contact / wechat / qq），
 *  整表 * 会 401，但那不代表表被挡住了，只是撞到了列级权限。 */
const PUBLIC_OK = [
  ['posts', '已发布帖子', 'select=id,title,created_at&limit=3'],
  ['teams', '小队', 'select=id,name,contact&limit=3'],
  ['practices', '实践档案', 'select=id,title,created_at&limit=3'],
  ['demands', '需求', 'select=id,title&limit=3'],
  ['resources', '资源', 'select=id,title&limit=3'],
  ['gallery', '图集', 'select=id,title&limit=3'],
  ['events', '活动', 'select=id,title&limit=3'],
  ['profiles', '用户公开资料', 'select=id,nickname,school&limit=3']
]

/** 各表「一旦可读就会暴露」的列，用于指出具体风险 */
const RISKY_COLS = {
  verification_requests: ['real_name', 'student_no', 'school_email', 'doc_path', 'contact'],
  user_real_names: ['real_name'],
  user_school_emails: ['email'],
  school_email_codes: ['email', 'code'],
  mentor_applications: ['phone', 'email'],
  demand_contacts: ['phone', 'wechat'],
  profiles: ['wechat', 'qq', 'contact_public'],
  posts: ['contact'],
  teams: ['contact'],
  practices: ['contact'],
  demands: ['contact_name', 'contact_hint']
}

async function probe(table, query = 'select=*&limit=3') {
  const r = http('GET', `${REST}/${table}?${query}`, {
    apikey: anon,
    Authorization: `Bearer ${anon}`,
    Prefer: 'count=exact'
  })
  let rows = null
  try { rows = JSON.parse(r.text) } catch {}
  const isArr = Array.isArray(rows)
  const cols = isArr && rows[0] ? Object.keys(rows[0]) : []
  const total = String(isArr ? rows.length : 0)
  return {
    table,
    status: r.status,
    readable: isArr && rows.length > 0,
    got: isArr ? rows.length : 0,
    total,
    cols,
    err: isArr ? '' : String(r.text).slice(0, 100)
  }
}

async function probeRpc(fn, body = {}) {
  const r = http('POST', `${REST}/rpc/${fn}`,
    { apikey: anon, Authorization: `Bearer ${anon}`, 'Content-Type': 'application/json' }, body)
  const j = (() => { try { return JSON.parse(r.text) } catch { return null } })()
  const looksRejected = j && typeof j === 'object' && !Array.isArray(j) &&
    (j.ok === false || j.code === 'FORBIDDEN')
  return { fn, status: r.status, body: r.text.slice(0, 120), looksRejected }
}

const pad = (s, n) => String(s).padEnd(n)

async function main() {
  console.log('以「未登录访客」身份（anon key）逐表探测\n')

  const all = [
    ...SENSITIVE.map(([t, d]) => [t, d, 'select=*&limit=3']),
    ...PUBLIC_OK.filter(([t]) => !SENSITIVE.some(([s]) => s === t))
  ]
  const results = []
  for (const [table, desc, q] of all) {
    const r = await probe(table, q || 'select=*&limit=3')
    results.push({ ...r, desc })
  }

  console.log('表名'.padEnd(24) + 'HTTP'.padEnd(7) + '可读行'.padEnd(8) + '总行数'.padEnd(9) + '结论')
  console.log('-'.repeat(88))

  const leaks = []
  for (const r of results) {
    const isSensitive = SENSITIVE.some(([t]) => t === r.table)
    let verdict
    if (r.status === 404) verdict = '不存在/未暴露'
    else if (!r.readable) verdict = isSensitive ? '✓ 已挡住' : '（空表或已挡住）'
    else if (isSensitive) { verdict = '✗ 匿名可读！'; leaks.push(r) }
    else verdict = '公开可读（预期内）'
    console.log(
      pad(r.table, 24) + pad(r.status, 7) + pad(r.got, 8) + pad(r.total, 9) + verdict
    )
    if (r.readable && RISKY_COLS[r.table]) {
      const hit = RISKY_COLS[r.table].filter((c) => r.cols.includes(c))
      if (hit.length) console.log(pad('', 24) + '暴露字段：' + hit.join(', '))
    }
  }

  console.log('\n--- 关键 RPC 匿名可调用性 ---')
  const rpcs = [
    ['verify_queue', {}],
    ['verify_my_status', {}],
    ['export_my_data', {}],
    ['is_verified', {}],
    ['get_user_public_card', { p_id: '00000000-0000-0000-0000-000000000000' }]
  ]
  for (const [fn, body] of rpcs) {
    const r = await probeRpc(fn, body)
    let verdict
    if (r.status === 0) verdict = '网络失败（本轮未测到）'
    else if (r.status === 200 && r.looksRejected) verdict = '✓ 返回 FORBIDDEN/ok:false'
    else if (r.status === 200) verdict = '⚠ 返回 200，需人工看内容'
    else verdict = `✓ 已拒绝（${r.status}）`
    console.log(pad(fn, 26) + pad(r.status, 6) + verdict)
  }

  console.log('\n=== 结论 ===')
  if (!leaks.length) {
    console.log('✓ 没有敏感表能被匿名读取。')
  } else {
    console.log('✗ 有 ' + leaks.length + ' 张敏感表匿名可读：')
    for (const l of leaks) console.log(`   - ${l.table}（${l.desc}）总行数 ${l.total}`)
  }
}

main().catch((e) => {
  console.error('✗', e.message)
  process.exit(1)
})
