#!/usr/bin/env node
/**
 * 发布后的线上全量校验（带重试，绕开 pages.dev 的线路抖动）
 */
const SITE = 'https://sanxiaxiang-team.pages.dev'

async function get(path, tries = 8) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(`${SITE}${path}`, {
        redirect: 'follow',
        signal: AbortSignal.timeout(40000)
      })
      if (res.status === 200 || res.status === 206) {
        const buf = Buffer.from(await res.arrayBuffer())
        return { status: res.status, buf, tries: i + 1 }
      }
      return { status: res.status, buf: null, tries: i + 1 }
    } catch (e) {
      if (i === tries - 1) return { status: 0, buf: null, tries, err: String(e.message || e) }
      await new Promise((r) => setTimeout(r, 2500))
    }
  }
}

console.log('\n\x1b[1m线上全量校验\x1b[0m\n')

// 1. 首页
const home = await get('/')
console.log(`  首页            ${home.status === 200 ? '\x1b[32m✓\x1b[0m' : '\x1b[31m✗\x1b[0m'} ${home.status}  (${home.tries} 次)`)

// 2. 更新清单
const feed = await get('/update/stable/latest.json')
let m = null
if (feed.buf) {
  try { m = JSON.parse(feed.buf.toString('utf8')) } catch {}
}
console.log(`  更新清单        ${m ? '\x1b[32m✓\x1b[0m' : '\x1b[31m✗\x1b[0m'} ${feed.status}  版本 ${m?.version || '?'} / versionCode ${m?.versionCode || '?'} / 说明 ${m?.notes?.length || 0} 条`)

// 3. 安装包
const targets = [
  ...Object.values(m?.platforms || {}).map((p) => p.file),
  `Sanxiaxiang-Portable-${m?.version || '1.18.0'}.exe`
]
for (const f of [...new Set(targets)]) {
  const r = await get(`/dl/${f}`)
  const exp = Object.values(m?.platforms || {}).find((p) => p.file === f)
  let sizeOk = null
  if (r.buf && exp) sizeOk = r.buf.length === exp.size
  const mark = r.status === 200 && (sizeOk === null || sizeOk) ? '\x1b[32m✓\x1b[0m' : '\x1b[31m✗\x1b[0m'
  const size = r.buf ? `${(r.buf.length / 1048576).toFixed(1)} MB` : '-'
  console.log(`  ${f.padEnd(34)} ${mark} ${r.status}  ${size}${sizeOk === false ? '  ← 与清单不符！' : ''}`)
}
console.log('')
