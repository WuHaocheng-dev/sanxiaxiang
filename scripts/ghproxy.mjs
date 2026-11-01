#!/usr/bin/env node
/**
 * 临时 GitHub 出网代理（绕过本机 hosts 对 github.com 的 127.0.0.1 屏蔽）
 *
 * 背景：本机 hosts 把 github.com / api.github.com / uploads.github.com 等全指向 127.0.0.1，
 *      浏览器与 git 直连必然失败；而系统代理端口已失效。此脚本自带 DNS（DoH）解析，
 *      忽略 hosts，按真实 IP 建隧道，只服务 CONNECT。
 *
 * 用法：
 *   node /tmp/ghproxy.mjs 8899        # 后台常驻
 *   git -c http.proxy=http://127.0.0.1:8899 push
 *   curl -x http://127.0.0.1:8899 https://api.github.com/
 */
import net from 'node:net'
import http from 'node:http'

const PORT = Number(process.argv[2] || 8899)

/** 已知真实 IP（DoH 失败时兜底；同时也是优先尝试顺序 —— 20.205.x 常被 RST） */
const FALLBACK = {
  'github.com': ['20.27.177.113', '140.82.112.4', '20.205.243.166'],
  'api.github.com': ['20.205.243.168', '140.82.113.6'],
  'uploads.github.com': ['20.205.243.161', '140.82.113.7'],
  'codeload.github.com': ['20.205.243.165', '20.27.177.113'],
  'objects.githubusercontent.com': ['185.199.108.133'],
  'raw.githubusercontent.com': ['185.199.108.133'],
  'release-assets.githubusercontent.com': ['185.199.108.133'],
}

const cache = new Map()

async function doh(name) {
  const urls = [
    `https://223.5.5.5/resolve?name=${name}&type=A`,
    `https://1.12.12.12/resolve?name=${name}&type=A`,
  ]
  for (const u of urls) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(4000), headers: { accept: 'application/dns-json' } })
      const j = await r.json()
      const ips = (j.Answer || []).filter((a) => a.type === 1).map((a) => a.data)
      if (ips.length) return ips
    } catch {}
  }
  return []
}

async function resolveHost(host) {
  if (cache.has(host)) return cache.get(host)
  // 顺序很重要：已知能连的 IP 排前面（DoH 返回的 20.205.x 常被 RST，放后面当备胎）
  const known = FALLBACK[host] || []
  const dohIps = await doh(host)
  const ips = [...new Set([...known, ...dohIps])]
  if (ips.length) cache.set(host, ips)
  return ips
}

function connectAny(ips, port) {
  return new Promise((resolve, reject) => {
    let i = 0
    const tryNext = () => {
      if (i >= ips.length) return reject(new Error('all ips failed'))
      const ip = ips[i++]
      const sock = net.connect({ host: ip, port }, () => resolve(sock))
      sock.setTimeout(5000, () => sock.destroy(new Error('connect timeout')))
      sock.once('error', () => { sock.destroy(); tryNext() })
    }
    tryNext()
  })
}

const server = http.createServer((req, res) => {
  res.writeHead(405, { 'content-type': 'text/plain' })
  res.end('CONNECT only')
})

server.on('connect', async (req, clientSock, head) => {
  const [host, portStr] = String(req.url).split(':')
  const port = Number(portStr || 443)
  clientSock.on('error', () => {})
  try {
    const ips = await resolveHost(host)
    if (!ips.length) throw new Error(`no ip for ${host}`)
    const upstream = await connectAny(ips, port)
    upstream.setTimeout(0)
    upstream.on('error', () => clientSock.destroy())
    clientSock.on('close', () => upstream.destroy())
    clientSock.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    if (head && head.length) upstream.write(head)
    upstream.pipe(clientSock)
    clientSock.pipe(upstream)
    console.log(`[tunnel] ${host}:${port} -> ${upstream.remoteAddress}`)
  } catch (e) {
    console.error(`[fail] ${host}:${port} ${e.message}`)
    try { clientSock.end('HTTP/1.1 502 Bad Gateway\r\n\r\n') } catch {}
  }
})

server.listen(PORT, '127.0.0.1', () => console.log(`gh proxy on http://127.0.0.1:${PORT}`))
