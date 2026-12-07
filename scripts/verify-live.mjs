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

// 2. 下载页（桌面端已不自动更新，不再请求 /update 清单）
const download = await get('/download')
console.log(`  下载页          ${download.status === 200 ? '\x1b[32m✓\x1b[0m' : '\x1b[31m✗\x1b[0m'} ${download.status}  (${download.tries} 次)`)

// 3. /sb 反代健康检查：无 apikey 返回 401 属正常
const sb = await get('/sb/auth/v1/health')
const sbOk = sb.status === 401 || sb.status === 200
console.log(`  /sb 反代        ${sbOk ? '\x1b[32m✓\x1b[0m' : '\x1b[31m✗\x1b[0m'} ${sb.status}`)

// 安装包逐个校验由 deploy-cf.mjs 在发布时完成（它知道中文名 → ASCII 名的映射）
console.log('')
