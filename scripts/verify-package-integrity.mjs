#!/usr/bin/env node
/**
 * 安装包完整性校验：把线上下载下来的文件算哈希，跟清单里的 sha256 对。
 *
 * 为什么必须做：
 *   代理、CDN、git push、GitHub raw —— 中间任何一环传坏了，
 *   用户拿到的就是个装不上的包（Windows 报"文件损坏"，安卓直接闪退）。
 *   「HTTP 200」只说明有东西返回了，不说明东西是对的。
 *
 * 这支脚本做两件事：
 *   ① 清单里的 sha256 与本地构建产物一致（发出去的东西没被改）
 *   ② 从线上下载的字节与清单一致（传到用户手上的东西没被改）
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')  // 仓库根
const FEED = path.join(ROOT, 'release-channel', 'stable')
const SITE = 'https://sanxiaxiang-team.pages.dev'

let pass = 0
let fail = 0
const ok = (m, c, extra = '') => {
  if (c) { pass++; console.log(`  \x1b[32m✓\x1b[0m ${m}`) }
  else { fail++; console.log(`  \x1b[31m✗\x1b[0m ${m}${extra ? '  —— ' + extra : ''}`) }
}

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('base64')

console.log('\n\x1b[1m① 清单 vs 本地构建产物\x1b[0m')
const manifest = JSON.parse(fs.readFileSync(path.join(FEED, 'latest.json'), 'utf8'))
console.log(`  版本 ${manifest.version} | versionCode ${manifest.versionCode}`)

for (const [plat, p] of Object.entries(manifest.platforms)) {
  // 本地对应文件：release-channel/stable/<file>
  const local = path.join(FEED, p.file)
  if (!fs.existsSync(local)) {
    ok(`${plat} 本地产物存在`, false, local)
    continue
  }
  const hash = sha256(fs.readFileSync(local))
  const size = fs.statSync(local).size
  ok(`${plat} 哈希与清单一致（${p.file}）`, hash === p.sha256,
    hash === p.sha256 ? '' : `本地 ${hash} vs 清单 ${p.sha256}`)
  ok(`${plat} 大小与清单一致`, size === p.size, `本地 ${size} vs 清单 ${p.size}`)
}

console.log('\n\x1b[1m② 线上下载的内容 vs 清单\x1b[0m')
for (const [plat, p] of Object.entries(manifest.platforms)) {
  const url = `${SITE}/dl/${p.file}`
  let buf = null
  let err = ''
  // pages.dev 线路有抖动，重试几次
  for (let i = 0; i < 5; i++) {
    try {
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(120000) })
      if (res.ok) { buf = Buffer.from(await res.arrayBuffer()); break }
      err = `HTTP ${res.status}`
    } catch (e) {
      err = String(e?.message || e)
    }
    await new Promise((r) => setTimeout(r, 2000))
  }
  if (!buf) {
    ok(`${plat} 线上可下载（${p.file}）`, false, err)
    continue
  }
  ok(`${plat} 线上可下载且大小一致（${p.file}）`, buf.length === p.size,
    `下载 ${buf.length} vs 清单 ${p.size}`)
  ok(`${plat} 线上内容哈希一致（${p.file}）`, sha256(buf) === p.sha256,
    `下载 ${sha256(buf)} vs 清单 ${p.sha256}`)
}

console.log('\n' + '─'.repeat(58))
if (fail) {
  console.log(`\x1b[31m✗ ${fail} 项未通过\x1b[0m（通过 ${pass} 项）`)
  process.exit(1)
}
console.log(`\x1b[32m✓ 安装包完整性校验通过：${pass} 项断言\x1b[0m`)
