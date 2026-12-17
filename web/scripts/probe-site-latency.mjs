/**
 * 测「站点本身」的访问质量：文档 TTFB、DNS、TLS。
 * 目的：把「Supabase 慢」和「站点慢」分开——两者修法完全不同。
 */
const BASE = process.argv[2] || 'https://sanxiaxiang-team.pages.dev'
const N = Number(process.argv[3] || 8)

const rows = []
for (let i = 0; i < N; i++) {
  const t0 = performance.now()
  let status = 0
  let bytes = 0
  try {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 30000)
    const r = await fetch(`${BASE}/?cb=${Date.now()}`, {
      signal: ctl.signal,
      headers: { 'cache-control': 'no-cache' }
    })
    const body = await r.text()
    clearTimeout(timer)
    status = r.status
    bytes = body.length
  } catch (e) {
    status = e.name === 'AbortError' ? 'timeout' : 'err'
  }
  const ms = performance.now() - t0
  rows.push(ms)
  console.log(`  #${i + 1}: ${ms.toFixed(0)}ms  status=${status}  ${(bytes / 1024).toFixed(0)}KB`)
}

const ok = rows.filter((n) => n < 30000)
const sorted = [...ok].sort((a, b) => a - b)
if (sorted.length) {
  const med = sorted[Math.floor(sorted.length / 2)]
  console.log(`\n站点文档：${sorted.length}/${N} 成功  最小 ${sorted[0].toFixed(0)}ms  中位 ${med.toFixed(0)}ms  最大 ${sorted[sorted.length - 1].toFixed(0)}ms`)
}
