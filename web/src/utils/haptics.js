/**
 * 触感反馈（Haptics）
 * ------------------------------------------------------------------
 * 移动端「点下去有回应」是廉价但极其有效的质感来源。浏览器里只有
 * Vibration API 这一条路（iOS Safari 不支持，自动降级为无声无感，不报错）。
 *
 * 原则：
 *   1. 只在触摸设备上震动——桌面鼠标点击震手机是笑话
 *   2. 时长极短（6~16ms），是"手感"不是"闹钟"
 *   3. 用户可在设置里关掉（尊重系统级偏好 prefers-reduced-motion 也算一条）
 *   4. 永远不抛错：任何失败都静默吞掉，反馈不能反过来弄坏业务
 */

const KEY = 'sx:haptics'

function isTouch() {
  if (typeof window === 'undefined') return false
  return 'ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0
}

function userEnabled() {
  try {
    if (localStorage.getItem(KEY) === '0') return false
  } catch { /* 忽略 */ }
  try {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false
  } catch { /* 忽略 */ }
  return true
}

function buzz(pattern) {
  if (!isTouch() || !userEnabled()) return
  try { navigator.vibrate?.(pattern) } catch { /* 忽略 */ }
}

/** 轻点：Tab 切换、翻页、开关 */
export function tap() { buzz(8) }

/** 确认：提交成功、点赞、收藏 */
export function success() { buzz([10, 30, 14]) }

/** 警示：操作被拒绝、表单校验失败 */
export function warn() { buzz([18, 40, 18]) }

/** 长按 / 拖拽起点 */
export function hold() { buzz(14) }

/** 关闭触感（写进 localStorage，设置页可调用） */
export function setHapticsEnabled(on) {
  try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* 忽略 */ }
}

export function isHapticsEnabled() { return userEnabled() }

export default { tap, success, warn, hold, setHapticsEnabled, isHapticsEnabled }
