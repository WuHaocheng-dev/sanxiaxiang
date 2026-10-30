#!/usr/bin/env node
/**
 * 本地更新源：把 release-channel/ 用一个静态服务器托起来，
 * 用来在自己机器上验证「检查 → 下载 → 重启安装」整条链路。
 *
 *   npm run update:serve
 *   # 另开一个终端：set SX_UPDATE_URL=http://127.0.0.1:5188 && npm run dist
 *
 * 只做静态文件服务，不提供任何写操作。
 */
const http = require('http')
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..', '..', 'release-channel')
const PORT = Number(process.env.SX_UPDATE_PORT || 5188)

const TYPES = {
  '.json': 'application/json; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.exe': 'application/octet-stream',
  '.apk': 'application/vnd.android.package-archive',
  '.txt': 'text/plain; charset=utf-8'
}

if (!fs.existsSync(ROOT)) {
  console.error(`[serve] 找不到 ${ROOT}，先跑一次 npm run publish`)
  process.exit(1)
}

function listDir(dir) {
  const rel = dir.replace(ROOT, '').replace(/\\/g, '/')
  return fs.readdirSync(dir, { withFileTypes: true }).map((e) => {
    const href = `${rel}/${e.name}`.replace(/\/+/g, '/')
    const size = e.isDirectory() ? '' : ` <small>${(fs.statSync(path.join(dir, e.name)).size / 1048576).toFixed(1)} MB</small>`
    return `<li><a href="${href}">${e.name}</a>${size}</li>`
  }).join('')
}

http.createServer((req, res) => {  const urlPath = decodeURIComponent(req.url.split('?')[0])
  let file = path.join(ROOT, urlPath)
  if (urlPath === '/' || urlPath.endsWith('/')) {
    // 目录索引：便于浏览器里直接看有哪些文件
    const dir = fs.existsSync(file) && fs.statSync(file).isDirectory() ? file : ROOT
    const items = listDir(dir)
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(`<meta charset="utf-8"><h3>更新源 ${dir.replace(ROOT, '') || '/'}</h3><ul>${items}</ul>`)
    return
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('404')
    console.log(`  404 ${urlPath}`)
    return
  }
  const size = fs.statSync(file).size
  res.writeHead(200, {
    'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
    'Content-Length': size,
    'Accept-Ranges': 'bytes'
  })
  console.log(`  200 ${urlPath}  ${(size / 1048576).toFixed(1)} MB`)
  fs.createReadStream(file).pipe(res)
}).listen(PORT, '127.0.0.1', () => {
  console.log(`\n[serve] 更新源已启动  http://127.0.0.1:${PORT}/`)
  console.log(`[serve] 让应用指向它：  set SX_UPDATE_URL=http://127.0.0.1:${PORT}  （然后再启动应用）`)
  console.log(`[serve] Ctrl+C 停止\n`)
})
