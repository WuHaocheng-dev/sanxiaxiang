#!/usr/bin/env node
/**
 * 验收总入口：把散落的 16 个验收脚本按顺序跑一遍，出一张汇总表。
 *
 * 为什么需要它：
 *  这些脚本是一次性写出来的，平时没人跑 —— 于是「改完有没有改坏」只能靠
 *  我临时想起来。跑一遍要十几分钟，没人愿意每次都手动挑着跑。
 *  现在一条命令跑完，谁改谁负责，输出直接能贴进 PR。
 *
 * 用法：
 *   node scripts/audit-all.mjs                 # 全部
 *   node scripts/audit-all.mjs routes dm       # 只跑指定几项
 *   node scripts/audit-all.mjs --base=http://127.0.0.1:5188
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** 每项：key = 简称，file = 脚本，needsServer = 是否需要本地 dev server 在跑 */
const SUITE = [
  { key: 'routes',    file: 'audit-all-routes.mjs',   needsServer: true,  desc: '全站 33 条路由回归' },
  { key: 'interact',  file: 'audit-interactions.mjs', needsServer: true,  desc: '点赞 / 收藏 / 关注' },
  { key: 'dm',        file: 'audit-dm.mjs',           needsServer: true,  desc: '私信双账号收发' },
  { key: 'demand',    file: 'audit-demand-flow.mjs',  needsServer: true,  desc: '需求发布全链路' },
  { key: 'create',    file: 'audit-create-flow.mjs',  needsServer: true,  desc: '建队 + 发帖' },
  { key: 'mentor',    file: 'audit-mentor.mjs',       needsServer: true,  desc: '导师入驻申请落库' },
  { key: 'delete',    file: 'audit-delete-account.mjs', needsServer: true, desc: '注销账号与数据清除' },
  { key: 'errors',    file: 'audit-error-logs.mjs',   needsServer: false, desc: '错误上报权限与约束' }
]

const args = process.argv.slice(2)
const baseArg = args.find((a) => a.startsWith('--base='))
const BASE = baseArg ? baseArg.slice(7) : process.env.AUDIT_BASE || 'http://127.0.0.1:5188'
const picked = args.filter((a) => !a.startsWith('--'))

const list = picked.length
  ? SUITE.filter((s) => picked.includes(s.key))
  : SUITE

if (!list.length) {
  console.error(`没有匹配的验收项。可选：${SUITE.map((s) => s.key).join(', ')}`)
  process.exit(2)
}

const run = (file) => new Promise((resolve) => {
  const child = spawn(process.execPath, [path.join(WEB, 'scripts', file)], {
    cwd: WEB,
    env: { ...process.env, AUDIT_BASE: BASE },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let out = ''
  child.stdout.on('data', (d) => { out += d })
  child.stderr.on('data', (d) => { out += d })
  const timer = setTimeout(() => child.kill('SIGKILL'), 8 * 60 * 1000)
  child.on('close', (code) => { clearTimeout(timer); resolve({ code, out }) })
})

console.log(`验收开始 · base=${BASE} · 共 ${list.length} 项\n`)
const results = []
for (const s of list) {
  const t = Date.now()
  process.stdout.write(`▶ ${s.key.padEnd(9)} ${s.desc} … `)
  const { code, out } = await run(s.file)
  const secs = Math.round((Date.now() - t) / 1000)
  const ok = code === 0
  results.push({ ...s, ok, secs, code })
  console.log(ok ? `通过（${secs}s）` : `失败（${secs}s，退出码 ${code}）`)
  if (!ok) {
    // 失败就把输出尾巴打出来，方便直接定位
    const tail = out.trim().split('\n').slice(-14).join('\n')
    console.log(tail.split('\n').map((l) => '    ' + l).join('\n'))
  }
}

console.log('\n================ 汇总 ================')
for (const r of results) {
  console.log(`${r.ok ? '通过' : '失败'}  ${r.key.padEnd(9)} ${String(r.secs).padStart(4)}s  ${r.desc}`)
}
const bad = results.filter((r) => !r.ok)
console.log('=========================================')
if (bad.length) {
  console.log(`✗ ${bad.length} 项失败：${bad.map((r) => r.key).join(', ')}`)
  process.exit(1)
}
console.log(`✓ 全部 ${results.length} 项通过`)
