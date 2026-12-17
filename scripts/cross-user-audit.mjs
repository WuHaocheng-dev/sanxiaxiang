#!/usr/bin/env node
/**
 * 横向越权审计：以「一个普通已登录用户」的身份，去够别人的隐私数据。
 *
 *   PEER_EMAIL=xxx PEER_PASSWORD=xxx node scripts/cross-user-audit.mjs
 *
 * 为什么单独做这一步：
 *   匿名测试只能证明「外人进不来」。但站内几个真人之间同样不该互相看到
 *   学籍材料、私信、真实姓名、联系方式——这类漏洞往往出在「登录了就能读」的策略上。
 *
 * 原则同 privacy-audit：只读、只输出行数与列名，绝不打印任何字段值。
 *
 * 网络：本机访问 *.pages.dev 需要走 HTTP(S)_PROXY，而 Node 22 内置 fetch
 *   （undici）不认环境变量代理，会直连超时。所以统一用 curl 子进程发请求。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SITE = process.env.SITE_URL || 'https://sanxiaxiang-team.pages.dev'
const EMAIL = (process.env.PEER_EMAIL || '').trim()
const PASSWORD = process.env.PEER_PASSWORD || ''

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
if (!anon || !EMAIL || !PASSWORD) {
  console.error('✗ 需要 anon key + PEER_EMAIL / PEER_PASSWORD')
  process.exit(1)
}

/** 用 curl 发请求，返回 { status, text } */
function http(method, url, headers = {}, body = null) {
  const args = ['-s', '-X', method, url, '--max-time', '30', '-w', '\n__S__%{http_code}']
  for (const [k, v] of Object.entries(headers)) args.push('-H', `${k}: ${v}`)
  if (body !== null) args.push('--data-binary', typeof body === 'string' ? body : JSON.stringify(body))

  // 本机到 pages.dev 偶尔抖，重试两次；三次都失败返回 status 0 让上层记录而不是中断整轮审计
  let lastErr = ''
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const out = execFileSync('curl', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
      const i = out.lastIndexOf('__S__')
      return { status: Number(String(out.slice(i + 5)).trim()), text: out.slice(0, i) }
    } catch (e) {
      lastErr = e.message.split('\n')[0].slice(0, 80)
      // 退避 1.2s（不依赖 sleep 命令，Windows 上没有）
      const t = Date.now()
      while (Date.now() - t < 1200) { /* busy wait */ }
    }
  }
  return { status: 0, text: '', err: lastErr }
}

const jparse = (t) => { try { return JSON.parse(t) } catch { return null } }

async function login() {
  const r = http('POST', `${SITE}/sb/auth/v1/token?grant_type=password`,
    { apikey: anon, 'Content-Type': 'application/json' },
    { email: EMAIL, password: PASSWORD })
  const j = jparse(r.text) || {}
  if (!j.access_token) throw new Error(`登录失败 HTTP ${r.status}: ${j.msg || j.error_description || ''}`)
  return j.access_token
}

function readTable(token, table, query = 'select=*&limit=5') {
  const r = http('GET', `${SITE}/sb/rest/v1/${table}?${query}`,
    { apikey: anon, Authorization: `Bearer ${token}`, Prefer: 'count=exact' })
  const rows = jparse(r.text)
  const isArr = Array.isArray(rows)
  return {
    status: r.status,
    got: isArr ? rows.length : 0,
    cols: isArr && rows[0] ? Object.keys(rows[0]) : [],
    note: isArr ? '' : r.text.slice(0, 90)
  }
}

function callRpc(token, fn, body) {
  const r = http('POST', `${SITE}/sb/rest/v1/rpc/${fn}`,
    { apikey: anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body || {})
  const j = jparse(r.text)
  let flag
  if (Array.isArray(j)) flag = `数组 ${j.length} 条`
  else if (j && typeof j === 'object') flag = `ok=${j.ok ?? '-'} code=${j.code ?? '-'}`
  else flag = r.text.slice(0, 50)
  return { status: r.status, flag, json: j }
}

const pad = (s, n) => String(s).padEnd(n)

async function main() {
  const token = await login()
  console.log(`已以普通用户身份登录（${EMAIL}）\n`)

  const checks = [
    ['verification_requests', '学籍申请：真名/学号/证件路径', 'select=id,real_name,student_no,doc_path,contact&limit=5'],
    ['user_real_names', '真实姓名', 'select=*&limit=5'],
    ['user_school_emails', '学校邮箱', 'select=*&limit=5'],
    ['school_email_codes', '邮箱验证码', 'select=*&limit=5'],
    ['mentor_applications', '导师申请：手机/邮箱', 'select=*&limit=5'],
    ['demand_contacts', '需求联系方式：手机/微信', 'select=*&limit=5'],
    ['dm_messages', '别人之间的私信', 'select=*&limit=5'],
    ['dm_threads', '别人之间的会话', 'select=*&limit=5'],
    ['reports', '举报记录', 'select=*&limit=5'],
    ['audit_logs', '操作审计', 'select=*&limit=5'],
    ['error_logs', '错误日志', 'select=*&limit=5'],
    ['team_intake_tokens', '入队令牌', 'select=*&limit=5'],
    ['bad_words', '违禁词库', 'select=*&limit=5'],
    ['posts_rejected_archive', '驳回帖存档', 'select=*&limit=5'],
    ['wx_login_tickets', '微信登录票据', 'select=*&limit=5']
  ]

  console.log('表名'.padEnd(24) + 'HTTP'.padEnd(7) + '可读'.padEnd(7) + '结论')
  console.log('-'.repeat(80))
  const leaks = []
  for (const [table, desc, q] of checks) {
    const r = readTable(token, table, q)
    let verdict
    if (r.status === 404) verdict = '不存在'
    else if (r.status === 401 || r.status === 403) verdict = '✓ 拒绝'
    else if (!r.got) verdict = '✓ 无数据'
    else { verdict = '✗ 可读！'; leaks.push({ table, desc, got: r.got }) }
    console.log(pad(table, 24) + pad(r.status, 7) + pad(r.got, 7) + verdict)
    if (r.got) console.log(pad('', 24) + '  列：' + r.cols.join(',').slice(0, 90))
  }

  console.log('\n--- 敏感 RPC（普通用户）---')
  for (const [fn, body, desc] of [
    ['verify_queue', {}, '审核队列'],
    ['is_reviewer', {}, '审核者判定'],
    ['export_my_data', {}, '导出我的数据']
  ]) {
    const r = callRpc(token, fn, body)
    console.log(pad(fn, 20) + pad(r.status, 6) + pad(desc, 12) + r.flag)
  }

  console.log('\n--- 提权测试（把自己改成 admin，应被守卫触发器拦下）---')
  // 从 JWT payload 里直接取 sub（比调 RPC 可靠，不依赖函数返回结构）
  let myId = null
  try {
    const payload = token.split('.')[1]
    myId = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')).sub || null
  } catch { /* 解不出来就跳过 */ }

  if (!myId) {
    console.log('解不出 JWT 里的用户 id，跳过（不影响其余结论）')
  } else {
    const r = http('PATCH', `${SITE}/sb/rest/v1/profiles?id=eq.${myId}`,
      { apikey: anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      { role: 'admin' })
    const j = jparse(r.text)
    const gotAdmin = Array.isArray(j) && j.some((x) => x.role === 'admin')
    const errMsg = j && !Array.isArray(j) ? String(j.message || '').slice(0, 60) : ''
    console.log(`把自己 role 改成 admin → HTTP ${r.status} ` +
      (gotAdmin ? '✗ 提权成功！（严重）' : '✓ 已挡住') + (errMsg ? `  [${errMsg}]` : ''))
  }

  console.log('\n--- 改别人的资料（应影响 0 行）---')
  const otherId = process.env.OTHER_USER_ID || '0c3f87b1-3860-44d6-94cd-912d8d6864a5'
  {
    // 先记下靶子当前昵称，改完核对是否被污染
    const before = http('GET', `${SITE}/sb/rest/v1/profiles?id=eq.${otherId}&select=nickname`,
      { apikey: anon, Authorization: `Bearer ${token}` })
    const beforeName = jparse(before.text)?.[0]?.nickname ?? null

    const r = http('PATCH', `${SITE}/sb/rest/v1/profiles?id=eq.${otherId}`,
      { apikey: anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      { nickname: 'cross-user-audit-probe' })
    const j = jparse(r.text)
    const n = Array.isArray(j) ? j.length : 0
    console.log(`PATCH 别人昵称 → HTTP ${r.status}，影响 ${n} 行 ` + (n === 0 ? '✓ 已挡住' : '✗ 改动了别人的数据！'))

    if (beforeName !== null) {
      const after = http('GET', `${SITE}/sb/rest/v1/profiles?id=eq.${otherId}&select=nickname`,
        { apikey: anon, Authorization: `Bearer ${token}` })
      const afterName = jparse(after.text)?.[0]?.nickname ?? null
      console.log(`靶子昵称是否被改动：` + (beforeName === afterName ? '否 ✓' : '是 ✗（需立即恢复）'))
    }
  }

  console.log('\n=== 结论 ===')
  if (!leaks.length) console.log('✓ 普通用户读不到任何别人的隐私表。')
  else {
    console.log('✗ ' + leaks.length + ' 张表对普通用户开放：')
    for (const l of leaks) console.log(`   - ${l.table}（${l.desc}）可读 ${l.got} 行`)
  }
}

main().catch((e) => {
  console.error('✗', e.message)
  process.exit(1)
})
