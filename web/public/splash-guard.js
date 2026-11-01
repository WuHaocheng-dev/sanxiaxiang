/* 开屏守护：抽成外部文件，避免内联脚本被 CSP（script-src 'self'）拦截 */
(function () {
  // 会话内二次进入用快速版：避免每次刷新都强迫看完 2 秒动画
  try {
    if (sessionStorage.getItem('sx:splash-seen')) {
      document.documentElement.className += ' splash-fast'
    }
  } catch (e) {
    /* 隐私模式禁用 storage 时按首次处理 */
  }

  // 兜底：无论 main.js 是否执行成功，2.6s 后必定退场，避免启动屏永久挡住用户
  window.setTimeout(function () {
    var el = document.getElementById('boot-splash')
    if (el && !el.classList.contains('is-done')) {
      el.classList.add('is-done')
      var app = document.getElementById('app')
      if (app) app.classList.add('is-live')
    }
  }, 2600)
})()
