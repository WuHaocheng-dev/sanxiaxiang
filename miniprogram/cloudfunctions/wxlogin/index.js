/**
 * 云函数 wxlogin —— 小程序端唯一需要服务端的一步。
 *
 * 为什么用云函数而不是直接 wx.request 到我们的站点：
 *   小程序正式版的 request 合法域名必须在微信后台配置，且要求域名已 ICP 备案；
 *   我们的站点在 Cloudflare Pages（境外、无备案），配不进去。
 *   云函数是服务端出口，不受这条限制，也不用备案 —— 这是个人主体能走通的关键。
 *
 * 为什么不用 AppSecret / code2session：
 *   云函数里 cloud.getWXContext() 直接给到 OPENID，已经验过微信身份，
 *   不必再拿 code 去换 —— 少一个密钥、少一次外网请求、少一处泄露面。
 *
 * 与 Cloudflare 之间用 HMAC 互信：签名内容 = ticket.openid.时间戳，
 * 双方共享同一个 WX_BRIDGE_SECRET（写在这里 + Cloudflare 环境变量，两处必须一致）。
 */
const cloud = require('wx-server-sdk')
const crypto = require('crypto')
const https = require('https')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const SITE = process.env.SX_SITE || 'https://sanxiaxiang-team.pages.dev'
// ⚠️ 与 Cloudflare Pages 环境变量 WX_BRIDGE_SECRET 保持一致
const BRIDGE_SECRET = process.env.WX_BRIDGE_SECRET || 'CHANGE_ME_bridge_secret'

function post(urlString, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlString)
    const data = Buffer.from(body, 'utf8')
    const req = https.request(
      {
        hostname: u.hostname,
        path: u.pathname + u.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': data.length
        },
        timeout: 15000
      },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          try {
            resolve({ status: res.statusCode, data: JSON.parse(text) })
          } catch (e) {
            resolve({ status: res.statusCode, data: { raw: text } })
          }
        })
      }
    )
    req.on('timeout', () => req.destroy(new Error('请求超时')))
    req.on('error', reject)
    req.write(data)
    req.end()
  })
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext()
  if (!OPENID) return { ok: false, code: 'no_openid', message: '拿不到微信身份，请重进小程序再试' }

  const ticket = String((event && event.ticket) || '')
  if (!/^[0-9a-f]{32}$/.test(ticket)) {
    return { ok: false, code: 'bad_ticket', message: '二维码无效，请回网页重新获取' }
  }

  const ts = Date.now()
  const sig = crypto
    .createHmac('sha256', BRIDGE_SECRET)
    .update(`${ticket}.${OPENID}.${ts}`)
    .digest('hex')

  try {
    const res = await post(
      `${SITE}/api/wxlogin?action=confirm`,
      JSON.stringify({ ticket, openid: OPENID, ts, sig })
    )
    if (res.status === 200 && res.data && res.data.ok) return { ok: true }
    return {
      ok: false,
      code: (res.data && res.data.code) || 'confirm_failed',
      message: (res.data && res.data.error) || `确认失败（HTTP ${res.status}）`
    }
  } catch (e) {
    return { ok: false, code: 'network', message: '网络异常：' + (e.message || '请稍后重试') }
  }
}
