#!/usr/bin/env node
/**
 * 线上更新源自检：把「填个地址」变成一条能给出通过/不通过的命令。
 *
 *   node scripts/verify-feed.js https://download.example.com/sanxiaxiang
 *   SX_UPDATE_URL=https://... node scripts/verify-feed.js
 *   node scripts/verify-feed.js --local      # 用本地静态服务自测（配合 channel:serve）
 *
 * 检查项（任何一项失败，客户端自动更新都会静默不生效）：
 *   1. 清单可达：<base>/<channel>/latest.json  200 + 合法 JSON
 *   2. 清单版本与本地 package.json 一致（防"传上去了但还是旧清单"）
 *   3. electron-updater 要的 <channel>/latest.yml 也在
 *   4. 每个平台的安装包 HEAD 200、大小与清单一致
 *   5. Content-Type 不是 text/html（静态托管把 404 兜底成首页的经典坑：
 *      客户端会把一张 HTML 当安装包下下来）
 */
const fs = require('fs')
const path = require('path')

const DESKTOP = path.resolve(__dirname, '..')
const ROOT = path.resolve(DESKTOP, '..')
const pkg = JSON.parse(fs.readFileSync(path.join(DESKTOP, 'package.json'), 'utf8'))
const cfg = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(DESKTOP, 'update.config.json'), 'utf8')) } catch { return {} }
})()

const CHANNEL = process.env.SX_UPDATE_CHANNEL || cfg.channel || 'stable'
const args = process.argv.slice(2)
const LOCAL = args.includes('--local')
const rawBase = LOCAL
  ? `http://127.0.0.1:${process.env.SX_UPDATE_PORT || 5188}`
  : args.find((a) => /^https?:\/\//.test(a)) || process.env.SX_UPDATE_URL || cfg.baseUrl || (cfg.baseUrls || [])[0] || ''

const errors = []
const warns = []
const ok = (m) => console.log(`  ✓ ${m}`)
const bad = (m) => { errors.push(m); console.log(`  ✗ ${m}`) }
const warn = (m) => { warns.push(m); console.log(`  ! ${m}`) }

function joinUrl(...parts) {
  return parts.filter(Boolean).map((s, i) => (i === 0 ? String(s).replace(/\/+$/, '') : String(s).replace(/^\/+|\/+$/g, ''))).join('/')
}

async function head(url) {
  let res = await fetch(url, { method: 'HEAD', redirect: 'follow' })
  // 部分对象存储不允许 HEAD，退回范围 GET
  if (res.status === 405 || res.status === 501) {
    res = await fetch(url, { headers: { range: 'bytes=0-0' } })
  }
  return res
}

async function main() {
  if (!rawBase) {
    console.error('\n[feed] 没有拿到更新源地址。用法：node scripts/verify-feed.js https://你的域名/releases\n')
    process.exit(2)
  }
  const base = rawBase.replace(/\/+$/, '')
  console.log(`\n[feed] 自检 ${base}/${CHANNEL}  本地版本 v${pkg.version}\n`)

  // 1) latest.json
  let manifest = null
  try {
    const res = await fetch(joinUrl(base, CHANNEL, 'latest.json') + `?t=${Date.now()}`, { cache: 'no-store' })
    if (!res.ok) {
      bad(`latest.json 不可达（HTTP ${res.status}）—— 客户端会一直显示"检查更新失败"`)
    } else {
      manifest = await res.json()
      ok(`latest.json 可达（版本 ${manifest.version}）`)
    }
  } catch (e) {
    bad(`latest.json 请求失败：${e.message}（域名解析 / HTTPS 证书 / 跨域）`)
  }

  // 2) 版本一致性
  if (manifest) {
    if (manifest.version !== pkg.version) {
      warn(`清单版本 ${manifest.version} 与本地 package.json ${pkg.version} 不一致，确认传的是不是最新一版`)
    } else {
      ok(`清单版本与本地一致：v${pkg.version}`)
    }
    if (manifest.channel && manifest.channel !== CHANNEL) {
      bad(`清单里的 channel=${manifest.channel}，但地址用的是 ${CHANNEL}`)
    }
  }

  // 3) latest.yml（electron-updater 实际读这个）
  let ymlUrl = ''
  try {
    const res = await fetch(joinUrl(base, CHANNEL, 'latest.yml') + `?t=${Date.now()}`, { cache: 'no-store' })
    if (!res.ok) {
      bad(`latest.yml 不可达（HTTP ${res.status}）—— 桌面端自动更新必须靠它，只有 latest.json 不够`)
    } else {
      const text = await res.text()
      // 分发链改成「安装包放 GitHub Releases、经本站 /dl 同源下载」后，
      // yml 里的 url 是绝对地址；这里抽出来，下面优先按它校验，拼相对路径必 404。
      ymlUrl = text.match(/^\s*-?\s*url:\s*(\S+)/m)?.[1] || ''
      if (!/^version:\s*\S+/m.test(text)) bad('latest.yml 内容不像 electron-builder 的清单（缺 version 字段）')
      else if (manifest && !text.includes(`version: ${manifest.version}`)) {
        warn(`latest.yml 的版本与 latest.json 不一致（yml=${text.match(/^version:\s*(\S+)/m)?.[1]}）`)
      } else ok('latest.yml 可达且版本一致')
    }
  } catch (e) {
    bad(`latest.yml 请求失败：${e.message}`)
  }

  // 4) 安装包本体
  const plats = manifest?.platforms || {}
  for (const [key, info] of Object.entries(plats)) {
    if (!info?.file) continue
    // 优先级：manifest 里的绝对地址 > latest.yml 里的绝对 url > 相对拼接
    const absUrl = /^https?:\/\//i.test(info.file)
      ? info.file
      : (/^https?:\/\//i.test(ymlUrl) ? ymlUrl : joinUrl(base, CHANNEL, encodeURIComponent(info.file)))
    try {
      const res = await head(absUrl)
      if (!res.ok) {
        bad(`${key} 安装包不可达（HTTP ${res.status}）：${info.file}`)
        continue
      }
      const type = String(res.headers.get('content-type') || '')
      if (/text\/html/i.test(type)) {
        bad(`${key} 返回的是 HTML 而不是安装包（静态托管把 404 兜底成首页了）：${info.file}`)
        continue
      }
      const len = Number(res.headers.get('content-length') || 0)
      if (len && info.size && len !== info.size) {
        bad(`${key} 大小不符：线上 ${len} / 清单 ${info.size}（上传不完整或清单过期）`)
        continue
      }
      ok(`${key} 安装包可用：${info.file}（${len ? (len / 1024 / 1024).toFixed(1) + ' MB' : '大小未返回'}）`)
    } catch (e) {
      bad(`${key} 安装包请求失败：${e.message}`)
    }
  }

  console.log('')
  if (errors.length) {
    console.log(`[feed] 不通过：${errors.length} 项错误${warns.length ? `，${warns.length} 项提醒` : ''}`)
    console.log('[feed] 修好后再跑一次，通过后把该地址填进 update.config.json 的 baseUrl/baseUrls\n')
    process.exit(1)
  }
  console.log(`[feed] 全部通过${warns.length ? `（${warns.length} 项提醒）` : ''}，可以把这个地址写进 update.config.json\n`)
}

main().catch((e) => {
  console.error('[feed] 自检异常：', e)
  process.exit(1)
})
