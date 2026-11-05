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

/** 公开内容表：匿名可读是设计预期，只用来对照确认没多读 */
const PUBLIC_OK = [
  ['posts', '已发布帖子'],
  ['teams', '小队'],
  ['practices', '实践档案'],
  ['demands', '需求'],
  ['resources', '资源'],
  ['gallery', '图集'],
  ['events', '活动'],
  ['profiles', '用户公开资料'],
  ['verification_requests'] // 重复项会被去重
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

async function probe(table) {
  const url = `${REST}/${table}?select=*&limit=3`
  try {
    const res = await fetch(url, {
      headers: { apikey: anon, Authorization: `Bearer ${anon}`, Prefer: 'count=exact' },
      signal: AbortSignal.timeout(20000)
    })
    const text = await res.text()
    let rows = []
    try { rows = JSON.parse(text) } catch {}
    const isArr = Array.isArray(rows)
    const cols = isArr && rows[0] ? Object.keys(rows[0]) : []
    const range = res.headers.get('content-range') || ''
    const total = range.includes('/') ? range.split('/')[1] : String(isArr ? rows.length : 0)
    return {
      table,
      status: res.status,
      readable: isArr && rows.length > 0,
      got: isArr ? rows.length : 0,
      total,
      cols,
      err: isArr ? '' : String(text).slice(0, 100)
    }
  } catch (e) {
    return { table, status: 0, readable: false, got: 0, total: '0', cols: [], err: e.message.slice(0, 80) }
  }
}

async function probeRpc(fn, body = {}) {
  try {
    const res = await fetch(`${REST}/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: anon, Authorization: `Bearer ${anon}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000)
    })
    const t = await res.text()
    return { fn, status: res.status, body: t.slice(0, 120) }
  } catch (e) {
    return { fn, status: 0, body: e.message.slice(0, 80) }
  }
}

const pad = (s, n) => String(s).padEnd(n)

async function main() {
  console.log('以「未登录访客」身份（anon key）逐表探测\n')

  const all = [...SENSITIVE, ...PUBLIC_OK.filter(([t]) => !SENSITIVE.some(([s]) => s === t))]
  const results = []
  for (const [table, desc] of all) {
    const r = await probe(table)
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
    const ok = r.status === 200
    console.log(pad(fn, 26) + pad(r.status, 6) + (ok ? '返回 200（需看内容是否为空/被拒）' : '已拒绝'))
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
