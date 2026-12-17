/**
 * 测两条链路到 Supabase 的真实耗时：直连 vs pages.dev 同源反代。
 * 每个链路跑 N 次 REST 查询，输出 min/中位/max。
 */
const SITE = 'https://sanxiaxiang-team.pages.dev'
const SB = 'https://your-supabase-project-ref.supabase.co'
const KEY = process.env.SB_ANON || ''

const N = Number(process.argv[2] || 5)

async function timeOnce(url, headers) {
  const t0 = performance.now()
  try {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 30000)
    const r = await fetch(url, { headers, signal: ctl.signal })
    await r.text()
    clearTimeout(timer)
    return { ms: performance.now() - t0, status: r.status }
  } catch (e) {
    return { ms: performance.now() - t0, status: 0, err: e.name }
  }
}

const base = SB
const pxy = `${SITE}/sb`
const h = { apikey: KEY, authorization: `Bearer ${KEY}` }

for (const [label, b] of [['直连 supabase.co', base], ['pages.dev/sb 反代', pxy]]) {
  const rows = []
  for (let i = 0; i < N; i++) {
    const r = await timeOnce(`${b}/rest/v1/posts?select=id&limit=1`, h)
    rows.push(r)
    console.log(`  ${label} #${i + 1}: ${r.ms.toFixed(0)}ms  status=${r.status}${r.err ? ' ' + r.err : ''}`)
  }
  const ok = rows.filter((r) => r.status === 200).map((r) => r.ms).sort((a, b) => a - b)
  if (ok.length) {
    const med = ok[Math.floor(ok.length / 2)]
    console.log(`=> ${label}: 成功 ${ok.length}/${N}  最小 ${ok[0].toFixed(0)}ms  中位 ${med.toFixed(0)}ms  最大 ${ok[ok.length - 1].toFixed(0)}ms\n`)
  } else {
    console.log(`=> ${label}: 全部失败 ${JSON.stringify(rows.map((r) => r.status))}\n`)
  }
}
