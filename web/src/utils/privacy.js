/**
 * 展示层隐私脱敏
 * ------------------------------------------------------------------
 * 存在的问题：早期注册默认把手机号 / QQ 号当作昵称，于是"队长 138xxxx"直接出现在
 * 公开的组队大厅里。三下乡场景涉及在校学生，公开列表不该暴露可联系到人的号码。
 *
 * 处理原则：
 *   1. 只在「公开列表 / 非本人可见」的场景脱敏；本人看到自己始终原名。
 *   2. 脱敏不改变数据，只改变展示——用户改了昵称立刻恢复正常显示。
 *   3. 宁可多遮一位，也不要赌"这个号码没人会用"。
 */

const PHONE_RE = /^1[3-9]\d{9}$/
const PURE_DIGITS_RE = /^\d{5,15}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * @param {string} name 原始昵称
 * @param {{ isSelf?: boolean }} opts 本人可见时不脱敏
 * @returns {string}
 */
export function maskName(name, opts = {}) {
  const raw = String(name ?? '').trim()
  if (!raw) return '同学'
  if (opts.isSelf) return raw

  if (PHONE_RE.test(raw)) return `${raw.slice(0, 3)}****${raw.slice(-4)}`

  // 纯数字且长度像账号：保留首尾各 2 位，中间全遮
  if (PURE_DIGITS_RE.test(raw)) {
    if (raw.length <= 6) return `${raw.slice(0, 1)}****`
    return `${raw.slice(0, 2)}****${raw.slice(-2)}`
  }

  if (EMAIL_RE.test(raw)) {
    const [head, domain] = raw.split('@')
    const keep = head.slice(0, Math.min(2, head.length))
    return `${keep}***@${domain}`
  }

  // 昵称里嵌了手机号（"小明13812345678"）也要拦住
  return raw.replace(/1[3-9]\d{9}/g, (m) => `${m.slice(0, 3)}****${m.slice(-4)}`)
}

/** 是否属于"一看就是账号"的昵称，用于引导用户改个名字 */
export function looksLikeAccount(name) {
  const raw = String(name ?? '').trim()
  return PHONE_RE.test(raw) || PURE_DIGITS_RE.test(raw) || EMAIL_RE.test(raw)
}

export default { maskName, looksLikeAccount }
