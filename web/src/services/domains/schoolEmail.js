/**
 * 学校邮箱验证服务（school-email 域）
 *
 * 背景：v1.9.0 把「建队 / 发需求」收回认证后面，但人工审核要 1 个工作日、还要传学生证。
 * 对学校邮箱（*.edu.cn）的学生来说，最快的证明就是「真的能收到那封信」。
 * 于是做了一条自动通道：填学校邮箱 → 服务端发 6 位码 → 回填 → 自动 verify_status='verified'。
 *
 * 分工：
 *   发码  → POST /api/school-email（Pages Function 用 service_role 调 RPC 生成码 + 发信，
 *          明文码不回前端，前端只拿到打码邮箱 + 15 分钟有效期）
 *   校验  → supabase.rpc('confirm_school_email_code')（用户 JWT 调用，写库 + 置 verified）
 *   查询  → supabase.rpc('my_school_email')（打码返回，前端不拿完整邮箱）
 *
 * 入口开关：/api/school-email 的 GET 探测返回 configured。
 * 邮件服务（Resend/SendGrid/自建 webhook）没配时 configured=false，前端不显示该入口，
 * 用户仍走人工认证——和微信登录「没配 AppID 就隐藏」是同一套降级思路。
 */
import { supabase, isRemoteMode } from '../internal.js'

const EMAIL_RE = /^[a-z0-9._%+-]+@([a-z0-9-]+\.)+edu\.cn$/i

/** 邮件服务是否配置（前端决定是否露出学校邮箱认证入口） */
export async function checkSchoolEmailConfig() {
  try {
    const r = await fetch('/api/school-email', { cache: 'no-store' })
    if (!r.ok) return false
    const d = await r.json().catch(() => ({}))
    return Boolean(d.configured)
  } catch {
    return false
  }
}

/** 前端轻量格式校验：edu.cn 是唯一硬规则（二级域只能由有办学资质单位注册） */
export function isSchoolEmailFormat(email) {
  return EMAIL_RE.test(String(email || '').trim().toLowerCase())
}

/** 发验证码邮件。返回 { masked, domain, ttl }；失败抛带中文说明的 Error */
export async function sendSchoolEmailCode(email) {
  const r = await fetch('/api/school-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: String(email || '').trim().toLowerCase() })
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok || !d.ok) {
    throw new Error(SEND_ERR[d.reason] || '发送失败，请稍后重试')
  }
  return { masked: d.masked, domain: d.domain, ttl: d.ttl }
}

/** 回填验证码，通过即自动认证。失败抛带中文说明的 Error */
export async function confirmSchoolEmailCode(email, code) {
  if (!isRemoteMode) return { ok: true }
  const { data, error } = await supabase.rpc('confirm_school_email_code', {
    p_email: String(email || '').trim().toLowerCase(),
    p_code: String(code || '').trim()
  })
  if (error) throw new Error(error.message || '验证失败，请重试')
  const res = data || {}
  if (!res.ok) {
    throw new Error(CONFIRM_ERR[res.reason] || '验证失败，请重试')
  }
  return res
}

/** 查询自己的学校邮箱认证状态（打码返回）。无则返回 null */
export async function mySchoolEmail() {
  if (!isRemoteMode) return null
  const { data, error } = await supabase.rpc('my_school_email')
  if (error || !data || Object.keys(data).length === 0) return null
  return data
}

const SEND_ERR = {
  'bad-domain': '请填写以 .edu.cn 结尾的学校邮箱',
  'email-taken': '这个邮箱已被其他账号绑定',
  'already-verified': '这个邮箱已经验证过了',
  'too-frequent': '操作太频繁，请 10 分钟后再试',
  'daily-limit': '今天发送次数已达上限，明天再来',
  auth: '请先登录',
  'mail-failed': '验证码邮件发送失败，请稍后重试',
  'mail-not-configured': '学校邮箱验证暂未开放',
  forbidden: '请求被拒绝',
  server: '服务异常，请稍后重试'
}

const CONFIRM_ERR = {
  auth: '请先登录',
  'bad-input': '邮箱或验证码格式不正确',
  'no-code': '请先获取验证码',
  expired: '验证码已过期，请重新获取',
  'too-many-tries': '尝试次数过多，请重新获取',
  'wrong-code': '验证码不正确',
  'email-taken': '该邮箱已被其他账号绑定'
}

/** 供 api.js 动态聚合器收集（import.meta.glob 按 default 合并） */
export default {
  checkSchoolEmailConfig,
  isSchoolEmailFormat,
  sendSchoolEmailCode,
  confirmSchoolEmailCode,
  mySchoolEmail
}
